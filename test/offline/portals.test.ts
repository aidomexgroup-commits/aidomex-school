// Parent and teacher pages: only approved children, only assigned classes, only real and published data.
import { beforeEach, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any, par: any, tea: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();
const today = new Date().toISOString().slice(0, 10);
const later = "2099-01-10";

async function call(who: any, method: string, path: string, body?: any, slug = "alpha") {
  const res = await workerFetch(env, `http://localhost/api${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}`, "X-Tenant-Slug": slug }, body: body === undefined ? undefined : JSON.stringify(body) });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, bytes };
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  const a = A.tenantId, b = B.tenantId;
  await q("INSERT INTO classes (id,tenant_id,name) VALUES ('p1',?,'P1'),('p2',?,'P2'),('b1',?,'B1')", a, a, b);
  await q("INSERT INTO subjects (id,tenant_id,name) VALUES ('math',?,'Maths'),('eng',?,'English'),('bm',?,'Maths')", a, a, b);
  await q("INSERT INTO students (id,tenant_id,first_name,last_name,admission_no,class_id,status) VALUES ('kid1',?,'Real','Child','A1','p1','active'),('kid2',?,'Other','Child','A2','p1','active'),('kid3',?,'Far','Child','A3','p2','active'),('gone',?,'Left','Child','A4','p1','withdrawn'),('kidB',?,'Beta','Child','A1','b1','active')", a, a, a, a, b);
  par = await addTeacher(env, A, "pat@test.local", "parent");
  tea = await addTeacher(env, A, "tea@test.local", "teacher");
  await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,relationship,user_id,link_status) VALUES ('g1',?,'kid1','Pat','mother',?,'approved'),('g2',?,'kid2','Pat','aunt',?,'pending')", a, par.userId, a, par.userId);
  await q("INSERT INTO class_subjects (id,tenant_id,class_id,subject_id,teacher_user_id) VALUES ('cs1',?,'p1','math',?)", a, tea.userId);
  await q("INSERT INTO class_subjects (id,tenant_id,class_id,subject_id) VALUES ('cs2',?,'p1','eng')", a);
});

