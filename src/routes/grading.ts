import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, inClassScope, scopeSql, studentScopeSql } from "../lib/access";

function esc(s: any): string { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }

/** The colour goes into a style block, so anything but #rrggbb is replaced. */
function safeColour(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#1e3a8a";
}

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });
const manage = (c: any) => requireRole("owner","admin","teacher")(c);
const approve = (c: any) => requireRole("owner","admin")(c);
const readScope = (c: any) => classScope(c.get("access"), "grading.read");
const enterScope = (c: any) => classScope(c.get("access"), "assessment.enter");

/** Once approved, a result changes only through /results/:id/correct. */
const LOCKED = new Set(["approved", "published", "corrected"]);

/**
 * A teacher may work on an assessment they created or one for a class AND
 * subject they were assigned. Whole-school roles may work on any.
 */
async function mayEnter(c: any, assessment: any): Promise<boolean> {
  if (enterScope(c) === "all") return true;
  const userId = c.get("user")!.id;
  if (!inClassScope(enterScope(c), assessment.class_id)) return false;
  if (assessment.teacher_user_id === userId) return true;
  return !!(await first(c.env.DB, "SELECT id FROM class_subjects WHERE tenant_id=? AND class_id=? AND subject_id IS ? AND teacher_user_id=?",
    [assessment.tenant_id, assessment.class_id, assessment.subject_id, userId]));
}

// ---------- Grading schemes ----------
app.get("/schemes", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM grading_schemes WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ schemes: rows });
});
app.get("/schemes/:id", async (c) => {
  const t = c.get("tenant")!;
  const scheme = await first<any>(c.env.DB, "SELECT * FROM grading_schemes WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!scheme) return c.json({ error: "not found" }, 404);
  return c.json({ scheme });
});
app.post("/schemes", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const name = (body?.name || "").toString().trim();
  if (!name) return c.json({ error: "name required" }, 400);
  const id = newId("gs");
  await run(c.env.DB, "INSERT INTO grading_schemes (id, tenant_id, name, education_level, effective_from, is_default) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, name, body?.educationLevel || null, body?.effectiveFrom || null, body?.isDefault ? 1 : 0]);
  return c.json({ id }, 201);
});
app.get("/schemes/:id/boundaries", async (c) => {
  const t = c.get("tenant")!;
  const scheme = await first<any>(c.env.DB, "SELECT id FROM grading_schemes WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!scheme) return c.json({ error: "not found" }, 404);
  const rows = await all(c.env.DB, "SELECT * FROM grade_boundaries WHERE scheme_id=? ORDER BY sort_order", [c.req.param("id")]);
  return c.json({ boundaries: rows });
});
app.post("/schemes/:id/boundaries", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const scheme = await first<any>(c.env.DB, "SELECT id FROM grading_schemes WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!scheme) return c.json({ error: "not found" }, 404);
  const body = await c.req.json().catch(() => null);
  const id = newId("gb");
  await run(c.env.DB, "INSERT INTO grade_boundaries (id, scheme_id, min_score, max_score, grade, descriptor, sort_order) VALUES (?,?,?,?,?,?,?)",
    [id, c.req.param("id"), body?.minScore ?? 0, body?.maxScore ?? 100, body?.grade || "A", body?.descriptor || null, body?.sortOrder || 0]);
  return c.json({ id }, 201);
});

// ---------- Assessments ----------
app.get("/assessments", async (c) => {
  const t = c.get("tenant")!;
  const classId = c.req.query("classId");
  const subjectId = c.req.query("subjectId");
  const termId = c.req.query("termId");
  let sql = "SELECT a.*, c.name as class_name, s.name as subject_name FROM assessments a LEFT JOIN classes c ON c.id=a.class_id LEFT JOIN subjects s ON s.id=a.subject_id WHERE a.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (classId) { sql += " AND a.class_id=?"; params.push(classId); }
  if (subjectId) { sql += " AND a.subject_id=?"; params.push(subjectId); }
  if (termId) { sql += " AND a.term_id=?"; params.push(termId); }
  const limit = scopeSql(readScope(c), "a.class_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " ORDER BY a.created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ assessments: rows });
});
app.post("/assessments", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  const title = (body?.title || "").toString().trim();
  if (!title) return c.json({ error: "title required" }, 400);
  const maxMarks = Number(body?.maxMarks ?? 100);
  const weight = Number(body?.weight ?? 1);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) return c.json({ error: "invalid maxMarks" }, 400);
  if (!Number.isFinite(weight) || weight < 0) return c.json({ error: "invalid weight" }, 400);
  // A teacher needs both a class and a subject, and must be assigned to them.
  const limited = enterScope(c) !== "all";
  if (limited) {
    if (!body?.classId || !body?.subjectId) return c.json({ error: "choose one of your classes and subjects" }, 400);
    const alloc = await first<any>(c.env.DB, "SELECT id FROM class_subjects WHERE tenant_id=? AND class_id=? AND subject_id=? AND teacher_user_id=?", [t.tenantId, body.classId, body.subjectId, user.id]);
    if (!alloc) return c.json({ error: "not assigned to this class/subject" }, 403);
  }
  const id = newId("asm");
  await run(c.env.DB, "INSERT INTO assessments (id, tenant_id, academic_year_id, term_id, class_id, stream_id, subject_id, teacher_user_id, curriculum_framework_id, title, category, max_marks, weight, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.academicYearId || null, body?.termId || null, body?.classId || null, body?.streamId || null, body?.subjectId || null, (!limited && body?.teacherUserId) || user.id, body?.curriculumFrameworkId || null, title, body?.category || "continuous", maxMarks, weight, "draft"]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "assessment.created", targetType: "assessment", targetId: id });
  return c.json({ id }, 201);
});
app.put("/assessments/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const next = body?.status || "open";
  if (!["draft","open","submitted","closed","approved","published"].includes(next)) return c.json({ error: "invalid status" }, 400);
  const existing = await first<any>(c.env.DB, "SELECT * FROM assessments WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!existing) return c.json({ error: "not found" }, 404);
  if (!(await mayEnter(c, existing))) return c.json({ error: "forbidden" }, 403);
  // Approving, publishing and reopening are decisions for the school leadership.
  if (LOCKED.has(existing.status) || LOCKED.has(next)) {
    const rr = approve(c); if (rr) return rr;
  }
  await run(c.env.DB, "UPDATE assessments SET status=?, updated_at=? WHERE tenant_id=? AND id=?", [next, new Date().toISOString(), t.tenantId, existing.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "assessment.status_changed", targetType: "assessment", targetId: existing.id, metadata: { from: existing.status, to: next } });
  return c.json({ ok: true });
});

