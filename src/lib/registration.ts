import type { Env } from "../types";
import { all, first, newId, now, run } from "./db";
import { isReserved, normalizeSlug } from "./slug";

export async function freeSlug(db: D1Database, base: string): Promise<string> {
  for (let i = 0; ; i++) {
    const slug = i ? `${base}${i}` : base;
    if (!isReserved(slug) && !(await first(db, "SELECT id FROM tenants WHERE slug = ?", [slug]))) return slug;
  }
}

// ---------- Suspicious sign-ups ----------

export type FlagReason =
  | "similar_school" | "many_from_one_address" | "throwaway_email" | "hidden_field_filled"
  | "email_not_confirmed" | "name_changed" | "address_changed";

/** Puts a sign-up on the review list. It never stops or delays the person. */
export async function flagSignup(db: D1Database, userId: string, tenantId: string | null, reason: FlagReason, detail?: string): Promise<void> {
  try {
    await run(
      db,
      `INSERT INTO signup_flags (id, user_id, tenant_id, reason, detail, created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT DO UPDATE SET detail = excluded.detail`,
      [newId("flg"), userId, tenantId, reason, detail?.slice(0, 300) || null, now()],
    );
  } catch (error: any) {
    console.error("sign-up flag not saved", { reason, name: error?.name || "unknown" });
  }
}

const THROWAWAY = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.info", "sharklasers.com", "10minutemail.com", "temp-mail.org",
  "tempmail.com", "yopmail.com", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com",
  "fakeinbox.com", "mintemail.com", "mohmal.com", "emailondeck.com", "moakt.com", "tempr.email", "discard.email",
]);
export const isThrowaway = (email: string) => THROWAWAY.has(email.split("@")[1] || "");

// ---------- Duplicate schools ----------

const words = (name: string): string[] =>
  name.normalize("NFKD").toLowerCase().replace(/['’\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .map((w) => (w === "saint" ? "st" : w === "sec" ? "secondary" : w === "sch" ? "school" : w))
    .filter((w) => w && !["the", "school", "schools", "of", "and", "ltd", "limited"].includes(w));

/** One letter added, missing or different. */
function nearlyEqual(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1);
}

export type SimilarSchool = { id: string; name: string; slug: string; isPublic: boolean };

export async function similarSchools(db: D1Database, name: string): Promise<SimilarSchool[]> {
  const mine = words(name);
  const key = mine.join("");
  const search = [...new Set(mine)].sort((a, b) => b.length - a.length).slice(0, 4);
  if (!key) return [];
  const rows = await all<any>(
    db,
    `SELECT id, name, slug, is_public_listing FROM tenants
      WHERE status <> 'cancelled' AND (${search.map(() => "replace(lower(name), '''', '') LIKE ?").join(" OR ")}) LIMIT 1000`,
    search.map((w) => `%${w}%`),
  );
  return rows.filter((r) => nearlyEqual(words(r.name).join(""), key)).slice(0, 5)
    .map((r) => ({ id: r.id, name: r.name, slug: r.slug, isPublic: r.is_public_listing === 1 }));
}

// ---------- Creating a school ----------

export type Founder = { id: string; email: string; fullName: string };

/**
 * Creates the school, its first administrator and the trial together or not at
 * all. Returns null when the person already administers a school, also when two
 * requests arrive at the same moment.
 */
export async function createSchool(
  env: Env,
  founder: Founder,
  school: { name: string; role: { code: string; membershipRole: string; category: string | null } },
): Promise<{ tenantId: string; slug: string } | null> {
  const already = `SELECT 1 FROM memberships WHERE user_id = ? AND role IN ('owner','admin') AND status = 'active'`;
  for (let attempt = 0; ; attempt++) {
    const tenantId = newId("ten");
    const staffId = newId("stf");
    const slug = await freeSlug(env.DB, normalizeSlug(school.name));
    const { role } = school;
    try {
      // When the first statement adds nothing, the next one breaks its foreign
      // key and everything is rolled back.
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO tenants (id, slug, name, status) SELECT ?,?,?,'trial' WHERE NOT EXISTS (${already})`).bind(tenantId, slug, school.name, founder.id),
        env.DB.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?,'active')").bind(newId("mem"), tenantId, founder.id, role.membershipRole),
        // The founder is also staff, so role and permission checks treat them
        // like any other holder of the role.
        env.DB.prepare(
          `INSERT INTO staff (id, tenant_id, user_id, full_name, role, email, category_code, status, onboarding_status, onboarding_pct)
           VALUES (?,?,?,?,?,?,?,'active','active',100)`,
        ).bind(staffId, tenantId, founder.id, founder.fullName || founder.email, role.code, founder.email, role.category || "administration"),
        env.DB.prepare("INSERT INTO staff_role_assignments (id, tenant_id, staff_id, role_code, scope_type, assigned_by) VALUES (?,?,?,?,'tenant',?)")
          .bind(newId("sra"), tenantId, staffId, role.code, founder.id),
        env.DB.prepare("INSERT INTO subscriptions (id, tenant_id, plan_id, status) VALUES (?,?,'plan_starter','trial')").bind(newId("sub"), tenantId),
      ]);
      return { tenantId, slug };
    } catch (error) {
      if (await first(env.DB, `${already} LIMIT 1`, [founder.id])) return null;
      // Another school took the same address in between.
      if (attempt >= 2) throw error;
    }
  }
}

// ---------- Public listing ----------

/**
 * A school asks for its page to be public. An approved school publishes at
 * once; every other school waits for a moderator and stays hidden.
 */
export async function requestListing(db: D1Database, tenantId: string): Promise<"published" | "in_review"> {
  const ts = now();
  await run(
    db,
    `UPDATE tenants SET
       is_public_listing = CASE WHEN listing_review = 'approved' THEN 1 ELSE 0 END,
       public_page_status = CASE WHEN listing_review = 'approved' THEN 'published' ELSE 'in_review' END,
       public_page_json = CASE WHEN listing_review = 'approved' THEN json_set(COALESCE(public_page_json,'{}'), '$.publishedAt', ?) ELSE public_page_json END,
       listing_requested_at = CASE WHEN listing_review = 'pending' THEN listing_requested_at ELSE ? END,
       listing_review = CASE WHEN listing_review = 'approved' THEN 'approved' ELSE 'pending' END,
       profile_updated_at = ?, updated_at = ?
     WHERE id = ?`,
    [ts, ts, ts, ts, tenantId],
  );
  const row = await first<any>(db, "SELECT is_public_listing FROM tenants WHERE id = ?", [tenantId]);
  return row?.is_public_listing === 1 ? "published" : "in_review";
}

/** The school takes its page down, or takes back a request that is still waiting. */
export async function withdrawListing(db: D1Database, tenantId: string): Promise<void> {
  const ts = now();
  await run(
    db,
    `UPDATE tenants SET is_public_listing = 0, public_page_status = 'unpublished',
       listing_review = CASE WHEN listing_review = 'pending' THEN 'none' ELSE listing_review END,
       profile_updated_at = ?, updated_at = ? WHERE id = ?`,
    [ts, ts, tenantId],
  );
}
