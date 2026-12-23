// Support tickets: private to their author, shared only by choice, child-safety reports for named people.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { createSession } from "../../src/lib/session";
import { totp } from "../../src/lib/totp";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
let env: any, db: any, A: any, B: any, parent: any, other: any, notices: any[], mails: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();

async function call(who: any, method: string, path: string, body?: any, ip = "10.0.0.1") {
  const headers: any = { "cf-connecting-ip": ip };
  if (!(body instanceof FormData)) headers["Content-Type"] = "application/json";
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* a file */ }
  return { status: res.status, json, text, headers: res.headers };
}
async function staff(id: string, role: string) {
  await q("INSERT INTO platform_users (id,email,password_hash,full_name,mfa_secret,mfa_enabled) VALUES (?,?,'!passwordless',?,?,1)", id, `${id}@test.local`, `Agent ${id}`, SECRET);
  await q("INSERT INTO platform_staff (user_id,role,granted_by,granted_at) VALUES (?,?,'test','2026-01-01')", id, role);
  const { token } = await createSession(env, { id, email: `${id}@test.local`, fullName: id, isPlatformAdmin: false }, { mfa: "totp" });
  const res = await call({ token }, "POST", "/command/session", { code: await totp(SECRET, Math.floor(Date.now() / 30000)) });
  expect(res.status, res.text).toBe(200);
  return { userId: id, token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const file = (messageId: string, bytes: Uint8Array = PNG, type = "image/png", name = "screen.png") => {
  const form = new FormData();
  form.set("messageId", messageId);
  form.set("file", new File([bytes as any], name, { type }));
  return form;
};
const ticket = async (who: any, extra: object = {}) => {
  const res = await call(who, "POST", "/support/tickets", { subject: "Cannot print", category: "fault", message: "The page stays white", ...extra });
  expect(res.status, res.text).toBe(201);
  return res.json as { id: string; number: number; messageId: string };
};

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; notices = []; mails = [];
  env.NOTIFICATIONS = { send: async (m: any) => { notices.push(m); } };
  env.EMAIL.send = async (m: any) => { mails.push(m); return { messageId: "m" }; };
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  A.slug = "alpha"; B.slug = "beta";
  parent = { ...(await addTeacher(env, A, "parent@test.local", "parent")), slug: "alpha" };
  other = { ...(await addTeacher(env, A, "teacher@test.local", "teacher")), slug: "alpha" };
});

