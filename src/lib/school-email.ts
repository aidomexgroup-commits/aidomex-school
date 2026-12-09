// Centralized multi-tenant school email.
//
// Schools do not get their own domain or Cloudflare Email Routing zone. Each
// school owns a permanent email slug (`cleverbrains`) and a set of departmental
// identities under the one central domain:
//
//   admissions.cleverbrains@bigschools.space
//
// Everything a school owns is keyed by school_id (the tenants row) so callers
// cannot reach another school's correspondence.

import type { Env } from "../types";
import { all, first, newId, run } from "./db";

export const EMAIL_DOMAIN = "bigschools.space";

export const DEFAULT_DEPARTMENTS = [
  { code: "info", displayName: "General Enquiries", description: "Front desk and general enquiries", sortOrder: 10 },
  { code: "admissions", displayName: "Admissions", description: "Applications and enrolment", sortOrder: 20 },
  { code: "headteacher", displayName: "Head Teacher", description: "Office of the head teacher", sortOrder: 30 },
  { code: "accounts", displayName: "Accounts", description: "Fees, invoices and payments", sortOrder: 40 },
  { code: "support", displayName: "Support", description: "School support and IT", sortOrder: 50 },
  { code: "hr", displayName: "Human Resources", description: "Staffing and payroll", sortOrder: 60 },
  { code: "academics", displayName: "Academics", description: "Curriculum and academics", sortOrder: 70 },
  { code: "exams", displayName: "Examinations", description: "Examinations and results", sortOrder: 80 },
] as const;

export type DepartmentCode = (typeof DEFAULT_DEPARTMENTS)[number]["code"];

/**
 * Slugs that must never become a school identity: reserved service addresses,
 * infrastructure names and names that would impersonate the platform.
 */
const RESERVED_SLUGS = new Set([
  "admin",
  "administrator",
  "abuse",
  "api",
  "app",
  "bigschools",
  "billing",
  "dns",
  "example",
  "ftp",
  "help",
  "hostmaster",
  "localhost",
  "mail",
  "mailer",
  "noreply",
  "no-reply",
  "postmaster",
  "root",
  "security",
  "smtp",
  "ssl",
  "support",
  "system",
  "test",
  "webmaster",
  "www",
  "aidomex",
]);

export class EmailIdentityError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 400, message?: string) {
    super(message || code);
    this.name = "EmailIdentityError";
    this.code = code;
    this.status = status;
  }
}

/** Lowercase, ASCII, hyphen-separated, at most 32 characters. */
export function normalizeEmailSlug(value: string): string {
  const slug = (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 32)
    .replace(/-+$/g, "");
  if (!slug || slug.length < 3) throw new EmailIdentityError("email_slug_too_short", 400);
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) throw new EmailIdentityError("email_slug_invalid", 400);
  if (RESERVED_SLUGS.has(slug)) throw new EmailIdentityError("email_slug_reserved", 400);
  return slug;
}

/** True when the slug is reserved or would collide with an existing identity. */
export async function emailSlugTaken(db: D1Database, slug: string, exceptTenantId?: string): Promise<boolean> {
  if (RESERVED_SLUGS.has(slug)) return true;
  const row = await first<any>(
    db,
    "SELECT id FROM tenants WHERE email_slug = ? AND id != ? LIMIT 1",
    [slug, exceptTenantId || ""],
  );
  if (row) return true;
  // A slug may also collide with an existing address local part.
  const local = await first<any>(db, "SELECT id FROM school_email_addresses WHERE address = ? LIMIT 1", [
    `info.${slug}@${EMAIL_DOMAIN}`,
  ]);
  return !!local;
}

/**
 * Claims a permanent slug for a tenant. The slug never changes when the school
 * is renamed. Manual assignment by a platform administrator goes through here.
 */
export async function claimEmailSlug(
  db: D1Database,
  tenantId: string,
  desired: string,
): Promise<string> {
  const base = normalizeEmailSlug(desired);
  if (await emailSlugTaken(db, base, tenantId)) {
    const existing = await first<any>(db, "SELECT email_slug FROM tenants WHERE id = ?", [tenantId]);
    if (existing?.email_slug !== base) throw new EmailIdentityError("email_slug_taken", 409);
  }
  await run(db, "UPDATE tenants SET email_slug = ? WHERE id = ?", [base, tenantId]);
  const assigned = await first<any>(db, "SELECT email_slug FROM tenants WHERE id = ?", [tenantId]);
  return assigned?.email_slug || base;
}

/** Adds a numeric suffix until the slug is free. */
export async function uniqueEmailSlug(db: D1Database, desired: string): Promise<string> {
  const base = normalizeEmailSlug(desired);
  if (!(await emailSlugTaken(db, base))) return base;
  for (let i = 2; i < 500; i++) {
    const candidate = `${base.slice(0, 28)}-${i}`;
    if (!(await emailSlugTaken(db, candidate))) return candidate;
  }
  throw new EmailIdentityError("email_slug_taken", 409);
}

