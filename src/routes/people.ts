import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { classScope } from "../lib/access";
import { audit } from "../lib/audit";
import { all, first, newId, now, run } from "../lib/db";
import { auditGrantRefused, canGrantRole } from "../lib/grants";
import { endMembership, joinSchool, pauseParent, restoreMembership } from "../lib/memberships";

/**
 * The school's decisions about people: which parent may see which child, who
 * keeps access, and who teaches which class. Every decision needs a reason.
 */
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const reason = z.string().trim().min(5, "Please write a reason of at least 5 characters.").max(500);
const badInput = (c: any, e: z.ZodError) => c.json({ error: e.issues.find((i) => i.path[0] === "reason")?.message || "Something is missing or not possible." }, 400);

app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  // These decisions are about the whole school, so a role limited to some classes is not enough.
  if (classScope(c.get("access"), c.req.path.includes("/members") ? "roles.manage" : "guardians.write") !== "all") return c.json({ error: "forbidden" }, 403);
  await next();
});

/** Tells the person that something changed. The email names no child and gives no reason. */
export async function tell(env: Env, userId: string, schoolName: string, kind: string, path: string) {
  const to = (await first<any>(env.DB, "SELECT email FROM platform_users WHERE id = ? AND status = 'active'", [userId]))?.email;
  if (!to) return;
  try { await env.NOTIFICATIONS.send({ type: "access_update", to, kind, schoolName, path }); }
  catch (error: any) { console.error("access email not queued", { kind, name: error?.name || "unknown" }); }
}

// ---------- Parents ----------

app.get("/summary", async (c) => {
  const id = c.get("tenant")!.tenantId;
  const row = await first<any>(c.env.DB, "SELECT COUNT(*) AS waiting FROM parent_access_requests WHERE tenant_id = ? AND status = 'pending'", [id]);
  return c.json({ waiting: row?.waiting || 0 });
});

const STUDENT = `s.id, s.first_name || ' ' || s.last_name AS name, s.admission_no AS admissionNo, s.status, cl.name AS className,
  (SELECT group_concat(g.full_name || COALESCE(', ' || g.phone, '') || COALESCE(', ' || g.email, ''), '; ') FROM guardians g WHERE g.tenant_id = s.tenant_id AND g.student_id = s.id) AS contacts
  FROM students s LEFT JOIN classes cl ON cl.id = s.class_id AND cl.tenant_id = s.tenant_id`;

app.get("/requests", async (c) => {
  const tenantId = c.get("tenant")!.tenantId;
  const status = c.req.query("status") === "decided" ? "decided" : "pending";
  const rows = await all<any>(
    c.env.DB,
    `SELECT r.id, r.child_reference AS childReference, r.child_name AS childName, r.parent_name AS parentName, r.relationship, r.phone, r.status, r.created_at AS createdAt,
            r.decided_at AS decidedAt, r.decision_reason AS reason, d.full_name AS decidedBy, u.email, u.email_verified_at IS NOT NULL AS emailConfirmed, m.role AS currentRole, m.status AS currentStatus
       FROM parent_access_requests r JOIN platform_users u ON u.id = r.user_id
       LEFT JOIN platform_users d ON d.id = r.decided_by
       LEFT JOIN memberships m ON m.tenant_id = r.tenant_id AND m.user_id = r.user_id
      WHERE r.tenant_id = ? AND ${status === "pending" ? "r.status = 'pending' ORDER BY r.created_at" : "r.status <> 'pending' ORDER BY r.decided_at DESC"} LIMIT 100`,
    [tenantId],
  );
  // Only the school sees whether the reference belongs to a child.
  const matches = status === "pending" && rows.length
    ? await all<any>(
        c.env.DB,
        `SELECT DISTINCT lower(j.value) AS ref, ${STUDENT} JOIN json_each(?) j ON lower(trim(s.admission_no)) = lower(j.value)
           OR EXISTS (SELECT 1 FROM index_numbers i WHERE i.tenant_id = s.tenant_id AND i.student_id = s.id AND lower(i.index_number) = lower(j.value))
          WHERE s.tenant_id = ?`,
        [JSON.stringify([...new Set(rows.map((r) => r.childReference))]), tenantId],
      )
    : [];
  return c.json({ requests: rows.map((r) => ({ ...r, emailConfirmed: !!r.emailConfirmed, matches: matches.filter((m) => m.ref === r.childReference.toLowerCase()).map(({ ref: _ref, ...m }) => m) })) });
});

