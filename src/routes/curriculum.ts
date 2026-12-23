import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Public-ish read endpoints for curriculum catalogue (authenticated)
app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  await next();
});

// Jurisdictions
app.get("/jurisdictions", async (c) => {
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_jurisdictions ORDER BY name");
  return c.json({ jurisdictions: rows });
});

// Frameworks
app.get("/frameworks", async (c) => {
  const jurisdictionId = c.req.query("jurisdictionId");
  let sql = "SELECT * FROM curriculum_frameworks";
  const params: any[] = [];
  if (jurisdictionId) { sql += " WHERE jurisdiction_id=?"; params.push(jurisdictionId); }
  sql += " ORDER BY created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ frameworks: rows });
});

const fwSchema = z.object({
  jurisdictionId: z.string(),
  name: z.string().min(1),
  version: z.string().min(1),
  effectiveFrom: z.string().optional(),
  sourceOrg: z.string().optional(),
  sourceTitle: z.string().optional(),
  sourceUrl: z.string().optional(),
});

app.post("/frameworks", async (c) => {
  const user = c.get("user")!;
  // platform admin or school admin can create framework versions (governance: platform manages shared versions)
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const parsed = fwSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("fw");
  await run(c.env.DB, "INSERT INTO curriculum_frameworks (id, jurisdiction_id, name, version, effective_from, source_org, source_title, source_url) VALUES (?,?,?,?,?,?,?,?)",
    [id, d.jurisdictionId, d.name, d.version, d.effectiveFrom || null, d.sourceOrg || null, d.sourceTitle || null, d.sourceUrl || null]);
  await audit(c.env, { tenantId: null, actorUserId: user.id, action: "curriculum.framework_created", targetType: "framework", targetId: id });
  return c.json({ id }, 201);
});

// Levels
app.get("/levels", async (c) => {
  const frameworkId = c.req.query("frameworkId");
  if (!frameworkId) return c.json({ error: "frameworkId required" }, 400);
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_levels WHERE framework_id=? ORDER BY sort_order", [frameworkId]);
  return c.json({ levels: rows });
});
app.post("/levels", async (c) => {
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const id = newId("lvl");
  await run(c.env.DB, "INSERT INTO curriculum_levels (id, framework_id, code, name, sort_order) VALUES (?,?,?,?,?)",
    [id, body?.frameworkId, body?.code || "", body?.name || "", body?.sortOrder || 0]);
  return c.json({ id }, 201);
});

// Subjects
app.get("/subjects", async (c) => {
  const frameworkId = c.req.query("frameworkId");
  if (!frameworkId) return c.json({ error: "frameworkId required" }, 400);
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_subjects WHERE framework_id=? ORDER BY name", [frameworkId]);
  return c.json({ subjects: rows });
});
app.post("/subjects", async (c) => {
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const id = newId("csub");
  await run(c.env.DB, "INSERT INTO curriculum_subjects (id, framework_id, level_id, name, code) VALUES (?,?,?,?,?)",
    [id, body?.frameworkId, body?.levelId || null, body?.name || "", body?.code || null]);
  return c.json({ id }, 201);
});

// Strands
app.get("/strands", async (c) => {
  const subjectId = c.req.query("subjectId");
  if (!subjectId) return c.json({ error: "subjectId required" }, 400);
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_strands WHERE subject_id=? ORDER BY sort_order", [subjectId]);
  return c.json({ strands: rows });
});
app.post("/strands", async (c) => {
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const id = newId("str");
  await run(c.env.DB, "INSERT INTO curriculum_strands (id, subject_id, name, sort_order) VALUES (?,?,?,?)",
    [id, body?.subjectId, body?.name || "", body?.sortOrder || 0]);
  return c.json({ id }, 201);
});

// Outcomes
app.get("/outcomes", async (c) => {
  const strandId = c.req.query("strandId");
  if (!strandId) return c.json({ error: "strandId required" }, 400);
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_outcomes WHERE strand_id=? ORDER BY code", [strandId]);
  return c.json({ outcomes: rows });
});
app.post("/outcomes", async (c) => {
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const id = newId("out");
  await run(c.env.DB, "INSERT INTO curriculum_outcomes (id, strand_id, code, description, outcome_type) VALUES (?,?,?,?,?)",
    [id, body?.strandId, body?.code || null, body?.description || "", body?.outcomeType || "knowledge"]);
  return c.json({ id }, 201);
});

// Competencies
app.get("/competencies", async (c) => {
  const frameworkId = c.req.query("frameworkId");
  if (!frameworkId) return c.json({ error: "frameworkId required" }, 400);
  const rows = await all(c.env.DB, "SELECT * FROM curriculum_competencies WHERE framework_id=? ORDER BY name", [frameworkId]);
  return c.json({ competencies: rows });
});
app.post("/competencies", async (c) => {
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const id = newId("cmp");
  await run(c.env.DB, "INSERT INTO curriculum_competencies (id, framework_id, name, definition) VALUES (?,?,?,?)",
    [id, body?.frameworkId, body?.name || "", body?.definition || null]);
  return c.json({ id }, 201);
});

// School curriculum mapping (tenant-scoped)
app.get("/school-mappings", async (c) => {
  const r = requireTenant(c); if (r) return r;
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM school_curriculum_maps WHERE tenant_id=?", [t.tenantId]);
  return c.json({ mappings: rows });
});
app.post("/school-mappings", async (c) => {
  const r = requireTenant(c); if (r) return r;
  const t = c.get("tenant")!;
  const rr = requireRole("owner","admin")(c); if (rr) return rr;
  const body = await c.req.json().catch(() => null);
  const id = newId("scm");
  await run(c.env.DB, "INSERT INTO school_curriculum_maps (id, tenant_id, framework_id, class_id, subject_id) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.frameworkId, body?.classId || null, body?.subjectId || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "curriculum.mapped", targetType: "school_curriculum_map", targetId: id });
  return c.json({ id }, 201);
});

// Learner competency evidence (tenant-scoped)
app.get("/evidence", async (c) => {
  const r = requireTenant(c); if (r) return r;
  const t = c.get("tenant")!;
  const studentId = c.req.query("studentId");
  let sql = "SELECT * FROM learner_competency_evidence WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (studentId) { sql += " AND student_id=?"; params.push(studentId); }
  const limit = studentScopeSql(classScope(c.get("access"), "grading.read"), t.tenantId, "student_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " ORDER BY recorded_at DESC LIMIT 200";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ evidence: rows });
});
app.post("/evidence", async (c) => {
  const r = requireTenant(c); if (r) return r;
  const t = c.get("tenant")!;
  const rr = requireRole("owner","admin","teacher")(c); if (rr) return rr;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const id = newId("lce");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO learner_competency_evidence (id, tenant_id, student_id, outcome_id, evidence_type, description, rating, assessor_user_id) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.outcomeId, body?.evidenceType || "observation", body?.description || null, body?.rating || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "competency.evidence_recorded", targetType: "learner_competency_evidence", targetId: id });
  return c.json({ id }, 201);
});

export default app;
