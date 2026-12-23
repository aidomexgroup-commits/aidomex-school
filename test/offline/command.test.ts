// The command center: platform staff only, two steps, short sessions, last owner kept.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { POLICY } from "../../src/lib/access-policy";
import { createSession } from "../../src/lib/session";
import { totp } from "../../src/lib/totp";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";
// @ts-expect-error plain script without types
import { buildSql, cleanEmail } from "../../scripts/platform-owner.mjs";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
type Person = { userId: string; token: string; cookie: string };
let env: any, db: any, A: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();

async function call(who: { token?: string; cookie?: string; slug?: string } | null, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json" };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  const res = await workerFetch(env, `http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* page */ }
  return { status: res.status, json, text, headers: res.headers };
}
const code = (offset = 0) => totp(SECRET, Math.floor(Date.now() / 30000) + offset);

async function signedIn(id: string) {
  return (await createSession(env, { id, email: `${id}@test.local`, fullName: id, isPlatformAdmin: false }, { mfa: "totp" })).token;
}
async function staff(id: string, role: string): Promise<Person> {
  await q("INSERT INTO platform_users (id,email,password_hash,full_name,mfa_secret,mfa_enabled) VALUES (?,?,'!passwordless',?,?,1)", id, `${id}@test.local`, id, SECRET);
  await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,?,'test','2026-01-01')", id, role);
  return open(id);
}
async function open(id: string): Promise<Person> {
  const token = await signedIn(id);
  await q("UPDATE platform_users SET mfa_last_step=NULL WHERE id=?", id);
  const res = await call({ token }, "POST", "/api/command/session", { code: await code() });
  expect(res.status, res.text).toBe(200);
  return { userId: id, token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
});

const platformRoutes = Object.entries(POLICY).filter(([, r]) => r.kind === "platform").map(([key, rule]) => ({
  key, rule: rule as Extract<typeof rule, { kind: "platform" }>, method: key.split(" ")[0], path: key.split(" ")[1].replace(/:[a-zA-Z]+/g, "nobody"),
}));

