// The school decides: parent links, members, classes and invitations.
import { beforeEach, describe, expect, it } from "vitest";
import { hashToken } from "../../src/lib/workforce";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any, sent: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();
const why = "checked the identity card";

async function call(who: any, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json", "cf-connecting-ip": "10.1.1.1", Authorization: `Bearer ${who.token}`, "X-Tenant-Slug": who.slug || "alpha" };
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
/** Somebody with an account who confirmed their email and belongs to no school. */
async function outsider(email: string) {
  const p = await addTeacher(env, B, email, "parent");
  await q("DELETE FROM memberships WHERE user_id=?", p.userId);
  await q("UPDATE platform_users SET email_verified_at='2026-01-01', full_name='Pat Parent' WHERE id=?", p.userId);
  for (const doc of ["privacy", "terms"]) await q("INSERT INTO legal_acceptances (id,user_id,document_id,document_version,accepted_at,acceptance_method) SELECT ?,?,?,'1.0','2026-01-01','test'", `la-${email}-${doc}`, p.userId, doc).catch(() => {});
  return p;
}
async function ask(p: any, ref = "ALPHA-001", school = A) {
  const id = `par-${p.userId}-${ref}`;
  await q("INSERT INTO parent_access_requests (id,tenant_id,user_id,child_reference,child_name,parent_name,relationship,created_at) VALUES (?,?,?,?,'Real Child','Pat Parent','mother','2026-01-01')", id, school.tenantId, p.userId, ref);
  return id;
}
const approve = (who: any, id: string, studentId = "kid1") => call(who, "POST", `/people/requests/${id}`, { decision: "approve", studentId, reason: why });
const children = async (p: any) => { const r = await call(p, "GET", "/portal/parent/children"); return r.status === 200 ? r.json.children.map((x: any) => x.id) : r.status; };

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw; sent = [];
  env.NOTIFICATIONS = { send: async (m: any) => { sent.push(m); } };
  A = { ...(await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" })), slug: "alpha" };
  B = { ...(await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" })), slug: "beta" };
  await q("INSERT INTO classes (id,tenant_id,name) VALUES ('p1',?,'P1'),('b1',?,'B1')", A.tenantId, B.tenantId);
  await q("INSERT INTO subjects (id,tenant_id,name) VALUES ('math',?,'Maths')", A.tenantId);
  await q("INSERT INTO students (id,tenant_id,first_name,last_name,admission_no,class_id) VALUES ('kid1',?,'Real','Child','ALPHA-001','p1'),('kid2',?,'Other','Child','ALPHA-002','p1'),('kidB',?,'Beta','Child','ALPHA-001','b1')", A.tenantId, A.tenantId, B.tenantId);
});

describe("a parent request", () => {
  it("opens exactly the approved child, and closes when the link is removed", async () => {
    const p = await outsider("pat@test.local");
    const id = await ask(p, "alpha-001");
    const list = (await call(A, "GET", "/people/requests")).json.requests;
    expect(list).toMatchObject([{ id, email: "pat@test.local", emailConfirmed: true, matches: [{ id: "kid1", name: "Real Child", className: "P1" }] }]);
    expect(list[0].matches).toHaveLength(1); // not the child of the other school
    expect(await children(p)).toBe(403);
    expect((await approve(A, id)).status).toBe(200);
    const mine = async () => (await call(p, "GET", "/access/parent-requests")).json.requests[0].status;
    expect(await mine()).toBe("approved");
    expect(await children(p)).toEqual(["kid1"]);
    expect((await call(p, "GET", "/portal/students/kid2/attendance")).status).toBe(403);
    for (const path of ["/students", "/people/requests", "/people/members", "/people/links"]) expect((await call(p, "GET", path)).status, path).toBe(403);
    expect(sent.at(-1)).toMatchObject({ type: "access_update", kind: "parent_approved", to: "pat@test.local" });
    expect(JSON.stringify(sent)).not.toMatch(/Real Child|ALPHA-001|identity card/);

    const [link] = (await call(A, "GET", "/people/links")).json.links;
    expect(link).toMatchObject({ status: "approved", childName: "Real Child", reason: why });
    expect((await call(A, "POST", `/people/links/${link.id}`, { action: "remove", reason: "court decision" })).status).toBe(200);
    expect(await children(p)).toBe(403); // same session, next request
    expect(await mine()).toBe("ended");
    expect((await one("SELECT status FROM memberships WHERE user_id=?", p.userId)).status).toBe("pending");
    // The school may approve again later.
    expect((await approve(A, await ask(p, "ALPHA-002"), "kid2")).status).toBe(200);
    expect(await children(p)).toEqual(["kid2"]);
    const log = db.prepare("SELECT action, metadata_json m FROM audit_logs WHERE tenant_id=? ORDER BY rowid").all(A.tenantId);
    for (const action of ["parent_access.approved", "parent_link.revoked", "membership.pending"]) expect(log.map((l: any) => l.action)).toContain(action);
    expect(JSON.stringify(log)).not.toContain("Real Child");
  });

  it("is refused with a reason that only the school sees", async () => {
    const p = await outsider("pat@test.local");
    const id = await ask(p, "NO-SUCH");
    expect((await call(A, "GET", "/people/requests")).json.requests[0].matches).toEqual([]);
    expect((await call(A, "POST", `/people/requests/${id}`, { decision: "reject" })).status).toBe(400);
    expect((await call(A, "POST", `/people/requests/${id}`, { decision: "reject", reason: "no child with this number" })).status).toBe(200);
    expect((await approve(A, id)).json.code).toBe("already_decided");
    const mine = await call(p, "GET", "/access/parent-requests");
    expect(mine.json.requests).toMatchObject([{ status: "rejected" }]);
    expect(mine.text + JSON.stringify(sent)).not.toContain("no child with");
    expect((await call(A, "GET", "/people/requests?status=decided")).json.requests).toMatchObject([{ reason: "no child with this number" }]);
    expect(count(db, "SELECT COUNT(*) c FROM memberships WHERE user_id='" + p.userId + "'")).toBe(0);
  });

  it("cannot be decided from another school, for another school's child, or by a teacher or parent", async () => {
    const p = await outsider("pat@test.local");
    const id = await ask(p);
    const teacher = await addTeacher(env, A, "t@test.local");
    expect((await approve(B, id, "kidB")).status).toBe(404);
    expect((await approve(A, id, "kidB")).status).toBe(404);
    expect((await approve(teacher, id)).status).toBe(403);
    expect((await approve(p, id)).status).toBe(403);
    expect((await one("SELECT status FROM parent_access_requests")).status).toBe("pending");
    expect(count(db, "SELECT COUNT(*) c FROM guardians")).toBe(0);
    expect((await call(B, "GET", "/people/requests")).json.requests).toEqual([]);
    expect((await call(B, "GET", "/people/students?q=Real")).json.students).toEqual([]);
  });

  it("is approved once when two administrators click together", async () => {
    const p = await outsider("pat@test.local");
    const id = await ask(p);
    const results = await Promise.all([approve(A, id), approve(A, id, "kid2")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(count(db, "SELECT COUNT(*) c FROM guardians WHERE link_status='approved'")).toBe(1);
  });

  it("needs a confirmed email, a second administrator for an own child, and no ended access", async () => {
    const p = await outsider("pat@test.local");
    const id = await ask(p);
    await q("UPDATE platform_users SET email_verified_at=NULL WHERE id=?", p.userId);
    expect((await approve(A, id)).json.code).toBe("email_not_confirmed");
    await q("UPDATE platform_users SET email_verified_at='2026-01-01'");
    const admin = await addTeacher(env, A, "adm@test.local", "admin");
    await q("UPDATE platform_users SET email_verified_at='2026-01-01' WHERE id=?", admin.userId);
    const own = await ask(admin);
    expect((await approve(admin, own)).json.code).toBe("own_request");
    expect((await approve(A, own)).status).toBe(200);
    expect((await one("SELECT role FROM memberships WHERE user_id=?", admin.userId)).role).toBe("admin"); // keeps the higher role
    await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('mx',?,?,'teacher','suspended')", A.tenantId, p.userId);
    expect((await approve(A, id)).json.code).toBe("membership_suspended");
    // A former teacher may come back as a parent only.
    expect((await call(A, "POST", `/people/members/${p.userId}/status`, { action: "restore", asParent: true, reason: "is only a parent now" })).json.status).toBe("pending");
    expect((await approve(A, id)).status).toBe(200);
    expect(await children(p)).toEqual(["kid1"]);
    expect((await call(p, "GET", "/students")).status).toBe(403);
  });

  it("tells the administrators at most once a day, and the parent the same answer for any reference", async () => {
    const p = await outsider("pat@test.local");
    const body = (ref: string) => ({ schoolSlug: "alpha", childReference: ref, childName: "X Y", parentName: "Pat Parent", relationship: "mother" });
    const pending = (await call(p, "GET", "/access/parent-requests")).json.legalPending;
    const accept = pending.map((d: any) => d.id);
    const first = await call(p, "POST", "/access/parent-requests", { ...body("ALPHA-001"), legalAcceptance: pending.map((d: any) => ({ documentId: d.id, version: d.version, accepted: true })) });
    const second = await call(p, "POST", "/access/parent-requests", { ...body("NOTHING"), legalAcceptance: pending.map((d: any) => ({ documentId: d.id, version: d.version, accepted: true })) });
    expect([first.status, accept.length >= 0]).toEqual([202, true]);
    expect(second.text).toBe(first.text);
    expect(sent.filter((m) => m.kind === "request_waiting")).toEqual([{ type: "access_update", to: "owner-a@test.local", kind: "request_waiting", schoolName: "Alpha", path: "/people" }]);
    expect((await call(A, "GET", "/people/summary")).json).toEqual({ waiting: 2 });
  });
});

it("an older contact opens nothing until the school approves it", async () => {
  const p = await outsider("old@test.local");
  await q("INSERT INTO memberships (id,tenant_id,user_id,role,status) VALUES ('mo',?,?,'parent','active')", A.tenantId, p.userId);
  await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,email) VALUES ('g1',?,'kid1','Old Parent','Old@Test.local'),('g2',?,'kid2','No Account','none@test.local')", A.tenantId, A.tenantId);
  expect(await children(p)).toEqual([]);
  expect((await call(A, "GET", "/people/links")).json.links).toMatchObject([{ id: "g1", status: "pending" }]);
  expect((await call(B, "POST", "/people/links/g1", { action: "approve", reason: why })).status).toBe(404);
  expect((await call(A, "POST", "/people/links/g2", { action: "approve", reason: why })).status).toBe(404);
  expect((await call(A, "POST", "/people/links/g1", { action: "approve", reason: why })).status).toBe(200);
  expect(await children(p)).toEqual(["kid1"]);
  // Deleting the contact closes the door as well.
  expect((await call(A, "DELETE", "/guardians/g1")).status).toBe(200);
  expect(await children(p)).toBe(403);
});

describe("members", () => {
  const status = (who: any, id: string, action: string) => call(who, "POST", `/people/members/${id}/status`, { action, reason: "a written reason" });

  it("lose access at the next request and get it back only by a decision", async () => {
    const t = await addTeacher(env, A, "t@test.local");
    expect((await call(t, "GET", "/academic/allocations")).status).toBe(200);
    expect((await call(A, "POST", `/people/members/${t.userId}/status`, { action: "suspend" })).status).toBe(400);
    for (const [action, code] of [["suspend", 403], ["restore", 200], ["revoke", 403], ["restore", 200]] as const) {
      expect((await status(A, t.userId, action)).status, action).toBe(200);
      expect((await call(t, "GET", "/academic/allocations")).status, action).toBe(code);
    }
    expect((await status(B, t.userId, "suspend")).status).toBe(404);
    const row = (await call(A, "GET", "/people/members?q=t@test")).json.members[0];
    expect(row).toMatchObject({ status: "active", reason: "a written reason", changedBy: expect.any(String) });
  });

  it("nobody changes their own access or that of somebody with more rights, and one administrator stays", async () => {
    const admin = await addTeacher(env, A, "adm@test.local", "admin");
    const t = await addTeacher(env, A, "t@test.local");
    const ownerId = (await one("SELECT user_id u FROM memberships WHERE tenant_id=? AND role='owner'", A.tenantId)).u;
    expect((await status(A, ownerId, "revoke")).json.code).toBe("own_access");
    expect((await status(admin, ownerId, "suspend")).json.code).toBe("grant_refused");
    expect((await status(t, admin.userId, "suspend")).status).toBe(403);
    // Both remove each other at once: one of them must stay.
    const second = await addTeacher(env, A, "own2@test.local", "owner");
    await status(A, admin.userId, "revoke");
    await Promise.all([status(A, second.userId, "revoke"), status(second, ownerId, "revoke")]);
    expect(count(db, `SELECT COUNT(*) c FROM memberships WHERE tenant_id='${A.tenantId}' AND role='owner' AND status='active'`)).toBeGreaterThanOrEqual(1);
  });

  it("a teacher reaches a class only while it is assigned", async () => {
    const t = await addTeacher(env, A, "t@test.local"), other = await addTeacher(env, A, "o@test.local"), p = await addTeacher(env, A, "p@test.local", "parent");
    const assign = (id: string, extra: object = {}) => call(A, "POST", `/people/members/${id}/classes`, { classId: "p1", subjectId: "math", reason: "new timetable", ...extra });
    expect((await call(t, "GET", "/students")).json.students).toEqual([]);
    expect((await assign(t.userId, { classId: "b1" })).status).toBe(404);
    expect((await assign(p.userId)).status).toBe(409);
    expect((await assign(t.userId)).status).toBe(201);
    expect((await call(t, "GET", "/students")).json.students).toHaveLength(2);
    expect((await assign(other.userId)).json.code).toBe("has_teacher");
    expect((await assign(other.userId, { replace: true })).status).toBe(201);
    expect((await call(t, "GET", "/students")).json.students).toEqual([]);
    const { assigned } = (await call(A, "GET", `/people/members/${other.userId}/classes`)).json;
    expect((await call(A, "POST", `/people/members/${other.userId}/classes/${assigned[0].id}/remove`, { reason: "left the class" })).status).toBe(200);
    expect((await call(other, "GET", "/students")).json.students).toEqual([]);
    expect((await call(A, "POST", "/academic/allocations", { classId: "p1", subjectId: "math" })).status).toBe(409);
    expect((await call(t, "POST", `/people/members/${t.userId}/classes`, { classId: "p1", subjectId: "math", reason: "for myself" })).status).toBe(403);
  });
});

describe("an invitation", () => {
  const invite = (body: object) => call(A, "POST", "/workforce/invitations", body);
  const hash = async (id: string) => (await one("SELECT token_hash h FROM staff_invitations WHERE id=?", id)).h;

  it("sent again gets a new link, and the old one stops", async () => {
    const { id } = (await invite({ email: "New@Test.local", roleCode: "teacher" })).json;
    const old = sent.at(-1).token;
    expect(await hash(id)).toBe(await hashToken(old));
    await q("UPDATE staff_invitations SET status='expired', expires_at='2020-01-01' WHERE id=?", id);
    const again = await call(A, "POST", `/workforce/invitations/${id}/resend`, {});
    expect(again.json).toMatchObject({ sentTo: "new@test.local" });
    expect(again.text).not.toContain(sent.at(-1).token);
    expect(sent.at(-1).token).not.toBe(old);
    expect(await hash(id)).toBe(await hashToken(sent.at(-1).token));
    expect(count(db, "SELECT COUNT(*) c FROM staff_invitations WHERE status='pending' AND expires_at > datetime('now')")).toBe(1);
    expect((await call(B, "POST", `/workforce/invitations/${id}/resend`, {})).status).toBe(404);
  });

  it("is the only open one for an address, and is never for a parent", async () => {
    const a = (await invite({ email: "x@test.local", roleCode: "teacher" })).json.id;
    const b = (await invite({ email: "x@test.local", roleCode: "bursar" })).json.id;
    expect((await one("SELECT status FROM staff_invitations WHERE id=?", a)).status).toBe("revoked");
    expect((await call(A, "POST", `/workforce/invitations/${a}/resend`, {})).status).toBe(409);
    await call(A, "POST", `/workforce/invitations/${b}/revoke`, {});
    expect((await call(A, "POST", `/workforce/invitations/${b}/resend`, {})).status).toBe(409);
    for (const roleCode of ["parent", "guardian", "student"]) expect((await invite({ email: "y@test.local", roleCode })).json.code, roleCode).toBe("not_a_staff_role");
  });
});