/** For choosing the child when the reference was typed wrongly. */
app.get("/students", async (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  if (q.length < 2) return c.json({ students: [] });
  return c.json({
    students: await all<any>(
      c.env.DB,
      `SELECT ${STUDENT} WHERE s.tenant_id = ? AND (instr(lower(s.first_name || ' ' || s.last_name), lower(?)) OR instr(lower(s.last_name || ' ' || s.first_name), lower(?)) OR instr(lower(COALESCE(s.admission_no, '')), lower(?)))
        ORDER BY s.last_name, s.first_name LIMIT 10`,
      [c.get("tenant")!.tenantId, q, q, q],
    ),
  });
});

/** Reasons why this account cannot be connected to a child now. */
async function refuseParent(c: any, userId: string) {
  const tenantId = c.get("tenant")!.tenantId;
  const p = await first<any>(
    c.env.DB,
    "SELECT u.status, u.email, u.email_verified_at, m.role, m.status AS member FROM platform_users u LEFT JOIN memberships m ON m.user_id = u.id AND m.tenant_id = ? WHERE u.id = ?",
    [tenantId, userId],
  );
  if (!p || p.status !== "active") return c.json({ error: "This account is closed or suspended.", code: "account_not_active" }, 409);
  if (!p.email_verified_at) return c.json({ error: "This person has not confirmed their email address. Ask them to sign in once with an email code.", code: "email_not_confirmed" }, 409);
  if (p.member === "suspended" || p.member === "revoked") return c.json({ error: "The school ended this person's access. Restore it under Members first.", code: "membership_suspended" }, 409);
  if (p.role === "student") return c.json({ error: "This is a student account. A parent needs their own account.", code: "student_account" }, 409);
  if (userId === c.get("user")!.id) {
    const other = await first(
      c.env.DB,
      `SELECT 1 FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.user_id <> ? AND m.role IN ('owner','admin') AND m.status = 'active' AND u.status = 'active'`,
      [tenantId, userId],
    );
    if (other) return c.json({ error: "Another administrator must decide about your own child.", code: "own_request" }, 403);
  }
  return null;
}

const requestDecision = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), studentId: z.string().min(1).max(100), reason }),
  z.object({ decision: z.literal("reject"), reason }),
]);
app.post("/requests/:id", async (c) => {
  const parsed = requestDecision.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return badInput(c, parsed.error);
  const d = parsed.data;
  const tenant = c.get("tenant")!;
  const me = c.get("user")!.id;
  const req = await first<any>(c.env.DB, "SELECT * FROM parent_access_requests WHERE tenant_id = ? AND id = ?", [tenant.tenantId, c.req.param("id")]);
  if (!req) return c.json({ error: "not found" }, 404);
  const decided = () => c.json({ error: "Somebody already decided this request.", code: "already_decided" }, 409);
  if (req.status !== "pending") return decided();
  const ts = now();

  if (d.decision === "reject") {
    const res = await run(
      c.env.DB,
      "UPDATE parent_access_requests SET status = 'rejected', decided_by = ?, decided_at = ?, decision_reason = ? WHERE tenant_id = ? AND id = ? AND status = 'pending'",
      [me, ts, d.reason, tenant.tenantId, req.id],
    );
    if (!res.meta?.changes) return decided();
    await audit(c.env, { tenantId: tenant.tenantId, actorUserId: me, action: "parent_access.rejected", targetType: "parent_access_request", targetId: req.id, metadata: { reason: d.reason } });
    await tell(c.env, req.user_id, tenant.name, "parent_declined", `/schools/${tenant.slug}/request-access`);
    return c.json({ ok: true });
  }

  const refused = await refuseParent(c, req.user_id);
  if (refused) return refused;
  // The child was checked against this school by the central reference check.
  const known = await first<any>(
    c.env.DB,
    `SELECT g.id FROM guardians g JOIN platform_users u ON u.id = ?
      WHERE g.tenant_id = ? AND g.student_id = ? AND (g.user_id = u.id OR (g.user_id IS NULL AND lower(g.email) = lower(u.email))) ORDER BY g.user_id IS NULL LIMIT 1`,
    [req.user_id, tenant.tenantId, d.studentId],
  );
  const joined = await joinSchool({ env: c.env, tenantId: tenant.tenantId, userId: req.user_id, actorUserId: me, role: "parent", reason: d.reason });
  if (!joined.ok) return c.json({ error: "This person's access changed. Please load the page again.", code: joined.code }, 409);
  const linkId = known?.id || newId("grd");
  // The link is written only by the request that wins the decision.
  const won = "EXISTS (SELECT 1 FROM parent_access_requests r WHERE r.id = ? AND r.status = 'approved' AND r.guardian_id = ? AND r.decided_by = ? AND r.decided_at = ?)";
  const mark = [req.id, linkId, me, ts];
  const [claimed] = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE parent_access_requests SET status = 'approved', guardian_id = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE tenant_id = ? AND id = ? AND status = 'pending'")
      .bind(linkId, me, ts, d.reason, tenant.tenantId, req.id),
    known
      ? c.env.DB.prepare(`UPDATE guardians SET user_id = ?, link_status = 'approved', link_decided_by = ?, link_decided_at = ?, link_reason = ? WHERE tenant_id = ? AND id = ? AND ${won}`)
          .bind(req.user_id, me, ts, d.reason, tenant.tenantId, linkId, ...mark)
      : c.env.DB.prepare(
          `INSERT INTO guardians (id, tenant_id, student_id, full_name, relationship, phone, email, user_id, link_status, link_decided_by, link_decided_at, link_reason)
           SELECT ?, ?, ?, ?, ?, ?, u.email, u.id, 'approved', ?, ?, ? FROM platform_users u WHERE u.id = ? AND ${won}`,
        ).bind(linkId, tenant.tenantId, d.studentId, req.parent_name, req.relationship, req.phone, me, ts, d.reason, req.user_id, ...mark),
  ]);
  if (!claimed.meta?.changes) {
    await pauseParent({ env: c.env, tenantId: tenant.tenantId, userId: req.user_id, actorUserId: me });
    return decided();
  }
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: me, action: "parent_access.approved", targetType: "guardian", targetId: linkId, metadata: { request: req.id, reason: d.reason } });
  await tell(c.env, req.user_id, tenant.name, "parent_approved", `/schools/${tenant.slug}/login`);
  return c.json({ ok: true });
});

