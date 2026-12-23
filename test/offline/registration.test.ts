// Registration opens at once; public pages wait for a moderator; replies reveal no accounts.
import fs from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../../src/lib/session";
import { similarSchools } from "../../src/lib/registration";
import { hashToken } from "../../src/lib/workforce";
import { totp } from "../../src/lib/totp";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const docs = (...ids: string[]) => ({ accepted: true, documents: ids.map((id) => ({ id, version: "1.0" })) });
const USER = docs("terms", "privacy");
const SCHOOL = docs("terms", "privacy", "service_agreement", "dpa");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
let env: any, db: any, A: any, mails: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();
const flags = () => db.prepare("SELECT reason FROM signup_flags ORDER BY reason").all().map((r: any) => r.reason);

async function call(who: any, method: string, path: string, body?: any, ip = "10.0.0.1", ctx?: any) {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": ip };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  const init = { method, headers, body: body === undefined ? undefined : JSON.stringify(body) };
  const res = ctx
    ? await (await import("../../src/index")).app.fetch(new Request(`http://localhost/api${path}`, init), env, ctx)
    : await workerFetch(env, `http://localhost/api${path}`, init);
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* a file */ }
  return { status: res.status, json, text };
}
async function confirmEmail(email: string, ip?: string) {
  const sent = await call(null, "POST", "/auth/otp/request", { email }, ip);
  expect(sent.status, sent.text).toBe(200);
  const code = JSON.stringify(mails.at(-1)).match(/\b\d{6}\b/)![0];
  const res = await call(null, "POST", "/auth/otp/verify", { email, code, fullName: "New Person" }, ip);
  return { token: res.json.token, id: res.json.user.id, email };
}
async function twoStep(p: any) {
  const { secret } = (await call(p, "POST", "/mfa/enroll")).json;
  expect((await call(p, "POST", "/mfa/verify", { code: await totp(secret, Math.floor(Date.now() / 30000)) })).status).toBe(200);
}
async function platformStaff(id: string, role: string) {
  await q("INSERT INTO platform_users (id,email,password_hash,full_name,mfa_secret,mfa_enabled) VALUES (?,?,'!passwordless',?,?,1)", id, `${id}@test.local`, id, SECRET);
  await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,?,'test','2026-01-01')", id, role);
  const { token } = await createSession(env, { id, email: `${id}@test.local`, fullName: id, isPlatformAdmin: false }, { mfa: "totp" });
  const res = await workerFetch(env, "http://localhost/api/command/session", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ code: await totp(SECRET, Math.floor(Date.now() / 30000)) }),
  });
  expect(res.status).toBe(200);
  return { token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; mails = [];
  env.EMAIL.send = async (m: any) => { mails.push({ to: m.to, text: m.text }); return { messageId: `m${mails.length}` }; };
  A = await provisionSchool(env, { name: "Alpha Academy", slug: "alpha", email: "owner-a@test.local" });
});
afterEach(() => vi.unstubAllGlobals());