// ---------- Results ----------
app.get("/results", async (c) => {
  const t = c.get("tenant")!;
  const assessmentId = c.req.query("assessmentId");
  if (!assessmentId) return c.json({ error: "assessmentId required" }, 400);
  const limit = studentScopeSql(readScope(c), t.tenantId, "r.student_id");
  const rows = await all(c.env.DB, `SELECT r.*, s.first_name, s.last_name FROM assessment_results r JOIN students s ON s.id=r.student_id WHERE r.tenant_id=? AND r.assessment_id=?${limit.sql} ORDER BY s.last_name`, [t.tenantId, assessmentId, ...limit.params]);
  return c.json({ results: rows });
});
app.post("/results", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  if (!body?.assessmentId) return c.json({ error: "assessmentId required" }, 400);
  const assessment = await first<any>(c.env.DB, "SELECT * FROM assessments WHERE tenant_id=? AND id=?", [t.tenantId, body.assessmentId]);
  if (!assessment) return c.json({ error: "assessment not found" }, 404);
  if (!(await mayEnter(c, assessment))) return c.json({ error: "forbidden" }, 403);
  if (LOCKED.has(assessment.status)) return c.json({ error: "assessment results are locked" }, 409);
  const maxMarks = Number(assessment.max_marks || body?.maxMarks || 100);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) return c.json({ error: "invalid max marks" }, 400);
  const records = Array.isArray(body?.records) ? body.records : [];
  if (records.length === 0) return c.json({ error: "no records" }, 400);
  for (const rec of records) {
    if (!rec?.studentId) return c.json({ error: "studentId required" }, 400);
    const student = await first<any>(c.env.DB, "SELECT id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, rec.studentId]);
    if (!student) return c.json({ error: "student not found" }, 404);
    if (rec.rawMark !== null && rec.rawMark !== undefined) {
      const m = Number(rec.rawMark);
      if (!Number.isFinite(m) || m < 0 || m > maxMarks) return c.json({ error: `invalid mark for ${rec.studentId}` }, 400);
    }
    const existing = await first<any>(c.env.DB, "SELECT id, status FROM assessment_results WHERE tenant_id=? AND assessment_id=? AND student_id=?", [t.tenantId, body.assessmentId, rec.studentId]);
    if (existing && LOCKED.has(existing.status)) {
      return c.json({ error: `result locked for ${rec.studentId}` }, 409);
    }
    const pct = rec.rawMark === null || rec.rawMark === undefined ? null : (Number(rec.rawMark) / maxMarks) * 100;
    const status = ["draft","submitted"].includes(rec.status) ? rec.status : "draft";
    if (existing) {
      await run(c.env.DB, "UPDATE assessment_results SET raw_mark=?, percentage=?, grade=?, teacher_comment=?, status=?, recorded_by=?, recorded_at=? WHERE tenant_id=? AND id=?",
        [rec.rawMark ?? null, pct, rec.grade || null, rec.comment || null, status, user.id, new Date().toISOString(), t.tenantId, existing.id]);
    } else {
      await run(c.env.DB, "INSERT INTO assessment_results (id, tenant_id, assessment_id, student_id, raw_mark, percentage, grade, status, teacher_comment, recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [newId("res"), t.tenantId, body.assessmentId, rec.studentId, rec.rawMark ?? null, pct, rec.grade || null, status, rec.comment || null, user.id]);
    }
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "results.saved", targetType: "assessment", targetId: body.assessmentId, metadata: { count: records.length } });
  return c.json({ ok: true, count: records.length });
});
app.put("/results/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const allowed = ["draft","submitted","approved","published"];
  const next = allowed.includes(body?.status) ? body.status : "submitted";
  const existing = await first<any>(c.env.DB, `SELECT r.status, a.tenant_id, a.class_id, a.subject_id, a.teacher_user_id, a.status AS assessment_status
     FROM assessment_results r JOIN assessments a ON a.id=r.assessment_id WHERE r.tenant_id=? AND r.id=?`, [t.tenantId, c.req.param("id")]);
  if (!existing) return c.json({ error: "not found" }, 404);
  if (!(await mayEnter(c, existing))) return c.json({ error: "forbidden" }, 403);
  // A corrected result may be approved or published again, never reopened.
  const relock = existing.status === "corrected" && (next === "approved" || next === "published");
  if (LOCKED.has(existing.status) && !relock) return c.json({ error: "result locked" }, 409);
  if (LOCKED.has(existing.assessment_status) && !LOCKED.has(next)) return c.json({ error: "result locked" }, 409);
  if (next === "approved" || next === "published") {
    const rr = approve(c); if (rr) return rr;
  }
  await run(c.env.DB, "UPDATE assessment_results SET status=? WHERE tenant_id=? AND id=?", [next, t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "result.status_changed", targetType: "assessment_result", targetId: c.req.param("id"), metadata: { from: existing.status, to: next } });
  return c.json({ ok: true });
});

