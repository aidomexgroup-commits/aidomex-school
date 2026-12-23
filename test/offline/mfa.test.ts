// Two-step sign-in: nothing opens before the second step, nobody is locked out.
import { beforeEach, describe, expect, it } from "vitest";
import { createSession } from "../../src/lib/session";
import { totp } from "../../src/lib/totp";
import { addTeacher, count, createTestEnv, deviceHeaders, giveTwoStep, provisionSchool, registerDevice, TEST_SECRET, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any, mails: any[], sent: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();
const code = (secret = TEST_SECRET, offset = 0) => totp(secret, Math.floor(Date.now() / 30000) + offset);
const why = "saw the identity card at the office";

async function call(token: string | null, method: string, path: string, body?: any, headers: any = {}, slug = "alpha") {
  const res = await workerFetch(env, `http://localhost/api${path}`, {
    method, headers: { "Content-Type": "application/json", "cf-connecting-ip": "10.2.0.1", "X-Tenant-Slug": slug, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}
const password = (p: any, slug?: string) => call(null, "POST", "/auth/login", { email: p.email, password: p.password || "Staff12345!", tenantSlug: slug });
const second = (challenge: string, given: any) => call(null, "POST", "/auth/mfa/verify", { challenge, ...given });
/** Lets the same code be used again, as if half a minute had passed. */
const later = (userId: string) => q("UPDATE platform_users SET mfa_last_step=NULL WHERE id=?", userId);
const sessions = () => count(db, "SELECT COUNT(*) AS c FROM auth_sessions");
const event = (name: string) => count(db, "SELECT COUNT(*) AS c FROM auth_events WHERE event=?", [name]);

/** Somebody without two-step, signed in with the first step only. */
async function plain(email: string, role: string, grace = false) {
  const p = await addTeacher(env, A, email, role);
  await q("UPDATE platform_users SET mfa_secret=NULL, mfa_enabled=0 WHERE id=?", p.userId);
  if (grace) await q("INSERT INTO mfa_grace (user_id) VALUES (?)", p.userId);
  return { ...p, token: (await createSession(env, { id: p.userId, email: p.email, fullName: "x", isPlatformAdmin: false }, { tenantSlug: "alpha" })).token };
}
async function setUp(token: string) {
  const { secret } = (await call(token, "POST", "/mfa/enroll")).json;
  const done = await call(token, "POST", "/mfa/verify", { code: await code(secret) });
  expect(done.status, done.text).toBe(200);
  return { secret, codes: done.json.recoveryCodes as string[] };
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; mails = []; sent = [];
  env.EMAIL.send = async (m: any) => { mails.push(m.text); return { messageId: `m${mails.length}` }; };
  env.NOTIFICATIONS = { send: async (m: any) => { sent.push(m); } };
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
});

describe("the second step", () => {
  it("comes before any session, after a password and after an email code", async () => {
    await call(null, "POST", "/auth/otp/request", { email: A.email });
    const mailCode = mails.at(-1).match(/\b\d{6}\b/)[0];
    for (const first of [() => password(A, "alpha"), () => call(null, "POST", "/auth/otp/verify", { email: A.email, code: mailCode, tenantSlug: "alpha" })]) {
      const before = sessions();
      const res = await first();
      expect(res.status, res.text).toBe(200);
      expect(Object.keys(res.json).sort()).toEqual(["challenge", "expiresInSeconds", "mfaRequired"]);
      expect(sessions()).toBe(before);
      expect((await call(res.json.challenge, "GET", "/auth/me")).json.user ?? null).toBeNull();
      expect((await call(res.json.challenge, "GET", "/students")).status).toBe(401);
      await later(A.userId);
      const done = await second(res.json.challenge, { code: await code() });
      expect(done.json, done.text).toMatchObject({ tenantSlug: "alpha", membership: { role: "owner" }, user: { email: A.email } });
      expect((await call(done.json.token, "GET", "/students")).status).toBe(200);
    }
    expect(event("mfa_verified")).toBe(2);
  });

  it("uses each challenge and each code once", async () => {
    const [x, y, z] = [(await password(A)).json.challenge, (await password(A)).json.challenge, (await password(A)).json.challenge];
    expect((await second(x, { code: await code() })).status).toBe(200);
    expect((await second(y, { code: await code() })).json.code).toBe("wrong_code"); // the same code again
    await later(A.userId);
    expect((await second(x, { code: await code() })).json.code).toBe("sign_in_again"); // the same challenge again
    await q("UPDATE mfa_challenges SET expires_at='2020-01-01' WHERE consumed_at IS NULL");
    expect((await second(z, { code: await code() })).json.code).toBe("sign_in_again");
    expect((await second("made-up-challenge-made-up", { code: await code() })).json.code).toBe("sign_in_again");
    // Two at once: one signs in.
    const c = (await password(A)).json.challenge;
    const both = await Promise.all([second(c, { code: await code() }), second(c, { code: await code(TEST_SECRET, 1) })]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it("stops guessing, for one challenge and for the person", async () => {
    const c = (await password(A)).json.challenge;
    const answers = [];
    for (let i = 0; i < 6; i++) answers.push((await second(c, { code: "000000" })).json.code);
    expect(answers).toEqual([...Array(5).fill("wrong_code"), "sign_in_again"]);
    await later(A.userId);
    expect((await second(c, { code: await code() })).status).toBe(401); // the right code is too late now
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await second((await password(A)).json.challenge, { code: "000000" })).status;
    expect(last).toBe(429);
    expect(event("mfa_failed")).toBe(10); expect(event("mfa_rate_limited")).toBe(1);
  });

  it("is not replaced by a password reset, and an open sign-in ends with it", async () => {
    const old = (await password(A)).json.challenge;
    await call(null, "POST", "/auth/forgot-password", { email: A.email });
    const token = mails.at(-1).match(/token=([\w-]+)/)[1];
    expect((await call(null, "POST", "/auth/reset-password", { token, password: "Changed12345!" })).status).toBe(200);
    expect((await second(old, { code: await code() })).json.code).toBe("sign_in_again");
    expect((await password({ ...A, password: "Changed12345!" })).json).toMatchObject({ mfaRequired: true });
  });

  it("is needed by every session, also one made some other way", async () => {
    const { token } = await createSession(env, { id: A.userId, email: A.email, fullName: "x", isPlatformAdmin: false }, { tenantSlug: "alpha" });
    for (const path of ["/students", "/access/menu", "/mfa/status", "/command/session"]) expect((await call(token, "GET", path)).status, path).toBe(401);
    // A browser session from before two-step was turned on is worth nothing either.
    const p = await plain("teach@test.local", "teacher");
    const other = (await createSession(env, { id: p.userId, email: p.email, fullName: "x", isPlatformAdmin: false }, { tenantSlug: "alpha" })).token;
    await setUp(p.token);
    expect((await call(p.token, "GET", "/access/schools")).status).toBe(200);
    expect((await call(other, "GET", "/access/schools")).status).toBe(401);
  });

  it("does not trouble people without it", async () => {
    const p = await addTeacher(env, A, "pat@test.local", "parent");
    expect((await password(p, "alpha")).json).toMatchObject({ tenantSlug: "alpha", token: expect.any(String) });
  });
});

describe("recovery codes", () => {
  it("are shown once, kept only as hashes, and each works once", async () => {
    const p = await plain("bur@test.local", "bursar");
    const { codes } = await setUp(p.token);
    expect(codes).toHaveLength(10); expect(new Set(codes).size).toBe(10);
    const dump = JSON.stringify([db.prepare("SELECT * FROM mfa_recovery_codes").all(), db.prepare("SELECT * FROM audit_logs").all(), db.prepare("SELECT * FROM auth_events").all(), sent]);
    for (const c of codes) for (const form of [c, c.replace("-", "")]) expect(dump).not.toContain(form);
    const c1 = (await password(p)).json.challenge;
    expect((await second(c1, { recoveryCode: codes[0].toLowerCase().replace("-", " ") })).status).toBe(200);
    expect((await second((await password(p)).json.challenge, { recoveryCode: codes[0] })).json.code).toBe("wrong_code");
    expect((await call(p.token, "GET", "/mfa/status")).json).toMatchObject({ enabled: true, required: true, recoveryCodesLeft: 9 });
    expect(sent.map((m) => m.kind)).toEqual(["two_step_on", "recovery_code_used"]);
    // Those of one person are nothing for another.
    expect((await second((await password(A)).json.challenge, { recoveryCode: codes[1] })).status).toBe(401);
  });

  it("can be replaced with a code, which ends the old ones", async () => {
    const p = await plain("bur@test.local", "bursar");
    const { secret, codes } = await setUp(p.token);
    expect((await call(p.token, "POST", "/mfa/recovery-codes", { code: "000000" })).status).toBe(401);
    await later(p.userId);
    const fresh = (await call(p.token, "POST", "/mfa/recovery-codes", { code: await code(secret) })).json.recoveryCodes;
    expect(fresh).toHaveLength(10);
    expect((await second((await password(p)).json.challenge, { recoveryCode: codes[2] })).status).toBe(401);
    expect((await second((await password(p)).json.challenge, { recoveryCode: fresh[2] })).status).toBe(200);
  });

  it("never open the command center", async () => {
    await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,'owner','test','2026-01-01')", A.userId);
    await call(A.token, "POST", "/mfa/recovery-codes", { code: await code() }).then(async (r) => {
      const withRecovery = await second((await password(A)).json.challenge, { recoveryCode: r.json.recoveryCodes[0], command: true });
      expect(withRecovery.status).toBe(200); expect(withRecovery.headers.get("set-cookie")).toBeNull();
    });
    await later(A.userId);
    const withApp = await second((await password(A)).json.challenge, { code: await code(), command: true });
    expect(withApp.headers.get("set-cookie")).toContain("__Host-bs_command=");
    // Asking for it does nothing for somebody who is not platform staff.
    expect((await second((await password(B)).json.challenge, { code: await code(), command: true })).headers.get("set-cookie")).toBeNull();
  });
});

describe("setting it up", () => {
  it("changes nothing until the first code is right", async () => {
    const p = await plain("bur@test.local", "bursar");
    const { secret, otpauth } = (await call(p.token, "POST", "/mfa/enroll")).json;
    expect(otpauth).toContain(secret);
    expect((await call(p.token, "POST", "/mfa/verify", { code: "000000" })).status).toBe(400);
    expect((await password(p)).json.token).toBeTruthy(); // not locked out by an unfinished setup
    expect(await one("SELECT mfa_enabled, mfa_secret FROM platform_users WHERE id=?", p.userId)).toEqual({ mfa_enabled: 0, mfa_secret: null });
  });

  it("is required at once for new owners, administrators and finance staff, and only for them", async () => {
    for (const [role, needed] of [["owner", true], ["admin", true], ["bursar", true], ["teacher", false], ["staff", false], ["parent", false]] as const) {
      const p = await plain(`${role}@roles.test`, role);
      const res = await call(p.token, "GET", "/comm/announcements");
      expect(res.json.code === "two_step_setup_required", `${role} ${res.text.slice(0, 80)}`).toBe(needed);
      expect((await call(p.token, "GET", "/access/menu")).json.reason ?? null).toBe(needed ? "two_step_required" : null);
      expect((await call(p.token, "GET", "/mfa/status")).json).toMatchObject({ enabled: false, required: needed });
      if (!needed) continue;
      expect((await call(p.token, "POST", "/sync/devices", { deviceKey: `key-${role}-0001`, name: "PC", platform: "linux" })).status).toBe(403);
      await setUp(p.token);
      expect((await call(p.token, "GET", "/comm/announcements")).status).toBe(200); // the same browser goes on
    }
  });

  it("follows a job role too", async () => {
    const p = await plain("acc@test.local", "staff");
    await q("INSERT INTO staff (id,tenant_id,full_name,user_id) VALUES ('st1',?,'Acc',?)", A.tenantId, p.userId);
    await q("INSERT INTO staff_role_assignments (id,tenant_id,staff_id,role_code) VALUES ('ra1',?,'st1','accountant')", A.tenantId);
    expect((await call(p.token, "GET", "/comm/announcements")).json.code).toBe("two_step_setup_required");
  });

  it("gives people who already worked here two weeks from their first visit", async () => {
    const p = await plain("bur@test.local", "bursar", true);
    const menu = (await call(p.token, "GET", "/access/menu")).json;
    expect(menu.role).toBe("bursar");
    const days = (Date.parse(menu.twoStepBy) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(13.9); expect(days).toBeLessThan(14.1);
    expect((await call(p.token, "GET", "/fees/invoices")).status).toBe(200);
    await q("UPDATE mfa_grace SET ends_at='2020-01-01T00:00:00.000Z'");
    expect((await call(p.token, "GET", "/fees/invoices")).json.code).toBe("two_step_setup_required");
    // Setting it up, help and signing out stay open.
    for (const path of ["/mfa/status", "/support/tickets", "/access/schools"]) expect((await call(p.token, "GET", path)).status, path).toBe(200);
    await setUp(p.token);
    expect((await call(p.token, "GET", "/fees/invoices")).status).toBe(200);
  });

  it("cannot be turned off or changed without a code, and not turned off by people who need it", async () => {
    expect((await call(A.token, "POST", "/mfa/enroll")).status).toBe(409);
    expect((await call(A.token, "POST", "/mfa/enroll", { code: "000000" })).status).toBe(401);
    expect((await call(A.token, "POST", "/mfa/disable", { code: await code() })).json.code).toBe("two_step_required");
    const t = await addTeacher(env, A, "teach@test.local");
    expect((await call(t.token, "POST", "/mfa/disable", { code: "000000" })).status).toBe(401);
    expect((await call(t.token, "POST", "/mfa/disable", { code: await code() })).status).toBe(200);
    expect((await password(t)).json.token).toBeTruthy();
  });

  it("moves to a new phone, and the old one stops working", async () => {
    const { secret } = (await call(A.token, "POST", "/mfa/enroll", { code: await code() })).json;
    await later(A.userId);
    expect((await second((await password(A)).json.challenge, { code: await code() })).status).toBe(200); // still the old one
    expect((await call(A.token, "POST", "/mfa/verify", { code: await code(secret) })).status).toBe(200);
    await later(A.userId);
    expect((await second((await password(A)).json.challenge, { code: await code() })).status).toBe(401);
    expect((await second((await password(A)).json.challenge, { code: await code(secret) })).status).toBe(200);
    expect(count(db, "SELECT COUNT(*) AS c FROM audit_logs WHERE action='mfa.replaced'")).toBe(1);
  });
});

describe("a lost phone", () => {
  it("is reset by an administrator of the school, with a reason, and never for oneself", async () => {
    const p = await addTeacher(env, A, "bur@test.local", "bursar");
    const reset = (who: any, id: string, slug = "alpha", reason: any = why) => call(who.token, "POST", `/people/members/${id}/reset-two-step`, { reason }, {}, slug);
    expect((await reset(A, p.userId, "alpha", "")).status).toBe(400);
    expect((await reset(A, A.userId)).json.code).toBe("own_access");
    expect((await reset(p, A.userId)).status).toBe(403);
    expect((await reset(B, p.userId, "beta")).status).toBe(404);
    const teacher = await addTeacher(env, A, "teach@test.local");
    expect((await reset(teacher, p.userId)).status).toBe(403);
    expect((await reset(A, p.userId)).status).toBe(200);
    expect((await reset(A, p.userId)).status).toBe(409);
    expect((await call(p.token, "GET", "/access/schools")).status).toBe(401); // signed out everywhere
    const again = await password(p, "alpha");
    expect(again.json.token).toBeTruthy();
    expect((await call(again.json.token, "GET", "/fees/invoices")).json.code).toBe("two_step_setup_required");
    expect(await one("SELECT actor_user_id AS by, tenant_id AS t, metadata_json AS m FROM audit_logs WHERE action='mfa.reset_by_school'")).toEqual({ by: A.userId, t: A.tenantId, m: JSON.stringify({ reason: why }) });
    expect(sent.at(-1)).toEqual({ type: "security_notice", to: p.email, kind: "two_step_reset" });
  });

  it("of somebody with another school or platform rights is not for the school to reset", async () => {
    const p = await addTeacher(env, A, "two@test.local", "teacher");
    await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('m2',?,?,'owner','active')", B.tenantId, p.userId);
    expect((await call(A.token, "POST", `/people/members/${p.userId}/reset-two-step`, { reason: why })).json.code).toBe("used_elsewhere");
  });
});

it("a desktop device from before two-step must be connected again", async () => {
  const p = await plain("bur@test.local", "bursar", true);
  const device = await registerDevice(env, { ...p, slug: "alpha", password: "Staff12345!" }, "device-key-0001");
  const use = async (d: any) => (await workerFetch(env, "http://localhost/api/sync/entitlements", { headers: deviceHeaders(d) })).status;
  expect(await use(device)).toBe(200);
  await setUp(p.token);
  expect(await use(device)).toBe(401);
  const again = await registerDevice(env, { ...p, slug: "alpha", password: "Staff12345!" }, "device-key-0001");
  expect(await use(again)).toBe(200);
});

it("the migration gives time only to people who already work in a school", async () => {
  await q("DELETE FROM mfa_grace");
  await addTeacher(env, A, "pat@test.local", "parent"); await giveTwoStep(env, B.userId);
  const sql = (await import("node:fs")).readFileSync("migrations/0035_two_step.sql", "utf8");
  db.exec(sql.slice(sql.indexOf("INSERT OR IGNORE INTO mfa_grace")));
  expect(db.prepare("SELECT user_id FROM mfa_grace ORDER BY 1").all().map((r: any) => r.user_id)).toEqual([A.userId, B.userId].sort());
});
