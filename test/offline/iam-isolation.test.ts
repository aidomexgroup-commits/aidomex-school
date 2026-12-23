// Two schools, one set of rules: nobody reaches another school, another class,
// another family's child, or rights they were not given.
import fs from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { POLICY } from "../../src/lib/access-policy";
import { signToken } from "../../src/lib/auth";
import { createSession } from "../../src/lib/session";
import { addTeacher, count, createTestEnv, deviceHeaders, provisionSchool, registerDevice, workerFetch } from "./harness";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
const LEGAL = { accepted: true, documents: [{ id: "terms", version: "1.0" }, { id: "privacy", version: "1.0" }] };

let env: any, db: any, A: any, B: any, parent: any, teacher: any, sent: any[];
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();

async function call(token: string | null, slug: string | null, method: string, path: string, body?: any) {
  const headers: any = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (slug) headers["X-Tenant-Slug"] = slug;
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* html or empty */ }
  return { status: res.status, json, text };
}
const status = async (...a: Parameters<typeof call>) => (await call(...a)).status;

/** Same letters, other prefix, for each school: a_kid1 / b_kid1 and so on. */
async function seed(p: string, tenantId: string) {
  await q("INSERT INTO classes (id,tenant_id,name) VALUES (?,?,'P1'),(?,?,'P2')", `${p}_c1`, tenantId, `${p}_c2`, tenantId);
  await q("INSERT INTO subjects (id,tenant_id,name) VALUES (?,?,'Maths')", `${p}_s1`, tenantId);
  for (const n of [1, 2]) {
    await q("INSERT INTO students (id,tenant_id,first_name,last_name,class_id) VALUES (?,?,?,?,?)", `${p}_kid${n}`, tenantId, `${p.toUpperCase()}-Kid${n}`, "Private", `${p}_c${n}`);
    await q("INSERT INTO attendance (id,tenant_id,student_id,class_id,date,status) VALUES (?,?,?,?,'2026-12-01','absent')", `${p}_at${n}`, tenantId, `${p}_kid${n}`, `${p}_c${n}`);
    await q("INSERT INTO invoices (id,tenant_id,student_id,reference,amount) VALUES (?,?,?,?,500)", `${p}_inv${n}`, tenantId, `${p}_kid${n}`, `R${n}`);
    await q("INSERT INTO payment_intents (id,tenant_id,invoice_id,amount,channel) VALUES (?,?,?,500,'card')", `${p}_pi${n}`, tenantId, `${p}_inv${n}`);
    await q("INSERT INTO receipts (id,tenant_id,payment_intent_id,receipt_no,amount) VALUES (?,?,?,?,500)", `${p}_rcp${n}`, tenantId, `${p}_pi${n}`, `${p}-RC${n}`);
    await q("INSERT INTO report_cards (id,tenant_id,student_id,class_id,status) VALUES (?,?,?,?,'published')", `${p}_rc${n}`, tenantId, `${p}_kid${n}`, `${p}_c${n}`);
    await q("INSERT INTO assessments (id,tenant_id,title,class_id,subject_id,status) VALUES (?,?,'Exam',?,?,'open')", `${p}_as${n}`, tenantId, `${p}_c${n}`, `${p}_s1`);
    await q("INSERT INTO courses (id,tenant_id,title,class_id) VALUES (?,?,'Course',?)", `${p}_co${n}`, tenantId, `${p}_c${n}`);
    await q("INSERT INTO assignments (id,tenant_id,course_id,title) VALUES (?,?,?,'Homework')", `${p}_hw${n}`, tenantId, `${p}_co${n}`);
  }
}