// ---------- Result approvals ----------
app.get("/approvals", async (c) => {
  const t = c.get("tenant")!;
  const assessmentId = c.req.query("assessmentId");
  let sql = "SELECT * FROM result_approvals WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (assessmentId) { sql += " AND assessment_id=?"; params.push(assessmentId); }
  if (readScope(c) !== "all") {
    sql += " AND assessment_id IN (SELECT id FROM assessments WHERE tenant_id=? AND class_id IN (SELECT value FROM json_each(?)))";
    params.push(t.tenantId, JSON.stringify(readScope(c)));
  }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ approvals: rows });
});
app.post("/approvals", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (body?.assessmentId) {
    const a = await first<any>(c.env.DB, "SELECT id,status FROM assessments WHERE tenant_id=? AND id=?", [t.tenantId, body.assessmentId]);
    if (!a) return c.json({ error: "assessment not found" }, 404);
  }
  const id = newId("appr");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO result_approvals (id, tenant_id, assessment_id, report_card_id, stage, status, approver_user_id, comments, approved_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.assessmentId || null, body?.reportCardId || null, body?.stage || "headteacher", body?.status || "approved", user.id, body?.comments || null, new Date().toISOString()]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "results.approved", targetType: "assessment", targetId: body?.assessmentId || null });
  return c.json({ id }, 201);
});