describe("who may enter", () => {
  it("refuses visitors, school people and the old administrator flag on every route", async () => {
    expect(platformRoutes.length).toBeGreaterThan(15);
    const teacher = await addTeacher(env, A, "teacher@test.local", "teacher");
    const parent = await addTeacher(env, A, "parent@test.local", "parent");
    await q("UPDATE platform_users SET is_platform_admin=1, mfa_enabled=1, mfa_secret=? WHERE id=?", SECRET, A.userId);
    const wrong: string[] = [];
    for (const r of platformRoutes) {
      const body = r.method === "GET" ? undefined : {};
      if ((await call(null, r.method, r.path, body)).status !== 401) wrong.push(`visitor ${r.key}`);
      for (const p of [A, teacher, parent]) if ((await call({ token: p.token, slug: "alpha" }, r.method, r.path, body)).status !== 403) wrong.push(`${p.email} ${r.key}`);
    }
    expect(wrong).toEqual([]);
    // Not even with a correct two-step code.
    expect((await call(A, "GET", "/api/command/session")).json.step).toBe("no_access");
    expect((await call(A, "POST", "/api/command/session", { code: await code() })).status).toBe(403);
    expect(count(db, "SELECT COUNT(*) c FROM command_sessions")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='command.sign_in_refused'")).toBe(1);
  });

  it("gives each platform role its own areas only", async () => {
    const may: Record<string, string[]> = {};
    for (const role of ["owner", "support", "moderator", "monitoring"]) {
      const p = await staff(role, role);
      may[role] = [];
      for (const r of platformRoutes.filter((x) => x.method === "GET")) if ((await call(p, "GET", r.path)).status === 200) may[role].push(r.key.replace("GET /api", ""));
      for (const r of platformRoutes.filter((x) => x.method !== "GET" && role !== "owner")) {
        // Moderators decide about listings and sign-ups (400: the empty decision is refused),
        // support agents work on tickets (404: this one does not exist). Nothing else.
        const expected = role === "moderator" && ["registrations.moderate", "accounts.moderate"].includes(r.rule.permission) ? 400
          : role === "support" && r.rule.permission === "tickets.manage" ? 404 : 403;
        expect((await call(p, r.method, r.path, {})).status, `${role} ${r.key}`).toBe(expected);
      }
    }
    expect(may.monitoring).toEqual(["/command/me", "/command/overview", "/command/monitoring"]);
    expect(may.moderator).toEqual(expect.arrayContaining(["/platform/tenants", "/command/listings", "/command/signups"]));
    expect(may.support).not.toContain("/command/listings");
    expect(may.support).toContain("/command/tickets");
    expect(may.support).not.toContain("/command/support-settings");
    expect(may.moderator).not.toContain("/command/tickets");
    expect(may.moderator).not.toContain("/command/staff");
    expect(may.support).not.toContain("/command/staff");
    expect(may.support).not.toContain("/command/activity");
    expect(may.owner).toEqual(expect.arrayContaining(["/command/staff", "/command/activity", "/platform/tenants"]));
  });

  it("opens no school records, not even for the owner", async () => {
    await q("INSERT INTO students (id,tenant_id,first_name,last_name) VALUES ('kid',?,'Private','Child')", A.tenantId);
    const owner = await staff("boss", "owner");
    const wrong: string[] = [];
    for (const [key, rule] of Object.entries(POLICY)) {
      if (rule.kind !== "permission" && rule.kind !== "member" && rule.kind !== "device") continue;
      const [method, path] = key.split(" ");
      const s = (await call({ ...owner, slug: "alpha" }, method, path.replace(/:[a-zA-Z]+/g, "kid"), method === "GET" ? undefined : {})).status;
      if (s !== 403 && s !== 401) wrong.push(`${key} ${s}`);
    }
    expect(wrong).toEqual([]);
    for (const r of platformRoutes.filter((x) => x.method === "GET")) expect((await call(owner, "GET", r.path)).text).not.toContain("Private");
  });
});

describe("sign-in", () => {
  it("needs a recent first step and an unused, correct code", async () => {
    await staff("sam", "support");
    const token = await signedIn("sam");
    await q("UPDATE platform_users SET mfa_last_step=NULL WHERE id='sam'");
    const good = await code();
    expect((await call({ token }, "POST", "/api/command/session", { code: good === "000000" ? "000001" : "000000" })).status).toBe(403);
    expect((await call({ token }, "POST", "/api/command/session", {})).status).toBe(403);
    expect((await call({ token }, "POST", "/api/command/session", { code: good })).status).toBe(200);
    // The same sign-in cannot open a second session, and a used code fails in a new one.
    expect((await call({ token }, "POST", "/api/command/session", { code: await code(1) })).json.code).toBe("sign_in_again");
    expect((await call({ token: await signedIn("sam") }, "POST", "/api/command/session", { code: good })).json.code).toBe("wrong_code");
    const old = await signedIn("sam");
    await q("UPDATE auth_sessions SET created_at=datetime('now','-16 minutes') WHERE user_id='sam'");
    const res = await call({ token: old }, "POST", "/api/command/session", { code: await code(1) });
    expect(res.json.code).toBe("sign_in_again");
  });

  it("limits guessing", async () => {
    await staff("sam", "support");
    const token = await signedIn("sam");
    let last = 0;
    for (let i = 0; i < 7; i++) last = (await call({ token }, "POST", "/api/command/session", { code: "abcdef" })).status;
    expect(last).toBe(429);
  });

  it("sets up two-step for new staff, and opens nothing before that", async () => {
    await staff("sam", "support");
    await q("UPDATE platform_users SET mfa_enabled=0, mfa_secret=NULL, mfa_last_step=NULL WHERE id='sam'");
    const token = await signedIn("sam");
    expect((await call({ token }, "GET", "/api/command/session")).json.step).toBe("set_up_two_step");
    const { secret } = (await call({ token }, "POST", "/api/mfa/enroll")).json;
    expect((await call({ token }, "GET", "/api/command/me")).status).toBe(403);
    const res = await call({ token }, "POST", "/api/command/session", { code: await totp(secret, Math.floor(Date.now() / 30000)) });
    expect(res.status).toBe(200);
    expect((await one("SELECT mfa_enabled FROM platform_users WHERE id='sam'")).mfa_enabled).toBe(1);
  });

  it("uses a cookie scripts cannot read, useless without its own sign-in", async () => {
    const sam = await staff("sam", "owner");
    const other = await staff("kim", "monitoring");
    const token = await signedIn("sam");
    await q("UPDATE platform_users SET mfa_last_step=NULL WHERE id='sam'");
    const set = (await call({ token }, "POST", "/api/command/session", { code: await code() })).headers.get("set-cookie")!;
    for (const flag of ["__Host-", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) expect(set).toContain(flag);
    const cookie = set.split(";")[0];
    expect((await call({ token, cookie }, "GET", "/api/command/me")).status).toBe(200);
    expect((await call({ token }, "GET", "/api/command/me")).status).toBe(403);
    expect((await call({ cookie }, "GET", "/api/command/me")).status).toBe(401);
    expect((await call({ token: other.token, cookie }, "GET", "/api/command/me")).status).toBe(403);
    // Opening a new session ended the earlier one, and only a hash is stored.
    expect((await call(sam, "GET", "/api/command/me")).status).toBe(403);
    expect(JSON.stringify(db.prepare("SELECT * FROM command_sessions").all())).not.toContain(cookie.split("=")[1]);
  });

  it("ends at once when idle, too old, closed, signed out, suspended or without two-step", async () => {
    const ends: [string, () => Promise<any>][] = [
      ["idle", () => q("UPDATE command_sessions SET last_seen_at=?", new Date(Date.now() - 31 * 60000).toISOString())],
      ["old", () => q("UPDATE command_sessions SET expires_at=?", new Date(Date.now() - 1000).toISOString())],
      ["role suspended", () => q("UPDATE platform_staff SET status='suspended'")],
      ["account suspended", () => q("UPDATE platform_users SET status='suspended' WHERE id='sam'")],
      ["two-step off", () => q("UPDATE platform_users SET mfa_enabled=0 WHERE id='sam'")],
      ["signed out", () => q("UPDATE auth_sessions SET revoked_at=datetime('now')")],
    ];
    await staff("sam", "owner");
    for (const [name, end] of ends) {
      await q("UPDATE platform_staff SET status='active'"); await q("UPDATE platform_users SET status='active', mfa_enabled=1 WHERE id='sam'"); await q("DELETE FROM auth_rate_limits");
      const p = await open("sam");
      expect((await call(p, "GET", "/api/command/me")).status, name).toBe(200);
      await end();
      expect([401, 403], name).toContain((await call(p, "GET", "/api/command/me")).status);
      expect((await call({ cookie: p.cookie }, "GET", "/command")).status, name).toBe(302);
    }
    await q("DELETE FROM auth_rate_limits");
    const p = await open("sam");
    await call(p, "DELETE", "/api/command/session");
    expect((await call(p, "GET", "/api/command/me")).status).toBe(403);
  });
});

describe("pages", () => {
  it("are checked by the server and hidden from search engines", async () => {
    const owner = await staff("boss", "owner");
    for (const path of ["/command", "/command/staff", "/command/anything"]) {
      const res = await call(null, "GET", path);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`/command/sign-in?next=${encodeURIComponent(path)}`);
      expect((await call({ token: A.token }, "GET", path)).status).toBe(302);
      expect((await call({ cookie: owner.cookie }, "GET", path)).status).toBe(200);
    }
    const page = await call(null, "GET", "/command/sign-in");
    expect(page.status).toBe(200);
    expect(page.headers.get("x-robots-tag")).toContain("noindex");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect((await call(null, "GET", "/sitemap.xml")).text).not.toContain("/command");
  });

  it("are not mentioned on any public page or in a menu", () => {
    const files = fs.readdirSync("client/src", { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("command"));
    expect(files.filter((f) => f !== "App.tsx" && fs.readFileSync(`client/src/${f}`, "utf8").includes("/command"))).toEqual([]);
    expect(fs.readFileSync("src/lib/menu.ts", "utf8")).not.toContain("/command");
    for (const f of ["wrangler.jsonc", "wrangler.staging.jsonc"]) expect(fs.readFileSync(f, "utf8")).toMatch(/"run_worker_first": \[.*"\/command", "\/command\/\*"\]/);
  });
});

describe("staff control", () => {
  const reason = "needed for the test";

  it("needs a fresh sign-in for every serious action", async () => {
    const owner = await staff("boss", "owner");
    await q("UPDATE command_sessions SET created_at=?", new Date(Date.now() - 11 * 60000).toISOString());
    expect((await call(owner, "GET", "/api/command/staff")).status).toBe(200);
    const serious = platformRoutes.filter((r) => r.method !== "GET" && !/curriculum|listings|signups|\/tickets/.test(r.key));
    expect(serious.length).toBeGreaterThan(4);
    for (const r of serious) {
      expect(r.rule.fresh, r.key).toBe(true);
      expect((await call(owner, r.method, r.path, {})).json.code, r.key).toBe("fresh_sign_in_required");
    }
  });

  it("adds staff with a clean account and records the reason", async () => {
    const owner = await staff("boss", "owner");
    // Somebody else made this account first, with their own password and phone.
    await q("UPDATE platform_users SET mfa_secret=?, mfa_enabled=1 WHERE id=?", SECRET, A.userId);
    expect((await call(owner, "POST", "/api/command/staff", { email: A.email, role: "support" })).status).toBe(400);
    expect((await call(owner, "POST", "/api/command/staff", { email: A.email, role: "god", reason })).status).toBe(400);
    expect((await call(owner, "POST", "/api/command/staff", { email: A.email.toUpperCase(), role: "support", reason })).status).toBe(201);
    expect(await one("SELECT password_hash, mfa_secret, mfa_enabled FROM platform_users WHERE id=?", A.userId)).toMatchObject({ password_hash: "!passwordless", mfa_secret: null, mfa_enabled: 0 });
    expect((await call(A, "GET", "/api/auth/me")).status).toBe(401);
    expect((await call(owner, "POST", "/api/command/staff", { email: A.email, role: "owner", reason })).status).toBe(409);
    expect((await call(owner, "POST", "/api/command/staff", { email: "brand-new@test.local", role: "moderator", reason })).status).toBe(201);
    const list = (await call(owner, "GET", "/api/command/staff")).text;
    expect(list).toContain("brand-new@test.local");
    expect(list).not.toMatch(/mfa_secret|password/);
    const log = (await call(owner, "GET", "/api/command/activity")).json.activity;
    expect(log.filter((l: any) => l.action === "command.staff_added").map((l: any) => l.details.reason)).toEqual([reason, reason]);
  });

  it("changes, suspends and removes, but never yourself or the last owner", async () => {
    const boss = await staff("boss", "owner");
    const kim = await staff("kim", "owner");
    const put = (who: Person, id: string, body: any) => call(who, "PUT", `/api/command/staff/${id}`, { reason, ...body });
    expect((await put(boss, "boss", { role: "support" })).json.code).toBe("own_access");
    expect((await put(boss, "nobody", { role: "support" })).status).toBe(404);
    // Two owners remove each other at the same moment: one of them stays.
    const both = await Promise.all([put(boss, "kim", { status: "removed" }), put(kim, "boss", { status: "removed" })]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect(count(db, "SELECT COUNT(*) c FROM platform_staff WHERE role='owner' AND status='active'")).toBe(1);
    // The rule also counts only owners whose account works.
    await q("UPDATE platform_staff SET status='active', role='owner'");
    await q("DELETE FROM auth_rate_limits");
    const boss2 = await open("boss");
    const racing = put(boss2, "kim", { role: "monitoring" });
    expect((await racing).status).toBe(200);
    expect((await call(kim, "GET", "/api/command/me")).status).toBe(403);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='command.staff_changed'")).toBe(2);
  });

  it("resets a lost phone", async () => {
    const boss = await staff("boss", "owner");
    const sam = await staff("sam", "support");
    expect((await call(boss, "POST", "/api/command/staff/sam/reset-two-step", { reason })).status).toBe(200);
    expect((await call(boss, "POST", `/api/command/staff/${A.userId}/reset-two-step`, { reason })).status).toBe(404);
    expect((await call(sam, "GET", "/api/command/me")).status).toBe(401);
    expect(await one("SELECT mfa_enabled, mfa_secret FROM platform_users WHERE id='sam'")).toMatchObject({ mfa_enabled: 0, mfa_secret: null });
  });
});

describe("first owner command", () => {
  it("works once, starts the account clean, and accepts no SQL", async () => {
    db.exec(buildSql(A.email));
    expect(await one("SELECT role, status FROM platform_staff WHERE user_id=?", A.userId)).toMatchObject({ role: "owner", status: "active" });
    expect((await one("SELECT password_hash FROM platform_users WHERE id=?", A.userId)).password_hash).toBe("!passwordless");
    expect((await call(A, "GET", "/api/auth/me")).status).toBe(401);
    db.exec(buildSql("second@test.local"));
    expect(count(db, "SELECT COUNT(*) c FROM platform_staff")).toBe(1);
    expect(count(db, "SELECT COUNT(*) c FROM platform_users WHERE email='second@test.local'")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='command.first_owner_created'")).toBe(1);
    for (const bad of ["", "x", "a'b@test.local", "a@test.local'; DROP TABLE staff;--", "a b@test.local"]) expect(() => cleanEmail(bad)).toThrow();
  });

  it("creates a new account when needed, and can recover only an owner", async () => {
    db.exec(buildSql("New.Owner@test.local"));
    const u = await one("SELECT u.id, p.role FROM platform_users u JOIN platform_staff p ON p.user_id=u.id WHERE u.email='new.owner@test.local'");
    expect(u.role).toBe("owner");
    await q("UPDATE platform_users SET mfa_secret=?, mfa_enabled=1 WHERE id IN (?,?)", SECRET, u.id, A.userId);
    db.exec(buildSql(A.email, { recover: true }));
    db.exec(buildSql("new.owner@test.local", { recover: true }));
    expect((await one("SELECT mfa_enabled FROM platform_users WHERE id=?", u.id)).mfa_enabled).toBe(0);
    expect((await one("SELECT mfa_enabled FROM platform_users WHERE id=?", A.userId)).mfa_enabled).toBe(1);
  });
});

describe("migration 0030", () => {
  it("closes the published administrator password, can be undone and applied again", async () => {
    expect((await one("SELECT password_hash FROM platform_users WHERE id='usr_superadmin'")).password_hash).toBe("!passwordless");
    const fresh = new DatabaseSync(":memory:");
    fresh.exec("CREATE TABLE d1_migrations (name TEXT)");
    const files = fs.readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
    const up = files.find((f) => f.startsWith("0030"))!;
    for (const f of files.filter((x) => x < up)) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
    const shape = () => JSON.stringify([fresh.prepare("SELECT name FROM sqlite_master ORDER BY name").all(), fresh.prepare("SELECT name FROM pragma_table_info('platform_users')").all()]);
    const before = shape();
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
    fresh.exec(fs.readFileSync("docs/command/undo/0030_command_center.undo.sql", "utf8"));
    expect(shape()).toBe(before);
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
  });
});