describe("a school", () => {
  it("confirms an email address and works at once, but is not public", async () => {
    const p = await confirmEmail("head@new.test");
    const made = await call(p, "POST", "/auth/school/register", { schoolName: "Green Hill Primary", legalAcceptance: SCHOOL });
    expect(made.status, made.text).toBe(201);
    const own = { token: made.json.token, slug: made.json.tenant.slug };
    // The new owner sets up two-step first, in the same browser.
    expect((await call(own, "GET", "/access/menu")).json).toMatchObject({ role: null, reason: "two_step_required" });
    await twoStep(own);
    expect((await call(own, "GET", "/access/menu")).json.role).toBe("owner");
    expect((await call(own, "POST", "/students", { firstName: "First", lastName: "Child" })).status).toBe(201);
    expect((await call(null, "GET", `/public/schools/${own.slug}`)).status).toBe(404);
    expect((await call(null, "GET", "/public/schools?q=Green")).json.schools).toEqual([]);
    expect(count(db, "SELECT COUNT(*) c FROM legal_acceptances WHERE tenant_id = ?", [made.json.tenant.id])).toBe(4);
    expect(flags()).toEqual([]);
  });

  it("needs a confirmed address and the legal documents", async () => {
    const { token } = await createSession(env, { id: A.userId, email: A.email, fullName: "x", isPlatformAdmin: false }, { mfa: "totp" });
    await q("DELETE FROM memberships WHERE user_id=?", A.userId);
    expect((await call({ token }, "POST", "/auth/school/register", { schoolName: "Second One", legalAcceptance: USER })).json.code).toBe("LEGAL_ACCEPTANCE_REQUIRED");
    expect((await call({ token }, "POST", "/auth/school/register", { schoolName: "Second One", legalAcceptance: SCHOOL })).json.code).toBe("email_not_confirmed");
    expect((await call({ token }, "POST", "/auth/account/register", { fullName: "Some Body", legalAcceptance: USER })).json.code).toBe("email_not_confirmed");
  });

  it("is created once when the button is pressed twice", async () => {
    const p = await confirmEmail("twice@new.test");
    const { createSchool } = await import("../../src/lib/registration");
    const school = { name: "Twice School", role: { code: "proprietor", membershipRole: "owner", category: null } };
    const founder = { id: p.id, email: p.email, fullName: "T" };
    const made = await Promise.all([createSchool(env, founder, school), createSchool(env, founder, school)]);
    expect(made.filter(Boolean)).toHaveLength(1);
    expect(count(db, "SELECT COUNT(*) c FROM tenants WHERE name='Twice School'")).toBe(1);
    expect(count(db, "SELECT COUNT(*) c FROM staff WHERE user_id=?", [p.id])).toBe(1);
  });

  it("is warned about a similar name, may continue, and is put on the review list", async () => {
    const p = await confirmEmail("copy@new.test");
    const body = { schoolName: "The Alpha Acadmy School", legalAcceptance: SCHOOL };
    const warned = await call(p, "POST", "/auth/school/register", body);
    expect(warned).toMatchObject({ status: 409, json: { code: "similar_school", schools: [] } });
    await q("UPDATE tenants SET is_public_listing=1 WHERE slug='alpha'");
    expect((await call(p, "POST", "/auth/school/register", body)).json.schools).toEqual([{ name: "Alpha Academy", slug: "alpha" }]);
    expect((await call(p, "POST", "/auth/school/register", { ...body, notDuplicate: true, website: "http://spam" })).status).toBe(201);
    expect(flags()).toEqual(["hidden_field_filled", "similar_school"]);
    for (const [name, found] of [["ALPHA ACADEMY", 1], ["Saint Mary's Primary", 0], ["Alpha Secondary", 0], ["%", 0], ["学校", 0]] as const) {
      expect(await similarSchools(env.DB, name).then((r) => r.filter((s) => s.slug === "alpha").length), name).toBe(found);
    }
  });

  it("is flagged, not blocked, for a throwaway address or many sign-ups from one place", async () => {
    for (let i = 0; i < 4; i++) {
      const p = await confirmEmail(`n${i}@${i ? "ok.test" : "mailinator.com"}`, `10.0.1.${i}`);
      expect((await call(p, "POST", "/auth/school/register", { schoolName: `${["River", "Mountain", "Forest", "Desert"][i]} College`, legalAcceptance: SCHOOL }, "10.9.9.9")).status).toBe(201);
    }
    expect(flags()).toEqual(["many_from_one_address", "throwaway_email"]);
  });
});