// ---------- Report cards ----------
app.get("/report-cards", async (c) => {
  const t = c.get("tenant")!;
  const studentId = c.req.query("studentId");
  const termId = c.req.query("termId");
  let sql = "SELECT rc.*, s.first_name, s.last_name FROM report_cards rc JOIN students s ON s.id=rc.student_id WHERE rc.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (studentId) { sql += " AND rc.student_id=?"; params.push(studentId); }
  if (termId) { sql += " AND rc.term_id=?"; params.push(termId); }
  const limit = studentScopeSql(readScope(c), t.tenantId, "rc.student_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " ORDER BY rc.generated_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ reportCards: rows });
});
app.post("/report-cards", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const student = await first<any>(c.env.DB, "SELECT id, class_id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, body.studentId]);
  if (!student) return c.json({ error: "student not found" }, 404);
  if (body.gradingSchemeId) {
    const scheme = await first<any>(c.env.DB, "SELECT id FROM grading_schemes WHERE tenant_id=? AND id=?", [t.tenantId, body.gradingSchemeId]);
    if (!scheme) return c.json({ error: "grading scheme not found" }, 404);
  }
  const id = newId("rc");
  const user = c.get("user")!;
  const classId = body?.classId || student.class_id;
  await run(c.env.DB, "INSERT INTO report_cards (id, tenant_id, student_id, academic_year_id, term_id, class_id, grading_scheme_id, status, generated_by, template_json) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body.studentId, body?.academicYearId || null, body?.termId || null, classId || null, body?.gradingSchemeId || null, "draft", user.id, body?.templateJson ? JSON.stringify(body.templateJson) : null]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "report_card.generated", targetType: "report_card", targetId: id });
  return c.json({ id }, 201);
});
app.put("/report-cards/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const allowed = ["draft","approved","published"];
  const next = allowed.includes(body?.status) ? body.status : "published";
  const res = await run(c.env.DB, "UPDATE report_cards SET status=? WHERE tenant_id=? AND id=?", [next, t.tenantId, c.req.param("id")]);
  if (!res.meta?.changes) return c.json({ error: "not found" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "report_card.status_changed", targetType: "report_card", targetId: c.req.param("id"), metadata: { to: next } });
  return c.json({ ok: true });
});

