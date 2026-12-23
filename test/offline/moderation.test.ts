// Staff control of accounts and schools: reasons, limits, two people, appeals, nothing deleted.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { createSession } from "../../src/lib/session";
import { totp } from "../../src/lib/totp";
import { POLICY } from "../../src/lib/access-policy";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
let env: any, db: any, A: any, B: any, teacher: any, notices: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();

async function call(who: any, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": "10.0.0.1" };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  if (who?.deviceId) headers["X-Device-Id"] = who.deviceId;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* a file */ }
  return { status: res.status, json, text };
}
async function staff(id: string, role: string) {
  await q("INSERT INTO platform_users (id,email,password_hash,full_name,mfa_secret,mfa_enabled) VALUES (?,?,'!passwordless',?,?,1)", id, `${id}@test.local`, `Agent ${id}`, SECRET);
  await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,?,'test','2026-01-01')", id, role);
  const { token } = await createSession(env, { id, email: `${id}@test.local`, fullName: id, isPlatformAdmin: false }, { mfa: "totp" });
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  const res = await workerFetch(env, "http://localhost/api/command/session", { method: "POST", headers, body: JSON.stringify({ code: await totp(SECRET, Math.floor(Date.now() / 30000)) }) });
  expect(res.status).toBe(200);
  return { userId: id, token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const why = "Repeated false entries";
const user = (by: any, id: string, action: string, reason = why) => call(by, "POST", `/command/users/${id}/actions`, { action, reason });
const school = (by: any, id: string, action: string, reason = why) => call(by, "POST", `/command/schools/${id}/actions`, { action, reason });
const keyOf = (n = notices.at(-1)) => n.path.split("#")[1];
const appeal = (key: string, message = "I did not do this, please look again") => call(null, "POST", "/public/appeals", { key, message });
const signIn = async (p: any) => ({ ...p, token: (await createSession(env, { id: p.userId, email: p.email, fullName: "x", isPlatformAdmin: false }, { mfa: "totp" })).token });

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; notices = [];
  env.NOTIFICATIONS = { send: async (m: any) => { notices.push(m); } };
  A = { ...(await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" })), slug: "alpha" };
  B = { ...(await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" })), slug: "beta" };
  teacher = { ...(await addTeacher(env, A, "teacher@test.local", "teacher")), email: "teacher@test.local", slug: "alpha" };
});

describe("looking up", () => {
  it("shows only status, memberships, dates and past actions", async () => {
    await q("INSERT INTO students (id,tenant_id,first_name,last_name) VALUES ('kid',?,'Private','Child')", A.tenantId);
    const agent = await staff("ann", "support");
    expect((await call(agent, "GET", "/command/users?q=te")).json.users).toEqual([]);
    expect((await call(agent, "GET", "/command/users?q=%25%25%25")).json.users).toEqual([]);
    const found = (await call(agent, "GET", "/command/users?q=teacher@")).json.users;
    expect(found).toHaveLength(1);
    expect(Object.keys(found[0]).sort()).toEqual(["email", "id", "lastSignIn", "limited", "name", "registeredAt", "status"]);
    const u = await call(agent, "GET", `/command/users/${teacher.userId}`);
    expect(u.json.memberships).toEqual([{ schoolId: A.tenantId, school: "Alpha", role: "teacher", status: "active" }]);
    const s = await call(agent, "GET", `/command/schools/${A.tenantId}`);
    expect(s.json.counts).toEqual(expect.arrayContaining([{ role: "teacher", n: 1 }]));
    for (const r of [u, s]) expect(r.text).not.toMatch(/Private|password|mfa_|token/i);
    expect((await call(agent, "GET", "/command/schools?q=alph")).json.schools.map((x: any) => x.slug)).toEqual(["alpha"]);
    expect((await user(agent, teacher.userId, "warn")).status).toBe(403);
    expect((await call(agent, "GET", "/command/appeals")).status).toBe(403);
  });

  it("has no way to delete anybody or to sign in as somebody", () => {
    const routes = Object.keys(POLICY).filter((k) => k.includes("/api/command/") || k.includes("/api/platform/"));
    expect(routes.filter((k) => k.startsWith("DELETE"))).toEqual(["DELETE /api/command/session"]);
    expect(routes.filter((k) => /impersonat|login-as|sign-in-as/i.test(k))).toEqual([]);
  });
});

describe("accounts", () => {
  it("need a reason, and staff or unknown people are left alone", async () => {
    const mod = await staff("mod", "moderator");
    await staff("boss", "owner");
    expect((await user(mod, teacher.userId, "suspend", "no")).status).toBe(400);
    expect((await user(mod, teacher.userId, "listing_hidden")).status).toBe(400);
    expect((await user(mod, "nobody", "warn")).status).toBe(404);
    for (const id of ["boss", "mod"]) expect((await user(mod, id, "suspend")).json.code).toBe("platform_staff");
    expect(count(db, "SELECT COUNT(*) c FROM moderation_actions")).toBe(0);
    await q("UPDATE command_sessions SET created_at=?", new Date(Date.now() - 11 * 60000).toISOString());
    expect((await user(mod, teacher.userId, "warn")).json.code).toBe("fresh_sign_in_required");
  });

  it("stop working at the next request when suspended, and work again after", async () => {
    const mod = await staff("mod", "moderator");
    expect((await call(teacher, "GET", "/students")).status).toBe(200);
    expect((await user(mod, teacher.userId, "suspend")).status).toBe(200);
    expect((await call(teacher, "GET", "/students")).status).toBe(401);
    // Not even a new session helps.
    expect((await call(await signIn(teacher), "GET", "/students")).status).toBe(401);
    expect((await user(mod, teacher.userId, "suspend")).status).toBe(409);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ to: "teacher@test.local", kind: "suspend", about: "user" });
    expect(JSON.stringify(notices)).not.toContain(why);
    expect((await user(mod, teacher.userId, "reinstate")).status).toBe(200);
    expect((await call(teacher, "GET", "/students")).status).toBe(401);
    expect((await call(await signIn(teacher), "GET", "/students")).status).toBe(200);
    expect(count(db, "SELECT COUNT(*) c FROM moderation_actions WHERE kind='suspend' AND lifted_at IS NULL")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action IN ('command.user_suspend','command.user_reinstate') AND actor_user_id='mod'")).toBe(2);
  });

  it("read only while limited, but can ask for help and appeal", async () => {
    const mod = await staff("mod", "moderator");
    const student = { firstName: "New", lastName: "Child" };
    expect((await user(mod, A.userId, "limit")).status).toBe(200);
    expect((await call(A, "GET", "/students")).status).toBe(200);
    const wrong: string[] = [];
    for (const [key, rule] of Object.entries(POLICY)) {
      const [method, path] = key.split(" ");
      if (method === "GET" || !["session", "member", "permission"].includes(rule.kind) || /^\/api\/(support|account|mfa|legal\/accept|command\/session)(\/|$)/.test(path)) continue;
      const r = await call(A, method, path.slice(4).replace(/:[a-zA-Z]+/g, "nobody"), {});
      if (r.status !== 403) wrong.push(`${key} ${r.status}`);
    }
    expect(wrong).toEqual([]);
    expect((await call(A, "POST", "/students", student)).json.code).toBe("account_limited");
    expect((await call(A, "POST", "/support/tickets", { subject: "Help me", category: "account", message: "Why is this" })).status).toBe(201);
    expect((await call(A, "GET", "/account/notices")).json.notices).toMatchObject([{ kind: "limit", about: "user" }]);
    await user(mod, A.userId, "reinstate");
    expect((await call(A, "POST", "/students", student)).status).toBe(201);
    expect((await call(A, "GET", "/account/notices")).json.notices).toEqual([]);
  });

  it("are signed out everywhere without losing access", async () => {
    const mod = await staff("mod", "moderator");
    const device = (await call(A, "POST", "/sync/devices", { deviceKey: "device-key-0001", name: "PC", platform: "linux", appVersion: "1" })).json;
    const asDevice = { token: device.deviceToken, deviceId: device.deviceId };
    expect((await call(asDevice, "GET", "/sync/changes?since=0")).status).toBe(200);
    await user(mod, A.userId, "sign_out");
    expect((await call(asDevice, "GET", "/sync/changes?since=0")).status).toBe(401);
    expect((await call(A, "GET", "/students")).status).toBe(401);
    expect((await call(await signIn(A), "GET", "/students")).status).toBe(200);
  });

  it("see a warning until they close it", async () => {
    const mod = await staff("mod", "moderator");
    await user(mod, teacher.userId, "warn");
    const [n] = (await call(teacher, "GET", "/account/notices")).json.notices;
    expect((await call(B, "GET", "/account/notices")).json.notices).toEqual([]);
    await call(B, "POST", `/account/notices/${n.id}/seen`);
    expect((await call(teacher, "GET", "/account/notices")).json.notices).toHaveLength(1);
    await call(teacher, "POST", `/account/notices/${n.id}/seen`);
    expect((await call(teacher, "GET", "/account/notices")).json.notices).toEqual([]);
  });
});

describe("schools", () => {
  const publish = () => q("UPDATE tenants SET is_public_listing=1, public_page_status='published', listing_review='approved', admissions_open=1, status='trial'");

  it("are suspended only by two people, and lose no data", async () => {
    await publish();
    await q("INSERT INTO applicants (id,tenant_id,first_name,last_name,status) VALUES ('app1',?,'A','B','offered')", A.tenantId);
    const [mod, boss, second] = [await staff("mod", "moderator"), await staff("boss", "owner"), await staff("second", "owner")];
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t: any) => t.name).filter((n: string) => !/audit|moderation|session|rate|sqlite|fts/.test(n));
    const sizes = () => tables.map((t: string) => `${t} ${count(db, `SELECT COUNT(*) c FROM "${t}"`)}`);
    const before = sizes();
    expect((await school(boss, A.tenantId, "suspend")).json).toMatchObject({ waiting: true });
    expect((await call(A, "GET", "/students")).status).toBe(200);
    expect(notices).toEqual([]);
    expect((await school(second, A.tenantId, "suspend")).status).toBe(409);
    const { requests } = (await call(boss, "GET", "/command/appeals")).json;
    expect(requests).toMatchObject([{ target: "Alpha", mine: true, canConfirm: false }]);
    const decide = (by: any, body: any) => call(by, "POST", `/command/requests/${requests[0].id}`, body);
    expect((await decide(boss, { decision: "confirm" })).json.code).toBe("second_person");
    expect((await decide(mod, { decision: "confirm" })).json.code).toBe("owner_only");
    expect((await decide(second, { decision: "confirm" })).status).toBe(200);
    expect((await call(A, "GET", "/students")).json.code).toBe("school_unavailable");
    expect((await call(B, "GET", "/students")).status).toBe(200);
    expect(sizes()).toEqual(before);
    // Nothing of it is public, and no application goes on.
    expect((await call(null, "GET", "/public/schools/alpha")).status).toBe(404);
    expect((await call(null, "GET", "/public/schools")).json.schools.map((s: any) => s.slug)).toEqual(["beta"]);
    expect((await call(null, "PUT", "/public/admissions/app1/accept-offer", {})).status).toBe(403);
    expect((await call(null, "POST", "/public/admissions", { firstName: "X", lastName: "Y", schoolSlug: "alpha" })).status).toBe(404);
    // The administrators still learn why.
    expect((await call(A, "GET", "/account/notices")).json.notices).toMatchObject([{ kind: "suspend", about: "school", schoolName: "Alpha" }]);
    expect((await school(mod, A.tenantId, "reinstate")).json.code).toBe("owner_only");
    expect((await school(boss, A.tenantId, "reinstate")).status).toBe(200);
    expect((await one("SELECT status s FROM tenants WHERE slug='alpha'")).s).toBe("trial");
    expect((await call(A, "GET", "/students")).status).toBe(200);
  });

  it("can be suspended by the only owner with a full reason; requests can be refused and end", async () => {
    const [mod, boss] = [await staff("mod", "moderator"), await staff("boss", "owner")];
    expect((await school(boss, A.tenantId, "suspend", "Too short")).json.code).toBe("longer_reason");
    expect((await school(mod, A.tenantId, "suspend")).json.waiting).toBe(true);
    let [r] = (await call(boss, "GET", "/command/appeals")).json.requests;
    expect((await call(boss, "POST", `/command/requests/${r.id}`, { decision: "refuse", reason: "Not proven" })).status).toBe(200);
    expect((await call(boss, "POST", `/command/requests/${r.id}`, { decision: "confirm" })).status).toBe(404);
    await school(mod, A.tenantId, "suspend");
    [r] = (await call(boss, "GET", "/command/appeals")).json.requests;
    await q("UPDATE moderation_actions SET created_at=? WHERE id=?", new Date(Date.now() - 8 * 86400_000).toISOString(), r.id);
    expect((await call(boss, "POST", `/command/requests/${r.id}`, { decision: "confirm" })).status).toBe(404);
    expect((await one("SELECT status s FROM tenants WHERE slug='alpha'")).s).not.toBe("suspended");
    expect((await school(boss, A.tenantId, "suspend", "This school invented all of its students.")).json).toEqual({ ok: true });
    expect((await one("SELECT status s FROM tenants WHERE slug='alpha'")).s).toBe("suspended");
    // The old way for one person is closed.
    expect((await call(boss, "POST", `/platform/tenants/${B.tenantId}/status`, { status: "suspended", reason: why })).status).toBe(400);
    expect((await call(boss, "POST", `/platform/tenants/${A.tenantId}/status`, { status: "active", reason: why })).status).toBe(404);
  });

  it("are read only while limited, also from offline devices", async () => {
    await publish();
    const mod = await staff("mod", "moderator");
    const device = (await call(A, "POST", "/sync/devices", { deviceKey: "device-key-0001", name: "PC", platform: "linux", appVersion: "1" })).json;
    await school(mod, A.tenantId, "limit");
    expect((await call(A, "GET", "/students")).status).toBe(200);
    expect((await call(A, "POST", "/students", { firstName: "N", lastName: "C" })).json.code).toBe("school_limited");
    expect((await call({ token: device.deviceToken, deviceId: device.deviceId }, "POST", "/sync/push", { events: [] })).status).toBe(403);
    expect((await call(null, "POST", "/public/admissions", { firstName: "X", lastName: "Y", schoolSlug: "alpha" })).status).toBe(403);
    expect((await call(B, "POST", "/students", { firstName: "N", lastName: "C" })).status).toBe(201);
  });

  it("are not handled by somebody who belongs to them", async () => {
    const boss = await staff("boss", "owner");
    await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('own',?,'boss','staff','active')", A.tenantId);
    for (const action of ["warn", "limit", "suspend", "reinstate"]) expect((await school(boss, A.tenantId, action)).json.code).toBe("own_school");
  });
});