describe("parent", () => {
  it("gets answers for the approved child only, on every page", async () => {
    const pages = (id: string) => [`/portal/students/${id}/attendance`, `/portal/parent/reports?studentId=${id}`, `/portal/parent/homework?studentId=${id}`, `/portal/parent/timetable?studentId=${id}`];
    for (const path of pages("kid1")) expect((await call(par, "GET", path)).status, path).toBe(200);
    for (const id of ["kid2", "kid3", "kidB", "nobody", ""]) for (const path of pages(id || "%20")) expect((await call(par, "GET", path)).status, path).toBe(403);
    expect((await call(par, "GET", "/portal/parent/homework")).status).toBe(403);
    const kids = (await call(par, "GET", "/portal/parent/children")).json.children;
    expect(kids).toMatchObject([{ id: "kid1", relationship: "mother", subjects: [{ subject: "English", teacher: null }, { subject: "Maths" }] }]);
    for (const path of ["/teacher/overview", "/teacher/classes", "/teacher/students", "/teacher/assignments", "/grading/assessments", "/attendance", "/students", "/school/terms"]) expect((await call(par, "GET", path)).status, path).toBe(403);
    // Another school, whatever the address says.
    expect((await call(par, "GET", "/portal/parent/children", undefined, "beta")).status).toBe(403);
    await q("UPDATE memberships SET status='suspended' WHERE user_id=?", par.userId);
    for (const path of [...pages("kid1"), "/portal/parent/overview", "/portal/parent/invoices", "/portal/parent/receipts", "/portal/profile", "/comm/announcements"]) expect((await call(par, "GET", path)).status, path).toBe(403);
  });

  it("sees real fees, receipts, homework, lessons and attendance, and nothing of other children", async () => {
    const a = A.tenantId;
    await q("INSERT INTO invoices (id,tenant_id,student_id,reference,amount,currency,status) VALUES ('i1',?,'kid1','INV-1',1000,'UGX','partially_paid'),('i2',?,'kid2','INV-2',5000,'UGX','issued'),('i3',?,'kid1','INV-3',700,'UGX','cancelled')", a, a, a);
    await q("INSERT INTO payment_intents (id,tenant_id,invoice_id,amount,channel,status) VALUES ('pi1',?,'i1',400,'bank','successful'),('pi2',?,'i1',600,'bank','initiated'),('pi3',?,'i2',5000,'bank','successful')", a, a, a);
    await q("INSERT INTO receipts (id,tenant_id,payment_intent_id,receipt_no,amount) VALUES ('r1',?,'pi1','RCP-1',400),('r2',?,'pi3','RCP-2',5000)", a, a);
    await q("INSERT INTO attendance (id,tenant_id,student_id,class_id,date,status) VALUES ('at1',?,'kid1','p1',?,'late'),('at2',?,'kid2','p1',?,'absent')", a, today, a, today);
    await q("INSERT INTO timetables (id,tenant_id,class_id,day_of_week,period,subject_id) VALUES ('t1',?,'p1',0,1,'math'),('t2',?,'p2',0,1,'eng')", a, a);
    const hw = await call(tea, "POST", "/teacher/assignments", { classId: "p1", subjectId: "math", title: "Page 4", dueDate: later, maxScore: 10 });
    expect(hw.status).toBe(201);
    await call(tea, "POST", `/teacher/assignments/${hw.json.id}/marks`, { records: [{ studentId: "kid1", handedIn: true, score: 8, feedback: "Good" }, { studentId: "kid2", handedIn: true, score: 2, feedback: "Weak" }] });

    const inv = (await call(par, "GET", "/portal/parent/invoices")).json.invoices;
    expect(inv.map((i: any) => [i.id, i.paid, i.balance]).sort()).toEqual([["i1", 400, 600], ["i3", 0, 0]]);
    const rec = await call(par, "GET", "/portal/parent/receipts");
    expect(rec.json.receipts.map((r: any) => r.receiptNo)).toEqual(["RCP-1"]);
    const home = await call(par, "GET", "/portal/parent/homework?studentId=kid1");
    expect(home.json.homework).toMatchObject([{ title: "Page 4", handedIn: true, score: 8, feedback: "Good", subject: "Maths" }]);
    expect(home.text).not.toContain("Weak");
    expect((await call(par, "GET", "/portal/parent/timetable?studentId=kid1")).json.lessons.map((l: any) => l.id)).toEqual(["t1"]);
    const over = await call(par, "GET", `/portal/parent/overview?date=${today}`);
    expect(over.json.children).toMatchObject([{ id: "kid1", today: "late", owed: [{ currency: "UGX", amount: 600 }], homework: [{ title: "Page 4" }] }]);
    expect(over.text).not.toMatch(/kid2|Other/);
  });

  it("opens a report card only when published, with published marks only", async () => {
    const a = A.tenantId;
    await q("INSERT INTO assessments (id,tenant_id,class_id,subject_id,title,max_marks,status) VALUES ('as1',?,'p1','math','Test one',50,'published'),('as2',?,'p1','math','Secret test',50,'submitted')", a, a);
    await q("INSERT INTO assessment_results (id,tenant_id,assessment_id,student_id,raw_mark,percentage,status) VALUES ('re1',?,'as1','kid1',40,80,'published'),('re2',?,'as2','kid1',5,10,'submitted'),('re3',?,'as1','kid2',11,22,'published')", a, a, a);
    await q("UPDATE students SET first_name='Ŋo李ma', last_name='Ćhild' WHERE id='kid1'");
    expect((await call(tea, "POST", "/grading/report-cards/class", { classId: "p1", action: "prepare" })).status).toBe(403);
    expect((await call(A, "POST", "/grading/report-cards/class", { classId: "b1", action: "prepare" })).status).toBe(404);
    expect((await call(A, "POST", "/grading/report-cards/class", { classId: "p1", action: "prepare" })).json.count).toBe(2); // not the one who left
    expect((await call(A, "POST", "/grading/report-cards/class", { classId: "p1", action: "prepare" })).json.count).toBe(0);
    const id = async (kid: string) => (await one("SELECT id FROM report_cards WHERE student_id=?", kid)).id;
    const mine = await id("kid1"), other = await id("kid2");
    expect((await call(par, "GET", `/portal/reports/${mine}`)).status).toBe(404);
    expect((await call(par, "GET", "/portal/parent/reports?studentId=kid1")).json.reports).toEqual([]);
    expect((await call(A, "POST", "/grading/report-cards/class", { classId: "p1", action: "publish" })).json.count).toBe(2);
    const card = await call(par, "GET", `/portal/reports/${mine}`);
    expect(card.json.assessments.map((x: any) => [x.title, x.raw_mark])).toEqual([["Test one", 40]]);
    expect(card.text).not.toContain("Secret test");
    const pdf = await call(par, "GET", `/portal/reports/${mine}/pdf`);
    expect(pdf.status).toBe(200);
    expect((await PDFDocument.load(pdf.bytes)).getPageCount()).toBe(1);
    for (const path of [`/portal/reports/${other}`, `/portal/reports/${other}/pdf`]) expect((await call(par, "GET", path)).status, path).toBe(404);
    for (const kind of ["data", "pdf", "html"]) expect((await call(par, "GET", `/grading/report-cards/${mine}/${kind}`)).status).toBe(403);
    // The school still sees unpublished marks on it, and can take it back.
    expect((await call(A, "GET", `/grading/report-cards/${mine}/data`)).json.assessments).toHaveLength(2);
    await call(A, "PUT", `/grading/report-cards/${mine}/status`, { status: "draft" });
    expect((await call(par, "GET", `/portal/reports/${mine}`)).status).toBe(404);
  });
});