/** Links that work, and older contacts whose email belongs to an account but was never approved. */
app.get("/links", async (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  const rows = await all<any>(
    c.env.DB,
    `SELECT g.id, g.full_name AS parentName, g.relationship, u.email, g.link_status AS status, g.link_decided_at AS decidedAt, g.link_reason AS reason, d.full_name AS decidedBy,
            u.email_verified_at IS NOT NULL AS emailConfirmed, s.first_name || ' ' || s.last_name AS childName, s.admission_no AS admissionNo, cl.name AS className
       FROM guardians g JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
       JOIN platform_users u ON u.id = g.user_id OR (g.user_id IS NULL AND g.link_status = 'pending' AND u.email = lower(trim(g.email)))
       LEFT JOIN platform_users d ON d.id = g.link_decided_by
       LEFT JOIN classes cl ON cl.id = s.class_id AND cl.tenant_id = s.tenant_id
      WHERE g.tenant_id = ?1 AND g.link_status IN ('pending','approved')
        AND (?2 = '' OR instr(lower(g.full_name || ' ' || u.email || ' ' || s.first_name || ' ' || s.last_name || ' ' || COALESCE(s.admission_no, '')), lower(?2)))
      ORDER BY g.link_status = 'approved', s.last_name, s.first_name LIMIT 200`,
    [c.get("tenant")!.tenantId, q],
  );
  return c.json({ links: rows.map((r) => ({ ...r, emailConfirmed: !!r.emailConfirmed })) });
});

app.post("/links/:id", async (c) => {
  const parsed = z.object({ action: z.enum(["approve", "remove"]), reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return badInput(c, parsed.error);
  const d = parsed.data;
  const tenant = c.get("tenant")!;
  const me = c.get("user")!.id;
  const link = await first<any>(
    c.env.DB,
    `SELECT g.id, g.link_status, u.id AS userId FROM guardians g
       LEFT JOIN platform_users u ON u.id = g.user_id OR (g.user_id IS NULL AND u.email = lower(trim(g.email))) WHERE g.tenant_id = ? AND g.id = ?`,
    [tenant.tenantId, c.req.param("id")],
  );
  if (!link || !["pending", "approved"].includes(link.link_status) || !link.userId) return c.json({ error: "not found" }, 404);
  const changed = () => c.json({ error: "Somebody already changed this link.", code: "already_decided" }, 409);
  if (d.action === "approve") {
    if (link.link_status !== "pending") return changed();
    const refused = await refuseParent(c, link.userId);
    if (refused) return refused;
    const joined = await joinSchool({ env: c.env, tenantId: tenant.tenantId, userId: link.userId, actorUserId: me, role: "parent", reason: d.reason });
    if (!joined.ok) return changed();
  }
  const to = d.action === "approve" ? "approved" : link.link_status === "pending" ? "rejected" : "revoked";
  const res = await run(
    c.env.DB,
    "UPDATE guardians SET user_id = ?, link_status = ?, link_decided_by = ?, link_decided_at = ?, link_reason = ? WHERE tenant_id = ? AND id = ? AND link_status = ? AND (user_id IS NULL OR user_id = ?)",
    [link.userId, to, me, now(), d.reason, tenant.tenantId, link.id, link.link_status, link.userId],
  );
  // Without any child left, a parent has no reason to be inside the school.
  await pauseParent({ env: c.env, tenantId: tenant.tenantId, userId: link.userId, actorUserId: me });
  if (!res.meta?.changes) return changed();
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: me, action: `parent_link.${to}`, targetType: "guardian", targetId: link.id, metadata: { reason: d.reason } });
  if (to !== "rejected") await tell(c.env, link.userId, tenant.name, to === "approved" ? "parent_approved" : "parent_removed", `/schools/${tenant.slug}/login`);
  return c.json({ ok: true });
});

