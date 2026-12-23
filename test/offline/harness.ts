// Node-side harness: boots the real Cloudflare Worker router (Hono) against a
// node:sqlite shim of D1 so the offline engine can be tested end-to-end in Node.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";
import { app } from "../../src/index";
import { createSession } from "../../src/lib/session";
import { hashPassword } from "../../src/lib/auth";
import { newId } from "../../src/lib/db";
import type { SqlDriver, SqlStatement } from "../../client/src/offline/driver";
import { deriveOfflineCredential } from "../../client/src/offline/store";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite");
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

type Stmt = ReturnType<typeof makeStmt>;

function makeStmt(db: any, sql: string, params: any[] = []) {
  return {
    bind(...next: any[]) { return makeStmt(db, sql, next); },
    async all() {
      try { return { results: db.prepare(sql).all(...params), success: true, meta: {} }; }
      catch (error: any) { throw new Error(`D1 shim all failed: ${sql} :: ${error.message}`); }
    },
    async first(column?: string) {
      const row = db.prepare(sql).get(...params);
      if (!row) return null;
      return column ? (row as any)[column] : row;
    },
    runNow() {
      const res = db.prepare(sql).run(...params);
      return { success: true, results: [], meta: { changes: Number(res.changes), last_row_id: Number(res.lastInsertRowid) } };
    },
    async run() { return this.runNow(); },
  };
}

export function createD1Shim(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  return {
    prepare(sql: string) { return makeStmt(db, sql); },
    // Like D1: all statements in one transaction, or none. Nothing is awaited in between.
    async batch(statements: Stmt[]) {
      db.exec("BEGIN");
      try { const out = statements.map((s) => s.runNow()); db.exec("COMMIT"); return out; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    async exec(sql: string) { db.exec(sql); return { count: 1, duration: 0 }; },
    _raw: db,
  };
}

export function applyMigrations(db: any) {
  const dir = path.join(root, "migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
}

// Migrating takes seconds, so it happens once per test file. Every environment
// still gets its own separate copy of the empty, migrated database.
let template: { dir: string; file: string; copies: number } | null = null;
function migratedDatabase(): string {
  if (!template) {
    const dir = tempDir("bs-template-");
    template = { dir, file: path.join(dir, "template.db"), copies: 0 };
    const db = new DatabaseSync(":memory:");
    applyMigrations(db);
    db.exec(`VACUUM INTO '${template.file.replace(/'/g, "''")}'`);
    db.close();
  }
  const copy = path.join(template.dir, `env-${++template.copies}.db`);
  fs.copyFileSync(template.file, copy);
  return copy;
}

afterAll(() => {
  if (template) fs.rmSync(template.dir, { recursive: true, force: true });
  template = null;
});

export async function createTestEnv() {
  const d1 = createD1Shim(migratedDatabase());
  d1._raw.exec("PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY;");
  let emailId = 0;
  const files = new Map<string, { bytes: Uint8Array; opts?: any }>();
  const env: any = {
    DB: d1,
    FILES: {
      get: async (key: string) => {
        const item = files.get(key);
        if (!item) return null;
        return { body: item.bytes, size: item.bytes.byteLength, httpMetadata: item.opts?.httpMetadata, customMetadata: item.opts?.customMetadata };
      },
      put: async (key: string, value: any, opts?: any) => {
        let bytes: Uint8Array;
        if (value instanceof Uint8Array) bytes = new Uint8Array(value);
        else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value.slice(0));
        else if (typeof value === "string") bytes = new TextEncoder().encode(value);
        else if (value && typeof value.arrayBuffer === "function") bytes = new Uint8Array(await value.arrayBuffer());
        else bytes = new Uint8Array(0);
        files.set(key, { bytes, opts });
        return { key, size: bytes.byteLength };
      },
      delete: async (key: string) => { files.delete(key); },
      _files: files,
    },
    NOTIFICATIONS: { send: async () => {} },
    EMAIL: { send: async () => ({ messageId: `m${++emailId}` }) },
    ENVIRONMENT: "test",
    JWT_ISSUER: "bigschools",
    JWT_SECRET: "test-secret-that-is-long-enough-for-hs256-signing",
    APP_URL: "http://test.local",
  };
  return { env, d1 };
}

// Hashing is slow on purpose. Tests reuse the hash of the few passwords they use.
const hashes = new Map<string, Promise<string>>();
function testHash(password: string): Promise<string> {
  if (!hashes.has(password)) hashes.set(password, hashPassword(password));
  return hashes.get(password)!;
}

let fetchCall = 0;
export function baseUrl() { return "http://offline.test"; }

/** fetch implementation that routes directly into the Worker app (no network). */
export async function workerFetch(env: any, url: string, init: any = {}) {
  const target = new URL(url, "http://localhost");
  const request = new Request(target.toString(), {
    method: init.method || "GET",
    headers: init.headers || {},
    body: init.body === undefined ? undefined : init.body,
  });
  fetchCall++;
  return app.fetch(request, env);
}

export const onlineFetch = (env: any) => (url: string, init?: any) => workerFetch(env, url, init);

export function offlineFetch(): (url: string, init?: any) => Promise<any> {
  return async () => { throw new TypeError("fetch failed: network is unreachable"); };
}

/** The authenticator key of every test person who has two-step sign-in. */
export const TEST_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
/** Turns two-step on, as after a finished setup. Sessions need `mfa: "totp"` from then on. */
export async function giveTwoStep(env: any, userId: string) {
  await env.DB.prepare("UPDATE platform_users SET mfa_secret = ?, mfa_enabled = 1 WHERE id = ?").bind(TEST_SECRET, userId).run();
}

export async function provisionSchool(env: any, opts: { name: string; slug: string; email: string; password?: string }) {
  const password = opts.password || "Pass12345!";
  const tenantId = newId("ten");
  const userId = newId("usr");
  const ts = new Date().toISOString();
  await env.DB.prepare("INSERT INTO tenants (id, slug, name, status) VALUES (?,?,?,?)").bind(tenantId, opts.slug, opts.name, "active").run();
  await env.DB.prepare("INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES (?,?,?,?,0)")
    .bind(userId, opts.email.toLowerCase(), await testHash(password), "Admin " + opts.name).run();
  await env.DB.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?, 'active')")
    .bind(newId("mem"), tenantId, userId, "owner").run();
  await env.DB.prepare("INSERT INTO subscriptions (id, tenant_id, plan_id, status, started_at, expires_at, version, updated_at, billing) VALUES (?,?,?,?,?,?,1,?, 'termly')")
    .bind(newId("sub"), tenantId, "plan_basic", "active", ts, new Date(Date.now() + 120 * 86400000).toISOString(), ts).run();
  await giveTwoStep(env, userId);
  const session = await createSession(env, { id: userId, email: opts.email.toLowerCase(), fullName: "Admin " + opts.name, isPlatformAdmin: false }, { tenantSlug: opts.slug, mfa: "totp" });
  return { tenantId, userId, token: session.token, slug: opts.slug, email: opts.email.toLowerCase(), password };
}

export async function addTeacher(env: any, school: { tenantId: string; slug: string }, email: string, role = "teacher") {
  const userId = newId("usr");
  await env.DB.prepare("INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES (?,?,?,?,0)")
    .bind(userId, email.toLowerCase(), await testHash("Staff12345!"), "Staff Member").run();
  await env.DB.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?, 'active')")
    .bind(newId("mem"), school.tenantId, userId, role).run();
  const twoStep = role !== "parent" && role !== "student";
  if (twoStep) await giveTwoStep(env, userId);
  const session = await createSession(env, { id: userId, email: email.toLowerCase(), fullName: "Staff Member", isPlatformAdmin: false }, { tenantSlug: school.slug, mfa: twoStep ? "totp" : null });
  return { userId, token: session.token, email: email.toLowerCase() };
}