const link = (id: string, tenantId: string, studentId: string, userId: string | null, state: string, email: string | null = null) =>
  q("INSERT INTO guardians (id,tenant_id,student_id,full_name,email,user_id,link_status) VALUES (?,?,?,'Guardian',?,?,?)", id, tenantId, studentId, email, userId, state);

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  sent = [];
  env.NOTIFICATIONS.send = async (m: any) => { sent.push(m); };
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  await seed("a", A.tenantId);
  await seed("b", B.tenantId);
  parent = await addTeacher(env, A, "parent@test.local", "parent");
  teacher = await addTeacher(env, A, "teacher@test.local", "teacher");
  await link("a_g1", A.tenantId, "a_kid1", parent.userId, "approved");
  await q("INSERT INTO class_subjects (id,tenant_id,class_id,subject_id,teacher_user_id) VALUES ('a_cs1',?,'a_c1','a_s1',?)", A.tenantId, teacher.userId);
});

const guarded = Object.entries(POLICY)
  .filter(([, r]) => r.kind === "permission" || r.kind === "member")
  .map(([key, rule]) => ({ key, rule, method: key.split(" ")[0], path: key.split(" ")[1].replace(/^\/api/, "").replace(/:[a-zA-Z]+/g, "a_kid2") }));

/** Calls every school route and returns those that did not answer with one of the statuses. */
async function sweep(token: string | null, slug: string, wanted: number[], routes = guarded) {
  const wrong: string[] = [];
  for (const r of routes) {
    const s = await status(token, slug, r.method, r.path, r.method === "GET" ? undefined : {});
    if (!wanted.includes(s)) wrong.push(`${r.key} -> ${s}`);
  }
  return wrong;
}

describe("every protected route", () => {
  it("refuses a visitor", async () => {
    expect(guarded.length).toBeGreaterThan(200);
    expect(await sweep(null, "alpha", [401])).toEqual([]);
  });

  it("refuses the owner of another school", async () => {
    expect(await sweep(B.token, "alpha", [403])).toEqual([]);
  });

  it("refuses suspended, revoked, pending and invited members on their next request", async () => {
    expect(await status(A.token, "alpha", "GET", "/students")).toBe(200);
    for (const s of ["suspended", "revoked", "pending", "invited"]) {
      await q("UPDATE memberships SET status=? WHERE user_id=?", s, A.userId);
      expect(await sweep(A.token, "alpha", [403], s === "suspended" ? guarded : guarded.slice(0, 40)), s).toEqual([]);
    }
  });

  it("refuses a parent wherever no family permission is listed", async () => {
    const staffOnly = guarded.filter((r) => r.rule.kind === "permission" && !r.rule.anyOf.includes("portal.parent") && !r.rule.anyOf.includes("self.read"));
    expect(staffOnly.length).toBeGreaterThan(150);
    expect(await sweep(parent.token, "alpha", [403], staffOnly)).toEqual([]);
  });

  it("never shows one school's records to the owner of another through an id", async () => {
    const ids = ["kid1", "c1", "s1", "inv1", "rc1", "as1", "pi1", "co1", "hw1", "g1"].map((x) => `a_${x}`);
    const leaks: string[] = [];
    for (const r of guarded.filter((x) => x.method === "GET")) {
      for (const id of r.key.includes(":") ? ids : [""]) {
        const path = r.key.split(" ")[1].replace(/^\/api/, "").replace(/:[a-zA-Z]+/g, id);
        const res = await call(B.token, "beta", "GET", `${path}?studentId=a_kid1&classId=a_c1&assessmentId=a_as1&courseId=a_co1`);
        if (/A-Kid|a-RC|a_(at|rcp|g)\d/.test(res.text)) leaks.push(`${r.key} ${id}`);
      }
    }
    expect(leaks).toEqual([]);
  });
});

