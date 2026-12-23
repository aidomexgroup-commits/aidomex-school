import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { requireAuth, requireRole } from "../middleware/auth";
import { audit } from "../lib/audit";
import { randomToken, hashToken } from "../lib/workforce";
import {
  LEGAL_DOCUMENTS,
  LEGAL_BY_ID,
  pendingLegalDocs,
  requiredDocsForRole,
  validateLegalAcceptance,
  recordLegalAcceptance,
  acceptedCurrentDocs,
} from "../lib/legal";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Public list of current legal documents and versions.
app.get("/documents", (c) => {
  return c.json({
    documents: LEGAL_DOCUMENTS.map((d) => ({
      ...d,
      downloadUrl: `/legal/${d.id}.md`,
    })),
    notice:
      "These documents are flagged for review by qualified Ugandan legal counsel before they are treated as approved legal instruments.",
  });
});

// Current-user acceptance status and history.
app.get("/status", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const membership = c.get("membership");
  const role = user.isPlatformAdmin ? "owner" : membership?.role || null;
  const requiredIds = requiredDocsForRole(role);
  const accepted = await acceptedCurrentDocs(c.env.DB, user.id, requiredIds);
  const pending = await pendingLegalDocs(c.env.DB, user.id, role);
  const history = await all<any>(
    c.env.DB,
    "SELECT id, tenant_id, document_id, document_version, accepted_at, acceptance_method, consent_reference FROM legal_acceptances WHERE user_id = ? ORDER BY accepted_at DESC LIMIT 100",
    [user.id],
  );
  return c.json({ required: requiredIds, accepted, pending, history });
});

// Explicit acceptance of required documents (checkbox is never implied).
app.post("/accept", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const membership = c.get("membership");
  const role = user.isPlatformAdmin ? "owner" : membership?.role || null;
  // Only what is still missing: documents accepted earlier, perhaps in another
  // role or school, are not on the person's screen and must not block them.
  const requiredIds = (await pendingLegalDocs(c.env.DB, user.id, role)).map((d) => d.id);
  const body = await c.req.json().catch(() => null);
  const check = validateLegalAcceptance(body, requiredIds);
  if (!check.ok) {
    return c.json({ error: check.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: check.missing }, 400);
  }
  const sessionId = c.get("sessionId") || null;
  await recordLegalAcceptance(c.env.DB, {
    userId: user.id,
    tenantId: membership?.tenantId || c.get("tenant")?.tenantId || null,
    documents: check.accepted,
    method: "web_checkbox",
    consentReference: typeof body?.consentReference === "string" ? body.consentReference : null,
    sessionId,
    metadata: { path: c.req.path },
  });
  const pending = await pendingLegalDocs(c.env.DB, user.id, role);
  return c.json({ ok: true, pending });
});

// Acceptance history for authorized institution administrators and platform compliance.
app.get("/acceptances", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  const membership = c.get("membership");
  if (!user.isPlatformAdmin || tenant) {
    const r = requireRole("owner", "admin")(c);
    if (r) return r;
    if (!membership || !tenant) return c.json({ error: "forbidden" }, 403);
  }
  const tenantId = tenant?.tenantId || null;
  const rows = user.isPlatformAdmin && !tenantId
    ? await all<any>(
        c.env.DB,
        `SELECT a.*, u.email AS user_email, u.full_name AS user_name
           FROM legal_acceptances a LEFT JOIN platform_users u ON u.id = a.user_id
          ORDER BY a.accepted_at DESC LIMIT 500`,
      )
    : await all<any>(
        c.env.DB,
        `SELECT a.*, u.email AS user_email, u.full_name AS user_name
           FROM legal_acceptances a LEFT JOIN platform_users u ON u.id = a.user_id
          WHERE a.tenant_id = ? ORDER BY a.accepted_at DESC LIMIT 500`,
        [tenantId],
      );
  return c.json({ acceptances: rows });
});

// ---------- Guardian consent workflow (institution-controlled) ----------

const consentRequestSchema = zSchema();

function zSchema() {
  return {
    parse(input: any) {
      const studentId = typeof input?.studentId === "string" ? input.studentId.trim() : "";
      const guardianName = typeof input?.guardianName === "string" ? input.guardianName.trim() : "";
      const guardianEmail = typeof input?.guardianEmail === "string" ? input.guardianEmail.trim() : "";
      const guardianPhone = typeof input?.guardianPhone === "string" ? input.guardianPhone.trim() : "";
      if (!guardianName) return { ok: false as const, error: "Guardian name is required." };
      if (!guardianEmail && !guardianPhone) return { ok: false as const, error: "Guardian email or phone is required." };
      return { ok: true as const, value: { studentId, guardianName, guardianEmail, guardianPhone } };
    },
  };
}

