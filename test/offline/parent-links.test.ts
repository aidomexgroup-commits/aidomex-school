// The school's review of parent links: every approval is somebody's decision.
import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const why = "checked the identity card";
async function call(who: any, method: string, path: string, body?: any) {
  const res = await workerFetch(env, `http://localhost/api${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}`, "X-Tenant-Slug": who.slug || "alpha" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
/** An older contact of kid n, with an account but no decision. */
async function contact(school: any, n: number, o: { account?: boolean; confirmed?: boolean } = {}) {
  const t = school.slug[0], email = `${t}-parent${n}@test.local`;
  await q("INSERT INTO students (id,tenant_id,first_name,last_name,admission_no) VALUES (?,?,?,'Child',?)", `${t}kid${n}`, school.tenantId, `Kid${n}`, `${t}-00${n}`);
  await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,email,phone) VALUES (?,?,?,?,?,'+256700000000')", `${t}g${n}`, school.tenantId, `${t}kid${n}`, `Parent ${n}`, email);
  if (o.account === false) return null;
  const p = await addTeacher(env, school, email, "parent");
  if (o.confirmed !== false) await q("UPDATE platform_users SET email_verified_at='2026-01-01' WHERE id=?", p.userId);
  return p;
}
const list = async (who = A, status = "waiting") => (await call(who, "GET", `/people/links?status=${status}`)).json;
const approveAll = (who: any, ids: string[], reason: any = why) => call(who, "POST", "/people/links/approve", { ids, reason });
const decisions = () => count(db, "SELECT COUNT(*) AS c FROM audit_logs WHERE action LIKE 'parent_link.%'");

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
});

describe("the review list", () => {
  it("shows both sides of each link and counts them, for the own school only", async () => {
    await contact(A, 1); await contact(A, 2, { confirmed: false }); await contact(A, 3, { account: false }); await contact(B, 1);
    const { links, counts } = await list();
    expect(counts).toEqual({ waiting: 2, approved: 0, closed: 0, noAccount: 1 });
    expect(links).toMatchObject([
      { id: "ag1", parentName: "Parent 1", email: "a-parent1@test.local", phone: "+256700000000", childName: "Kid1 Child", admissionNo: "a-001", status: "pending", emailConfirmed: true },
      { id: "ag2", emailConfirmed: false },
    ]);
    expect((await call(A, "GET", "/people/links?status=everything")).status).toBe(400);
    expect((await call(A, "GET", "/people/links?status=constructor")).status).toBe(400);
    expect(decisions()).toBe(0); // looking approves nothing
  });

  it("moves a link through its states and keeps every step", async () => {
    const p = (await contact(A, 1))!;
    expect((await call(A, "POST", "/people/links/ag1", { action: "remove", reason: "" })).status).toBe(400);
    expect((await call(A, "POST", "/people/links/ag1", { action: "remove", reason: "not known here" })).status).toBe(200);
    expect(await list(A, "closed")).toMatchObject({ links: [{ status: "rejected", reason: "not known here", decidedBy: "Admin Alpha" }], counts: { waiting: 0, closed: 1 } });
    for (const action of ["approve", "remove"]) expect((await call(A, "POST", "/people/links/ag1", { action, reason: why })).status).toBe(409);
    await contact(A, 2);
    await call(A, "POST", "/people/links/ag2", { action: "approve", reason: why });
    await call(A, "POST", "/people/links/ag2", { action: "remove", reason: "approved by mistake" });
    const { history } = (await call(A, "GET", "/people/links/ag2/history")).json;
    expect(history.map((h: any) => [h.action, h.reason, h.by])).toEqual([["parent_link.approved", why, "Admin Alpha"], ["parent_link.revoked", "approved by mistake", "Admin Alpha"]]);
    expect((await call(B.token && { ...B }, "GET", "/people/links/ag2/history")).status).toBe(404);
    expect((await call(p, "GET", "/portal/parent/children")).json.children ?? []).toEqual([]);
  });
});