describe("a parent and staff", () => {
  it("open an account at once, with a record of the documents, and see no child", async () => {
    const p = await confirmEmail("mum@new.test");
    expect((await call(p, "POST", "/auth/account/register", { fullName: "Mum New" })).json.code).toBe("LEGAL_ACCEPTANCE_REQUIRED");
    const made = await call(p, "POST", "/auth/account/register", { fullName: "Mum New", legalAcceptance: USER });
    expect(made).toMatchObject({ status: 201, json: { user: { name: "Mum New" } } });
    await call(p, "POST", "/auth/account/register", { fullName: "Mum New", legalAcceptance: USER });
    expect(count(db, "SELECT COUNT(*) c FROM legal_acceptances WHERE user_id=?", [p.id])).toBe(2);
    expect((await call(p, "GET", "/access/parent-requests")).json).toEqual({ requests: [], legalPending: [] });
    const request = { schoolSlug: "alpha", childReference: "A-1", childName: "Some Child", parentName: "Mum New", relationship: "mother" };
    expect((await call(p, "POST", "/access/parent-requests", request)).status).toBe(202);
    expect((await call({ ...p, slug: "alpha" }, "GET", "/portal/parent/children")).status).toBe(403);
    expect((await call({ ...p, slug: "alpha" }, "GET", "/students")).status).toBe(403);
  });

  it("staff work at once after a valid invitation", async () => {
    await q("INSERT INTO staff_invitations (id,tenant_id,email,role_code,token_hash,expires_at,invited_by) VALUES ('i1',?,'teach@new.test','teacher',?,?,?)",
      A.tenantId, await hashToken("a-known-token-for-tests"), new Date(Date.now() + 1e6).toISOString(), A.userId);
    const p = await confirmEmail("teach@new.test");
    const joined = await call(p, "POST", "/auth/invitation/accept", { token: "a-known-token-for-tests", legalAcceptance: USER });
    expect(joined.status, joined.text).toBe(200);
    const menu = (await call({ token: joined.json.token, slug: "alpha" }, "GET", "/access/menu")).json;
    expect(menu).toMatchObject({ role: "teacher", reason: null });
    expect(menu.menu.length).toBeGreaterThan(2);
    expect(count(db, "SELECT COUNT(*) c FROM memberships WHERE user_id=? AND status='active'", [p.id])).toBe(1);
  });
});