app.post("/consents/request", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  if (!tenant) return c.json({ error: "tenant not resolved" }, 400);
  const r = requireRole("owner", "admin")(c);
  if (r) return r;
  const parsed = consentRequestSchema.parse(await c.req.json().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const doc = LEGAL_BY_ID.child_data;
  const token = randomToken();
  const tokenHash = await hashToken(token);
  const id = newId("gcs");
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString();
  await run(
    c.env.DB,
    `INSERT INTO guardian_consents
      (id, tenant_id, student_id, guardian_name, guardian_email, guardian_phone, token_hash, document_id, document_version, status, requested_by, expires_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      tenant.tenantId,
      parsed.value.studentId || null,
      parsed.value.guardianName,
      parsed.value.guardianEmail || null,
      parsed.value.guardianPhone || null,
      tokenHash,
      doc.id,
      doc.version,
      "pending",
      user.id,
      expiresAt,
      now,
      now,
    ],
  );
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: user.id, action: "guardian_consent.requested", targetType: "guardian_consent", targetId: id });
  return c.json(
    {
      id,
      consentUrl: `/consent/${token}`,
      expiresAt,
      document: { id: doc.id, title: doc.title, version: doc.version },
    },
    201,
  );
});

app.get("/consents", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  if (!tenant) return c.json({ error: "tenant not resolved" }, 400);
  const r = requireRole("owner", "admin")(c);
  if (r) return r;
  const rows = await all<any>(
    c.env.DB,
    `SELECT g.id, g.tenant_id, g.student_id, g.guardian_name, g.guardian_email, g.guardian_phone,
            g.document_id, g.document_version, g.status, g.consent_reference, g.accepted_at,
            g.expires_at, g.created_at, s.first_name, s.last_name
       FROM guardian_consents g
       LEFT JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
      WHERE g.tenant_id = ? ORDER BY g.created_at DESC LIMIT 200`,
    [tenant.tenantId],
  );
  return c.json({ consents: rows });
});

// Public: read a consent request by its one-time token.
app.get("/consents/:token", async (c) => {
  const tokenHash = await hashToken(c.req.param("token"));
  const row = await first<any>(
    c.env.DB,
    `SELECT g.id, g.guardian_name, g.document_id, g.document_version, g.status, g.expires_at,
            g.accepted_at, t.name AS school_name, s.first_name, s.last_name
       FROM guardian_consents g
       JOIN tenants t ON t.id = g.tenant_id
       LEFT JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
      WHERE g.token_hash = ?`,
    [tokenHash],
  );
  if (!row) return c.json({ error: "consent request not found" }, 404);
  if (row.status === "pending" && row.expires_at && Date.parse(row.expires_at) < Date.now()) {
    return c.json({ error: "consent request has expired" }, 410);
  }
  const doc = LEGAL_BY_ID[row.document_id];
  return c.json({ consent: row, document: doc ? { id: doc.id, title: doc.title, version: doc.version } : null });
});

// Public: guardian grants or declines consent. Server time is authoritative.
app.post("/consents/:token/respond", async (c) => {
  const tokenHash = await hashToken(c.req.param("token"));
  const body = await c.req.json().catch(() => null);
  if (typeof body?.granted !== "boolean") return c.json({ error: "granted must be true or false" }, 400);
  const row = await first<any>(
    c.env.DB,
    "SELECT id, status, expires_at FROM guardian_consents WHERE token_hash = ?",
    [tokenHash],
  );
  if (!row) return c.json({ error: "consent request not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "consent request is no longer pending" }, 409);
  if (row.expires_at && Date.parse(row.expires_at) < Date.now()) {
    return c.json({ error: "consent request has expired" }, 410);
  }
  const now = new Date().toISOString();
  const status = body.granted ? "granted" : "declined";
  const reference = `guardian:${row.id}:${now}`;
  await run(
    c.env.DB,
    "UPDATE guardian_consents SET status=?, accepted_at=?, consent_reference=?, updated_at=? WHERE id=? AND status='pending'",
    [status, now, reference, now, row.id],
  );
  return c.json({ ok: true, status, acceptedAt: now, consentReference: reference });
});

export default app;
