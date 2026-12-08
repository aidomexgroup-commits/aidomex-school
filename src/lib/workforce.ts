export type OnboardingSection = {
  key: string;
  title: string;
  requiredFields: string[];
  weight: number;
};

/**
 * The 14 institutional onboarding sections. Readiness is computed from the
 * presence of each section's required keys, weighted by section importance.
 */
export const ONBOARDING_SECTIONS: OnboardingSection[] = [
  { key: "identity", title: "Institutional identity", weight: 10, requiredFields: ["legalName", "schoolType", "yearFounded"] },
  { key: "ownership", title: "Ownership & registration", weight: 8, requiredFields: ["ownerName", "registrationNumber"] },
  { key: "classification", title: "School classification", weight: 6, requiredFields: ["classification", "genderPolicy"] },
  { key: "levels", title: "Education levels & curricula", weight: 8, requiredFields: ["levels", "curriculum"] },
  { key: "campuses", title: "Campuses & branches", weight: 7, requiredFields: ["mainCampus"] },
  { key: "governance", title: "Governance & leadership", weight: 7, requiredFields: ["headTeacher"] },
  { key: "departments", title: "Departments & organisational units", weight: 7, requiredFields: ["list"] },
  { key: "academic", title: "Academic structure", weight: 8, requiredFields: ["academicYear", "terms", "classes"] },
  { key: "finance", title: "Financial configuration", weight: 8, requiredFields: ["currency", "feePolicy"] },
  { key: "hr", title: "Human resources", weight: 6, requiredFields: ["employmentTypes", "payrollCycle"] },
  { key: "facilities", title: "Facilities & operations", weight: 5, requiredFields: ["facilities"] },
  { key: "policies", title: "School policies", weight: 6, requiredFields: ["policies"] },
  { key: "administration", title: "System administration", weight: 7, requiredFields: ["adminContact", "dataProtectionOfficer"] },
  { key: "review", title: "Final review & activation", weight: 7, requiredFields: ["confirmed"] },
];

export function computeReadiness(sections: Record<string, any>): number {
  let earned = 0;
  let total = 0;
  for (const s of ONBOARDING_SECTIONS) {
    total += s.weight;
    const data = sections?.[s.key];
    if (!data) continue;
    const filled = s.requiredFields.filter((f) => {
      const v = data[f];
      return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== "";
    }).length;
    if (filled === s.requiredFields.length) earned += s.weight;
    else earned += (s.weight * filled) / s.requiredFields.length;
  }
  return total ? Math.round((earned / total) * 100) : 0;
}

export function computeStaffCompletion(staff: any): number {
  const checks = [
    staff.full_name,
    staff.email,
    staff.phone,
    staff.date_of_birth,
    staff.gender,
    staff.national_id,
    staff.category_code,
    staff.employment_type,
    staff.start_date,
    staff.campus_id,
    staff.department_id,
    staff.employee_no,
  ];
  const filled = checks.filter((v) => v !== undefined && v !== null && v !== "").length;
  return Math.round((filled / checks.length) * 100);
}

export type CsvRow = Record<string, string>;

/** Minimal RFC-4180-compatible CSV parser (quoted fields, embedded commas/newlines). */
export function parseCsv(text: string): CsvRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field); field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  return rows.slice(1).map((r) => {
    const obj: CsvRow = {};
    headers.forEach((h, i) => { obj[h] = (r[i] ?? "").trim(); });
    return obj;
  });
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
