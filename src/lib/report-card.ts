import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { all, first } from "./db";

/** Marks a family may see: published by themselves or together with their assessment. */
export const PUBLISHED_RESULT = "(ar.status = 'published' OR (a.status = 'published' AND ar.id IS NOT NULL))";

export type Report = {
  reportCard: any;
  assessments: any[];
  competencyEvidence: any[];
  attendance: { total: number; present: number };
};

/**
 * One report card with everything printed on it. With `forFamily` an unpublished
 * card does not exist, and marks that are not published are left out.
 */
export async function loadReport(db: D1Database, tenantId: string, id: string, forFamily = false): Promise<Report | null> {
  const rc = await first<any>(
    db,
    `SELECT rc.id, rc.student_id, rc.academic_year_id, rc.term_id, rc.status, rc.generated_at, COALESCE(rc.class_id, s.class_id) AS class_id, s.class_id AS current_class_id,
            s.first_name, s.last_name, s.admission_no, cl.name AS class_name, te.name AS term_name, te.start_date AS term_start, te.end_date AS term_end,
            tn.name AS school_name, tn.brand_primary, tn.branding_json
       FROM report_cards rc JOIN students s ON s.id = rc.student_id AND s.tenant_id = rc.tenant_id JOIN tenants tn ON tn.id = rc.tenant_id
       LEFT JOIN classes cl ON cl.id = COALESCE(rc.class_id, s.class_id) AND cl.tenant_id = rc.tenant_id
       LEFT JOIN terms te ON te.id = rc.term_id AND te.tenant_id = rc.tenant_id
      WHERE rc.tenant_id = ? AND rc.id = ?${forFamily ? " AND rc.status = 'published'" : ""}`,
    [tenantId, id],
  );
  if (!rc) return null;
  const { brand_primary, branding_json, term_start, term_end, ...card } = rc;
  let legacy: any = {};
  try { legacy = JSON.parse(branding_json || "{}") || {}; } catch { /* keep defaults */ }
  const inTerm = term_start && term_end;
  const [assessments, competencyEvidence, attendance] = await Promise.all([
    all<any>(
      db,
      `SELECT a.id, a.title, a.category, a.max_marks, su.name AS subject_name, ar.raw_mark, ar.percentage, ar.grade, ar.teacher_comment
         FROM assessments a ${forFamily ? "JOIN" : "LEFT JOIN"} assessment_results ar ON ar.assessment_id = a.id AND ar.student_id = ?
         LEFT JOIN subjects su ON su.id = a.subject_id
        WHERE a.tenant_id = ? AND a.class_id IS ? AND a.term_id IS ?${forFamily ? ` AND ${PUBLISHED_RESULT}` : ""} ORDER BY su.name, a.created_at`,
      [rc.student_id, tenantId, rc.class_id, rc.term_id],
    ),
    all<any>(
      db,
      `SELECT lce.id, lce.rating, lce.evidence_type, lce.outcome_id, co.description AS outcome_description FROM learner_competency_evidence lce
         LEFT JOIN curriculum_outcomes co ON co.id = lce.outcome_id WHERE lce.tenant_id = ? AND lce.student_id = ? ORDER BY lce.recorded_at DESC`,
      [tenantId, rc.student_id],
    ),
    first<any>(
      db,
      `SELECT COUNT(*) AS total, COALESCE(SUM(status IN ('present','late')), 0) AS present FROM attendance
        WHERE tenant_id = ? AND student_id = ?${inTerm ? " AND date BETWEEN ? AND ?" : ""}`,
      inTerm ? [tenantId, rc.student_id, term_start, term_end] : [tenantId, rc.student_id],
    ),
  ]);
  return {
    reportCard: { ...card, colour: safeColour(brand_primary || legacy.primaryColor), motto: typeof legacy.motto === "string" ? legacy.motto : "" },
    assessments,
    competencyEvidence,
    attendance: { total: attendance?.total || 0, present: attendance?.present || 0 },
  };
}

