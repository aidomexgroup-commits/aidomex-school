// Monitoring: off by default, no personal details, limits, 30 days, error references.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { PAGES, pagePattern, scrubMessage, scrubSource } from "../../shared/rum.js";
import { createSession } from "../../src/lib/session";
import { checkLimits, deleteOld } from "../../src/lib/monitoring";
import { totp } from "../../src/lib/totp";
import { count, createTestEnv, provisionSchool, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
let env: any, db: any, A: any, sent: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();

async function call(who: any, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": "10.9.8.7", "cf-ipcountry": "UG" };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.slug) headers["X-Tenant-Slug"] = who.slug;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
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
  expect(res.status).toBe(200);
  return { userId: id, token, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const visitor = (n: number) => n.toString(16).padStart(16, "0");
const batch = (events: any[], n = 1, extra: object = {}) => ({ release: "2026-12-23-abc1234", device: "phone", browser: "Chrome", visitor: visitor(n), events, ...extra });
const view = (extra: object = {}) => ({ kind: "view", page: "/fees", load: 1200, lcp: 1500, inp: 80, cls: 0.01, calls: 10, ...extra });
const send = (body: any) => call(null, "POST", "/public/rum", body);
const rows = () => count(db, "SELECT COUNT(*) c FROM rum_events");
const good = { on: true, sample: 50, lcp: 4000, inp: 500, errors: 5, api: 2, minViews: 20 };

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; sent = [];
  env.NOTIFICATIONS = { send: async (m: any) => { sent.push(m); } };
  A = { ...(await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" })), slug: "alpha" };
});
const turnOn = () => q("UPDATE monitor_settings SET is_on = 1");

describe("what is collected", () => {
  it("is nothing until an owner turns it on", async () => {
    expect((await call(null, "GET", "/public/rum")).json).toEqual({ on: false, sample: 50 });
    expect((await send(batch([view()]))).status).toBe(204);
    expect(rows()).toBe(0);
    await turnOn();
    await send(batch([view()]));
    expect(rows()).toBe(1);
    expect(await one("SELECT country, page, device FROM rum_events")).toEqual({ country: "UG", page: "/fees", device: "phone" });
  });

  it("holds no personal details, whatever a browser sends", async () => {
    await turnOn();
    const secret = "Nakato";
    await send(batch([
      view({ page: `/schools/${secret}`, user: secret, title: secret }),
      { kind: "error", page: `/report-card/${secret}?x=1`, name: secret, message: `${secret} ${secret}@mail.test`, source: `https://x.test/${secret}` },
      { kind: "error", page: "/fees", name: "TypeError", message: `Cannot read properties of undefined (reading '${secret}')`, source: "index-a1.js:12:7" },
      { kind: "api", page: "/fees", route: `GET /api/students/${secret}`, status: 500, duration: 5 },
      { kind: "api", page: "/fees", route: "GET /api/students/:id", status: 500, duration: 5 },
    ], 1, { email: `${secret}@mail.test`, school: secret }));
    const all = JSON.stringify(db.prepare("SELECT * FROM rum_events").all());
    expect(rows()).toBe(5);
    expect(all).not.toMatch(/Nakato|10\.9\.8\.7|@/);
    expect(all).toContain("GET /api/students/:id");
    expect(all).toContain("index-a1.js:12:7");
    const columns = db.prepare("SELECT name FROM pragma_table_info('rum_events')").all().map((c: any) => c.name).join(" ");
    expect(columns).not.toMatch(/user|tenant|school|email|ip|url/);
  });

  it("is dropped quietly when it is wrong or too large", async () => {
    await turnOn();
    for (const bad of ["not json", "", batch([]), batch([view()], 1, { visitor: "me@test" }), batch([view({ lcp: -1 })]), batch([{ kind: "note", page: "/" }]), "x".repeat(70_000), batch(Array(51).fill(view()))]) {
      expect((await send(bad)).status).toBe(204);
    }
    expect(rows()).toBe(0);
  });

  it("uses patterns for every page, and hides quoted text", () => {
    const app = fs.readFileSync("client/src/App.tsx", "utf8");
    const paths = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*" && !p.startsWith("/command"));
    expect([...PAGES].sort()).toEqual([...paths].sort());
    expect(pagePattern("/schools/green-hill/login?next=/x")).toBe("/schools/:slug/login");
    expect(pagePattern("/report-card/rc_123")).toBe("/report-card/:id");
    expect(pagePattern("/secret/child")).toBe("other");
    expect(scrubMessage("SyntaxError", 'Unexpected token, "Mary Nakato" is not valid JSON')).toBe("");
    expect(scrubMessage("TypeError", "x is undefined for \"Mary")).not.toContain("Mary");
    expect(scrubMessage("TypeError", "bad mary@test.com 0772123456 https://a.b/c")).toBe("bad … # …");
    expect(scrubSource("at f (https://www.bigschools.space/assets/index-Ab1.js?token=abc:3:44)")).toBe("index-Ab1.js:3:44");
    expect(scrubSource("at https://other.site/x.js:1:1")).toBe("");
  });

  it("is deleted after 30 days", async () => {
    await turnOn();
    await send(batch([view(), view()]));
    await q("UPDATE rum_events SET at = ? WHERE id = 1", new Date(Date.now() - 31 * 86400_000).toISOString());
    await deleteOld(env);
    expect(rows()).toBe(1);
  });
});

describe("the numbers", () => {
  it("are correct percentiles, rates and people, with the sample size", async () => {
    await turnOn();
    const agent = await staff("mona", "monitoring");
    expect((await call(agent, "GET", "/command/monitoring")).json).toMatchObject({ total: null, slowPages: [], errors: [], health: { views: 0, enough: false } });
    for (let i = 1; i <= 8; i++) await send(batch([view({ lcp: i * 1000, page: i <= 5 ? "/fees" : "/students" })], i));
    await send(batch([{ kind: "error", page: "/fees", name: "TypeError", message: "x is not a function", source: "a.js:1:1", ref: "E-ABCDEFGH" }, { kind: "api", page: "/fees", route: "GET /api/students", status: 503, duration: 9 }], 1));
    await send(batch([{ kind: "error", page: "/fees", name: "TypeError", message: "x is not a function", source: "a.js:1:1" }, { kind: "api", page: "/fees", route: "GET /api/students", status: 200, duration: 5000 }], 2));
    const d = (await call(agent, "GET", "/command/monitoring?range=24h")).json;
    expect(d.total).toMatchObject({ views: 8, people: 8, lcp: 6000, errors: 2, errorPeople: 2, errorPercent: 25, calls: 80, apiFailed: 1, apiSlow: 1, apiFailPercent: 1.3 });
    expect(d.slowPages).toMatchObject([{ key: "/fees", lcp: 4000, lcpViews: 5 }]);
    expect(d.errors).toMatchObject([{ name: "TypeError", people: 2, times: 2, ref: "E-ABCDEFGH" }]);
    expect(d.trend.reduce((n: number, t: any) => n + t.views, 0)).toBe(8);
    expect(d.countries).toMatchObject([{ key: "UG", views: 8 }]);
    expect(JSON.stringify(d)).not.toContain(visitor(1));
    expect((await call(agent, "GET", "/command/monitoring?range=all")).status).toBe(400);
    expect((await call(agent, "GET", "/command/monitoring/errors/e-abcdefgh")).json.error).toMatchObject({ page: "/fees", source: "a.js:1:1" });
    expect((await call(agent, "PUT", "/command/monitoring/settings", good)).status).toBe(403);
    expect((await call(await staff("mod", "moderator"), "GET", "/command/monitoring")).status).toBe(403);
    expect((await call(A, "GET", "/command/monitoring")).status).toBe(403);
  });

  it("alert once when a limit is passed, and end when it is normal again", async () => {
    const owner = await staff("boss", "owner");
    expect((await call(owner, "PUT", "/command/monitoring/settings", { ...good, lcp: 1 })).status).toBe(400);
    expect((await call(owner, "PUT", "/command/monitoring/settings", { ...good, minViews: 10 })).status).toBe(200);
    for (let i = 0; i < 9; i++) await send(batch([view({ lcp: 9000 })], i));
    await checkLimits(env);
    expect(sent).toEqual([]); // too few page views to judge
    await send(batch([view({ lcp: 9000 })], 10));
    await checkLimits(env); await checkLimits(env);
    expect(sent).toEqual([{ type: "monitor_alert", to: "boss@test.local", measure: "lcp", value: 9000, max: 4000, views: 10 }]);
    expect((await call(owner, "GET", "/command/monitoring")).json.alerts).toMatchObject([{ measure: "lcp", endedAt: null }]);
    await q("UPDATE rum_events SET lcp_ms = 1000");
    await checkLimits(env);
    expect((await one("SELECT ended_at e FROM monitor_alerts")).e).toBeTruthy();
    const { default: worker } = await import("../../src/index");
    const mails: any[] = [];
    env.EMAIL.send = async (m: any) => { mails.push(m); return { messageId: "m" }; };
    await worker.queue({ messages: [{ body: sent[0], ack: () => {}, retry: () => { throw new Error("retry"); } }] } as any, env);
    expect(JSON.stringify(mails)).toContain("/command/monitoring");
    await worker.scheduled(null, env);
    expect((await one("SELECT checked_at c FROM monitor_settings")).c).toBeTruthy();
  });
});

describe("an error in a ticket", () => {
  const fault = { release: "r1", device: "computer", browser: "Firefox", event: { kind: "error", page: "/fees", name: "TypeError", message: "Cannot read 'Mary'", source: "a.js:9:9", ref: "E-ZZZZ2222" } };
  const ticket = { subject: "It broke", category: "fault", message: "The page broke" };

  it("is found by the agent, even when the person is not measured", async () => {
    const made = (await call(A, "POST", "/support/tickets", { ...ticket, fault })).json;
    const agent = await staff("ann", "support");
    const seen = (await call(agent, "GET", `/command/tickets/${made.id}`)).json;
    expect(seen.fault).toMatchObject({ ref: "E-ZZZZ2222", page: "/fees", source: "a.js:9:9", browser: "Firefox" });
    expect(seen.fault.message).not.toContain("Mary");
    expect((await call(agent, "GET", "/command/tickets?q=e-zzzz2222")).json.tickets).toHaveLength(1);
    // It is not part of the measured sample.
    expect((await call(agent, "GET", "/command/monitoring")).json).toMatchObject({ total: null, errors: [] });
  });

  it("counts once when it was measured too, in either order", async () => {
    await turnOn();
    const agent = await staff("ann", "support");
    const measured = (ref: string) => send(batch([{ ...fault.event, ref }]));
    const attached = (ref: string) => call(A, "POST", "/support/tickets", { ...ticket, fault: { ...fault, event: { ...fault.event, ref } } });
    await attached("E-AAAA2222"); await measured("E-AAAA2222");
    await measured("E-BBBB2222"); await attached("E-BBBB2222");
    expect(rows()).toBe(2);
    expect((await call(agent, "GET", "/command/monitoring")).json.errors).toMatchObject([{ times: 2, people: 1 }]);
  });

  it("never stops a ticket when it is wrong", async () => {
    for (const bad of ["x", { event: 1 }, { ...fault, event: { ...fault.event, ref: "<script>" } }]) {
      const res = await call(A, "POST", "/support/tickets", { ...ticket, fault: bad });
      expect(res.status, res.text).toBe(201);
    }
    expect(count(db, "SELECT COUNT(*) c FROM support_tickets WHERE error_ref IS NOT NULL")).toBe(0);
  });
});

it("answers name the route and never an id", async () => {
  expect((await call(A, "GET", "/students/some-child-id")).headers.get("x-route")).toBe("GET /api/students/:id");
});

it("migration 0034 can be undone and applied again", () => {
  const fresh = new DatabaseSync(":memory:");
  fresh.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)");
  for (const f of fs.readdirSync("migrations").filter((x) => x.endsWith(".sql") && x < "0034").sort()) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
  const shape = () => JSON.stringify([fresh.prepare("SELECT type,name FROM sqlite_master ORDER BY type,name").all(), fresh.prepare("SELECT name,type FROM pragma_table_info('support_tickets')").all()]);
  const before = shape();
  const up = fs.readFileSync("migrations/0034_monitoring.sql", "utf8");
  fresh.exec(up);
  const after = shape();
  fresh.exec(fs.readFileSync("docs/command/undo/0034_monitoring.undo.sql", "utf8"));
  expect(shape()).toBe(before);
  fresh.exec(up);
  expect(shape()).toBe(after);
});