describe("sign-in state", () => {
  it("rejects disabled accounts, closed schools and tokens without a session", async () => {
    const old = await signToken(env, { sub: A.userId, email: A.email, name: "x", platformAdmin: true } as any, "7d");
    expect(await status(old, "alpha", "GET", "/students")).toBe(401);
    await q("UPDATE tenants SET status='suspended' WHERE id=?", B.tenantId);
    expect(await status(B.token, "beta", "GET", "/students")).toBe(403);
    await q("UPDATE platform_users SET status='suspended' WHERE id=?", A.userId);
    expect(await status(A.token, "alpha", "GET", "/students")).toBe(401);
  });

  it("limits password guessing", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = await status(null, null, "POST", "/auth/login", { email: "nobody@test.local", password: "wrong-pass" });
    expect(last).toBe(429);
  });

  it("does not let a platform operator read a school without a membership", async () => {
    await q("INSERT INTO platform_users (id,email,password_hash,full_name,is_platform_admin) VALUES ('op','op@test.local','','Op',1)");
    const s = await createSession(env, { id: "op", email: "op@test.local", fullName: "Op", isPlatformAdmin: true }, { tenantSlug: "alpha" });
    expect(await status(s.token, "alpha", "GET", "/students")).toBe(403);
  });
});

describe("parents", () => {
  it("see approved children only", async () => {
    const kids = await call(parent.token, "alpha", "GET", "/portal/parent/children");
    expect(kids.json.children.map((c: any) => c.id)).toEqual(["a_kid1"]);
    expect(await status(parent.token, "alpha", "GET", "/portal/students/a_kid1/attendance")).toBe(200);
    for (const other of ["a_kid2", "b_kid1"]) {
      expect(await status(parent.token, "alpha", "GET", `/portal/students/${other}/attendance`)).toBe(403);
      expect(await status(parent.token, "alpha", "GET", `/portal/parent/reports?studentId=${other}`)).toBe(403);
    }
    const inv = await call(parent.token, "alpha", "GET", "/portal/parent/invoices");
    expect(inv.json.invoices.map((i: any) => i.id)).toEqual(["a_inv1"]);
    expect(await status(parent.token, "alpha", "GET", "/payments/intents/a_pi1")).toBe(200);
    expect(await status(parent.token, "alpha", "GET", "/payments/intents/a_pi2")).toBe(404);
    const homework = await call(parent.token, "alpha", "GET", "/lms/assignments");
    expect(homework.json.assignments.map((a: any) => a.id)).toEqual(["a_hw1"]);
  });

  it("see nobody through a matching email or a link that is not approved", async () => {
    await link("a_g2", A.tenantId, "a_kid2", null, "approved", "parent@test.local");
    for (const s of ["pending", "rejected", "removed"]) {
      await q("UPDATE guardians SET link_status=? WHERE id='a_g1'", s);
      expect((await call(parent.token, "alpha", "GET", "/portal/parent/children")).json.children ?? []).toEqual([]);
      expect(await status(parent.token, "alpha", "GET", "/portal/students/a_kid1/attendance")).toBe(403);
    }
  });

  it("cannot hand in homework for, or pay for, another child", async () => {
    expect([403, 404]).toContain(await status(parent.token, "alpha", "POST", "/lms/submissions", { assignmentId: "a_hw2", studentId: "a_kid2" }));
    expect([403, 404]).toContain(await status(parent.token, "alpha", "POST", "/payments/intents", { invoiceId: "a_inv2", amount: 500, channel: "card" }));
    expect(count(db, "SELECT COUNT(*) c FROM assignment_submissions")).toBe(0);
    expect(count(db, "SELECT COUNT(*) c FROM payment_intents")).toBe(4);
  });
});

