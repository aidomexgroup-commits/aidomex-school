import { all, run, newId } from "./db";

export type LegalDocumentId =
  | "terms"
  | "privacy"
  | "service_agreement"
  | "dpa"
  | "acceptable_use"
  | "child_data"
  | "cookie"
  | "support";

export type LegalDocumentMeta = {
  id: LegalDocumentId;
  title: string;
  version: string;
  effectiveDate: string;
  requiredFor: "institution" | "user" | "parent" | "notice";
  url: string;
};

/**
 * Current legal document versions. Registering institutions accept the four
 * institution documents; every other account accepts Terms and Privacy. All
 * documents are flagged for review by qualified Ugandan legal counsel.
 */
export const LEGAL_DOCUMENTS: LegalDocumentMeta[] = [
  { id: "terms", title: "Terms and Conditions", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "user", url: "/legal/terms" },
  { id: "privacy", title: "Privacy Policy", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "user", url: "/legal/privacy" },
  { id: "service_agreement", title: "School Service Agreement", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "institution", url: "/legal/service_agreement" },
  { id: "dpa", title: "Data Processing Agreement", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "institution", url: "/legal/dpa" },
  { id: "acceptable_use", title: "Acceptable Use Policy", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "notice", url: "/legal/acceptable_use" },
  { id: "child_data", title: "Child and Learner Data Protection Notice", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "parent", url: "/legal/child_data" },
  { id: "cookie", title: "Cookie Policy", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "notice", url: "/legal/cookie" },
  { id: "support", title: "Support and Service Availability Policy", version: "1.0", effectiveDate: "2026-12-22", requiredFor: "notice", url: "/legal/support" },
];

export const LEGAL_BY_ID: Record<string, LegalDocumentMeta> = Object.fromEntries(
  LEGAL_DOCUMENTS.map((d) => [d.id, d]),
);

export const INSTITUTION_REQUIRED_DOCS: LegalDocumentId[] = [
  "terms",
  "privacy",
  "service_agreement",
  "dpa",
];
export const USER_REQUIRED_DOCS: LegalDocumentId[] = ["terms", "privacy"];

export function requiredDocsForRole(role: string | null | undefined): LegalDocumentId[] {
  if (role === "owner" || role === "admin" || role === "platform_admin") {
    return [...INSTITUTION_REQUIRED_DOCS];
  }
  return [...USER_REQUIRED_DOCS];
}

export type AcceptanceInput = { id: string; version: string };

/**
 * Validates an explicit acceptance payload. Every required current document
 * must be present at its current version and the caller must confirm acceptance.
 * Checkboxes are never implied or preselected.
 */
export function validateLegalAcceptance(
  body: any,
  requiredIds: LegalDocumentId[],
): { ok: true; accepted: AcceptanceInput[] } | { ok: false; missing: LegalDocumentId[]; error: string } {
  const raw = body?.legalAcceptance;
  const confirmed = raw && typeof raw === "object" && raw.accepted === true;
  const provided: AcceptanceInput[] = Array.isArray(raw?.documents)
    ? raw.documents
        .filter((d: any) => d && typeof d.id === "string" && typeof d.version === "string")
        .map((d: any) => ({ id: d.id, version: d.version }))
    : [];

  const missing = requiredIds.filter((id) => {
    const current = LEGAL_BY_ID[id];
    if (!current) return true;
    return !provided.some((p) => p.id === id && p.version === current.version);
  });

  if (!confirmed || missing.length > 0) {
    return {
      ok: false,
      missing,
      error:
        "You must read and explicitly accept the required legal documents before continuing: " +
        missing.map((id) => LEGAL_BY_ID[id]?.title || id).join(", "),
    };
  }
  return { ok: true, accepted: provided };
}

export async function recordLegalAcceptance(
  db: D1Database,
  params: {
    userId: string;
    tenantId: string | null;
    documents: AcceptanceInput[];
    method: string;
    consentReference?: string | null;
    sessionId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const now = new Date().toISOString();
  for (const doc of params.documents) {
    const meta = LEGAL_BY_ID[doc.id];
    if (!meta || meta.version !== doc.version) continue;
    await run(
      db,
      `INSERT INTO legal_acceptances
        (id, user_id, tenant_id, document_id, document_version, accepted_at, acceptance_method, consent_reference, session_id, metadata_json, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        newId("lga"),
        params.userId,
        params.tenantId,
        doc.id,
        doc.version,
        now,
        params.method,
        params.consentReference || null,
        params.sessionId || null,
        params.metadata ? JSON.stringify(params.metadata) : null,
        now,
      ],
    );
  }
}

export async function acceptedCurrentDocs(
  db: D1Database,
  userId: string,
  requiredIds: LegalDocumentId[],
): Promise<LegalDocumentId[]> {
  if (requiredIds.length === 0) return [];
  const rows = await all<any>(
    db,
    "SELECT document_id, document_version FROM legal_acceptances WHERE user_id = ? ORDER BY accepted_at DESC",
    [userId],
  );
  return requiredIds.filter((id) => {
    const current = LEGAL_BY_ID[id];
    return rows.some((r) => r.document_id === id && r.document_version === current?.version);
  });
}

export async function pendingLegalDocs(
  db: D1Database,
  userId: string,
  role: string | null | undefined,
): Promise<LegalDocumentMeta[]> {
  const required = requiredDocsForRole(role);
  const accepted = await acceptedCurrentDocs(db, userId, required);
  return LEGAL_DOCUMENTS.filter((d) => required.includes(d.id) && !accepted.includes(d.id));
}
