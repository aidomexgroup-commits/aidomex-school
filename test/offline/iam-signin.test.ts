// Signing in at a school, choosing between schools and roles, asking for parent access.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { totp } from "../../src/lib/totp";
import { addTeacher, count, createTestEnv, provisionSchool, TEST_SECRET, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
let env: any, db: any, A: any, B: any, mails: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();

async function call(token: string | null, slug: string | null, method: string, path: string, body?: any, ip = "10.0.0.1") {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": ip };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (slug) headers["X-Tenant-Slug"] = slug;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

/** Gives the code from the app, as an owner has to after the first step. */
async function second(first: any) {
  expect(first.json).toMatchObject({ mfaRequired: true });
  await q("UPDATE platform_users SET mfa_last_step=NULL");
  return call(null, null, "POST", "/auth/mfa/verify", { challenge: first.json.challenge, code: await totp(TEST_SECRET, Math.floor(Date.now() / 30000)) });
}

async function codeSignIn(email: string, tenantSlug?: string) {
  expect((await call(null, null, "POST", "/auth/otp/request", { email, tenantSlug })).status).toBe(200);
  const code = JSON.stringify(mails.at(-1)).match(/\b\d{6}\b/)![0];
  return call(null, null, "POST", "/auth/otp/verify", { email, code, tenantSlug });
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; mails = [];
  env.EMAIL.send = async (m: any) => { mails.push({ text: m.text }); return { messageId: `m${mails.length}` }; };
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  await q("INSERT INTO students (id,tenant_id,first_name,last_name,admission_no) VALUES ('kid1',?,'Real','Child','ALPHA-001')", A.tenantId);
});

describe("sign-in at a school", () => {
  it("attaches the school only for a member, with a password or a code", async () => {
    const own = await second(await call(null, null, "POST", "/auth/login", { email: A.email, password: A.password, tenantSlug: "alpha" }));
    expect(own.json.tenantSlug).toBe("alpha");
    for (const other of [
      await second(await call(null, null, "POST", "/auth/login", { email: A.email, password: A.password, tenantSlug: "beta" })),
      await second(await codeSignIn(A.email, "beta")),
    ]) {
      expect(other.status).toBe(200);
      expect(other.json.tenantSlug).toBeNull();
      const menu = await call(other.json.token, null, "GET", "/access/menu");
      expect(menu.json).toMatchObject({ role: null, school: null, views: [], reason: "no_school" });
      expect((await call(other.json.token, "beta", "GET", "/students")).status).toBe(403);
    }
  });

  it("gives a new address an account and nothing else", async () => {
    const res = await codeSignIn("new@test.local", "alpha");
    expect(res.json).toMatchObject({ isNewUser: true, tenantSlug: null, membership: null });
    expect((await call(res.json.token, null, "GET", "/access/schools")).json.schools).toEqual([]);
  });

  it("limits passwords, codes and resets", async () => {
    const many = async (path: string, body: any, n: number) => { let s = 0; for (let i = 0; i < n; i++) s = (await call(null, null, "POST", path, body)).status; return s; };
    expect(await many("/auth/login", { email: "x@test.local", password: "wrong-pass" }, 11)).toBe(429);
    expect(await many("/auth/otp/request", { email: "x@test.local" }, 2)).toBe(429);
    expect(await many("/auth/otp/verify", { email: "x@test.local", code: "000000" }, 21)).toBe(429);
    expect(await many("/auth/forgot-password", { email: "x@test.local" }, 6)).toBe(429);
  });

  it("returns from a password reset to the school, and accepts no other text there", async () => {
    await call(null, null, "POST", "/auth/forgot-password", { email: A.email, tenantSlug: "alpha" });
    expect(JSON.stringify(mails.at(-1))).toContain("&school=alpha");
    expect((await call(null, null, "POST", "/auth/forgot-password", { email: A.email, tenantSlug: "a&next=//evil.test" })).status).toBe(400);
  });
});

describe("schools and roles", () => {
  it("asks somebody with a new role only for the documents still missing, and accepts them", async () => {
    const s = await addTeacher(env, A, "promoted@test.local", "teacher");
    const h = { Authorization: `Bearer ${s.token}`, "X-Tenant-Slug": A.slug, "Content-Type": "application/json" };
    const pending = async () => ((await (await workerFetch(env, "http://localhost/api/legal/status", { headers: h })).json()) as any).pending as { id: string; version: string }[];
    const accept = async (documents: any[]) => (await workerFetch(env, "http://localhost/api/legal/accept", { method: "POST", headers: h, body: JSON.stringify({ legalAcceptance: { accepted: true, documents } }) })).status;
    const first = await pending();
    expect(await accept(first)).toBe(200);
    expect(await pending()).toEqual([]);
    await env.DB.prepare("UPDATE memberships SET role='admin' WHERE user_id=?").bind(s.userId).run();
    const more = await pending();
    expect(more.length).toBeGreaterThan(1);
    expect(more.filter((d) => first.some((f) => f.id === d.id))).toEqual([]);
    expect(await accept(more.slice(1))).toBe(400);
    expect(await accept(more)).toBe(200);
    expect(await pending()).toEqual([]);
  });

  it("lists only active memberships in open schools", async () => {
    const user = await addTeacher(env, A, "both@test.local", "teacher");
    await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('m2',?,?,'parent','active')", B.tenantId, user.userId);
    const list = async () => (await call(user.token, null, "GET", "/access/schools")).json.schools;
    expect(await list()).toEqual([{ slug: "alpha", name: "Alpha", roles: ["teacher"] }, { slug: "beta", name: "Beta", roles: ["parent"] }]);
    await q("UPDATE memberships SET status='suspended' WHERE id='m2'");
    expect((await list()).map((s: any) => s.slug)).toEqual(["alpha"]);
    await q("UPDATE tenants SET status='suspended' WHERE id=?", A.tenantId);
    expect(await list()).toEqual([]);
  });

  it("gives a teacher who is a parent two views with their own first page", async () => {
    const user = await addTeacher(env, A, "tp@test.local", "teacher");
    await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,user_id,link_status) VALUES ('g1',?,'kid1','P',?,'approved')", A.tenantId, user.userId);
    expect((await call(user.token, null, "GET", "/access/schools")).json.schools[0].roles).toEqual(["teacher", "parent"]);
    const { views } = (await call(user.token, "alpha", "GET", "/access/menu")).json;
    expect(views.map((v: any) => [v.role, v.home])).toEqual([["teacher", "/teacher"], ["parent", "/parent"]]);
    expect(views[0].menu.map((m: any) => m.to)).not.toContain("/parent");
    expect(views[1].menu.map((m: any) => m.to)).not.toContain("/students");
    // The view is not a right: asking for one changes nothing on the server.
    expect((await call(user.token, "alpha", "GET", "/finance/payroll?view=owner")).status).toBe(403);
  });
});