// ---------- Progression ----------
app.get("/progression", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(readScope(c), t.tenantId, "p.student_id");
  const rows = await all(c.env.DB, `SELECT p.*, s.first_name, s.last_name FROM student_progression p JOIN students s ON s.id=p.student_id WHERE p.tenant_id=?${limit.sql} ORDER BY p.created_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ progression: rows });
});
app.post("/progression", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const student = await first<any>(c.env.DB, "SELECT id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, body.studentId]);
  if (!student) return c.json({ error: "student not found" }, 404);
  const id = newId("prog");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO student_progression (id, tenant_id, student_id, from_class_id, to_class_id, academic_year_id, decision, approved_by, reason) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.fromClassId || null, body?.toClassId || null, body?.academicYearId || null, body?.decision || "pending", user.id, body?.reason || null]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "progression.recorded", targetType: "student_progression", targetId: id });
  return c.json({ id }, 201);
});

// ---------- Exam timetables ----------
app.get("/exams", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM exam_timetables WHERE tenant_id=? ORDER BY start_date", [t.tenantId]);
  return c.json({ exams: rows });
});
app.post("/exams", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("exam");
  await run(c.env.DB, "INSERT INTO exam_timetables (id, tenant_id, academic_year_id, term_id, title, start_date, end_date) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.academicYearId || null, body?.termId || null, body?.title || "Examination", body?.startDate || null, body?.endDate || null]);
  return c.json({ id }, 201);
});
app.get("/exams/:id/entries", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT e.*, c.name as class_name, s.name as subject_name FROM exam_entries e LEFT JOIN classes c ON c.id=e.class_id LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.tenant_id=? AND e.exam_timetable_id=? ORDER BY e.date, e.start_time", [t.tenantId, c.req.param("id")]);
  return c.json({ entries: rows });
});
app.post("/exams/:id/entries", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const tt = await first<any>(c.env.DB, "SELECT id FROM exam_timetables WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!tt) return c.json({ error: "not found" }, 404);
  const body = await c.req.json().catch(() => null);
  const id = newId("exe");
  await run(c.env.DB, "INSERT INTO exam_entries (id, tenant_id, exam_timetable_id, class_id, subject_id, date, start_time, end_time, room, invigilator_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), body?.classId || null, body?.subjectId || null, body?.date || null, body?.startTime || null, body?.endTime || null, body?.room || null, body?.invigilatorUserId || null]);
  return c.json({ id }, 201);
});

// ---------- Report card data aggregation ----------
app.get("/report-cards/:id/data", async (c) => {
  const t = c.get("tenant")!;
  const id = c.req.param("id");
  const rc = await first<any>(c.env.DB, "SELECT rc.*, s.first_name, s.last_name, s.admission_no, s.class_id, s.gender, cl.name as class_name FROM report_cards rc JOIN students s ON s.id=rc.student_id LEFT JOIN classes cl ON cl.id=s.class_id WHERE rc.tenant_id=? AND rc.id=?", [t.tenantId, id]);
  if (!rc) return c.json({ error: "not found" }, 404);
  if (!inClassScope(readScope(c), rc.class_id)) return c.json({ error: "forbidden" }, 403);
  // assessments in term for student's class
  const assessments = await all<any>(c.env.DB, "SELECT a.*, ar.raw_mark, ar.percentage, ar.grade, ar.teacher_comment FROM assessments a LEFT JOIN assessment_results ar ON ar.assessment_id=a.id AND ar.student_id=? WHERE a.tenant_id=? AND a.class_id=? AND a.term_id=? ORDER BY a.created_at", [rc.student_id, t.tenantId, rc.class_id, rc.term_id]);
  const evidence = await all<any>(c.env.DB, "SELECT lce.*, co.description as outcome_description FROM learner_competency_evidence lce LEFT JOIN curriculum_outcomes co ON co.id=lce.outcome_id WHERE lce.tenant_id=? AND lce.student_id=? ORDER BY lce.recorded_at DESC", [t.tenantId, rc.student_id]);
  const attendance = await first<any>(c.env.DB, "SELECT COUNT(*) as total, SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) as present FROM attendance WHERE tenant_id=? AND student_id=?", [t.tenantId, rc.student_id]);
  return c.json({ reportCard: rc, assessments, competencyEvidence: evidence, attendance });
});

// ---------- Report card HTML (printable/PDF) ----------
app.get("/report-cards/:id/html", async (c) => {
  const t = c.get("tenant")!;
  const id = c.req.param("id");
  const rc = await first<any>(c.env.DB, "SELECT rc.*, s.first_name, s.last_name, s.admission_no, s.class_id, cl.name as class_name, tn.name as school_name, tn.branding_json FROM report_cards rc JOIN students s ON s.id=rc.student_id LEFT JOIN classes cl ON cl.id=s.class_id JOIN tenants tn ON tn.id=rc.tenant_id WHERE rc.tenant_id=? AND rc.id=?", [t.tenantId, id]);
  if (!rc) return c.json({ error: "not found" }, 404);
  if (!inClassScope(readScope(c), rc.class_id)) return c.json({ error: "forbidden" }, 403);
  const assessments = await all<any>(c.env.DB, "SELECT a.title, ar.raw_mark, ar.percentage, ar.grade, ar.teacher_comment FROM assessments a LEFT JOIN assessment_results ar ON ar.assessment_id=a.id AND ar.student_id=? WHERE a.tenant_id=? AND a.class_id=? AND (a.term_id IS ? OR a.term_id=?) ORDER BY a.created_at", [rc.student_id, t.tenantId, rc.class_id, rc.term_id, rc.term_id]);
  const evidence = await all<any>(c.env.DB, "SELECT lce.rating, lce.evidence_type, co.description FROM learner_competency_evidence lce LEFT JOIN curriculum_outcomes co ON co.id=lce.outcome_id WHERE lce.tenant_id=? AND lce.student_id=?", [t.tenantId, rc.student_id]);
  const attendance = await first<any>(c.env.DB, "SELECT COUNT(*) as total, SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) as present FROM attendance WHERE tenant_id=? AND student_id=?", [t.tenantId, rc.student_id]);
  let branding: any = {};
  try { branding = rc.branding_json ? JSON.parse(rc.branding_json) : {}; } catch {}
  const primary = safeColour(branding.primaryColor);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Report Card</title>
<style>
  body{font-family:system-ui,sans-serif;margin:0;padding:24px;color:#1f2937;}
  .header{text-align:center;border-bottom:3px solid ${primary};padding-bottom:12px;margin-bottom:16px;}
  .school{font-size:20px;font-weight:700;color:${primary};}
  .motto{font-size:12px;color:#6b7280;}
  .info{display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin:12px 0;font-size:13px;}
  table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px;}
  th,td{border:1px solid #e5e7eb;padding:6px 8px;}
  th{background:${primary};color:#fff;text-align:left;}
  .section{margin-top:16px;font-weight:600;color:${primary};}
  .footer{margin-top:24px;text-align:center;font-size:10px;color:#9ca3af;}
  @media print{body{padding:0;} .no-print{display:none;}}
</style></head><body>
<div class="header">
  <div class="school">${esc(rc.school_name || "School")}</div>
  <div class="motto">${esc(branding.motto || "")}</div>
  <div style="font-size:12px;margin-top:4px;">Academic Report Card</div>
</div>
<div class="info">
  <div><strong>Student:</strong> ${esc(rc.first_name)} ${esc(rc.last_name)}</div>
  <div><strong>Admission No:</strong> ${esc(rc.admission_no || "—")}</div>
  <div><strong>Class:</strong> ${esc(rc.class_name || "—")}</div>
  <div><strong>Status:</strong> ${esc(rc.status)}</div>
  <div><strong>Attendance:</strong> ${attendance?.present || 0}/${attendance?.total || 0}</div>
</div>
<div class="section">Assessment Results</div>
<table><thead><tr><th>Assessment</th><th>Mark</th><th>%</th><th>Grade</th><th>Comment</th></tr></thead><tbody>
${assessments.map((a:any) => `<tr><td>${esc(a.title)}</td><td>${esc(a.raw_mark ?? "—")}</td><td>${a.percentage != null ? Number(a.percentage).toFixed(1) : "—"}</td><td>${esc(a.grade || "—")}</td><td>${esc(a.teacher_comment || "")}</td></tr>`).join("")}
</tbody></table>
<div class="section">Competency Evidence</div>
<ul style="font-size:13px;">
${evidence.map((e:any) => `<li>${esc(e.description || e.outcome_id)} — ${esc(e.rating || "—")} (${esc(e.evidence_type)})</li>`).join("") || "<li>None recorded.</li>"}
</ul>
<div class="footer">Generated by BIG SCHOOLS — The Complete School Operating System. Small footer trademark.</div>
<script>window.onload=()=>{}</script>
</body></html>`;
  return c.html(html);
});