describe("teacher", () => {
  it("works with assigned classes only", async () => {
    expect((await call(tea, "GET", "/teacher/classes")).json.classes).toMatchObject([{ id: "p1", learners: 2, subjects: [{ id: "math" }] }]);
    expect((await call(tea, "GET", "/teacher/students")).json.students.map((s: any) => s.id).sort()).toEqual(["kid1", "kid2"]);
    expect((await call(tea, "GET", "/teacher/students?classId=p2")).json.students).toEqual([]);
    expect((await call(tea, "GET", "/teacher/students?q=%25")).json.students).toEqual([]);
    expect((await call(tea, "GET", "/teacher/classes", undefined, "beta")).status).toBe(403);
    for (const path of ["/portal/parent/children", "/portal/parent/invoices", "/portal/parent/receipts", "/fees/invoices"]) expect((await call(tea, "GET", path)).status, path).toBe(403);
    await q("INSERT INTO timetables (id,tenant_id,class_id,day_of_week,period,subject_id,teacher_user_id) VALUES ('t1',?,'p1',0,1,'math',NULL),('t2',?,'p1',0,2,'eng',NULL),('t3',?,'p2',1,1,'eng',?)", A.tenantId, A.tenantId, A.tenantId, tea.userId);
    expect((await call(tea, "GET", "/teacher/timetable")).json.lessons.map((l: any) => l.id)).toEqual(["t1", "t3"]);
    // The assignment ends: so does everything behind it.
    await q("UPDATE class_subjects SET teacher_user_id=NULL WHERE id='cs1'");
    expect((await call(tea, "GET", "/teacher/students")).json.students).toEqual([]);
    expect((await call(tea, "POST", "/attendance/bulk", { classId: "p1", date: today, records: [{ studentId: "kid1", status: "present" }] })).status).toBe(403);
  });

  it("takes a register once per learner and day, never for the future", async () => {
    const mark = (date: string, status = "present", ids = ["kid1", "kid2"], classId = "p1") => call(tea, "POST", "/attendance/bulk", { classId, date, records: ids.map((studentId) => ({ studentId, status })) });
    expect((await mark(today)).status).toBe(200);
    expect((await mark(today, "absent", ["kid1"])).status).toBe(200);
    expect(count(db, "SELECT COUNT(*) c FROM attendance")).toBe(2);
    expect(await one("SELECT status, version FROM attendance WHERE student_id='kid1'")).toMatchObject({ status: "absent", version: 2 });
    for (const bad of [later, "2026-02-31", "today"]) expect((await mark(bad)).status, bad).toBe(400);
    expect((await mark(today, "present", ["kid3"])).status).toBe(403);
    expect((await mark(today, "present", ["kidB"])).status).toBe(404);
    expect((await mark(today, "present", ["kid3"], "p2")).status).toBe(403);
    expect((await call(tea, "GET", `/teacher/overview?date=${today}`)).json.registers).toMatchObject([{ id: "p1", learners: 2, marked: 2 }]);
    const log = await one("SELECT metadata_json m FROM audit_logs WHERE action='attendance.marked'");
    expect(log.m).not.toMatch(/kid|Child/);
  });

  it("sets, changes and marks own homework only", async () => {
    const make = (body: any, who = tea) => call(who, "POST", "/teacher/assignments", { classId: "p1", subjectId: "math", title: "Sums", dueDate: later, maxScore: 10, ...body });
    expect((await make({ subjectId: "eng" })).json.code).toBe("not_assigned");
    expect((await make({ classId: "p2" })).status).toBe(403);
    expect((await make({ classId: "b1", subjectId: "bm" })).status).toBe(404);
    expect((await make({ title: " " })).status).toBe(400);
    const id = (await make({})).json.id;
    await make({ title: "More" });
    expect(count(db, "SELECT COUNT(*) c FROM courses")).toBe(1);
    const other = await addTeacher(env, A, "eng@test.local", "teacher");
    await q("UPDATE class_subjects SET teacher_user_id=? WHERE id='cs2'", other.userId);
    expect((await call(other, "GET", "/teacher/assignments")).json.assignments).toEqual([]);
    for (const [m, p, b] of [["GET", "", undefined], ["PUT", "", { title: "x", dueDate: later }], ["DELETE", "", undefined], ["POST", "/marks", { records: [{ studentId: "kid1", handedIn: true }] }]] as any) expect((await call(other, m, `/teacher/assignments/${id}${p}`, b)).status, m).toBe(404);
    const give = (records: any[]) => call(tea, "POST", `/teacher/assignments/${id}/marks`, { records });
    expect((await give([{ studentId: "kid1", handedIn: true, score: 11 }])).status).toBe(400);
    expect((await give([{ studentId: "kid3", handedIn: true }])).status).toBe(403);
    expect((await give([{ studentId: "kid1", handedIn: true, score: 9 }, { studentId: "kid2", handedIn: false }])).status).toBe(200);
    expect((await call(tea, "GET", `/teacher/assignments/${id}`)).json.learners).toMatchObject([{ id: "kid2", handedIn: false }, { id: "kid1", handedIn: true, score: 9 }].sort((x) => (x.id === "kid2" ? -1 : 1)));
    expect((await call(tea, "DELETE", `/teacher/assignments/${id}`)).status).toBe(409);
    expect((await call(tea, "PUT", `/teacher/assignments/${id}`, { title: "Sums", dueDate: later, maxScore: 5 })).json.code).toBe("max_too_low");
    await give([{ studentId: "kid1", handedIn: false }]);
    expect((await call(tea, "DELETE", `/teacher/assignments/${id}`)).status).toBe(200);
  });

  it("cannot change marks after approval; a correction by the school keeps the old value", async () => {
    const id = (await call(tea, "POST", "/grading/assessments", { title: "Exam", classId: "p1", subjectId: "math", maxMarks: 50 })).json.id;
    const give = (rawMark: any, studentId = "kid1", status = "draft") => call(tea, "POST", "/grading/results", { assessmentId: id, records: [{ studentId, rawMark, status }] });
    expect((await give(20)).status).toBe(200);
    for (const bad of [51, -1, "", "x"]) expect((await give(bad)).status, String(bad)).toBe(400);
    expect((await give(5, "kid3")).status).toBe(403);
    expect((await call(tea, "GET", `/grading/assessments/${id}/sheet`)).json).toMatchObject({ editable: true, canPublish: false, learners: [{ id: "kid2", raw_mark: null }, { id: "kid1", raw_mark: 20 }] });
    const state = (who: any, status: string) => call(who, "PUT", `/grading/assessments/${id}/status`, { status });
    expect((await state(tea, "submitted")).status).toBe(200);
    expect((await give(30)).status).toBe(200);
    for (const s of ["approved", "published"]) expect((await state(tea, s)).status).toBe(403);
    expect((await state(A, "published")).status).toBe(200);
    expect((await one("SELECT status s FROM assessment_results")).s).toBe("published");
    expect((await give(50)).status).toBe(409);
    expect((await state(tea, "open")).status).toBe(403);
    // Even if the school opens the assessment again, a published mark stays locked.
    await state(A, "open");
    expect((await give(50)).status).toBe(409);
    await state(A, "published");
    const res = (await one("SELECT id FROM assessment_results")).id;
    expect((await call(tea, "POST", `/grading/results/${res}/correct`, { rawMark: 50, reason: "I want to" })).status).toBe(403);
    expect((await call(A, "POST", `/grading/results/${res}/correct`, { rawMark: 35, grade: null, reason: "counted again" })).status).toBe(200);
    expect(await one("SELECT original_raw_mark o, corrected_raw_mark n, reason r FROM result_revisions")).toEqual({ o: 30, n: 35, r: "counted again" });
    expect((await call(tea, "GET", `/grading/assessments/${id}/sheet`)).json).toMatchObject({ editable: false, learners: [{}, { raw_mark: 35 }] });
    const other = await addTeacher(env, A, "p2@test.local", "teacher");
    expect((await call(other, "GET", `/grading/assessments/${id}/sheet`)).status).toBe(403);
  });
});