describe("teachers", () => {
  it("see and change assigned classes only", async () => {
    const list = await call(teacher.token, "alpha", "GET", "/students");
    expect(list.json.students.map((s: any) => s.id)).toEqual(["a_kid1"]);
    expect(await status(teacher.token, "alpha", "GET", "/students/a_kid1")).toBe(200);
    expect(await status(teacher.token, "alpha", "GET", "/students/a_kid2")).toBe(403);
    expect(await status(teacher.token, "alpha", "GET", "/students/b_kid1")).toBe(404);
    expect(await status(teacher.token, "alpha", "POST", "/attendance", { studentId: "a_kid1", classId: "a_c1", date: "2026-12-02", status: "present" })).toBeLessThan(300);
    expect(await status(teacher.token, "alpha", "POST", "/attendance", { studentId: "a_kid2", classId: "a_c2", date: "2026-12-02", status: "present" })).toBe(403);
    expect(await status(teacher.token, "alpha", "POST", "/attendance", { studentId: "b_kid1", date: "2026-12-02", status: "present" })).toBe(404);
    expect(await status(teacher.token, "alpha", "PUT", "/students/a_kid1", { status: "withdrawn" })).toBe(403);
    for (const path of ["/attendance", "/grading/report-cards", "/grading/assessments", "/lms/courses", "/academic/allocations"]) {
      const res = await call(teacher.token, "alpha", "GET", path);
      expect(res.status, path).toBe(200);
      expect(res.text, path).not.toMatch(/a_kid2|a_c2|b_kid|b_c/);
      expect(res.text, path).toMatch(/a_c1|a_kid1/);
    }
    for (const kind of ["data", "html", "pdf"]) expect(await status(teacher.token, "alpha", "GET", `/grading/report-cards/a_rc2/${kind}`), kind).toBe(403);
  });

  it("cannot assign themselves to a class", async () => {
    expect(await status(teacher.token, "alpha", "POST", "/academic/allocations", { classId: "a_c2", subjectId: "a_s1", teacherUserId: teacher.userId })).toBe(403);
    expect(await status(teacher.token, "alpha", "GET", "/students/a_kid2")).toBe(403);
  });

  it("cannot change an approved, published or corrected result, online or offline", async () => {
    await q("UPDATE assessments SET status='open'");
    for (const s of ["approved", "published", "corrected"]) {
      const id = `result-${s}`;
      await q("DELETE FROM assessment_results");
      await q("INSERT INTO assessment_results (id,tenant_id,assessment_id,student_id,raw_mark,status) VALUES (?,?,'a_as1','a_kid1',40,?)", id, A.tenantId, s);
      await call(teacher.token, "alpha", "POST", "/grading/results", { assessmentId: "a_as1", records: [{ studentId: "a_kid1", rawMark: 99 }] });
      await call(teacher.token, "alpha", "PUT", `/grading/results/${id}/status`, { status: "draft" });
      const push = await call(teacher.token, "alpha", "POST", "/sync/push", {
        events: [{ eventId: `event-${s}-01`, entityType: "assessment", entityId: id, operation: "upsert", baseVersion: 1,
          payload: { studentId: "a_kid1", subject: "Maths", academicYear: "2026", term: "Term 1", title: "Exam", score: 99, maxScore: 100, grade: "A" } }],
      });
      expect(push.text, s).toContain("RESULT_LOCKED");
      expect(await one("SELECT raw_mark, status FROM assessment_results WHERE id=?", id)).toMatchObject({ raw_mark: 40, status: s });
    }
    await q("UPDATE assessments SET status='published' WHERE id='a_as1'");
    expect(await status(teacher.token, "alpha", "PUT", "/grading/assessments/a_as1/status", { status: "open" })).toBe(403);
  });

  it("receive only their own class on an offline device, and lose it when suspended", async () => {
    const device: any = await registerDevice(env, { ...A, token: teacher.token, email: teacher.email, password: "Staff12345!" }, "device-key-teacher-0001");
    const get = async (path: string) => {
      const r = await workerFetch(env, `http://localhost/api/sync${path}`, { headers: deviceHeaders(device) });
      return { status: r.status, text: await r.text() };
    };
    const boot = await get("/bootstrap");
    expect(boot.status).toBe(200);
    expect(boot.text).toContain("a_kid1");
    expect(boot.text).not.toMatch(/a_kid2|b_kid|a_inv/);
    const push = await workerFetch(env, "http://localhost/api/sync/push", {
      method: "POST", headers: deviceHeaders(device),
      body: JSON.stringify({ events: [{ eventId: "event-outside-1", entityType: "attendance", entityId: "attendance-out-1", operation: "upsert", baseVersion: 0, payload: { studentId: "a_kid2", date: "2026-12-03", status: "present" } }] }),
    });
    expect(await push.text()).toContain("FORBIDDEN");
    expect(count(db, "SELECT COUNT(*) c FROM attendance WHERE date='2026-12-03'")).toBe(0);
    await q("UPDATE memberships SET status='suspended' WHERE user_id=?", teacher.userId);
    expect((await get("/bootstrap")).status).toBe(401);
  });
});

