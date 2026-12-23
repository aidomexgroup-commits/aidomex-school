// The first page of the command center, and that every role sees only its own parts.
import { beforeEach, describe, expect, it } from "vitest";
import { createSession } from "../../src/lib/session";
import { checkLimits } from "../../src/lib/monitoring";
import { totp } from "../../src/lib/totp";
import { addTeacher, createTestEnv, provisionSchool, workerFetch } from "./harness";

const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
let env: any, A: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();

async function call(who: any, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": "10.9.8.7" };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* empty */ }
  return { status: res.status, json, text, headers: res.headers };
}
async function staff(id: string, role: string) {
  await q("INSERT INTO platform_users (id,email,password_hash,full_name,mfa_secret,mfa_enabled) VALUES (?,?,'!passwordless',?,?,1)", id, `${id}@test.local`, id, SECRET);
  await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,?,'test','2026-01-01')", id, role);
  const { token } = await createSession(env, { id, email: `${id}@test.local`, fullName: id, isPlatformAdmin: false }, { mfa: "totp" });
  const res = await call({ token }, "POST", "/command/session", { code: await totp(SECRET, Math.floor(Date.now() / 30000)) });
  return { userId: id, token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const overview = async (who: any) => (await call(who, "GET", "/command/overview")).json;
const ticket = (n: number, subject: string, priority: string, category: string, ageHours: number, status = "open") => {
  const at = new Date(Date.now() - ageHours * 3600_000).toISOString();
  return q("INSERT INTO support_tickets (id,number,user_id,subject,category,priority,status,waiting_since,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", `tkt${n}`, n, A.userId, subject, category, priority, status, at, at, at);
};

beforeEach(async () => {
  env = (await createTestEnv()).env;
  env.NOTIFICATIONS = { send: async () => {} };
  A = { ...(await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" })), slug: "alpha" };
});

describe("the start page", () => {
  it("shows each platform role its own parts and nobody else anything", async () => {
    const parts: Record<string, string[]> = {
      owner: ["activity", "health", "listings", "registrations", "signups", "tickets"],
      support: ["health", "tickets"],
      moderator: ["listings", "registrations", "signups"],
      monitoring: ["health"],
    };
    for (const [role, expected] of Object.entries(parts)) {
      const d = await overview(await staff(role, role));
      expect(Object.keys(d).filter((k) => k !== "at").sort(), role).toEqual(expected);
      expect(JSON.stringify(d), role).not.toContain("failed");
    }
    const teacher = await addTeacher(env, A, "t@test.local"), parent = await addTeacher(env, A, "p@test.local", "parent");
    expect((await call(null, "GET", "/command/overview")).status).toBe(401);
    for (const p of [A, { ...teacher, slug: "alpha" }, { ...parent, slug: "alpha" }]) expect((await call(p, "GET", "/command/overview")).status).toBe(403);
  });

  it("stops for a suspended member of staff at the next request", async () => {
    const s = await staff("sue", "support");
    expect((await call(s, "GET", "/command/overview")).status).toBe(200);
    await q("UPDATE platform_staff SET status='suspended' WHERE user_id='sue'");
    expect((await call(s, "GET", "/command/overview")).status).toBe(403);
  });

  it("counts registrations, listings and sign-ups correctly, also with old date formats", async () => {
    const owner = await staff("boss", "owner");
    await q("UPDATE tenants SET created_at='2020-01-01 00:00:00'");
    await q("UPDATE platform_users SET created_at='2020-01-01 00:00:00'");
    expect(await overview(owner)).toMatchObject({ registrations: { schools: { day: 0, week: 0 }, accounts: { day: 0, week: 0 }, newest: [] }, listings: { count: 0, oldest: [] }, signups: { count: 0, newest: [] } });
    const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    await q("INSERT INTO tenants (id,slug,name,created_at,listing_review,listing_requested_at) VALUES ('t1','one','One',?,'pending',?),('t2','two','Two',?,'none',NULL)", ago(2), ago(1), ago(50).replace("T", " ").slice(0, 19));
    await q("INSERT INTO signup_flags (id,user_id,tenant_id,reason,created_at) VALUES ('f1',?,'t1','similar_name',?),('f2',?,NULL,'many_from_one_place',?)", A.userId, ago(2), A.userId, ago(1));
    await q("UPDATE signup_flags SET status='fine' WHERE id='f2'");
    const d = await overview(owner);
    expect(d.registrations).toMatchObject({ schools: { day: 1, week: 2 }, newest: [{ name: "One", review: "pending" }, { name: "Two" }] });
    expect(d.listings).toMatchObject({ count: 1, oldest: [{ name: "One" }] });
    expect(d.signups).toMatchObject({ count: 1, newest: [{ schoolName: "One" }] });
  });

  it("puts urgent and overdue tickets first and hides child-safety reports from people who are not named", async () => {
    await ticket(1, "Normal and new", "normal", "question", 1);
    await ticket(2, "Urgent one", "urgent", "fault", 0.1);
    await ticket(3, "Waits for weeks", "low", "question", 24 * 60);
    await ticket(4, "SECRET report", "normal", "child_safety", 1);
    await ticket(5, "Urgent but done", "urgent", "fault", 90, "closed");
    const agent = await staff("ann", "support"), owner = await staff("boss", "owner");
    const seen = await overview(agent);
    expect(seen.tickets).toMatchObject({ open: 3, urgent: 1, overdue: 1 });
    expect(seen.tickets.first.map((t: any) => t.number).sort()).toEqual([2, 3]);
    expect(JSON.stringify(seen)).not.toMatch(/SECRET|unreadableSafety/);
    const boss = await overview(owner);
    expect(boss.tickets.unreadableSafety).toBe(1);
    expect(JSON.stringify(boss)).not.toContain("SECRET");
    await q("INSERT INTO child_safety_readers (user_id,added_by,added_at) VALUES ('ann','boss','2026-01-01')");
    expect((await overview(agent)).tickets.first[0]).toMatchObject({ subject: "SECRET report" });
    expect((await overview(owner)).tickets.unreadableSafety).toBe(0);
  });

  it("tells the truth about health: off, too little data, over a limit, checks not running", async () => {
    const m = await staff("mona", "monitoring");
    expect((await overview(m)).health).toMatchObject({ on: false, views: 0, checksLate: false });
    await q("UPDATE monitor_settings SET is_on=1, min_views=5");
    expect((await overview(m)).health).toMatchObject({ on: true, enough: false, checksLate: true });
    const events = Array.from({ length: 5 }, () => ({ kind: "view", page: "/fees", load: 1, lcp: 9000, calls: 1 }));
    await call(null, "POST", "/public/rum", { release: "r", device: "phone", browser: "Chrome", visitor: "0123456789abcdef", events });
    await checkLimits(env);
    const { health } = await overview(m);
    expect(health).toMatchObject({ enough: true, checksLate: false, alerts: [{ measure: "lcp" }] });
    expect(health.measures[0]).toEqual({ measure: "lcp", value: 9000, max: 4000 });
  });

  it("shows the latest staff actions, and one broken part does not hide the rest", async () => {
    const owner = await staff("boss", "owner");
    expect((await overview(owner)).activity[0]).toMatchObject({ action: "command.signed_in", actorName: "boss" });
    await q("DROP TABLE monitor_alerts");
    const d = await overview(owner);
    expect(d.health).toEqual({ failed: true });
    expect(d.listings.count).toBe(0);
  });
});