describe("approving several", () => {
  it("approves exactly the ticked ones, each with its own record", async () => {
    const p1 = (await contact(A, 1))!; await contact(A, 2); await contact(A, 3);
    const res = await approveAll(A, ["ag1", "ag2", "ag1"]);
    expect(res.json).toMatchObject({ approved: 2, results: [{ id: "ag1", ok: true }, { id: "ag2", ok: true }] });
    expect((await list()).links.map((l: any) => l.id)).toEqual(["ag3"]);
    expect(db.prepare("SELECT target_id AS id, actor_user_id AS by, json_extract(metadata_json,'$.reason') AS reason, json_extract(metadata_json,'$.decidedTogether') AS n FROM audit_logs WHERE action='parent_link.approved' ORDER BY rowid").all())
      .toEqual(["ag1", "ag2"].map((id) => ({ id, by: A.userId, reason: why, n: 2 })));
    expect((await call(p1, "GET", "/portal/parent/children")).json.children.map((k: any) => k.id)).toEqual(["akid1"]);
  });

  it("says which ones it could not approve, and never touches another school", async () => {
    await contact(A, 1); await contact(A, 2, { confirmed: false }); await contact(B, 1);
    const { json } = await approveAll(A, ["ag1", "ag2", "bg1", "nothing"]);
    expect(json.approved).toBe(1);
    expect(json.results.map((r: any) => [r.id, r.ok, r.code])).toEqual([["ag1", true, undefined], ["ag2", false, "email_not_confirmed"], ["bg1", false, "not_found"], ["nothing", false, "not_found"]]);
    expect((await list({ ...B, slug: "beta" })).counts.waiting).toBe(1);
  });

  it("needs a list, a reason and the right person", async () => {
    await contact(A, 1);
    for (const [ids, reason] of [[[], why], [["ag1"], ""], [Array.from({ length: 51 }, (_, i) => `x${i}`), why], ["all", why]] as any) expect((await approveAll(A, ids, reason)).status).toBe(400);
    for (const role of ["teacher", "bursar", "parent", "staff"]) expect((await approveAll(await addTeacher(env, A, `${role}@r.test`, role), ["ag1"])).status, role).toBe(403);
    expect(decisions()).toBe(0);
  });

  it("decides once when two people act together", async () => {
    await contact(A, 1);
    const admin = await addTeacher(env, A, "admin@test.local", "admin");
    const all = await Promise.all([approveAll(A, ["ag1"]), approveAll(admin, ["ag1"]), call(admin, "POST", "/people/links/ag1", { action: "remove", reason: "not known here" })]);
    const won = all.slice(0, 2).reduce((n, r) => n + r.json.approved, 0) + (all[2].status === 200 ? 1 : 0);
    // Removing after an approval is a new decision, so there is one record for each success.
    expect(won).toBeGreaterThan(0); expect(decisions()).toBe(won);
    expect(count(db, "SELECT COUNT(*) AS c FROM audit_logs WHERE action='parent_link.approved'")).toBeLessThanOrEqual(1);
  });
});

it("deleting a contact keeps the decision in the records", async () => {
  await contact(A, 1); await approveAll(A, ["ag1"]);
  expect((await call(A, "DELETE", "/guardians/ag1")).status).toBe(200);
  const m = JSON.parse((db.prepare("SELECT metadata_json AS m FROM audit_logs WHERE action='guardian.deleted'").get() as any).m);
  expect(m).toMatchObject({ studentId: "akid1", linkStatus: "approved", decidedBy: A.userId, reason: why });
});

it("the counting query only reads, and counts right", async () => {
  await contact(A, 1); await contact(A, 2); await contact(A, 3, { account: false }); await contact(B, 1);
  await approveAll(A, ["ag1"]); await call(A, "POST", "/people/links/ag2", { action: "remove", reason: "not known here" });
  const sql = fs.readFileSync("scripts/parent-link-impact.sql", "utf8").replace(/--.*$/gm, "");
  expect(sql).not.toMatch(/\b(insert|update|delete|drop|alter|create|replace|pragma|attach)\b/i);
  const [all, each] = sql.split(";").filter((s) => s.trim());
  expect(db.prepare(all).get()).toEqual({ total_contacts: 4, total_links: 3, waiting_for_a_decision: 1, approved: 1, rejected: 1, removed_later: 0, invalid_without_learner: 0, contacts_without_account: 1, affected_schools: 1 });
  expect(db.prepare(each).all()).toEqual([{ school_id: B.tenantId, waiting_for_a_decision: 1 }]);
});