describe("false roles and ids", () => {
  it("gain nothing", async () => {
    const forged = await workerFetch(env, "http://localhost/api/finance/payroll?role=owner", {
      headers: { Authorization: `Bearer ${teacher.token}`, "X-Tenant-Slug": "alpha", "X-Role": "owner", "X-Tenant-Id": B.tenantId, "X-User-Id": A.userId },
    });
    expect(forged.status).toBe(403);
    // Another school's ids in a body are unknown here, even to an owner.
    for (const [path, body] of [
      ["/attendance", { studentId: "b_kid1", date: "2026-12-02", status: "present" }],
      ["/students", { firstName: "X", lastName: "Y", classId: "b_c1" }],
      ["/academic/allocations", { classId: "b_c1", subjectId: "a_s1", teacherUserId: teacher.userId }],
      ["/academic/allocations", { classId: "a_c1", subjectId: "a_s1", teacherUserId: B.userId }],
      ["/comm/messages", { recipientUserId: B.userId, body: "hello" }],
    ] as const) expect(await status(A.token, "alpha", "POST", path, body), path).toBe(404);
    // A tenant id in the body is ignored: the record lands in the active school.
    const made = await call(A.token, "alpha", "POST", "/students", { firstName: "X", lastName: "Y", tenantId: B.tenantId, tenant_id: B.tenantId });
    expect(made.status).toBe(201);
    expect(await one("SELECT tenant_id FROM students WHERE id=?", made.json.id)).toMatchObject({ tenant_id: A.tenantId });
  });
});

async function staffWithRole(email: string, role: string) {
  const s = await addTeacher(env, A, email, "staff");
  const staffId = `stf_${role}`;
  await q("INSERT INTO staff (id,tenant_id,user_id,full_name) VALUES (?,?,?,?)", staffId, A.tenantId, s.userId, role);
  await q("INSERT INTO staff_role_assignments (id,tenant_id,staff_id,role_code) VALUES (?,?,?,?)", `sra_${role}`, A.tenantId, staffId, role);
  return { ...s, staffId };
}

describe("staff records", () => {
  it("show a colleague's file only to people with a staff permission", async () => {
    const t2 = await staffWithRole("t2@test.local", "teacher");
    await q("UPDATE staff_role_assignments SET scope_type='tenant'");
    await q("INSERT INTO staff (id,tenant_id,full_name,national_id) VALUES ('stf_x',?,'Colleague','NATIONAL-ID')", A.tenantId);
    expect(await status(t2.token, "alpha", "GET", "/workforce/staff/stf_x")).toBe(404);
    expect(await status(parent.token, "alpha", "GET", "/workforce/staff/stf_x")).toBe(404);
    expect(await status(t2.token, "alpha", "GET", `/workforce/staff/${t2.staffId}`)).toBe(200);
    expect((await call(A.token, "alpha", "GET", "/workforce/staff/stf_x")).text).toContain("NATIONAL-ID");
    expect((await call(A.token, "alpha", "GET", "/school/staff")).text).not.toContain("NATIONAL-ID");
    expect(await status(B.token, "beta", "GET", "/workforce/staff/stf_x")).toBe(404);
  });
});