/** The colour goes into a style block, so anything but #rrggbb is replaced. */
export function safeColour(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#1e3a8a";
}

const percent = (value: unknown) => (value == null ? "-" : Number(value).toFixed(1));

export async function reportPdf({ reportCard: rc, assessments, competencyEvidence, attendance }: Report): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const hex = safeColour(rc.colour);
  const primary = rgb(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));
  // The built-in fonts know Western letters only; one other letter in a name must not break the file.
  const known = new Map<string, boolean>();
  const printable = (ch: string) => {
    if (!known.has(ch)) { try { font.encodeText(ch); known.set(ch, true); } catch { known.set(ch, false); } }
    return known.get(ch)!;
  };
  const clean = (value: unknown) => [...String(value ?? "").replace(/\s+/g, " ")].map((ch) => {
    if (printable(ch)) return ch;
    const base = ch.normalize("NFD")[0];
    return printable(base) ? base : "?";
  }).join("");
  const fit = (value: unknown, width: number, size: number) => {
    let text = clean(value);
    if (font.widthOfTextAtSize(text, size) <= width) return text;
    while (text && font.widthOfTextAtSize(`${text}...`, size) > width) text = text.slice(0, -1);
    return `${text}...`;
  };

  let page = pdf.addPage([595.28, 841.89]); // A4
  let y = 800;
  const down = (by: number) => { y -= by; if (y < 60) { page = pdf.addPage([595.28, 841.89]); y = 800; } };
  const put = (value: unknown, x: number, width: number, size = 9, f = font, color = rgb(0.12, 0.12, 0.12)) => page.drawText(fit(value, width, size), { x, y, size, font: f, color });

  put(rc.school_name || "School", 50, 495, 18, bold, primary); down(22);
  put("Academic Report Card", 50, 495, 12, bold); down(20);
  for (const [label, value] of [
    ["Student:", `${rc.first_name} ${rc.last_name}`], ["Admission No:", rc.admission_no || "-"], ["Class:", rc.class_name || "-"],
    ["Term:", rc.term_name || "-"], ["Status:", rc.status], ["Attendance:", `${attendance.present} of ${attendance.total} days`],
  ]) { put(label, 50, 95, 10, bold); put(value, 150, 395, 10); down(14); }
  down(6);
  put("Assessment Results", 50, 495, 12, bold, primary); down(16);
  const cols: [number, number][] = [[50, 90], [145, 130], [280, 55], [340, 35], [380, 45], [430, 115]];
  ["Subject", "Assessment", "Mark", "%", "Grade", "Comment"].forEach((h, i) => put(h, ...cols[i], 9, bold));
  down(12);
  for (const a of assessments) {
    [a.subject_name || "-", a.title, a.raw_mark == null ? "-" : `${a.raw_mark} / ${a.max_marks}`, percent(a.percentage), a.grade || "-", a.teacher_comment || ""].forEach((v, i) => put(v, ...cols[i]));
    down(12);
  }
  if (!assessments.length) { put("None recorded.", 50, 495); down(12); }
  down(6);
  put("Competency Evidence", 50, 495, 12, bold, primary); down(14);
  for (const e of competencyEvidence) { put(`- ${e.outcome_description || e.outcome_id || ""}: ${e.rating || "-"} (${e.evidence_type})`, 50, 495); down(12); }
  if (!competencyEvidence.length) put("None recorded.", 50, 495);
  for (const sheet of pdf.getPages()) sheet.drawText("Generated by BIG SCHOOLS", { x: 50, y: 30, size: 8, font, color: rgb(0.6, 0.6, 0.6) });
  return pdf.save();
}

export async function pdfResponse(report: Report): Promise<Response> {
  return new Response((await reportPdf(report)) as BodyInit, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="report-card.pdf"`, "Cache-Control": "private, no-store" },
  });
}