describe("a person's tickets", () => {
  it("are seen only by that person", async () => {
    const t = await ticket(parent, { aboutSchool: true, from: "/students/abc-123?x=1" });
    expect((await call(parent, "GET", "/support/tickets")).json.tickets).toHaveLength(1);
    expect((await one("SELECT opened_from o FROM support_tickets")).o).toBe("/students");
    const up = await call(parent, "POST", `/support/tickets/${t.id}/files`, file(t.messageId));
    expect(up.status, up.text).toBe(201);
    for (const p of [other, A, B]) {
      expect((await call(p, "GET", "/support/tickets")).json.tickets).toEqual([]);
      for (const [m, path, body] of [["GET", ""], ["POST", "/messages", { message: "hello" }], ["PUT", "", { shared: true }], ["GET", `/files/${up.json.id}`]] as any) {
        expect((await call(p, m, `/support/tickets/${t.id}${path}`, body)).status, `${m} ${path}`).toBe(404);
      }
      expect((await call(p, "POST", `/support/tickets/${t.id}/files`, file(t.messageId))).status).toBe(404);
    }
    expect((await call(null, "GET", "/support/tickets")).status).toBe(401);
    // The school's own log does not show that somebody asked for help.
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE tenant_id = ? AND action LIKE 'support.%'", [A.tenantId])).toBe(0);
  });

  it("are read by the school's administrators only while they are shared", async () => {
    const t = await ticket(parent, { aboutSchool: true });
    const own = await ticket(parent, { subject: "Private matter" });
    expect((await call(A, "GET", "/support/school")).json.tickets).toEqual([]);
    expect((await call(A, "GET", `/support/school/${t.id}`)).status).toBe(404);
    expect((await call(parent, "PUT", `/support/tickets/${own.id}`, { shared: true })).status).toBe(409);
    expect((await call(parent, "PUT", `/support/tickets/${t.id}`, { shared: true })).status).toBe(200);
    expect((await call(A, "GET", "/support/school")).json.tickets.map((x: any) => x.number)).toEqual([t.number]);
    expect((await call(A, "GET", `/support/school/${t.id}`)).status).toBe(200);
    expect((await call(B, "GET", `/support/school/${t.id}`)).status).toBe(404);
    expect((await call({ ...B, slug: "alpha" }, "GET", `/support/school/${t.id}`)).status).toBe(403);
    for (const p of [parent, other]) expect((await call(p, "GET", "/support/school")).status).toBe(403);
    await call(parent, "PUT", `/support/tickets/${t.id}`, { shared: false });
    expect((await call(A, "GET", `/support/school/${t.id}`)).status).toBe(404);
  });

  it("cannot name a school the person does not belong to", async () => {
    const res = await call({ ...parent, slug: "beta" }, "POST", "/support/tickets", { subject: "Hello", category: "fault", message: "Hi there", aboutSchool: true, shareWithSchool: true, tenantId: B.tenantId });
    if (res.status === 201) expect((await one("SELECT tenant_id t FROM support_tickets")).t).toBeNull();
    else expect(res.status).toBe(403);
    expect((await call(B, "GET", "/support/school")).json.tickets).toEqual([]);
  });

  it("take only small files that are what they say", async () => {
    const t = await ticket(parent);
    const send = (f: FormData) => call(parent, "POST", `/support/tickets/${t.id}/files`, f);
    expect((await send(file(t.messageId, new TextEncoder().encode("<script>1</script>"), "text/html", "a.html"))).status).toBe(415);
    expect((await send(file(t.messageId, new TextEncoder().encode("<svg onload=alert(1)>"), "image/svg+xml", "a.svg"))).status).toBe(415);
    expect((await send(file(t.messageId, new TextEncoder().encode("<html>not a picture</html>"), "image/png"))).status).toBe(415);
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(PNG);
    expect((await send(file(t.messageId, big))).status).toBe(413);
    expect((await send(file("msg_other"))).status).toBe(404);
    expect(count(db, "SELECT COUNT(*) c FROM support_files")).toBe(0);
    const ok = await send(file(t.messageId, PNG, "image/png", 'a"\r\nb.png'));
    const got = await call(parent, "GET", `/support/tickets/${t.id}/files/${ok.json.id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toMatch(/^attachment; filename="a___b\.png"$/);
    expect(got.headers.get("cache-control")).toContain("no-store");
    const key = (await one("SELECT r2_key k FROM support_files")).k;
    for (const p of [`/public/media/${ok.json.id}`, `/public/media/${key}`]) expect([403, 404]).toContain((await call(null, "GET", p)).status);
  });
});

describe("agents", () => {
  it("answer, assign, note and resolve, and the person sees no private note", async () => {
    const agent = await staff("ann", "support");
    const t = await ticket(parent);
    const note = await call(agent, "POST", `/command/tickets/${t.id}/messages`, { message: "SECRET-NOTE", private: true });
    const noteFile = await call(agent, "POST", `/command/tickets/${t.id}/files`, file(note.json.messageId));
    expect(noteFile.status).toBe(201);
    expect((await one("SELECT status s, waiting_since w FROM support_tickets")).w).toBeTruthy();
    expect(notices).toEqual([]);
    expect((await call(agent, "POST", `/command/tickets/${t.id}/messages`, { message: "Please try again" })).status).toBe(201);
    expect(await one("SELECT status, waiting_since, assignee_id FROM support_tickets")).toMatchObject({ status: "waiting", waiting_since: null, assignee_id: "ann" });
    const seen = await call(parent, "GET", `/support/tickets/${t.id}`);
    expect(seen.text).toContain("Please try again");
    expect(seen.text).toContain("BigSchools support");
    expect(seen.text).not.toMatch(/SECRET-NOTE|Agent ann/);
    expect((await call(parent, "GET", `/support/tickets/${t.id}/files/${noteFile.json.id}`)).status).toBe(404);
    expect(notices.map((n) => [n.to, n.kind])).toEqual([["parent@test.local", "reply"]]);
    await call(parent, "POST", `/support/tickets/${t.id}/messages`, { message: "Still white" });
    expect((await one("SELECT status s FROM support_tickets")).s).toBe("open");
    expect(notices.at(-1)).toMatchObject({ to: "ann@test.local", kind: "agent" });
    await call(agent, "PUT", `/command/tickets/${t.id}`, { status: "closed" });
    expect((await call(parent, "POST", `/support/tickets/${t.id}/messages`, { message: "Hello?" })).status).toBe(409);
    expect((await call(agent, "PUT", `/command/tickets/${t.id}`, { assigneeId: A.userId })).json.code).toBe("cannot_assign");
  });

  it("find tickets by number, person, school and text", async () => {
    const agent = await staff("ann", "support");
    const t = await ticket(parent, { aboutSchool: true });
    await ticket(other, { subject: "100% wrong", message: "Different" });
    const find = async (s: string) => (await call(agent, "GET", `/command/tickets?q=${encodeURIComponent(s)}`)).json.tickets.map((x: any) => x.number);
    for (const s of [`#${t.number}`, "parent@test", "Alpha", "stays white"]) expect(await find(s), s).toEqual([t.number]);
    expect(await find("0%")).toEqual([t.number + 1]);
    expect(await find("nothing here")).toEqual([]);
  });

  it("see overdue tickets by the times an owner sets", async () => {
    const owner = await staff("boss", "owner");
    const agent = await staff("ann", "support");
    const t = await ticket(parent);
    const overdue = async () => (await call(agent, "GET", "/command/tickets?view=overdue")).json.tickets.map((x: any) => x.number);
    await q("UPDATE support_tickets SET waiting_since = ?", new Date(Date.now() - 5 * 3600_000).toISOString());
    expect(await overdue()).toEqual([]);
    const times = { low: 72, normal: 4, high: 8, urgent: 2, child_safety: 1 };
    expect((await call(agent, "PUT", "/command/support-settings/times", times)).status).toBe(403);
    expect((await call(owner, "PUT", "/command/support-settings/times", { ...times, low: 0 })).status).toBe(400);
    expect((await call(owner, "PUT", "/command/support-settings/times", times)).status).toBe(200);
    expect(await overdue()).toEqual([t.number]);
    await call(agent, "POST", `/command/tickets/${t.id}/messages`, { message: "Here is the answer" });
    expect(await overdue()).toEqual([]);
  });

  it("merge duplicates of one person only", async () => {
    const agent = await staff("ann", "support");
    const [one1, two, foreign] = [await ticket(parent), await ticket(parent), await ticket(other)];
    const merge = (id: string, into: number) => call(agent, "POST", `/command/tickets/${id}/merge`, { into });
    expect((await merge(two.id, foreign.number)).status).toBe(409);
    expect((await merge(two.id, two.number)).status).toBe(409);
    expect((await merge(two.id, one1.number)).status).toBe(200);
    expect((await merge(one1.id, two.number)).status).toBe(409);
    const seen = (await call(parent, "GET", `/support/tickets/${two.id}`)).json;
    expect(seen.ticket).toMatchObject({ status: "closed", mergedInto: one1.number });
    expect((await call(agent, "PUT", `/command/tickets/${two.id}`, { status: "open" })).json.code).toBe("merged");
  });
});

describe("child-safety reports", () => {
  it("open only for named people, not even for an unnamed owner or the school", async () => {
    const owner = await staff("boss", "owner");
    const agent = await staff("ann", "support");
    const t = await ticket(parent, { category: "child_safety", subject: "SAFETY-SUBJECT", aboutSchool: true, shareWithSchool: true, priority: "low" });
    expect(await one("SELECT priority, shared_with_school s FROM support_tickets")).toEqual({ priority: "urgent", s: 0 });
    expect((await call(parent, "PUT", `/support/tickets/${t.id}`, { shared: true })).status).toBe(409);
    expect((await call(parent, "PUT", `/support/tickets/${t.id}`, { close: true })).status).toBe(409);
    expect((await call(A, "GET", `/support/school/${t.id}`)).status).toBe(404);
    for (const p of [owner, agent]) {
      for (const path of ["?view=open", "?view=safety", "?view=overdue", "?q=SAFETY", `?q=${t.number}`]) expect((await call(p, "GET", `/command/tickets${path}`)).json.tickets, path).toEqual([]);
      expect((await call(p, "GET", `/command/tickets/${t.id}`)).status).toBe(404);
      expect((await call(p, "PUT", `/command/tickets/${t.id}`, { category: "fault" })).status).toBe(404);
      expect((await call(p, "POST", `/command/tickets/${t.id}/messages`, { message: "Hello" })).status).toBe(404);
    }
    // The owner learns only that reports wait and nobody can read them.
    expect((await call(owner, "GET", "/command/tickets")).json).toMatchObject({ unreadableSafety: 1, noSafetyReader: true });
    expect((await call(agent, "PUT", "/command/support-settings/readers/ann", { allowed: true, reason: "I want to" })).status).toBe(403);
    expect((await call(owner, "PUT", "/command/support-settings/readers/ann", { allowed: true, reason: "Trained for this" })).status).toBe(200);
    expect((await call(agent, "GET", "/command/tickets?view=safety")).json.tickets).toHaveLength(1);
    expect((await call(agent, "GET", `/command/tickets/${t.id}`)).status).toBe(200);
    expect((await call(owner, "GET", `/command/tickets/${t.id}`)).status).toBe(404);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='command.safety_report_opened' AND actor_user_id='ann'")).toBe(1);
    expect((await call(agent, "PUT", `/command/tickets/${t.id}`, { assigneeId: "boss" })).json.code).toBe("cannot_assign");
    // A new report reaches the named person, without any of its content.
    await ticket(other, { category: "child_safety", subject: "SAFETY-TWO" });
    expect(notices.at(-1)).toMatchObject({ to: "ann@test.local", kind: "child_safety" });
    expect(JSON.stringify(notices)).not.toContain("SAFETY-");
  });

  it("lose their reader when that person is suspended, and hide a ticket moved to the category", async () => {
    const owner = await staff("boss", "owner");
    const agent = await staff("ann", "support");
    const t = await ticket(parent, { aboutSchool: true, shareWithSchool: true });
    const other1 = await ticket(other);
    const moved = await call(agent, "PUT", `/command/tickets/${t.id}`, { category: "child_safety" });
    expect(moved.json).toMatchObject({ ok: true, stillOpenable: false });
    expect((await call(agent, "GET", `/command/tickets/${t.id}`)).status).toBe(404);
    expect((await call(A, "GET", "/support/school")).json.tickets).toEqual([]);
    await call(owner, "PUT", "/command/support-settings/readers/ann", { allowed: true, reason: "Trained for this" });
    await call(agent, "PUT", `/command/tickets/${other1.id}`, { assigneeId: "ann" });
    const res = await call(owner, "PUT", "/command/staff/ann", { role: "support", status: "suspended", reason: "Left the team" });
    expect(res.status, res.text).toBe(200);
    expect((await call(agent, "GET", "/command/tickets")).status).not.toBe(200);
    expect(count(db, "SELECT COUNT(*) c FROM child_safety_readers")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM support_tickets WHERE assignee_id IS NOT NULL")).toBe(0);
  });
});

describe("visitors", () => {
  const form = { name: "Vera Visitor", email: "Vera@Test.local", category: "question", subject: "VISITOR-SUBJECT", message: "How much is it?" };
  const send = (extra: object = {}, ip?: string) => call(null, "POST", "/public/support", { ...form, ...extra }, ip);

  it("write once and answer through the private link", async () => {
    const res = await send();
    expect(res.status, res.text).toBe(202);
    expect(res.text).not.toMatch(/tkt_|\d{4}/);
    // The reply is the same for an address with an account.
    expect((await send({ email: "parent@test.local" })).text).toBe(res.text);
    const key = notices[0].path.split("#")[1];
    const open = (k: string) => call(null, "POST", "/public/support/open", { key: k });
    expect((await open(key)).json.ticket.subject).toBe("VISITOR-SUBJECT");
    for (const bad of [key.slice(0, -1) + (key.endsWith("0") ? "1" : "0"), key.split(".")[0], "", "x.y"]) expect((await open(bad)).status).toBe(404);
    const agent = await staff("ann", "support");
    const id = key.split(".")[0];
    await call(agent, "POST", `/command/tickets/${id}/messages`, { message: "INTERNAL", private: true });
    await call(agent, "POST", `/command/tickets/${id}/messages`, { message: "It is free to start" });
    const seen = await open(key);
    expect(seen.text).toContain("It is free to start");
    expect(seen.text).not.toContain("INTERNAL");
    expect((await call(null, "POST", "/public/support/reply", { key, message: "Thank you" })).status).toBe(201);
    // The ticket sent with somebody's address does not appear in their account.
    expect((await call(parent, "GET", "/support/tickets")).json.tickets).toEqual([]);
  });

  it("are limited, and bots are refused or ignored", async () => {
    expect((await send({ website: "http://spam" })).status).toBe(202);
    expect(count(db, "SELECT COUNT(*) c FROM support_tickets")).toBe(0);
    for (let i = 0; i < 5; i++) expect((await send({}, `10.1.0.${i}`)).status).toBe(i < 4 ? 202 : 429);
    env.TURNSTILE_SECRET = "s"; env.TURNSTILE_SITE_KEY = "k";
    expect((await send({ email: "new@test.local" }, "10.2.0.1")).json.code).toBe("human_check_required");
  });

  it("get emails with a number and a link only", async () => {
    await send();
    const { default: worker } = await import("../../src/index");
    let acked = 0;
    await worker.queue({ messages: [{ body: notices[0], ack: () => { acked++; }, retry: () => {} }] } as any, env);
    expect(acked).toBe(1);
    const mail = JSON.stringify(mails.at(-1));
    expect(mail).toContain("/contact/ticket#tkt");
    expect(mail).not.toMatch(/VISITOR-SUBJECT|How much|Vera Visitor/);
  });
});

it("migration 0032 can be undone and applied again", () => {
  const fresh = new DatabaseSync(":memory:");
  fresh.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)");
  for (const f of fs.readdirSync("migrations").filter((x) => x.endsWith(".sql") && x < "0032").sort()) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
  const shape = () => JSON.stringify(fresh.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all());
  const before = shape();
  const up = fs.readFileSync("migrations/0032_support_tickets.sql", "utf8");
  fresh.exec(up);
  const after = shape();
  expect(after).not.toBe(before);
  fresh.exec(fs.readFileSync("docs/command/undo/0032_support_tickets.undo.sql", "utf8"));
  expect(shape()).toBe(before);
  fresh.exec(up);
  expect(shape()).toBe(after);
});