// ---------- Members ----------

app.get("/members", async (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  const rows = await all<any>(
    c.env.DB,
    `SELECT m.user_id AS id, u.full_name AS name, u.email, m.role, m.status, m.status_reason AS reason, m.status_changed_at AS changedAt, d.full_name AS changedBy,
            (SELECT COUNT(*) FROM guardians g WHERE g.tenant_id = m.tenant_id AND g.user_id = m.user_id AND g.link_status = 'approved') AS children,
            (SELECT COUNT(DISTINCT cs.class_id) FROM class_subjects cs WHERE cs.tenant_id = m.tenant_id AND cs.teacher_user_id = m.user_id) AS classes
       FROM memberships m JOIN platform_users u ON u.id = m.user_id LEFT JOIN platform_users d ON d.id = m.status_changed_by
      WHERE m.tenant_id = ?1 AND (?2 = '' OR instr(lower(COALESCE(u.full_name, '') || ' ' || u.email), lower(?2)))
      ORDER BY m.status = 'active', u.full_name LIMIT 200`,
    [c.get("tenant")!.tenantId, q],
  );
  return c.json({ members: rows.map((m) => ({ ...m, you: m.id === c.get("user")!.id })) });
});

/** Nobody decides about themselves, or about somebody who holds more rights. */
async function findMember(c: any): Promise<{ member: any; error?: undefined } | { error: Response; member?: undefined }> {
  const tenantId = c.get("tenant")!.tenantId;
  const member = await first<any>(c.env.DB, "SELECT user_id, role, status FROM memberships WHERE tenant_id = ? AND user_id = ?", [tenantId, c.req.param("userId")]);
  if (!member) return { error: c.json({ error: "not found" }, 404) };
  const extra = await all<any>(
    c.env.DB,
    "SELECT DISTINCT ra.role_code FROM staff_role_assignments ra JOIN staff s ON s.id = ra.staff_id AND s.tenant_id = ra.tenant_id WHERE ra.tenant_id = ? AND s.user_id = ? AND ra.status = 'active'",
    [tenantId, member.user_id],
  );
  for (const code of new Set([member.role, ...extra.map((r) => r.role_code)])) {
    if (await canGrantRole(c.env.DB, c.get("access")!, code)) continue;
    await auditGrantRefused(c.env, c.get("access")!, "platform_user", member.user_id, code);
    return { error: c.json({ error: "This person has more rights than you, so you cannot change their access.", code: "grant_refused" }, 403) };
  }
  return { member };
}