// ---------- Report card PDF (binary) ----------
app.get("/report-cards/:id/pdf", async (c) => {
  const t = c.get("tenant")!;
  const id = c.req.param("id");
  const rc = await first<any>(c.env.DB, "SELECT rc.*, s.first_name, s.last_name, s.admission_no, s.class_id, cl.name as class_name, tn.name as school_name, tn.branding_json FROM report_cards rc JOIN students s ON s.id=rc.student_id LEFT JOIN classes cl ON cl.id=s.class_id JOIN tenants tn ON tn.id=rc.tenant_id WHERE rc.tenant_id=? AND rc.id=?", [t.tenantId, id]);
  if (!rc) return c.json({ error: "not found" }, 404);
  if (!inClassScope(readScope(c), rc.class_id)) return c.json({ error: "forbidden" }, 403);
  const assessments = await all<any>(c.env.DB, "SELECT a.title, ar.raw_mark, ar.percentage, ar.grade, ar.teacher_comment FROM assessments a LEFT JOIN assessment_results ar ON ar.assessment_id=a.id AND ar.student_id=? WHERE a.tenant_id=? AND a.class_id=? AND (a.term_id IS ? OR a.term_id=?) ORDER BY a.created_at", [rc.student_id, t.tenantId, rc.class_id, rc.term_id, rc.term_id]);
  const evidence = await all<any>(c.env.DB, "SELECT lce.rating, lce.evidence_type, co.description FROM learner_competency_evidence lce LEFT JOIN curriculum_outcomes co ON co.id=lce.outcome_id WHERE lce.tenant_id=? AND lce.student_id=?", [t.tenantId, rc.student_id]);
  const attendance = await first<any>(c.env.DB, "SELECT COUNT(*) as total, SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) as present FROM attendance WHERE tenant_id=? AND student_id=?", [t.tenantId, rc.student_id]);
  let branding: any = {};
  try { branding = rc.branding_json ? JSON.parse(rc.branding_json) : {}; } catch {}
  const primaryHex = safeColour(branding.primaryColor).slice(1);
  const primary = rgb(parseInt(primaryHex.slice(0,2),16)/255, parseInt(primaryHex.slice(2,4),16)/255, parseInt(primaryHex.slice(4,6),16)/255);

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 800;
  const draw = (text: string, x: number, size = 11, f = font, color = rgb(0.12,0.12,0.12)) => { page.drawText(text, { x, y, size, font: f, color }); };
  page.drawText(rc.school_name || "School", { x: 50, y, size: 18, font: bold, color: primary }); y -= 22;
  page.drawText("Academic Report Card", { x: 50, y, size: 12, font: bold }); y -= 20;
  const info = [
    ["Student:", `${rc.first_name} ${rc.last_name}`],
    ["Admission No:", rc.admission_no || "—"],
    ["Class:", rc.class_name || "—"],
    ["Status:", rc.status],
    ["Attendance:", `${attendance?.present || 0}/${attendance?.total || 0}`],
  ];
  for (const [k, v] of info) { page.drawText(k, { x: 50, y, size: 10, font: bold }); page.drawText(String(v), { x: 150, y, size: 10, font }); y -= 14; }
  y -= 6;
  page.drawText("Assessment Results", { x: 50, y, size: 12, font: bold, color: primary }); y -= 16;
  // header row
  const cols = [50, 230, 280, 330, 380];
  ["Assessment", "Mark", "%", "Grade", "Comment"].forEach((h, i) => page.drawText(h, { x: cols[i], y, size: 9, font: bold }));
  y -= 12;
  for (const a of assessments) {
    page.drawText(String(a.title || "").slice(0, 28), { x: cols[0], y, size: 9, font });
    page.drawText(String(a.raw_mark ?? "—"), { x: cols[1], y, size: 9, font });
    page.drawText(a.percentage != null ? Number(a.percentage).toFixed(1) : "—", { x: cols[2], y, size: 9, font });
    page.drawText(String(a.grade || "—"), { x: cols[3], y, size: 9, font });
    page.drawText(String(a.teacher_comment || "").slice(0, 24), { x: cols[4], y, size: 9, font });
    y -= 12;
    if (y < 60) { y = 800; pdf.addPage([595.28, 841.89]); }
  }
  y -= 6;
  page.drawText("Competency Evidence", { x: 50, y, size: 12, font: bold, color: primary }); y -= 14;
  for (const e of evidence) {
    page.drawText(`- ${String(e.description || e.outcome_id || "").slice(0, 60)} — ${e.rating || "—"} (${e.evidence_type})`, { x: 50, y, size: 9, font });
    y -= 12;
    if (y < 60) { y = 800; pdf.addPage([595.28, 841.89]); }
  }
  if (evidence.length === 0) { page.drawText("None recorded.", { x: 50, y, size: 9, font }); y -= 12; }
  const lastPage = pdf.getPages()[pdf.getPageCount() - 1];
  lastPage.drawText("Generated by BIG SCHOOLS — The Complete School Operating System", { x: 50, y: 30, size: 8, font, color: rgb(0.6,0.6,0.6) });

  const bytes = await pdf.save();
  return new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="report-card-${id}.pdf"` } });
});

// ---------- Class/subject performance analytics ----------
app.get("/analytics/class/:classId", async (c) => {
  const t = c.get("tenant")!;
  const classId = c.req.param("classId");
  if (!inClassScope(readScope(c), classId)) return c.json({ error: "forbidden" }, 403);
  const termId = c.req.query("termId");
  let sql = "SELECT a.id, a.title, a.subject_id, s.name as subject_name, AVG(ar.percentage) as avg_pct, MIN(ar.percentage) as min_pct, MAX(ar.percentage) as max_pct, COUNT(ar.id) as count FROM assessments a LEFT JOIN assessment_results ar ON ar.assessment_id=a.id LEFT JOIN subjects s ON s.id=a.subject_id WHERE a.tenant_id=? AND a.class_id=?";
  const params: any[] = [t.tenantId, classId];
  if (termId) { sql += " AND a.term_id=?"; params.push(termId); }
  sql += " GROUP BY a.id ORDER BY a.created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ classAnalytics: rows });
});
app.get("/analytics/subject/:subjectId", async (c) => {
  const t = c.get("tenant")!;
  const subjectId = c.req.param("subjectId");
  const classId = c.req.query("classId");
  const termId = c.req.query("termId");
  let sql = "SELECT a.id, a.title, a.class_id, c.name as class_name, AVG(ar.percentage) as avg_pct, MIN(ar.percentage) as min_pct, MAX(ar.percentage) as max_pct, COUNT(ar.id) as count FROM assessments a LEFT JOIN assessment_results ar ON ar.assessment_id=a.id LEFT JOIN classes c ON c.id=a.class_id WHERE a.tenant_id=? AND a.subject_id=?";
  const params: any[] = [t.tenantId, subjectId];
  if (classId) { sql += " AND a.class_id=?"; params.push(classId); }
  if (termId) { sql += " AND a.term_id=?"; params.push(termId); }
  const limit = scopeSql(readScope(c), "a.class_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " GROUP BY a.id ORDER BY a.created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ subjectAnalytics: rows });
});

// ---------- Remedial assignment linkage ----------
app.post("/remedial", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const student = await first<any>(c.env.DB, "SELECT id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, body.studentId]);
  if (!student) return c.json({ error: "student not found" }, 404);
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json) VALUES (?,?,?,?,?,?,?)",
    [newId("aud"), t.tenantId, user.id, "remedial.assigned", "student", body.studentId, JSON.stringify({ assessmentId: body.assessmentId || null, resourceId: body.resourceId || null, notes: body.notes || null })]);
  return c.json({ ok: true });
});

// ---------- Result correction workflow ----------
app.post("/results/:id/correct", async (c) => {
  const t = c.get("tenant")!;
  const r = approve(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.reason) return c.json({ error: "reason required" }, 400);
  const existing = await first<any>(c.env.DB, "SELECT * FROM assessment_results WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const assessment = await first<any>(c.env.DB, "SELECT max_marks FROM assessments WHERE tenant_id=? AND id=?", [t.tenantId, existing.assessment_id]);
  const maxMarks = Number(assessment?.max_marks || 100);
  const newMark = body?.rawMark === undefined ? existing.raw_mark : body.rawMark;
  if (newMark !== null && newMark !== undefined) {
    const m = Number(newMark);
    if (!Number.isFinite(m) || m < 0 || m > maxMarks) return c.json({ error: "invalid mark" }, 400);
  }
  const pct = newMark === null || newMark === undefined ? null : (Number(newMark) / maxMarks) * 100;
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO result_revisions (id, tenant_id, result_id, original_raw_mark, original_percentage, original_grade, original_comment, corrected_raw_mark, corrected_percentage, corrected_grade, corrected_comment, reason, corrected_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [newId("rev"), t.tenantId, existing.id, existing.raw_mark, existing.percentage, existing.grade, existing.teacher_comment, newMark ?? null, pct, body?.grade ?? existing.grade, body?.comment ?? existing.teacher_comment, body.reason, user.id]);
  await run(c.env.DB, "UPDATE assessment_results SET raw_mark=?, percentage=?, grade=?, teacher_comment=?, status='corrected', recorded_by=?, recorded_at=? WHERE tenant_id=? AND id=?",
    [newMark ?? null, pct, body?.grade ?? existing.grade, body?.comment ?? existing.teacher_comment, user.id, new Date().toISOString(), t.tenantId, existing.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "result.corrected", targetType: "assessment_result", targetId: existing.id, metadata: { reason: body.reason } });
  return c.json({ ok: true });
});

export default app;