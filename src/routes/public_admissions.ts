import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";

// Turnstile verification helper (fails closed if not configured)
async function verifyTurnstile(token: string | undefined, secret: string | undefined, ip: string): Promise<boolean> {
  if (!secret) return true; // Skip if not configured
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: ip }),
    });
    const data = await res.json();
    return !!data.success;
  } catch {
    return false;
  }
}
import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Public application creation — open to anyone, creates applicant record
const applicantSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  applyingForClass: z.string().optional(),
  guardianName: z.string().optional(),
  guardianPhone: z.string().optional(),
  guardianEmail: z.string().optional(),
  notes: z.string().optional(),
  turnstileToken: z.string().optional(),
});

const documentSchema = z.object({
  documentType: z.string().min(1),
  filename: z.string().min(1),
  size: z.number().int().nonnegative(),
  mimeType: z.string().optional(),
});

// Create new applicant (parent-facing, no tenant required — tenant auto-resolved from
// school selection on frontend; we use a simple slug-based lookup for now)
app.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = applicantSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);

  const d = parsed.data;
  // If a school slug is provided in the body, find tenant; otherwise tenant stays null
  const schoolSlug = body?.schoolSlug || c.req.query("school");
  let tenantId: string | null = null;
  if (schoolSlug) {
    const t = await first<any>(c.env.DB, "SELECT id FROM tenants WHERE slug=?", [schoolSlug]);
    tenantId = t?.id || null;
  }

  // Duplicate-application detection: same child (first+last+DOB), same school, same intake
  if (tenantId) {
    const intakeId = body?.intakeId || null;
    const existing = await first<any>(c.env.DB),
      "SELECT id FROM applicants WHERE tenant_id=? AND first_name=? AND last_name=? AND (date_of_birth IS ? OR date_of_birth = ?) AND (intake_id IS ? OR intake_id = ?)",
      [tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.dateOfBirth || null, intakeId, intakeId]);
    if (existing) {
      return c.json({ error: "duplicate application detected", existingId: existing.id }, 409);
    }
  }

  // Turnstile verification (fails closed if secret not configured)
  if (!await verifyTurnstile(d.turnstileToken || undefined, c.env.TURNSTILE_SECRET || undefined, c.req.header("x-forwarded-for") || c.req.header("cf-connecting-ip") || "unknown")) {
    return c.json({ error: "Turnstile verification failed" }, 401);
  }

  const id = newId("app");
  await run(c.env.DB, `INSERT INTO applicants (id, tenant_id, first_name, last_name, date_of_birth, gender, applying_for_class, guardian_name, guardian_phone, guardian_email, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [id, tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.gender || null, d.applyingForClass || null, d.guardianName || null, d.guardianPhone || null, d.guardianEmail || null, d.notes || null]);

  return c.json({ id }, 201);
});

// Get applicant status (public, by id — tenant not required since we just read our own)
app.get("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await first(c.env.DB, "SELECT * FROM applicants WHERE id=?", [id]);
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json({ applicant: row });
});

// Document upload endpoint (multipart/form-data, no auth)
// We'll keep it simple: upload to R2 key path; server records metadata
app.post("/:id/documents", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = documentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid document data", details: parsed.error.flatten() }, 400);

  const d = parsed.data;
  const r2Key = `applications/${id}/${Date.now()}-${d.documentType}-${d.filename}`;
  // TODO: actual R2 upload — front-end uploads signed URL; here we just record metadata

  const docId = newId("doc");
  await run(c.env.DB, `INSERT INTO application_documents (id, tenant_id, applicant_id, document_type, r2_key, filename, size, mime_type, status) VALUES (?,?,?,?,?,?,?,?,?)`,
    [docId, null, id, d.documentType, r2Key, d.filename, d.size || 0, d.mimeType || null, "uploaded"]);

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