async function planDepartmentCodes(db: D1Database, planId: string | null): Promise<string[]> {
  if (planId) {
    const rows = await all<any>(db, "SELECT department_code FROM school_email_plan_departments WHERE plan_id = ?", [
      planId,
    ]);
    if (rows.length) return rows.map((r) => r.department_code);
  }
  // No plan on record: provision the general addresses only.
  return DEFAULT_DEPARTMENTS.slice(0, 4).map((d) => d.code);
}

export type ProvisionedAddress = {
  id: string;
  departmentId: string;
  code: string;
  address: string;
  displayName: string;
  status: string;
};

/**
 * Creates (idempotently) the plan's departmental identities for a school.
 * Safe to call from both onboarding paths and to re-run after a plan change:
 * existing addresses are kept, missing ones are added, disabled ones stay off.
 */
export async function provisionSchoolEmail(
  env: Env,
  opts: { tenantId: string; planId?: string | null; slug?: string },
): Promise<{ slug: string; addresses: ProvisionedAddress[] }> {
  const db = env.DB;
  const tenant = await first<any>(db, "SELECT id, name, slug, email_slug FROM tenants WHERE id = ?", [
    opts.tenantId,
  ]);
  if (!tenant) throw new EmailIdentityError("school_not_found", 404);

  // The slug is claimed once and persisted, so a later rename never moves or
  // duplicates the school's addresses.
  const desired = tenant.email_slug || opts.slug || "";
  const slug = desired
    ? await claimEmailSlug(db, tenant.id, desired)
    : await claimEmailSlug(db, tenant.id, await uniqueEmailSlug(db, tenant.name || tenant.slug || "school"));

  const planId =
    opts.planId ??
    (await first<any>(db, "SELECT plan_id FROM subscriptions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1", [
      tenant.id,
    ]))?.plan_id ??
    null;
  const codes = await planDepartmentCodes(db, planId);

  for (const dept of DEFAULT_DEPARTMENTS) {
    if (!codes.includes(dept.code)) continue;

    const departmentId = newId("sed");
    await run(
      db,
      `INSERT INTO school_email_departments (id, school_id, code, display_name, description, sort_order)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(school_id, code) DO UPDATE SET display_name = excluded.display_name, description = excluded.description`,
      [departmentId, tenant.id, dept.code, dept.displayName, dept.description, dept.sortOrder],
    );
    const department = await first<any>(db, "SELECT id FROM school_email_departments WHERE school_id = ? AND code = ?", [
      tenant.id,
      dept.code,
    ]);

    const localPart = `${dept.code}.${slug}`;
    await run(
      db,
      `INSERT INTO school_email_addresses (id, school_id, department_id, local_part, address, display_name)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(address) DO NOTHING`,
      [
        newId("sea"),
        tenant.id,
        department!.id,
        localPart,
        `${localPart}@${EMAIL_DOMAIN}`,
        `${tenant.name} — ${dept.displayName}`,
      ],
    );
  }

  const rows = await all<any>(
    db,
    `SELECT a.id, a.department_id AS departmentId, d.code, a.address, a.display_name AS displayName, a.status
       FROM school_email_addresses a
       LEFT JOIN school_email_departments d ON d.id = a.department_id
      WHERE a.school_id = ?
      ORDER BY d.sort_order, a.address`,
    [tenant.id],
  );
  return { slug, addresses: rows };
}

export type ResolvedAddress = {
  addressId: string;
  schoolId: string;
  departmentId: string;
  departmentCode: string;
  address: string;
  displayName: string;
};

/**
 * Resolves a full recipient address to an active school identity. Returns null
 * for unknown, inactive or suspended-school identities so the inbound handler
 * can reject the message without leaking whether a school exists.
 */
export async function resolveInboundAddress(db: D1Database, address: string): Promise<ResolvedAddress | null> {
  const normalized = (address || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) return null;
  if (!normalized.endsWith(`@${EMAIL_DOMAIN}`)) return null;

  const row = await first<any>(
    db,
    `SELECT a.id, a.school_id, a.department_id, a.address, a.display_name, a.status,
            d.code AS department_code, t.status AS school_status
       FROM school_email_addresses a
       JOIN tenants t ON t.id = a.school_id
       LEFT JOIN school_email_departments d ON d.id = a.department_id
      WHERE a.address = ?`,
    [normalized],
  );
  if (!row) return null;
  if (row.status !== "active") return null;
  if (row.school_status === "suspended") return null;
  return {
    addressId: row.id,
    schoolId: row.school_id,
    departmentId: row.department_id,
    departmentCode: row.department_code || "info",
    address: row.address,
    displayName: row.display_name,
  };
}

/** Departments a member may read, plus whether they may administer identities. */
export async function mailboxAccess(
  db: D1Database,
  userId: string,
  tenantId: string,
  role: string,
): Promise<{ manage: boolean; departmentIds: Set<string>; canSend: boolean }> {
  const manage = role === "owner" || role === "admin";
  const rows = await all<any>(
    db,
    "SELECT department_id, can_send FROM school_email_department_members WHERE school_id = ? AND user_id = ?",
    [tenantId, userId],
  );
  const departmentIds = new Set<string>(rows.map((r) => r.department_id));
  const canSend = manage || rows.some((r) => !!r.can_send);
  return { manage, departmentIds, canSend };
}