describe("menu, announcements, terms and profile", () => {
  const menu = async (who: any) => (await call(who, "GET", "/access/menu")).json.views.map((v: any) => [v.role, v.home, v.menu.map((m: any) => m.to)]);

  it("gives each role its own pages", async () => {
    const [[role, home, items]] = await menu(par);
    expect([role, home]).toEqual(["parent", "/parent"]);
    expect(items).toEqual(["/parent", "/parent/children", "/parent/attendance", "/parent/reports", "/parent/homework", "/parent/timetable", "/parent/fees", "/parent/receipts", "/announcements", "/profile", "/mfa", "/support"]);
    const [[, tHome, tItems]] = await menu(tea);
    expect(tHome).toBe("/teacher");
    for (const to of ["", "/classes", "/students", "/attendance", "/assessments", "/assignments", "/timetable"]) expect(tItems).toContain(`/teacher${to}`);
    for (const to of ["/dashboard", "/students", "/attendance", "/grading", "/fees", "/people", "/parent"]) expect(tItems).not.toContain(to);
    await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,user_id,link_status) VALUES ('g9',?,'kid3','T',?,'approved')", A.tenantId, tea.userId);
    const both = await menu(tea);
    expect(both.map((v: any) => v[0])).toEqual(["teacher", "parent"]);
    expect(both[1][2]).toEqual(items);
    const [[, oHome, oItems]] = await menu(A);
    expect(oHome).toBe("/dashboard");
    expect(oItems.filter((i: string) => /^\/(teacher|parent)/.test(i))).toEqual([]);
  });

  it("shows announcements to the chosen readers", async () => {
    const post = (who: any, body: any) => call(who, "POST", "/comm/announcements", body);
    expect((await post(par, { title: "x", body: "y", audience: "all" })).status).toBe(403);
    expect((await post(tea, { title: " ", body: "y", audience: "all" })).status).toBe(400);
    expect((await post(tea, { title: "x", body: "y", audience: "owners" })).status).toBe(400);
    await post(tea, { title: "Trip", body: "Bring water", audience: "parents" });
    await post(A, { title: "Meeting", body: "At four", audience: "staff" });
    const read = async (who: any) => { const r = (await call(who, "GET", "/comm/announcements")).json; return [r.announcements.map((x: any) => x.title), r.canPost, r.canRemove]; };
    expect(await read(par)).toEqual([["Trip"], false, false]);
    expect(await read(tea)).toEqual([["Meeting"], true, false]);
    expect((await read(A))[0].sort()).toEqual(["Meeting", "Trip"]);
    expect((await call(B, "GET", "/comm/announcements", undefined, "beta")).json.announcements).toEqual([]);
  });

  it("adds terms with their year, and shows a person only their own profile", async () => {
    const term = { name: "Term 1", startDate: "2026-02-01", endDate: "2026-05-01" };
    expect((await call(tea, "POST", "/school/terms", term)).status).toBe(403);
    expect((await call(A, "POST", "/school/terms", { ...term, endDate: "2026-01-01" })).status).toBe(400);
    expect((await call(A, "POST", "/school/terms", term)).status).toBe(201);
    await call(A, "POST", "/school/terms", { name: "Term 2", startDate: "2026-06-01", endDate: "2026-08-01" });
    expect(count(db, "SELECT COUNT(*) c FROM academic_years WHERE name='2026'")).toBe(1);
    expect((await call(tea, "GET", "/school/terms")).json.terms).toMatchObject([{ name: "Term 2", year_name: "2026" }, { name: "Term 1" }]);
    expect((await call(par, "GET", "/portal/profile")).json).toMatchObject({ person: { email: "pat@test.local", twoStep: false }, role: "parent", school: "Alpha", classes: [], children: [{ id: "kid1", relationship: "mother" }] });
    expect((await call(tea, "GET", "/portal/profile")).json).toMatchObject({ role: "teacher", classes: [{ name: "P1", subjects: "Maths" }], children: [] });
    expect((await call(A, "GET", "/portal/profile")).json.classes).toEqual([]);
  });
});