describe("parent access requests", () => {
  const form = { schoolSlug: "alpha", childReference: "ALPHA-001", childName: "Real Child", parentName: "New Parent", relationship: "mother", legalAcceptance: { accepted: true, documents: [{ id: "terms", version: "1.0" }, { id: "privacy", version: "1.0" }] } };

  it("answer the same whether or not the child exists, and grant nothing", async () => {
    const { json } = await codeSignIn("new@test.local", "alpha");
    const { legalAcceptance, ...unsigned } = form;
    expect((await call(json.token, null, "POST", "/access/parent-requests", unsigned)).json.code).toBe("LEGAL_ACCEPTANCE_REQUIRED");
    const real = await call(json.token, null, "POST", "/access/parent-requests", form);
    const again = await call(json.token, null, "POST", "/access/parent-requests", { ...form, childReference: "alpha-001" });
    const made = await call(json.token, null, "POST", "/access/parent-requests", { ...form, childReference: "NOBODY-999" });
    expect([real.status, again.status, made.status]).toEqual([202, 202, 202]);
    expect(real.text).toBe(made.text);
    expect(again.text).toBe(made.text);
    expect(count(db, "SELECT COUNT(*) c FROM parent_access_requests")).toBe(2);
    expect(count(db, "SELECT COUNT(*) c FROM guardians")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM memberships WHERE user_id NOT IN (?,?)", [A.userId, B.userId])).toBe(0);
    expect((await call(json.token, "alpha", "GET", "/portal/parent/children")).status).toBe(403);
    expect(JSON.stringify(db.prepare("SELECT * FROM audit_logs WHERE action='parent_access.requested'").all())).not.toMatch(/ALPHA-001|Real Child/);
    // People see their own requests only.
    expect((await call(json.token, null, "GET", "/access/parent-requests")).json.requests).toHaveLength(2);
    expect((await call(B.token, null, "GET", "/access/parent-requests")).json.requests).toEqual([]);
  });

  it("need a session, an open school and patience", async () => {
    expect((await call(null, null, "POST", "/access/parent-requests", form)).status).toBe(401);
    expect((await call(B.token, null, "POST", "/access/parent-requests", { ...form, schoolSlug: "nowhere" })).status).toBe(404);
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call(B.token, null, "POST", "/access/parent-requests", { ...form, childReference: `GUESS-${i}` })).status;
    expect(last).toBe(429);
  });

  it("migration 0029 can be undone and applied again", () => {
    const fresh = new DatabaseSync(":memory:");
    fresh.exec("CREATE TABLE d1_migrations (name TEXT)");
    const files = fs.readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
    const up = files.find((f) => f.startsWith("0029"))!;
    for (const f of files.filter((x) => x < up)) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
    const names = () => JSON.stringify(fresh.prepare("SELECT name FROM sqlite_master ORDER BY name").all());
    const before = names();
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
    fresh.exec(fs.readFileSync("docs/iam/undo/0029_parent_access_requests.undo.sql", "utf8"));
    expect(names()).toBe(before);
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
  });
});
