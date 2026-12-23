import type { Context } from "hono";
import { matchedRoutes } from "hono/route";
import type { Env, AppVariables } from "../types";
import { all } from "../lib/db";
import { can, classScope, inClassScope } from "../lib/access";
import { POLICY, type Rule } from "../lib/access-policy";
import { schoolIsClosed } from "./auth";
import { FRESH_MS, platformCan } from "../lib/platform";
import { SETUP_REQUIRED, setupDeadline } from "../lib/mfa";

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Body fields that name a record of the school, and the table each must be found in. */
const REFERENCES: Record<string, string> = {
  classId: "classes", fromClassId: "classes", toClassId: "classes",
  studentId: "students", subjectId: "subjects", streamId: "streams",
  campusId: "campuses", toCampusId: "campuses",
  departmentId: "departments", toDepartmentId: "departments", parentDepartmentId: "departments",
  academicYearId: "academic_years", termId: "terms",
  assessmentId: "assessments", gradingSchemeId: "grading_schemes", reportCardId: "report_cards",
  staffId: "staff", supervisorStaffId: "staff", headStaffId: "staff", positionId: "positions", parentId: "org_units",
  invoiceId: "invoices", paymentIntentId: "payment_intents", supplierId: "suppliers", feeScheduleId: "fee_schedules",
  courseId: "courses", assignmentId: "assignments", resourceId: "course_resources",
  schemeId: "schemes_of_work", lessonId: "lesson_plans",
  bookId: "library_books", copyId: "library_copies", sectionId: "library_sections",
  houseId: "boarding_houses", roomId: "boarding_rooms", routeId: "transport_routes", vehicleId: "transport_vehicles",
  // People are checked against active memberships, never against all accounts.
  teacherUserId: "members", recipientUserId: "members", coachUserId: "members", invigilatorUserId: "members",
};
/** Fields these routes cannot work without. Missing ones used to end in a server error. */
export const REQUIRED: Record<string, string[]> = {
  "POST /api/org/calendar-events": ["startDate"],
  "POST /api/curriculum/school-mappings": ["frameworkId"],
  "POST /api/finance/payment-plans": ["invoiceId"],
  "POST /api/finance/refunds": ["paymentIntentId"],
  "POST /api/finance/contracts": ["staffId", "startDate"],
  "POST /api/finance/leave": ["staffId", "startDate", "endDate"],
  "POST /api/ops/library/copies": ["bookId"],
  "POST /api/ops/library/loans": ["copyId", "borrowerId", "dueDate"],
  "POST /api/opsx/transport/allocate": ["studentId", "routeId"],
  "POST /api/opsx/boarding/rooms": ["houseId"],
  "POST /api/opsx/boarding/allocate": ["studentId", "roomId"],
  "POST /api/opsx/health": ["studentId"],
  "POST /api/opsx/clubs": ["studentId"],
};
const SCOPE_TABLES: Record<string, string> = { campus: "campuses", department: "departments", class: "classes", subject: "subjects" };
const MAX_ITEMS = 2000;

/** Finds references at the top level and inside lists such as `records` or `roles`. */
function collect(body: any): { refs: Map<string, Set<string>>; error?: string } {
  const refs = new Map<string, Set<string>>();
  let error: string | undefined;
  const add = (table: string, value: unknown) => {
    if (value === null || value === undefined || value === "") return;
    if (typeof value !== "string" || value.length > 200) { error = "invalid reference"; return; }
    if (!refs.has(table)) refs.set(table, new Set());
    refs.get(table)!.add(value);
  };
  const visit = (item: any) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return;
    for (const [key, table] of Object.entries(REFERENCES)) if (key in item) add(table, item[key]);
    if (item.scopeId) {
      const table = SCOPE_TABLES[String(item.scopeType || "")];
      if (table) add(table, item.scopeId); else error = "scopeId needs a matching scopeType";
    }
    if (item.borrowerId) add(item.borrowerType === "staff" ? "staff" : "students", item.borrowerId);
  };
  visit(body);
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const value of Object.values(body)) {
      if (!Array.isArray(value)) continue;
      if (value.length > MAX_ITEMS) error = "too many items";
      else value.forEach(visit);
    }
  }
  return { refs, error };
}

/**
 * Every record named in the body must belong to the active school, and for
 * people limited to classes, every class and student must be one of theirs.
 */