app.post("/members/:userId/status", async (c) => {
  const parsed = z.object({ action: z.enum(["suspend", "revoke", "restore"]), asParent: z.boolean().optional(), reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return badInput(c, parsed.error);
  const d = parsed.data;
  const tenant = c.get("tenant")!;
  const me = c.get("user")!.id;
  if (c.req.param("userId") === me) return c.json({ error: "Somebody else must decide about your own access.", code: "own_access" }, 403);
  const found = await findMember(c);
  if (found.error) return found.error;
  const { member } = found;
  const act = { env: c.env, tenantId: tenant.tenantId, userId: member.user_id, actorUserId: me, reason: d.reason };
  if (d.action === "restore") {
    if (member.status === "active") return c.json({ error: "This person already has access." }, 409);
    const status = await restoreMembership({ ...act, from: member.status, role: d.asParent ? "parent" : member.role });
    if (!status) return c.json({ error: "Somebody already changed this person's access.", code: "already_decided" }, 409);
    if (status === "active") await tell(c.env, member.user_id, tenant.name, "restored", `/schools/${tenant.slug}/login`);
    return c.json({ ok: true, status });
  }
  const status = d.action === "suspend" ? "suspended" : "revoked";
  if (member.status === status) return c.json({ error: "This was already done." }, 409);
  if (!(await endMembership({ ...act, status }))) return c.json({ error: "A school must keep at least one active administrator.", code: "last_admin" }, 409);
  await tell(c.env, member.user_id, tenant.name, status, "/support");
  return c.json({ ok: true, status });
});

app.get("/members/:userId/classes", async (c) => {
  const tenantId = c.get("tenant")!.tenantId;
  const [mine, classes, subjects] = await Promise.all([
    all<any>(
      c.env.DB,
      `SELECT cs.id, cl.name AS className, s.name AS subjectName FROM class_subjects cs JOIN classes cl ON cl.id = cs.class_id JOIN subjects s ON s.id = cs.subject_id
        WHERE cs.tenant_id = ? AND cs.teacher_user_id = ? ORDER BY cl.name, s.name`,
      [tenantId, c.req.param("userId")],
    ),
    all<any>(c.env.DB, "SELECT id, name FROM classes WHERE tenant_id = ? ORDER BY name", [tenantId]),
    all<any>(c.env.DB, "SELECT id, name FROM subjects WHERE tenant_id = ? ORDER BY name", [tenantId]),
  ]);
  return c.json({ assigned: mine, classes, subjects });
});

const assignSchema = z.object({ classId: z.string().min(1), subjectId: z.string().min(1), replace: z.boolean().optional(), reason });
app.post("/members/:userId/classes", async (c) => {
  const parsed = assignSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return badInput(c, parsed.error);
  const d = parsed.data;
  const tenantId = c.get("tenant")!.tenantId;
  const me = c.get("user")!.id;
  const found = await findMember(c);
  if (found.error) return found.error;
  if (found.member.status !== "active" || ["parent", "student"].includes(found.member.role)) return c.json({ error: "Only active staff can teach a class." }, 409);
  const now_ = await first<any>(
    c.env.DB,
    "SELECT cs.id, cs.teacher_user_id AS teacher, u.full_name AS name FROM class_subjects cs LEFT JOIN platform_users u ON u.id = cs.teacher_user_id WHERE cs.tenant_id = ? AND cs.class_id = ? AND cs.subject_id = ?",
    [tenantId, d.classId, d.subjectId],
  );
  if (now_?.teacher === found.member.user_id) return c.json({ error: "This class is already assigned to this person." }, 409);
  if (now_?.teacher && !d.replace) return c.json({ error: `${now_.name || "Somebody else"} teaches this subject in this class now.`, code: "has_teacher" }, 409);
  const res = await run(
    c.env.DB,
    `INSERT INTO class_subjects (id, tenant_id, class_id, subject_id, teacher_user_id) VALUES (?,?,?,?,?)
     ON CONFLICT (tenant_id, class_id, subject_id) DO UPDATE SET teacher_user_id = excluded.teacher_user_id WHERE teacher_user_id IS ?`,
    [newId("cs"), tenantId, d.classId, d.subjectId, found.member.user_id, now_?.teacher || null],
  );
  if (!res.meta?.changes) return c.json({ error: "Somebody just changed this class. Please look again.", code: "already_decided" }, 409);
  await audit(c.env, { tenantId, actorUserId: me, action: "teacher.allocated", targetType: "platform_user", targetId: found.member.user_id, metadata: { classId: d.classId, subjectId: d.subjectId, replaced: now_?.teacher || null, reason: d.reason } });
  return c.json({ ok: true }, 201);
});

app.post("/members/:userId/classes/:id/remove", async (c) => {
  const parsed = z.object({ reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return badInput(c, parsed.error);
  const tenantId = c.get("tenant")!.tenantId;
  const found = await findMember(c);
  if (found.error) return found.error;
  // The subject stays in the class. Only the teacher is taken away.
  const res = await run(c.env.DB, "UPDATE class_subjects SET teacher_user_id = NULL WHERE tenant_id = ? AND id = ? AND teacher_user_id = ?", [tenantId, c.req.param("id"), found.member.user_id]);
  if (!res.meta?.changes) return c.json({ error: "not found" }, 404);
  await audit(c.env, { tenantId, actorUserId: c.get("user")!.id, action: "teacher.allocation_removed", targetType: "platform_user", targetId: found.member.user_id, metadata: { allocation: c.req.param("id"), reason: parsed.data.reason } });
  return c.json({ ok: true });
});

export default app;
