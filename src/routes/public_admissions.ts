import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { first, run, newId } from "../lib/db";
import { clientIp, hashIdentifier, rateLimit } from "../lib/otp";
import { schoolIsClosed } from "../middleware/auth";
import { refuseBots } from "../lib/bot-check";

import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// These routes work without an account, so they are limited per visitor address.
app.use("*", async (c, next) => {
  const write = c.req.method !== "GET";
  const ip = await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw));
  const limit = await rateLimit(c.env.DB, `admissions:${write ? "write" : "read"}:ip:${ip}`, write ? 20 : 120, 60 * 60 * 1000);
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
  }
  await next();
});

/** An application goes no further, and takes no payment, while the school is suspended or limited. */
app.use("/:id/*", async (c, next) => {
  if (c.req.method !== "GET") {
    const school = await first<any>(c.env.DB, "SELECT t.status, t.limited_at FROM applicants a JOIN tenants t ON t.id = a.tenant_id WHERE a.id = ?", [c.req.param("id")]);
    if (school && (schoolIsClosed(school.status) || school.limited_at)) return c.json({ error: "this school cannot process applications now", code: "school_unavailable" }, 403);
  }
  await next();
});

// Public application creation — open to anyone for schools that are publicly
// listed and have admissions open.
const applicantSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  applyingForClass: z.string().optional(),
  guardianName: z.string().optional(),
  guardianPhone: z.string().optional(),
  guardianEmail: z.string().optional(),
  notes: z.string().optional(),
  intakeId: z.string().optional(),
  schoolSlug: z.string().optional(),
  turnstileToken: z.string().optional(),
});

const documentSchema = z.object({
  documentType: z.string().min(1),
  filename: z.string().min(1),
  size: z.number().int().nonnegative(),
  mimeType: z.string().optional(),
});

async function publicAdmissionsTenant(c: any, slug: string | null | undefined) {
  if (!slug) return { error: "school is required", status: 400 } as const;
  const t = await first<any>(
    c.env.DB,
    "SELECT id, is_public_listing, admissions_open, public_page_status, status, limited_at FROM tenants WHERE slug = ?",
    [slug],
  );
  if (!t || t.is_public_listing !== 1 || t.public_page_status !== "published" || schoolIsClosed(t.status)) return { error: "school not found", status: 404 } as const;
  if (t.admissions_open !== 1 || t.limited_at) return { error: "admissions are closed for this school", status: 403 } as const;
  return { tenant: t } as const;
}

