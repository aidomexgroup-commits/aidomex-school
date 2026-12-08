import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requirePermission } from "../middleware/auth";
import { ONBOARDING_SECTIONS, computeReadiness } from "../lib/workforce";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

const SECTION_KEYS = new Set(ONBOARDING_SECTIONS.map((s) => s.key));

app.get("/steps", (c) => c.json({ sections: ONBOARDING_SECTIONS }));

app.get("/school", async (c) => {
  const t = c.get("tenant")!;
  const [row, tenant] = await Promise.all([
    first<any>(c.env.DB, "SELECT * FROM school_onboarding WHERE tenant_id = ?", [t.tenantId]),
    first<any>(c.env.DB, "SELECT id, slug, name, status, custom_domain, branding_json FROM tenants WHERE id = ?", [t.tenantId]),
  ]);
  const sections = row ? JSON.parse(row.sections_json || "{}") : {};
  return c.json({
    onboarding: row ? { ...row, sections, sections_json: undefined } : {
      tenant_id: t.tenantId, current_section: "identity", sections: {}, readiness_pct: 0, status: "in_progress",
    },
    tenant,
    sections: ONBOARDING_SECTIONS,
    readiness: computeReadiness(sections),
  });
});

app.put("/school", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("onboarding.manage")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid input" }, 400);
  if (body.section && !SECTION_KEYS.has(String(body.section))) return c.json({ error: "unknown section" }, 400);

  const existing = await first<any>(c.env.DB, "SELECT * FROM school_onboarding WHERE tenant_id = ?", [t.tenantId]);
  const sections = existing ? JSON.parse(existing.sections_json || "{}") : {};
  if (body.sections && typeof body.sections === "object") {
    for (const [key, value] of Object.entries(body.sections)) {
      if (SECTION_KEYS.has(key)) sections[key] = value;
    }
  } else if (body.section) {
    sections[body.section] = body.data || {};
  }
  const readiness = computeReadiness(sections);
  const current = body.currentSection && SECTION_KEYS.has(body.currentSection) ? body.currentSection : existing?.current_section || "identity";
  const status = existing?.status === "active" ? "active" : existing?.status === "submitted" ? "submitted" : "in_progress";

  if (existing) {
    await run(c.env.DB,
      "UPDATE school_onboarding SET current_section=?, sections_json=?, readiness_pct=?, status=?, updated_by=?, updated_at=? WHERE tenant_id=?",
      [current, JSON.stringify(sections), readiness, status, user.id, new Date().toISOString(), t.tenantId]);
  } else {
    await run(c.env.DB,
      "INSERT INTO school_onboarding (tenant_id, current_section, sections_json, readiness_pct, status, updated_by) VALUES (?,?,?,?,?,?)",
      [t.tenantId, current, JSON.stringify(sections), readiness, "in_progress", user.id]);
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "onboarding.saved", targetType: "school_onboarding", targetId: t.tenantId, metadata: { section: body.section || null, readiness } });
  return c.json({ ok: true, readiness, currentSection: current });
});

app.post("/school/submit", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("onboarding.manage")(c); if (r) return r;
  const existing = await first<any>(c.env.DB, "SELECT * FROM school_onboarding WHERE tenant_id = ?", [t.tenantId]);
  if (!existing) return c.json({ error: "onboarding has not been started" }, 400);
  const sections = JSON.parse(existing.sections_json || "{}");
  const readiness = computeReadiness(sections);
  const required = ONBOARDING_SECTIONS.filter((s) => s.key !== "review");
  const missing = required.filter((s) => !sections[s.key] || !s.requiredFields.every((f) => {
    const v = sections[s.key][f];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== "";
  })).map((s) => s.key);
  if (missing.length) return c.json({ error: "onboarding incomplete", missing, readiness }, 422);

  await run(c.env.DB, "UPDATE school_onboarding SET status='submitted', submitted_at=?, readiness_pct=?, updated_by=? WHERE tenant_id=?",
    [new Date().toISOString(), readiness, user.id, t.tenantId]);
  const pending = await first(c.env.DB, "SELECT id FROM onboarding_approvals WHERE tenant_id=? AND subject_type='school' AND subject_id=? AND status='pending'", [t.tenantId, t.tenantId]);
  if (!pending) {
    await run(c.env.DB, "INSERT INTO onboarding_approvals (id, tenant_id, subject_type, subject_id, stage, created_by) VALUES (?,?,?,?,?,?)",
      [newId("apr"), t.tenantId, "school", t.tenantId, "final", user.id]);
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "onboarding.submitted", targetType: "school_onboarding", targetId: t.tenantId, metadata: { readiness } });
  return c.json({ ok: true, status: "submitted", readiness });
});