describe("appeals", () => {
  it("are reviewed by somebody else, who can end the suspension", async () => {
    const [mod, boss] = [await staff("mod", "moderator"), await staff("boss", "owner")];
    await user(mod, teacher.userId, "limit");
    await user(mod, teacher.userId, "suspend");
    const key = keyOf();
    const opened = (await call(null, "POST", "/public/appeals/open", { key })).json;
    expect(opened).toMatchObject({ kind: "suspend", reason: why, canAppeal: true });
    expect(JSON.stringify(opened)).not.toMatch(/Agent|mod@/);
    for (const bad of [key.slice(0, -1) + (key.endsWith("0") ? "1" : "0"), key.split(".")[0], ""]) expect((await appeal(bad)).status).toBe(404);
    expect((await appeal(key)).status).toBe(201);
    expect((await appeal(key)).status).toBe(409);
    const id = key.split(".")[0];
    const decide = (by: any, decision = "accept") => call(by, "POST", `/command/appeals/${id}`, { decision, answer: "You were right" });
    expect((await call(mod, "GET", "/command/appeals")).json.appeals).toMatchObject([{ canDecide: false }]);
    expect((await decide(mod)).json.code).toBe("involved");
    expect((await decide(boss)).status).toBe(200);
    expect((await decide(boss, "refuse")).status).toBe(409);
    // The suspension ends; the separate limit stays.
    expect(await one("SELECT status, limited_at IS NOT NULL AS l FROM platform_users WHERE id=?", teacher.userId)).toEqual({ status: "active", l: 1 });
    expect(notices.at(-1)).toMatchObject({ kind: "appeal_accepted", to: "teacher@test.local" });
    expect((await call(null, "POST", "/public/appeals/open", { key })).json).toMatchObject({ ended: true, appeal: { status: "accepted", answer: "You were right" } });
  });

  it("of an old action do not lift a newer one", async () => {
    const [mod, boss] = [await staff("mod", "moderator"), await staff("boss", "owner")];
    await user(mod, teacher.userId, "suspend");
    const old = keyOf();
    await appeal(old);
    await user(mod, teacher.userId, "reinstate");
    await user(mod, teacher.userId, "suspend");
    expect((await call(boss, "POST", `/command/appeals/${old.split(".")[0]}`, { decision: "accept", answer: "Agreed, sorry" })).status).toBe(200);
    expect((await one("SELECT status s FROM platform_users WHERE id=?", teacher.userId)).s).toBe("suspended");
  });

  it("of a two-person suspension need a third person, and a hidden page is checked again", async () => {
    const [mod, boss, second] = [await staff("mod", "moderator"), await staff("boss", "owner"), await staff("second", "owner")];
    await school(boss, A.tenantId, "suspend");
    const [r] = (await call(second, "GET", "/command/appeals")).json.requests;
    await call(second, "POST", `/command/requests/${r.id}`, { decision: "confirm" });
    await appeal(keyOf());
    const decide = (by: any, id: string) => call(by, "POST", `/command/appeals/${id}`, { decision: "accept", answer: "You were right" });
    for (const p of [boss, second]) expect((await decide(p, r.id)).json.code).toBe("involved");
    expect((await decide(mod, r.id)).status).toBe(200);
    expect((await call(A, "GET", "/students")).status).toBe(200);

    await q("UPDATE tenants SET is_public_listing=1, public_page_status='published', listing_review='approved' WHERE slug='alpha'");
    await school(mod, A.tenantId, "listing_hidden");
    expect((await call(null, "GET", "/public/schools/alpha")).status).toBe(404);
    const key = keyOf();
    await appeal(key);
    expect((await decide(boss, key.split(".")[0])).status).toBe(200);
    expect(await one("SELECT listing_review r, is_public_listing p FROM tenants WHERE slug='alpha'")).toEqual({ r: "pending", p: 0 });
  });

  it("emails hold a link and no reason", async () => {
    const mod = await staff("mod", "moderator");
    await user(mod, teacher.userId, "suspend");
    const mails: any[] = [];
    env.EMAIL.send = async (m: any) => { mails.push(m); return { messageId: "m" }; };
    const { default: worker } = await import("../../src/index");
    await worker.queue({ messages: [{ body: notices[0], ack: () => {}, retry: () => { throw new Error("retry"); } }] } as any, env);
    expect(JSON.stringify(mails)).toContain("/appeal#mod_");
    expect(JSON.stringify(mails)).toMatch(/appeal/);
    expect(JSON.stringify(mails)).not.toContain(why);
  });
});

it("migration 0033 can be undone and applied again", () => {
  const fresh = new DatabaseSync(":memory:");
  fresh.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)");
  for (const f of fs.readdirSync("migrations").filter((x) => x.endsWith(".sql") && x < "0033").sort()) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
  const shape = () => JSON.stringify([fresh.prepare("SELECT type,name FROM sqlite_master ORDER BY type,name").all(), ...["tenants", "platform_users"].map((t) => fresh.prepare(`SELECT name,type,dflt_value FROM pragma_table_info('${t}')`).all())]);
  const before = shape();
  const up = fs.readFileSync("migrations/0033_moderation.sql", "utf8");
  fresh.exec(up);
  const after = shape();
  expect(after).not.toBe(before);
  fresh.exec(fs.readFileSync("docs/command/undo/0033_moderation.undo.sql", "utf8"));
  expect(shape()).toBe(before);
  fresh.exec(up);
  expect(shape()).toBe(after);
});