async function checkReferences(c: Ctx, key: string, rule: Rule): Promise<Response | null> {
  if (["GET", "HEAD"].includes(c.req.method)) return null;
  if (rule.kind === "permission" && rule.form) return null;
  const tenantId = c.get("tenant")!.tenantId;
  // Parsed whatever the Content-Type says, because the handlers do the same.
  const body = await c.req.json().catch(() => null);
  const missing = (REQUIRED[key] || []).filter((f) => body?.[f] === undefined || body[f] === null || body[f] === "");
  if (missing.length) return c.json({ error: `missing: ${missing.join(", ")}`, code: "missing_field" }, 400);
  const { refs, error } = collect(body);
  if (error) return c.json({ error }, 400);

  const studentClasses = new Map<string, string | null>();
  for (const [table, ids] of refs) {
    const list = JSON.stringify([...ids]);
    const rows = table === "members"
      ? await all<any>(c.env.DB, "SELECT user_id AS id FROM memberships WHERE tenant_id = ? AND status = 'active' AND user_id IN (SELECT value FROM json_each(?))", [tenantId, list])
      : await all<any>(c.env.DB, `SELECT id${table === "students" ? ", class_id" : ""} FROM ${table} WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`, [tenantId, list]);
    if (rows.length !== ids.size) return c.json({ error: `${table.replace(/_/g, " ")}: not found in this school`, code: "unknown_reference" }, 404);
    if (table === "students") for (const r of rows) studentClasses.set(r.id, r.class_id);
  }

  if (rule.kind !== "permission") return null;
  const access = c.get("access")!;
  const scope = classScope(access, ...rule.anyOf);
  if (scope === "all") return null;
  const outOfScope = () => c.json({ error: "forbidden: not one of your classes", code: "out_of_scope" }, 403);
  for (const id of refs.get("classes") || []) if (!inClassScope(scope, id)) return outOfScope();
  const own = rule.anyOf.some((p) => p.startsWith("portal.")) ? access.linkedStudentIds : [];
  for (const [id, classId] of studentClasses) if (!own.includes(id) && !inClassScope(scope, classId)) return outOfScope();
  return null;
}

export function findRule(c: Ctx): { key: string; rule: Rule | null } | null {
  const route = matchedRoutes(c).find((r) => r.method !== "ALL");
  if (!route) return null;
  const key = `${route.method} ${route.path}`;
  return { key, rule: Object.hasOwn(POLICY, key) ? POLICY[key] : null };
}

const ACCOUNT_LIMITED = { error: "Your account is limited: you can read, but not change anything. See the notice at the top of the page.", code: "account_limited" };
const SCHOOL_LIMITED = { error: "This school is limited: its information can be read, but not changed.", code: "school_limited" };
/** What a limited person can still do: get help, appeal, secure the account and accept documents. */
const ALWAYS = /^[A-Z]+ \/api\/(support|account|mfa|legal\/accept|command\/session)(\/|$)/;

/** Limited accounts and schools are read only. */
function limitedRefusal(c: Ctx, key: string, inSchool: boolean): Response | null {
  if (["GET", "HEAD"].includes(c.req.method) || ALWAYS.test(key)) return null;
  if (c.get("user")?.limited) return c.json(ACCOUNT_LIMITED, 403);
  return inSchool && c.get("tenant")?.limited ? c.json(SCHOOL_LIMITED, 403) : null;
}

/** Owners, administrators and finance staff work only with two-step sign-in, after their time to set it up. */
async function twoStepRefusal(c: Ctx): Promise<Response | null> {
  const deadline = await setupDeadline(c.env.DB, c.get("user")!, c.get("access"));
  return deadline && deadline <= new Date().toISOString() ? c.json(SETUP_REQUIRED, 403) : null;
}

/** The one permission check for the API. Anything not listed in POLICY is refused. */
export async function accessControl(c: Ctx, next: any) {
  const found = findRule(c);
  if (!found) return c.json({ error: "not found" }, 404);
  const { key, rule } = found;
  // The pattern, never the address, so the browser can report a slow or failed request without ids.
  c.header("X-Route", key);
  if (!rule) {
    console.error("route without an access rule", { route: key });
    return c.json({ error: "forbidden" }, 403);
  }
  if (rule.kind === "public") return next();
  // Device tokens are checked in routes/sync.ts. A browser session follows the same rule as everywhere.
  if (rule.kind === "device") return (c.get("access") && (await twoStepRefusal(c))) || next();

  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (rule.kind === "session") return limitedRefusal(c, key, false) || next();
  const platform = c.get("platform");
  if (rule.kind === "platform") {
    if (!platform) return c.json({ error: "forbidden", code: "command_session_required" }, 403);
    if (!platformCan(platform, rule.permission)) return c.json({ error: "forbidden" }, 403);
    if (rule.fresh && Date.now() - platform.openedAt > FRESH_MS) {
      return c.json({ error: "please sign in again to do this", code: "fresh_sign_in_required" }, 403);
    }
    return next();
  }

  const tenant = c.get("tenant");
  if (!tenant && rule.kind === "permission" && rule.platformWithoutSchool && platformCan(platform, "legal.read")) return next();
  if (!tenant) return c.json({ error: "tenant not resolved" }, 400);
  const access = c.get("access");
  if (!access) {
    return schoolIsClosed(tenant.status)
      ? c.json({ error: "this school is not available", code: "school_unavailable" }, 403)
      : c.json({ error: "forbidden: no active membership for this school", code: "no_active_membership" }, 403);
  }
  if (rule.kind === "permission" && !can(access, ...rule.anyOf)) return c.json({ error: "forbidden" }, 403);
  return (await twoStepRefusal(c)) || limitedRefusal(c, key, true) || (await checkReferences(c, key, rule)) || next();
}