app.post("/school/activate", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("onboarding.manage")(c); if (r) return r;
  const row = await first<any>(c.env.DB, "SELECT * FROM school_onboarding WHERE tenant_id = ?", [t.tenantId]);
  if (!row) return c.json({ error: "onboarding has not been started" }, 400);
  if (row.status !== "submitted" && row.status !== "active") return c.json({ error: "submit onboarding before activation" }, 409);
  const sections = JSON.parse(row.sections_json || "{}");
  const applied = { campuses: 0, departments: 0, orgUnits: 0, classes: 0, academicYears: 0 };

  // Apply campus/department/unit configuration that has not been created yet.
  const campusList = Array.isArray(sections?.campuses?.list) ? sections.campuses.list : [];
  for (const campus of campusList) {
    const name = typeof campus === "string" ? campus : campus?.name;
    if (!name) continue;
    const exists = await first(c.env.DB, "SELECT id FROM campuses WHERE tenant_id=? AND lower(name)=lower(?)", [t.tenantId, name]);
    if (!exists) {
      const campusId = newId("cmp");
      await run(c.env.DB, "INSERT INTO campuses (id, tenant_id, name, address) VALUES (?,?,?,?)",
        [campusId, t.tenantId, name, (typeof campus === "object" && campus.address) || null]);
      await run(c.env.DB, "INSERT INTO org_units (id, tenant_id, campus_id, unit_type, name) VALUES (?,?,?,?,?)",
        [newId("unit"), t.tenantId, campusId, "campus", name]);
      applied.campuses++; applied.orgUnits++;
    }
  }
  const deptList = Array.isArray(sections?.departments?.list) ? sections.departments.list : [];
  for (const dept of deptList) {
    const name = typeof dept === "string" ? dept : dept?.name;
    if (!name) continue;
    const exists = await first(c.env.DB, "SELECT id FROM departments WHERE tenant_id=? AND lower(name)=lower(?)", [t.tenantId, name]);
    if (!exists) {
      const deptId = newId("dep");
      await run(c.env.DB, "INSERT INTO departments (id, tenant_id, name, description) VALUES (?,?,?,?)",
        [deptId, t.tenantId, name, (typeof dept === "object" && dept.description) || null]);
      await run(c.env.DB, "INSERT INTO org_units (id, tenant_id, unit_type, name) VALUES (?,?,?,?)",
        [newId("unit"), t.tenantId, "department", name]);
      applied.departments++; applied.orgUnits++;
    }
  }
  const ay = sections?.academic?.academicYear;
  if (ay && typeof ay === "object" && ay.name) {
    const exists = await first(c.env.DB, "SELECT id FROM academic_years WHERE tenant_id=? AND name=?", [t.tenantId, ay.name]);
    if (!exists) {
      await run(c.env.DB, "INSERT INTO academic_years (id, tenant_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,?,1)",
        [newId("ay"), t.tenantId, ay.name, ay.startDate || "2026-01-01", ay.endDate || "2026-12-31"]);
      applied.academicYears++;
    }
  }
  const classList = Array.isArray(sections?.academic?.classes) ? sections.academic.classes : [];
  for (const cls of classList) {
    const name = typeof cls === "string" ? cls : cls?.name;
    if (!name) continue;
    const exists = await first(c.env.DB, "SELECT id FROM classes WHERE tenant_id=? AND lower(name)=lower(?)", [t.tenantId, name]);
    if (!exists) {
      await run(c.env.DB, "INSERT INTO classes (id, tenant_id, name, level) VALUES (?,?,?,?)",
        [newId("cls"), t.tenantId, name, (typeof cls === "object" && cls.level) || null]);
      applied.classes++;
    }
  }

  await run(c.env.DB, "UPDATE school_onboarding SET status='active', activated_at=?, updated_by=? WHERE tenant_id=?",
    [new Date().toISOString(), user.id, t.tenantId]);
  await run(c.env.DB, "UPDATE tenants SET status='active', updated_at=? WHERE id=?", [new Date().toISOString(), t.tenantId]);
  await run(c.env.DB, "UPDATE onboarding_approvals SET status='approved', decided_by=?, decided_at=? WHERE tenant_id=? AND subject_type='school' AND status='pending'",
    [user.id, new Date().toISOString(), t.tenantId]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "onboarding.activated", targetType: "tenant", targetId: t.tenantId, metadata: applied });
  return c.json({ ok: true, status: "active", applied });
});

// Existing lightweight session/tasks API retained for the original setup checklist.
app.get("/session", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const row = await first<any>(c.env.DB, "SELECT * FROM onboarding_sessions WHERE tenant_id=? AND user_id=?", [t.tenantId, user.id]);
  return c.json({ session: row || null });
});

app.put("/session", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const existing = await first<any>(c.env.DB, "SELECT id FROM onboarding_sessions WHERE tenant_id=? AND user_id=?", [t.tenantId, user.id]);
  if (existing) {
    await run(c.env.DB, "UPDATE onboarding_sessions SET current_step=?, completed_steps=?, readiness_pct=?, updated_at=? WHERE tenant_id=? AND user_id=?",
      [body?.currentStep || null, body?.completedSteps ? JSON.stringify(body.completedSteps) : null, body?.readinessPct ?? 0, new Date().toISOString(), t.tenantId, user.id]);
  } else {
    await run(c.env.DB, "INSERT INTO onboarding_sessions (id, tenant_id, user_id, current_step, completed_steps, readiness_pct) VALUES (?,?,?,?,?,?)",
      [newId("ons"), t.tenantId, user.id, body?.currentStep || null, body?.completedSteps ? JSON.stringify(body.completedSteps) : null, body?.readinessPct ?? 0]);
  }
  return c.json({ ok: true });
});

app.get("/tasks", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM onboarding_tasks WHERE tenant_id=? ORDER BY created_at", [t.tenantId]);
  return c.json({ tasks: rows });
});

app.post("/tasks", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  const id = newId("ont");
  await run(c.env.DB, "INSERT INTO onboarding_tasks (id, tenant_id, title, description, required, module) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.title || "Task", body?.description || null, body?.required ? 1 : 0, body?.module || null]);
  return c.json({ id }, 201);
});

app.put("/tasks/:id", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  await run(c.env.DB, "UPDATE onboarding_tasks SET status=? WHERE tenant_id=? AND id=?", [body?.status || "done", t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

export default app;
