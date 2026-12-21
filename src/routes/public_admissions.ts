import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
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
  // (frontend will handle tenant selection; for now default to null and let admin view it)
  const schoolSlug = body?.schoolSlug || c.req.query("school");
  let tenantId: string | null = null;
  if (schoolSlug) {
    const t = await first<any>(c.env.DB, "SELECT id FROM tenants WHERE slug=?", [schoolSlug]);
    tenantId = t?.id || null;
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

export default app;