export async function registerDevice(env: any, school: { token: string; slug: string; email: string; password: string }, deviceKey: string, name = "Office PC") {
  const credential = await deriveOfflineCredential(school.password);
  const res = await workerFetch(env, `${baseUrl()}/api/sync/devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug },
    body: JSON.stringify({ deviceKey, name, platform: "linux", appVersion: "2.0.0", offlineCredential: credential }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`device registration failed: ${res.status} ${JSON.stringify(body)}`);
  return { ...body, credential, deviceKey };
}

export function deviceHeaders(device: { deviceId: string; deviceToken: string }) {
  return { "Content-Type": "application/json", "X-Device-Id": device.deviceId, Authorization: `Bearer ${device.deviceToken}` };
}

export function tempDir(prefix = "bs-offline-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Node SQLite driver implementing the same contract as the Tauri driver. */
export function createNodeSqlDriver(file: string): SqlDriver & { close(): Promise<void> } {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  return {
    async select<T>(sql: string, params: any[] = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async execute(sql: string, params: any[] = []): Promise<void> {
      db.prepare(sql).run(...params);
    },
    async batch(statements: SqlStatement[]): Promise<void> {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const s of statements) {
          const params = s.params || [];
          try {
            params.forEach((value, index) => { if (value === undefined) throw new Error(`undefined param ${index + 1}`); });
            db.prepare(s.sql).run(...params);
          } catch (error: any) {
            throw new Error(`node driver batch failed: ${error.message} :: ${s.sql.slice(0, 90)} :: params=${JSON.stringify(params)}`);
          }
        }
        db.exec("COMMIT");
      } catch (error) {
        try { db.exec("ROLLBACK"); } catch { /* ignore */ }
        throw error;
      }
    },
    async backupTo(destination: string): Promise<void> {
      // Mirror the Tauri command: named backups always go into <db dir>/backups.
      const backupsDir = path.join(path.dirname(file), "backups");
      fs.mkdirSync(backupsDir, { recursive: true });
      const target = path.isAbsolute(destination) ? destination : path.join(backupsDir, destination);
      if (fs.existsSync(target)) throw new Error("a backup with that name already exists");
      db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    },
    async integrityCheck(): Promise<string> {
      const row = db.prepare("PRAGMA integrity_check").get() as any;
      return String(row?.integrity_check ?? "unknown");
    },
    async close(): Promise<void> {
      db.close();
    },
  };
}

export function count(db: any, sql: string, params: any[] = []): number {
  return Number((db.prepare(sql).get(...params) as any)?.c || 0);
}