describe("replies", () => {
  it("are the same for known and unknown addresses", async () => {
    await q("UPDATE platform_users SET status='suspended' WHERE id=?", (await addTeacher(env, A, "out@test.local")).userId);
    const paths: [string, (email: string) => any][] = [
      ["/auth/otp/request", (email) => ({ email })],
      ["/auth/forgot-password", (email) => ({ email })],
      ["/auth/login", (email) => ({ email, password: "Wrong12345!" })],
      ["/auth/register-school", (email) => ({ schoolName: "Same Reply", adminName: "Some One", email, password: "Pass12345!", legalAcceptance: SCHOOL })],
    ];
    for (const [path, body] of paths) {
      const replies = [];
      for (const email of [A.email, "out@test.local", "nobody@test.local"]) {
        const r = await call(null, "POST", path, body(email), `10.1.${replies.length}.1`);
        replies.push(`${r.status} ${r.text}`);
      }
      expect(new Set(replies).size, path).toBe(1);
    }
    // Only the person with the right password learns about the suspension.
    expect((await call(null, "POST", "/auth/login", { email: "out@test.local", password: "Staff12345!" })).json.code).toBe("account_unavailable");
  });

  it("do not wait for work that only known addresses cause", async () => {
    const waiting: Promise<unknown>[] = [];
    let release = () => {};
    env.EMAIL.send = () => new Promise((r) => { release = () => r({ messageId: "x" }); });
    const ctx = { waitUntil: (p: Promise<unknown>) => { waiting.push(p); }, passThroughOnException() {} };
    const res = await call(null, "POST", "/auth/forgot-password", { email: A.email }, undefined, ctx);
    expect(res.status).toBe(200);
    expect(waiting).toHaveLength(1);
    await vi.waitFor(() => expect(count(db, "SELECT COUNT(*) c FROM password_reset_tokens")).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    release();
    await Promise.all(waiting);
  });

  it("the old registration route opens nothing before the address is confirmed", async () => {
    const body = { schoolName: "Old Route School", adminName: "Old Way", email: "old@new.test", password: "Pass12345!", legalAcceptance: SCHOOL };
    expect((await call(null, "POST", "/auth/register-school", body)).status).toBe(202);
    expect((await call(null, "POST", "/auth/login", { email: body.email, password: body.password })).status).toBe(401);
    expect(flags()).toEqual(["email_not_confirmed"]);
    const p = await confirmEmail(body.email);
    await twoStep(p);
    expect((await call({ token: p.token, slug: "oldrouteschool" }, "GET", "/access/menu")).json.role).toBe("owner");
  });
});

describe("bot check", () => {
  beforeEach(() => { env.TURNSTILE_SECRET = "s"; env.TURNSTILE_SITE_KEY = "public-key"; });

  it("appears for registration, and for codes only after several requests", async () => {
    const checked: any[] = [];
    vi.stubGlobal("fetch", async (_: string, init: any) => { const b = JSON.parse(init.body); checked.push(b); return Response.json({ success: b.response === "good" }); });
    const p = await confirmEmail("bot@new.test");
    expect(checked).toHaveLength(0);
    const body = { schoolName: "Robot School", legalAcceptance: SCHOOL };
    const asked = await call(p, "POST", "/auth/school/register", body);
    expect(asked).toMatchObject({ status: 403, json: { code: "human_check_required", siteKey: "public-key" } });
    expect((await call(p, "POST", "/auth/school/register", { ...body, humanToken: "bad" })).status).toBe(403);
    expect((await call(p, "POST", "/auth/school/register", { ...body, humanToken: "good" })).status).toBe(201);
    expect(checked[0]).toMatchObject({ secret: "s", remoteip: "10.0.0.1" });
    let last: any;
    for (let i = 0; i < 6; i++) last = await call(null, "POST", "/auth/otp/request", { email: `many${i}@new.test` });
    expect(last.json.code).toBe("human_check_required");
    expect((await call(null, "POST", "/auth/otp/request", { email: "many9@new.test", humanToken: "good" })).status).toBe(200);
  });

  it("is off while one of the two keys is missing", async () => {
    delete env.TURNSTILE_SITE_KEY;
    const p = await confirmEmail("half@new.test");
    expect((await call(p, "POST", "/auth/school/register", { schoolName: "Half School", legalAcceptance: SCHOOL })).status).toBe(201);
  });
});

describe("public listing", () => {
  const isPublic = async (slug = "alpha") => (await call(null, "GET", `/public/schools/${slug}`)).status === 200;
  const publish = () => call(A, "POST", "/institution/publish", {});
  beforeEach(() => q("UPDATE tenants SET institution_type='primary', public_country='Uganda' WHERE slug='alpha'"));

  it("stays hidden until a moderator approves it, whichever way it is requested", async () => {
    expect((await call(A, "PUT", "/school/public-listing", { isPublicListing: true, institutionType: "primary", publicCountry: "Uganda" })).json.status).toBe("in_review");
    expect((await publish()).json.status).toBe("in_review");
    expect(await isPublic()).toBe(false);
    const mod = await platformStaff("mod", "moderator");
    expect((await call(mod, "GET", "/command/listings")).json.listings).toMatchObject([{ slug: "alpha", openFlags: 0 }]);
    const seen = (await call(mod, "GET", `/command/listings/${A.tenantId}`)).json;
    expect(seen).toMatchObject({ review: "pending", founder: { email: A.email }, school: { name: "Alpha Academy" } });
    // The school changes the page after the moderator looked at it.
    await call(A, "PUT", "/institution/profile", { general: { name: "Alpha Academy", institutionType: "primary", country: "Uganda" }, about: { shortIntro: "New text" } });
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "approve", version: seen.version, reason: "Checked the page" })).json.code).toBe("changed");
    const { version } = (await call(mod, "GET", `/command/listings/${A.tenantId}`)).json;
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "approve", version, reason: "Checked the page" })).status).toBe(200);
    expect(await isPublic()).toBe(true);
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "approve", version, reason: "Checked the page" })).status).toBe(409);
    // Approved once: the school may hide and show its page itself.
    await call(A, "POST", "/institution/unpublish", {});
    expect(await isPublic()).toBe(false);
    expect((await publish()).json.status).toBe("published");
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='command.listing_approved'")).toBe(1);
  });

  it("can be declined with a reason, sent again, or taken back", async () => {
    const mod = await platformStaff("mod", "moderator");
    await publish();
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "decline" })).status).toBe(400);
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "decline", reason: "Name of another school" })).status).toBe(200);
    expect((await call(A, "GET", "/institution/profile")).json.profile.page).toMatchObject({ status: "unpublished", reviewReason: "Name of another school" });
    expect((await call(mod, "GET", `/command/listings/${A.tenantId}`)).status).toBe(404);
    expect((await publish()).json.status).toBe("in_review");
    await call(A, "POST", "/institution/unpublish", {});
    expect((await call(mod, "GET", "/command/listings")).json.listings).toEqual([]);
  });

  it("is decided only by moderators and owners, never for one's own school or a draft", async () => {
    const mod = await platformStaff("mod", "moderator");
    expect((await call(mod, "GET", `/command/listings/${A.tenantId}`)).status).toBe(404);
    await publish();
    for (const role of ["support", "monitoring"]) {
      const p = await platformStaff(role, role);
      expect((await call(p, "GET", "/command/listings")).status).toBe(403);
      expect((await call(p, "POST", `/command/listings/${A.tenantId}`, { decision: "decline", reason: "not allowed" })).status).toBe(403);
    }
    await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('own',?,'mod','staff','active')", A.tenantId);
    const { version } = (await call(mod, "GET", `/command/listings/${A.tenantId}`)).json;
    expect((await call(mod, "POST", `/command/listings/${A.tenantId}`, { decision: "approve", version, reason: "Checked the page" })).json.code).toBe("own_school");
    expect(await isPublic()).toBe(false);
  });

  it("puts a renamed approved school on the review list; a problem hides its page", async () => {
    await q("UPDATE tenants SET listing_review='approved' WHERE slug='alpha'");
    await publish();
    await call(A, "PUT", "/institution/profile", { general: { name: "Famous Other School" } });
    expect(flags()).toEqual(["name_changed"]);
    const mod = await platformStaff("mod", "moderator");
    const [flag] = (await call(mod, "GET", "/command/signups")).json.signups;
    expect(flag).toMatchObject({ reason: "name_changed", detail: "Alpha Academy → Famous Other School" });
    expect((await call(mod, "POST", `/command/signups/${flag.id}`, { outcome: "problem" })).status).toBe(400);
    expect((await call(mod, "POST", `/command/signups/${flag.id}`, { outcome: "problem", reason: "Copies another school" })).status).toBe(200);
    expect(await isPublic()).toBe(false);
    expect((await call(mod, "POST", `/command/signups/${flag.id}`, { outcome: "fine", reason: "second thoughts" })).status).toBe(409);
    expect((await call(A, "GET", "/access/menu")).json.role).toBe("owner");
  });
});

describe("migration 0031", () => {
  it("keeps public schools public, can be undone and applied again", () => {
    const fresh = new DatabaseSync(":memory:");
    fresh.exec("CREATE TABLE d1_migrations (name TEXT)");
    const files = fs.readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
    const up = files.find((f) => f.startsWith("0031"))!;
    for (const f of files.filter((x) => x < up)) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
    fresh.exec("INSERT INTO tenants (id,slug,name,is_public_listing,public_page_status) VALUES ('p','p','P',1,'published'),('h','h','H',0,'draft')");
    const shape = () => JSON.stringify([fresh.prepare("SELECT name FROM sqlite_master ORDER BY name").all(), fresh.prepare("SELECT * FROM tenants ORDER BY id").all()]);
    const before = shape();
    const apply = () => fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
    apply();
    expect(fresh.prepare("SELECT id, listing_review r FROM tenants WHERE id IN ('p','h') ORDER BY id").all().map((r: any) => r.r)).toEqual(["none", "approved"]);
    fresh.exec("UPDATE tenants SET public_page_status='in_review' WHERE id='h'");
    fresh.exec(fs.readFileSync("docs/command/undo/0031_instant_registration.undo.sql", "utf8"));
    expect(shape()).toBe(before);
    apply();
  });
});