describe("raising access", () => {
  it("is refused and recorded", async () => {
    const hr = await staffWithRole("hr@test.local", "hr_officer");
    const sys = await staffWithRole("sys@test.local", "system_administrator");
    expect(await status(hr.token, "alpha", "POST", "/workforce/invitations", { email: "evil@test.local", roleCode: "proprietor" })).toBe(403);
    expect([400, 403]).toContain(await status(sys.token, "alpha", "POST", "/workforce/roles", { code: "god_mode", name: "God", categoryCode: "ict", permissions: ["*"] }));
    expect(await status(sys.token, "alpha", "POST", "/workforce/roles", { code: "medic_x", name: "Medic", categoryCode: "ict", permissions: ["health.write"] })).toBe(403);
    expect(await status(sys.token, "alpha", "POST", `/workforce/staff/${sys.staffId}/roles`, { roleCode: "proprietor" })).toBe(403);
    expect(count(db, "SELECT COUNT(*) c FROM audit_logs WHERE action='access.grant_refused' AND tenant_id=?", [A.tenantId])).toBeGreaterThanOrEqual(3);
    expect(count(db, "SELECT COUNT(*) c FROM staff_invitations")).toBe(0);
  });

  it("cannot remove the last active administrator", async () => {
    await q("INSERT INTO staff (id,tenant_id,user_id,full_name) VALUES ('stf_owner',?,?,'Owner')", A.tenantId, A.userId);
    const res = await call(A.token, "alpha", "POST", "/workforce/staff/stf_owner/exit", { reason: "leaving" });
    expect(res.status).toBe(409);
    expect(res.json.code).toBe("last_admin");
    expect(await one("SELECT status FROM memberships WHERE user_id=?", A.userId)).toMatchObject({ status: "active" });
  });
});