// Create new applicant (parent-facing, no tenant required — school resolved by slug)
app.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = applicantSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);

  const d = parsed.data;
  const schoolSlug = d.schoolSlug || c.req.query("school");
  const resolved = await publicAdmissionsTenant(c, schoolSlug);
  if ("error" in resolved) return c.json({ error: resolved.error }, resolved.status);
  const tenantId = resolved.tenant.id;

  // A selected intake must belong to the school and still be open.
  let intakeId: string | null = null;
  if (d.intakeId) {
    const intake = await first<any>(
      c.env.DB,
      "SELECT id FROM admission_intakes WHERE id = ? AND tenant_id = ? AND status = 'open'",
      [d.intakeId, tenantId],
    );
    if (!intake) return c.json({ error: "selected intake is not open" }, 400);
    intakeId = intake.id;
  }

  // Duplicate-application detection: same child (first+last+DOB), same school, same intake
  const existing = await first<any>(c.env.DB,
    "SELECT id FROM applicants WHERE tenant_id=? AND first_name=? AND last_name=? AND (date_of_birth IS ? OR date_of_birth = ?) AND (intake_id IS ? OR intake_id = ?)",
    [tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.dateOfBirth || null, intakeId, intakeId]);
  if (existing) {
    // The application id opens the application, so it is never given to somebody
    // who only knows a child's name.
    return c.json({ error: "duplicate application detected" }, 409);
  }

  const bot = await refuseBots(c, d.turnstileToken); if (bot) return bot;

  const id = newId("app");
  await run(c.env.DB, `INSERT INTO applicants (id, tenant_id, first_name, last_name, date_of_birth, gender, applying_for_class, guardian_name, guardian_phone, guardian_email, notes, intake_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.gender || null, d.applyingForClass || null, d.guardianName || null, d.guardianPhone || null, d.guardianEmail || null, d.notes || null, intakeId]);

  return c.json({ id }, 201);
});

// Get applicant status (public, by id — limited fields only)
app.get("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await first<any>(
    c.env.DB,
    `SELECT id, tenant_id, first_name, last_name, status, applying_for_class, intake_id,
            admission_fee_paid, documents_verified, offer_accepted_at, registered_at,
            created_at, updated_at
       FROM applicants WHERE id=?`,
    [id],
  );
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json({ applicant: row });
});

// Document upload endpoint (no auth; records metadata against the applicant's school)
app.post("/:id/documents", async (c) => {
  const id = c.req.param("id");
  const applicant = await first<any>(c.env.DB, "SELECT id, tenant_id FROM applicants WHERE id=?", [id]);
  if (!applicant || !applicant.tenant_id) return c.json({ error: "application not found" }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = documentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid document data", details: parsed.error.flatten() }, 400);

  const d = parsed.data;
  const r2Key = `applications/${applicant.tenant_id}/${id}/${Date.now()}-${d.documentType}-${d.filename}`;
  // TODO: actual R2 upload — front-end uploads signed URL; here we just record metadata

  const docId = newId("doc");
  await run(c.env.DB, `INSERT INTO application_documents (id, tenant_id, applicant_id, document_type, r2_key, filename, size, mime_type, status) VALUES (?,?,?,?,?,?,?,?,?)`,
    [docId, applicant.tenant_id, id, d.documentType, r2Key, d.filename, d.size || 0, d.mimeType || null, "uploaded"]);

  return c.json({ docId, r2Key }, 201);
});

// Create payment intent for admission fee
app.post("/:id/pay", async (c) => {
  const id = c.req.param("id");
  const applicant = await first<any>(c.env.DB, "SELECT * FROM applicants WHERE id=?", [id]);
  if (!applicant) return c.json({ error: "not found" }, 404);
  if (!applicant.tenant_id) return c.json({ error: "school not specified" }, 400);

  // Get intake to check admission fee
  let fee = 0;
  let currency = "UGX";
  if (applicant.intake_id) {
    const intake = await first<any>(c.env.DB, "SELECT admission_fee, currency FROM admission_intakes WHERE id=?", [applicant.intake_id]);
    if (intake) {
      fee = Number(intake.admission_fee || 0);
      currency = intake.currency || "UGX";
    }
  }

  if (fee <= 0) return c.json({ error: "no admission fee required" }, 400);

  const body = await c.req.json().catch(() => null);
  const intentId = newId("pi");
  await run(c.env.DB, `INSERT INTO payment_intents (id, tenant_id, invoice_id, amount, currency, channel, provider, status, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?)`,
    [intentId, applicant.tenant_id, null, fee, currency, body?.channel || "card", body?.provider || null, "initiated", crypto.randomUUID()]);

  // Link intent to applicant
  await run(c.env.DB, "UPDATE applicants SET admission_fee_intent_id=?, updated_at=? WHERE id=?", [intentId, new Date().toISOString(), id]);

  return c.json({ intentId, amount: fee, currency }, 201);
});

// Parent accepts offer (updates applicant status to accepted)
app.put("/:id/accept-offer", async (c) => {
  const id = c.req.param("id");
  const applicant = await first<any>(c.env.DB, "SELECT * FROM applicants WHERE id=?", [id]);
  if (!applicant) return c.json({ error: "not found" }, 404);
  if (applicant.status !== "offered") return c.json({ error: "offer not pending" }, 400);
  await run(c.env.DB, "UPDATE applicants SET status='accepted', offer_accepted_at=?, updated_at=? WHERE id=?", [new Date().toISOString(), new Date().toISOString(), id]);
  return c.json({ ok: true });
});

// Parent declines offer
app.put("/:id/decline-offer", async (c) => {
  const id = c.req.param("id");
  const applicant = await first<any>(c.env.DB, "SELECT * FROM applicants WHERE id=?", [id]);
  if (!applicant) return c.json({ error: "not found" }, 404);
  if (applicant.status !== "offered") return c.json({ error: "offer not pending" }, 400);
  const body = await c.req.json().catch(() => null);
  await run(c.env.DB, "UPDATE applicants SET status='declined', declined_reason=?, updated_at=? WHERE id=?", [body?.reason || null, new Date().toISOString(), id]);
  return c.json({ ok: true });
});

export default app;