describe("invitations", () => {
  async function invite(email: string) {
    const res = await call(A.token, "alpha", "POST", "/workforce/invitations", { email, roleCode: "teacher" });
    expect(res.status).toBe(201);
    const token = sent.at(-1).token as string;
    expect(sent.at(-1).email).toBe(email);
    expect(res.text).not.toContain(token);
    return { id: res.json.id, token };
  }
  const accept = (session: string, token: string) => call(session, null, "POST", "/auth/invitation/accept", { token, legalAcceptance: LEGAL });

  it("work once, only for the invited address, and add a second school", async () => {
    const { token } = await invite("owner-b@test.local");
    expect(await status(null, null, "POST", "/auth/accept-invitation", { token, password: "Attacker123!", legalAcceptance: LEGAL })).toBe(410);
    expect((await accept(parent.token, token)).status).toBe(403);
    const both = await Promise.all([accept(B.token, token), accept(B.token, token)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    // Accepting replaces the session.
    expect(await status(B.token, "beta", "GET", "/students")).toBe(401);
    B.token = both.find((r) => r.status === 200)!.json.token;
    // One person, two schools: a different role and different data in each.
    const inA = await call(B.token, "alpha", "GET", "/access/menu");
    const inB = await call(B.token, "beta", "GET", "/access/menu");
    expect([inA.json.role, inB.json.role]).toEqual(["teacher", "owner"]);
    expect((await call(B.token, "alpha", "GET", "/students")).json.students).toEqual([]);
    expect((await call(B.token, "beta", "GET", "/students")).text).not.toContain("A-Kid");
    expect(await status(B.token, "alpha", "GET", "/finance/payroll")).toBe(403);
  });

  it("are refused when expired, cancelled, or for a suspended member", async () => {
    const guest = await addTeacher(env, B, "guest@test.local", "teacher");
    const late = await invite("guest@test.local");
    await q("UPDATE staff_invitations SET expires_at='2020-01-01T00:00:00.000Z' WHERE id=?", late.id);
    expect((await accept(guest.token, late.token)).status).toBeGreaterThanOrEqual(400);
    const cancelled = await invite("guest@test.local");
    await q("UPDATE staff_invitations SET status='revoked' WHERE id=?", cancelled.id);
    expect((await accept(guest.token, cancelled.token)).status).toBe(409);
    expect(count(db, "SELECT COUNT(*) c FROM memberships WHERE tenant_id=? AND user_id=?", [A.tenantId, guest.userId])).toBe(0);

    const again = await invite("teacher@test.local");
    await q("UPDATE memberships SET status='suspended' WHERE user_id=?", teacher.userId);
    expect((await accept(teacher.token, again.token)).status).toBe(403);
    expect(await one("SELECT status FROM memberships WHERE user_id=?", teacher.userId)).toMatchObject({ status: "suspended" });
  });

  it("leave no token or address in the audit log", async () => {
    const { token } = await invite("secretive@test.local");
    const log = JSON.stringify(db.prepare("SELECT * FROM audit_logs").all());
    expect(log).not.toContain(token);
    expect(log).not.toContain("secretive@test.local");
  });
});

describe("menu", () => {
  it("lists only what the person may open", async () => {
    const paths = async (token: string, slug: string) => (await call(token, slug, "GET", "/access/menu")).json.menu.map((m: any) => m.to) as string[];
    const owner = await paths(A.token, "alpha"), t = await paths(teacher.token, "alpha"), p = await paths(parent.token, "alpha");
    expect(owner).toContain("/finance");
    expect(t).not.toContain("/finance");
    expect(t).toContain("/students");
    expect(p).toContain("/parent");
    expect(p).not.toContain("/students");
    await q("UPDATE memberships SET status='suspended' WHERE user_id=?", teacher.userId);
    const closed = await call(teacher.token, "alpha", "GET", "/access/menu");
    expect(closed.json).toMatchObject({ role: null, school: null, reason: "no_active_membership" });
    expect(await status(null, "alpha", "GET", "/access/menu")).toBe(401);
  });

  it("gives a teacher who is also a parent both parts", async () => {
    await link("a_g3", A.tenantId, "a_kid2", teacher.userId, "approved");
    const menu = (await call(teacher.token, "alpha", "GET", "/access/menu")).json.menu.map((m: any) => m.to);
    expect(menu).toEqual(expect.arrayContaining(["/students", "/parent"]));
    expect((await call(teacher.token, "alpha", "GET", "/portal/parent/children")).json.children.map((c: any) => c.id)).toEqual(["a_kid2"]);
    // Being a parent of kid2 gives no teacher's view of kid2.
    expect(await status(teacher.token, "alpha", "GET", "/students/a_kid2")).toBe(403);
  });
});

describe("migration 0028", () => {
  it("is undone completely by its undo file and can be applied again", () => {
    const fresh = new DatabaseSync(":memory:");
    fresh.exec("CREATE TABLE d1_migrations (name TEXT)");
    const files = fs.readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
    const up = files.find((f) => f.startsWith("0028"))!;
    for (const f of files.filter((x) => x < up)) fresh.exec(fs.readFileSync(`migrations/${f}`, "utf8"));
    fresh.exec("INSERT INTO tenants(id,slug,name) VALUES('t','t','T'); INSERT INTO students(id,tenant_id,first_name,last_name) VALUES('s','t','a','b'); INSERT INTO guardians(id,tenant_id,student_id,full_name,email) VALUES('g','t','s','G','g@x')");
    const dump = () => JSON.stringify([
      ...["role_permissions", "role_catalog_permissions", "permission_catalog", "guardians", "memberships"].map((t) => fresh.prepare(`SELECT * FROM ${t} ORDER BY 1,2`).all()),
      fresh.prepare("SELECT name FROM sqlite_master ORDER BY name").all(),
    ]);
    const before = dump();
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
    expect(fresh.prepare("SELECT link_status FROM guardians").get()).toMatchObject({ link_status: "pending" });
    fresh.exec(fs.readFileSync("docs/iam/undo/0028_access_foundation.undo.sql", "utf8"));
    expect(dump()).toBe(before);
    fresh.exec(fs.readFileSync(`migrations/${up}`, "utf8"));
  });
});
