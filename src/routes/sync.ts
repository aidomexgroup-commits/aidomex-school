import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId, now } from "../lib/db";
import { audit } from "../lib/audit";
import { can, classScope, inClassScope, loadAccess, type Access, type ClassScope } from "../lib/access";
import { setupDeadline } from "../lib/mfa";
import { schoolIsClosed } from "../middleware/auth";
import { signedSnapshot, buildSnapshot, updateSubscription } from "../lib/entitlements";
import {
  PLATFORM, SYNC_PUSH_ENTITIES, ENTITY_MODULES, validateEntityPayload, decideConflict, makeReceiptNo, countryProfile,
} from "../../shared/domain.js";

type SyncCtx = {
  tenantId: string;
  userId: string;
  access: Access;
  deviceId: string | null;
  deviceKey?: string;
};

type SyncEnv = { Bindings: Env; Variables: AppVariables & { sync: SyncCtx | null } };

const app = new Hono<SyncEnv>();

const ID_RE = /^[A-Za-z0-9_.:-]{6,90}$/;
const EVENT_RE = /^[A-Za-z0-9_.:-]{8,90}$/;

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function parseJson(text: string | null | undefined): any {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function sameEntityPayload(entityType: string, a: any, b: any): boolean {
  if (!SYNC_PUSH_ENTITIES.includes(entityType)) return false;
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const key of keys) {
    if (key === "status" && entityType === "payment") { if (a?.status === "provisional") continue; }
    if (JSON.stringify(a?.[key] ?? null) !== JSON.stringify(b?.[key] ?? null)) return false;
  }
  return true;
}

/** Families have no offline workspace. */
const OFFLINE_USERS = ["students.read", "attendance.mark", "fees.read"];

// ---------- Authentication: device token or the normal user session ----------

async function resolveSyncContext(c: any): Promise<SyncCtx | null> {
  const deviceId = c.req.header("x-device-id");
  const auth = c.req.header("authorization");
  if (deviceId && auth && auth.startsWith("Bearer ")) {
    const token = auth.slice(7);
    const hash = await sha256Hex(token);
    const device = await first<any>(c.env.DB, "SELECT * FROM sync_devices WHERE id = ? AND token_hash = ?", [deviceId, hash]);
    if (!device || device.status !== "active" || device.revoked_at) return null;
    // The same conditions as a browser session, checked again on every call.
    const member = await first<any>(
      c.env.DB,
      `SELECT m.role, t.status AS school_status, u.mfa_enabled FROM memberships m
         JOIN platform_users u ON u.id = m.user_id JOIN tenants t ON t.id = m.tenant_id
        WHERE m.tenant_id = ? AND m.user_id = ? AND m.status = 'active' AND u.status = 'active'`,
      [device.tenant_id, device.user_id],
    );
    if (!member || schoolIsClosed(member.school_status)) return null;
    const access = await loadAccess(c.env.DB, device.tenant_id, device.user_id, member.role);
    if (!can(access, ...OFFLINE_USERS)) return null;
    // A device connected before two-step was on must be connected again with a code.
    // Records waiting on the device are kept and sent after that.
    if (member.mfa_enabled && !device.two_step_at) return null;
    const deadline = await setupDeadline(c.env.DB, { id: device.user_id, twoStep: !!member.mfa_enabled }, access);
    if (deadline && deadline <= now()) return null;
    await run(c.env.DB, "UPDATE sync_devices SET last_seen_at = ? WHERE id = ?", [now(), device.id]);
    return {
      tenantId: device.tenant_id,
      userId: device.user_id,
      access,
      deviceId: device.id,
      deviceKey: device.device_key,
    };
  }
  const access: Access | null = c.get("access");
  if (!access || !can(access, ...OFFLINE_USERS)) return null;
  return { tenantId: access.tenantId, userId: access.userId, access, deviceId: null };
}

app.use("*", async (c, next) => {
  c.set("sync", await resolveSyncContext(c));
  await next();
});

/** Permissions needed to read and to write each record type offline: the same as online. */
const ENTITY_PERMISSIONS: Record<string, { read: string[]; write: string[] }> = {
  student: { read: ["students.read"], write: ["students.write", "students.class.write"] },
  attendance: { read: ["attendance.read"], write: ["attendance.mark"] },
  assessment: { read: ["grading.read"], write: ["assessment.enter"] },
  payment: { read: ["fees.read"], write: ["invoices.write"] },
  fee_item: { read: ["fees.read"], write: [] },
};

/** Which records of a type this person may receive: none, all, or those of some students. */
async function readableStudents(env: Env, access: Access, entityType: string): Promise<"none" | "all" | Set<string>> {
  const needed = ENTITY_PERMISSIONS[entityType]?.read;
  if (!needed || !can(access, ...needed)) return "none";
  const scope = classScope(access, ...needed);
  if (scope === "all") return "all";
  const rows = await all<any>(env.DB, "SELECT id FROM students WHERE tenant_id = ? AND class_id IN (SELECT value FROM json_each(?))", [access.tenantId, JSON.stringify(scope)]);
  return new Set(rows.map((r) => r.id));
}

function mayReceive(allowed: "none" | "all" | Set<string>, studentId: string | null | undefined): boolean {
  return allowed === "all" || (allowed !== "none" && !!studentId && allowed.has(studentId));
}

/** Keeps the events or conflicts this person may see. */
async function filterReadable<T extends { entity_type: string; entity_id: string }>(env: Env, access: Access, rows: T[], studentOf: (row: T) => string | null | undefined): Promise<T[]> {
  const allowed: Record<string, "none" | "all" | Set<string>> = {};
  for (const type of new Set(rows.map((r) => r.entity_type))) {
    // A subscription notice names no person and every device needs it.
    allowed[type] = type === "subscription" ? "all" : await readableStudents(env, access, type);
  }
  return rows.filter((r) => mayReceive(allowed[r.entity_type], r.entity_type === "student" ? r.entity_id : studentOf(r)));
}

// ---------- Entity mapping onto existing domain tables ----------

async function readStudent(env: Env, tenantId: string, id: string) {
  const row = await first<any>(
    env.DB,
    `SELECT s.*, c.name AS class_name,
            (SELECT g.full_name FROM guardians g WHERE g.student_id = s.id AND g.tenant_id = s.tenant_id ORDER BY g.rowid LIMIT 1) AS guardian
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
      WHERE s.id = ? AND s.tenant_id = ?`,
    [id, tenantId],
  );
  if (!row) return null;
  return {
    id: row.id,
    version: row.version || 1,
    payload: {
      admissionNo: row.admission_no || "",
      firstName: row.first_name || "",
      lastName: row.last_name || "",
      gender: row.gender || "",
      dateOfBirth: row.date_of_birth || "",
      className: row.class_name || "",
      guardian: row.guardian || "",
      status: row.status || "active",
    },
    updatedAt: row.updated_at || row.created_at || null,
  };
}

async function writeStudent(env: Env, tenantId: string, id: string, payload: any, version: number, deviceId: string | null, mayEditGuardian: boolean) {
  const ts = now();
  let classId: string | null = null;
  if (payload.className) {
    const cls = await first<any>(env.DB, "SELECT id FROM classes WHERE tenant_id = ? AND lower(name) = lower(?) LIMIT 1", [tenantId, payload.className]);
    if (cls) classId = cls.id;
    else {
      classId = newId("cls");
      await run(env.DB, "INSERT INTO classes (id, tenant_id, name) VALUES (?,?,?)", [classId, tenantId, payload.className.slice(0, 80)]);
    }
  }
  const existing = await first<any>(env.DB, "SELECT id FROM students WHERE id = ? AND tenant_id = ?", [id, tenantId]);
  if (existing) {
    await run(
      env.DB,
      `UPDATE students SET admission_no = ?, first_name = ?, last_name = ?, gender = ?, date_of_birth = ?, class_id = ?, status = ?,
         version = ?, updated_at = ?, sync_device_id = ? WHERE id = ? AND tenant_id = ?`,
      [payload.admissionNo || null, payload.firstName, payload.lastName, payload.gender || null, payload.dateOfBirth || null, classId, payload.status || "active", version, ts, deviceId, id, tenantId],
    );
  } else {
    await run(
      env.DB,
      `INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, gender, date_of_birth, class_id, status, version, updated_at, sync_device_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, tenantId, payload.admissionNo || null, payload.firstName, payload.lastName, payload.gender || null, payload.dateOfBirth || null, classId, payload.status || "active", version, ts, deviceId, ts],
    );
  }
  if (payload.guardian !== undefined && mayEditGuardian) {
    const g = await first<any>(env.DB, "SELECT id, user_id FROM guardians WHERE tenant_id = ? AND student_id = ? ORDER BY rowid LIMIT 1", [tenantId, id]);
    if (g?.user_id) {
      // Linked to an account: the name belongs to that person now.
    } else if (g) {
      await run(env.DB, "UPDATE guardians SET full_name = ? WHERE id = ?", [payload.guardian || "", g.id]);
    } else if (payload.guardian) {
      await run(env.DB, "INSERT INTO guardians (id, tenant_id, student_id, full_name, relationship) VALUES (?,?,?,?,?)", [newId("grd"), tenantId, id, String(payload.guardian).slice(0, 160), "guardian"]);
    }
  }
  return readStudent(env, tenantId, id);
}

async function readAttendance(env: Env, tenantId: string, id: string) {
  const row = await first<any>(
    env.DB,
    `SELECT a.*, c.name AS class_name FROM attendance a LEFT JOIN classes c ON c.id = a.class_id WHERE a.id = ? AND a.tenant_id = ?`,
    [id, tenantId],
  );
  if (!row) return null;
  return { id: row.id, version: row.version || 1, payload: { studentId: row.student_id, className: row.class_name || "", date: row.date, status: row.status }, updatedAt: row.updated_at || row.created_at || null };
}

async function classIdByName(env: Env, tenantId: string, className: string | undefined, studentId?: string): Promise<string | null> {
  if (className) {
    const cls = await first<any>(env.DB, "SELECT id FROM classes WHERE tenant_id = ? AND lower(name) = lower(?) LIMIT 1", [tenantId, className]);
    if (cls) return cls.id;
  }
  if (studentId) {
    const s = await first<any>(env.DB, "SELECT class_id FROM students WHERE id = ? AND tenant_id = ?", [studentId, tenantId]);
    if (s?.class_id) return s.class_id;
  }
  return null;
}

async function writeAttendance(env: Env, tenantId: string, id: string, payload: any, version: number, deviceId: string | null, userId: string) {
  const ts = now();
  const classId = await classIdByName(env, tenantId, payload.className, payload.studentId);
  const existing = await first<any>(env.DB, "SELECT id FROM attendance WHERE id = ? AND tenant_id = ?", [id, tenantId]);
  if (existing) {
    await run(env.DB, "UPDATE attendance SET class_id = ?, date = ?, status = ?, version = ?, updated_at = ?, device_id = ? WHERE id = ? AND tenant_id = ?", [classId, payload.date, payload.status, version, ts, deviceId, id, tenantId]);
  } else {
    await run(
      env.DB,
      "INSERT INTO attendance (id, tenant_id, student_id, class_id, date, status, recorded_by, version, updated_at, device_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [id, tenantId, payload.studentId, classId, payload.date, payload.status, userId, version, ts, deviceId],
    );
  }
  return readAttendance(env, tenantId, id);
}

async function readAssessment(env: Env, tenantId: string, id: string) {
  const row = await first<any>(
    env.DB,
    `SELECT ar.*, a.title, a.max_marks, a.subject_id, a.academic_year_id, a.term_id,
            sub.name AS subject_name, ay.name AS year_name, tm.name AS term_name
       FROM assessment_results ar
       JOIN assessments a ON a.id = ar.assessment_id
       LEFT JOIN subjects sub ON sub.id = a.subject_id
       LEFT JOIN academic_years ay ON ay.id = a.academic_year_id
       LEFT JOIN terms tm ON tm.id = a.term_id
      WHERE ar.id = ? AND ar.tenant_id = ?`,
    [id, tenantId],
  );
  if (!row) return null;
  return {
    id: row.id,
    version: row.version || 1,
    payload: {
      studentId: row.student_id,
      subject: row.subject_name || "",
      academicYear: row.year_name || "",
      term: row.term_name || "",
      title: row.title || "",
      score: row.raw_mark,
      maxScore: row.max_marks,
      grade: row.grade || "",
    },
    updatedAt: row.updated_at || row.recorded_at || null,
  };
}

async function ensureRefs(env: Env, tenantId: string, payload: any) {
  let subject = await first<any>(env.DB, "SELECT id, name FROM subjects WHERE tenant_id = ? AND lower(name) = lower(?) LIMIT 1", [tenantId, payload.subject]);
  if (!subject) {
    const id = newId("sub");
    await run(env.DB, "INSERT INTO subjects (id, tenant_id, name) VALUES (?,?,?)", [id, tenantId, payload.subject]);
    subject = { id, name: payload.subject };
  }
  const yearName = payload.academicYear || String(new Date().getUTCFullYear());
  let year = await first<any>(env.DB, "SELECT * FROM academic_years WHERE tenant_id = ? AND name = ? LIMIT 1", [tenantId, yearName]);
  if (!year) {
    const id = newId("ay");
    await run(env.DB, "INSERT INTO academic_years (id, tenant_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,?,?)", [id, tenantId, yearName, `${yearName}-01-01`, `${yearName}-12-31`, 0]);
    year = { id, name: yearName };
  }
  const termName = payload.term || "Term 1";
  let term = await first<any>(env.DB, "SELECT id FROM terms WHERE tenant_id = ? AND academic_year_id = ? AND lower(name) = lower(?) LIMIT 1", [tenantId, year.id, termName]);
  if (!term) {
    const id = newId("trm");
    await run(env.DB, "INSERT INTO terms (id, tenant_id, academic_year_id, name, start_date, end_date) VALUES (?,?,?,?,?,?)", [id, tenantId, year.id, termName, `${yearName}-01-01`, `${yearName}-12-31`]);
    term = { id };
  }
  return { subject, year, term };
}

async function writeAssessment(env: Env, tenantId: string, id: string, payload: any, version: number, deviceId: string | null, userId: string) {
  const ts = now();
  const { subject, year, term } = await ensureRefs(env, tenantId, payload);
  const maxMarks = Number.isFinite(Number(payload.maxScore)) && Number(payload.maxScore) > 0 ? Number(payload.maxScore) : 100;
  const title = payload.title || payload.subject;
  let assessment = await first<any>(
    env.DB,
    "SELECT id FROM assessments WHERE tenant_id = ? AND title = ? AND subject_id = ? AND academic_year_id = ? AND term_id = ? LIMIT 1",
    [tenantId, title, subject.id, year.id, term.id],
  );
  if (!assessment) {
    const aid = newId("asm");
    await run(
      env.DB,
      "INSERT INTO assessments (id, tenant_id, academic_year_id, term_id, subject_id, title, category, max_marks, status) VALUES (?,?,?,?,?,?,?,?,?)",
      [aid, tenantId, year.id, term.id, subject.id, title, "continuous", maxMarks, "open"],
    );
    assessment = { id: aid };
  }
  const existing = await first<any>(env.DB, "SELECT id FROM assessment_results WHERE id = ? AND tenant_id = ?", [id, tenantId]);
  const pct = payload.score === null || payload.score === undefined ? null : Math.round((Number(payload.score) / maxMarks) * 10000) / 100;
  if (existing) {
    await run(
      env.DB,
      "UPDATE assessment_results SET assessment_id = ?, raw_mark = ?, percentage = ?, grade = ?, version = ?, updated_at = ?, device_id = ?, recorded_by = ? WHERE id = ? AND tenant_id = ?",
      [assessment.id, payload.score ?? null, pct, payload.grade || null, version, ts, deviceId, userId, id, tenantId],
    );
  } else {
    await run(
      env.DB,
      `INSERT INTO assessment_results (id, tenant_id, assessment_id, student_id, raw_mark, percentage, grade, status, recorded_by, version, updated_at, device_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, tenantId, assessment.id, payload.studentId, payload.score ?? null, pct, payload.grade || null, "submitted", userId, version, ts, deviceId],
    );
  }
  return readAssessment(env, tenantId, id);
}

const LOCKED_RESULT = "('approved','published','corrected')";

/** True when the result, its assessment, or the assessment it would move to is already approved. */
async function resultIsLocked(env: Env, tenantId: string, id: string, payload: any): Promise<boolean> {
  const own = await first(
    env.DB,
    `SELECT r.id FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id
      WHERE r.id = ? AND r.tenant_id = ? AND (r.status IN ${LOCKED_RESULT} OR a.status IN ${LOCKED_RESULT})`,
    [id, tenantId],
  );
  if (own) return true;
  const target = await first(
    env.DB,
    `SELECT a.id FROM assessments a JOIN subjects s ON s.id = a.subject_id
       JOIN academic_years y ON y.id = a.academic_year_id JOIN terms t ON t.id = a.term_id
       LEFT JOIN assessment_results r ON r.assessment_id = a.id AND r.student_id = ?
      WHERE a.tenant_id = ? AND a.title = ? AND lower(s.name) = lower(?) AND y.name = ? AND lower(t.name) = lower(?)
        AND (a.status IN ${LOCKED_RESULT} OR r.status IN ${LOCKED_RESULT}) LIMIT 1`,
    [payload.studentId, tenantId, payload.title || payload.subject, payload.subject, payload.academicYear || String(new Date().getUTCFullYear()), payload.term || "Term 1"],
  );
  return !!target;
}

async function readPayment(env: Env, tenantId: string, id: string) {
  const row = await first<any>(env.DB, "SELECT * FROM offline_payment_records WHERE id = ? AND tenant_id = ?", [id, tenantId]);
  if (!row) return null;
  return {
    id: row.id,
    version: row.version || 1,
    payload: {
      studentId: row.student_id,
      amount: row.amount,
      currency: row.currency,
      method: row.method,
      reference: row.reference || "",
      status: row.status,
      receiptNo: row.receipt_no || "",
    },
    updatedAt: row.updated_at || row.created_at || null,
    createdAt: row.created_at,
  };
}

async function writeProvisionalPayment(env: Env, tenantId: string, id: string, payload: any, deviceId: string | null, userId: string, deviceKey?: string) {
  const ts = now();
  const receiptNo = payload.receiptNo || makeReceiptNo(deviceKey || "LOCAL", Math.floor(Math.random() * 9999));
  await run(
    env.DB,
    `INSERT INTO offline_payment_records (id, tenant_id, student_id, amount, currency, method, reference, status, device_id, received_by, receipt_no, version, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, tenantId, payload.studentId, Number(payload.amount), payload.currency || "UGX", payload.method, payload.reference || "", "provisional", deviceId, userId, receiptNo, 1, ts, ts],
  );
  return readPayment(env, tenantId, id);
}

const READERS: Record<string, (env: Env, tenantId: string, id: string) => Promise<any>> = {
  student: readStudent,
  attendance: readAttendance,
  assessment: readAssessment,
  payment: readPayment,
};

async function writeEntity(c: any, entityType: string, entityId: string, payload: any, version: number, sync: SyncCtx) {
  const env: Env = c.env;
  if (entityType === "student") return writeStudent(env, sync.tenantId, entityId, payload, version, sync.deviceId, can(sync.access, "guardians.write"));
  if (entityType === "attendance") return writeAttendance(env, sync.tenantId, entityId, payload, version, sync.deviceId, sync.userId);
  if (entityType === "assessment") return writeAssessment(env, sync.tenantId, entityId, payload, version, sync.deviceId, sync.userId);
  if (entityType === "payment") {
    if (version !== 1) throw new Error("Payment records are immutable.");
    return writeProvisionalPayment(env, sync.tenantId, entityId, payload, sync.deviceId, sync.userId, sync.deviceKey);
  }
  throw new Error(`Unsupported entity type: ${entityType}`);
}

// ---------- Incoming event processing (idempotent + conflict aware) ----------

type PushEvent = {
  eventId?: string;
  entityType?: string;
  entityId?: string;
  operation?: string;
  baseVersion?: number;
  basePayload?: any;
  payload?: any;
  clientTimestamp?: string;
};

type EventResult = {
  eventId: string;
  status: "applied" | "duplicate" | "conflict" | "rejected";
  entityType?: string;
  entityId?: string;
  version?: number;
  payload?: any;
  conflictId?: string;
  error?: string;
  code?: string;
  duplicate?: boolean;
};

async function saveEvent(env: Env, tenantId: string, entityType: string, entityId: string, version: number, payload: any, sync: SyncCtx, eventId: string | null) {
  const ts = now();
  const res = await run(
    env.DB,
    "INSERT INTO sync_events (tenant_id, entity_type, entity_id, operation, version, payload, device_id, event_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [tenantId, entityType, entityId, "upsert", version, JSON.stringify(payload), sync.deviceId, eventId, ts],
  );
  const cursor = (res.meta as any)?.last_row_id ?? null;
  return cursor;
}

async function applyIncomingEvent(c: any, sync: SyncCtx, ev: PushEvent): Promise<EventResult> {
  const env: Env = c.env;
  const eventId = String(ev?.eventId || "");
  const entityType = String(ev?.entityType || "");
  const entityId = String(ev?.entityId || "");

  if (!EVENT_RE.test(eventId)) return { eventId, status: "rejected", error: "Invalid event id.", code: "INVALID_EVENT" };
  if (!ID_RE.test(entityId)) return { eventId, status: "rejected", error: "Invalid entity id.", code: "INVALID_ENTITY_ID" };

  const inbox = await first<any>(env.DB, "SELECT * FROM sync_inbox WHERE event_id = ?", [eventId]);
  if (inbox) {
    if (inbox.tenant_id !== sync.tenantId) return { eventId, status: "rejected", error: "Event id belongs to another school.", code: "EVENT_CONFLICT" };
    const stored = parseJson(inbox.result) || {};
    return { ...stored, eventId, status: inbox.status === "conflict" ? "conflict" : (inbox.status as any), duplicate: true };
  }

  const finalize = async (result: EventResult): Promise<EventResult> => {
    await run(
      env.DB,
      "INSERT INTO sync_inbox (event_id, tenant_id, device_id, entity_type, entity_id, status, result, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [eventId, sync.tenantId, sync.deviceId, entityType, entityId, result.status, JSON.stringify(result), now()],
    );
    if (result.status !== "applied" && result.status !== "duplicate") {
      await audit(env, { tenantId: sync.tenantId, actorUserId: sync.userId, action: `sync.${result.status}`, targetType: entityType, targetId: entityId, metadata: { eventId, code: result.code || null, fields: result.code === "CONFLICT" ? (result as any).fields : undefined } });
    }
    return result;
  };

  if (!SYNC_PUSH_ENTITIES.includes(entityType) || entityType === "subscription") {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "This record type is controlled online and cannot be changed offline.", code: "NOT_SYNCABLE" });
  }
  if (entityType === "fee_item") {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "Fee structures are managed online.", code: "NOT_ALLOWED_FROM_DEVICE" });
  }
  if (ev.operation && ev.operation !== "upsert") {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "Only upsert events are supported.", code: "UNSUPPORTED_OPERATION" });
  }
  const writeScope: ClassScope = classScope(sync.access, ...ENTITY_PERMISSIONS[entityType].write);
  if (!can(sync.access, ...ENTITY_PERMISSIONS[entityType].write)) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "Your role cannot change this record offline.", code: "FORBIDDEN" });
  }
  const check = validateEntityPayload(entityType, ev.payload, { operation: "upsert" });
  if (!check.ok) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: check.error, code: "VALIDATION" });
  }
  const localPayload: Record<string, any> = check.value || {};
  const baseVersion = Number(ev.baseVersion) || 0;

  const snap = await buildSnapshot(env, sync.tenantId);
  const requiredModule = ENTITY_MODULES[entityType];
  if (requiredModule && !(snap?.modules || []).includes(requiredModule)) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: `Your subscription (${snap?.planName || "current plan"}) does not include this module.`, code: "ENTITLEMENT_REQUIRED" });
  }

  // Somebody limited to classes may only touch learners of those classes, and
  // may not create a class or move a learner out of their reach by naming one.
  if (writeScope !== "all") {
    const refuse = () => finalize({ eventId, status: "rejected", entityType, entityId, error: "This learner is not in one of your classes.", code: "FORBIDDEN" });
    const studentIds = new Set<string>([entityType === "student" ? entityId : String(localPayload.studentId)]);
    if (entityType !== "student") {
      const before = await READERS[entityType](env, sync.tenantId, entityId);
      if (before?.payload?.studentId) studentIds.add(before.payload.studentId);
    }
    for (const id of studentIds) {
      const row = await first<any>(env.DB, "SELECT class_id FROM students WHERE id = ? AND tenant_id = ?", [id, sync.tenantId]);
      if (row && !inClassScope(writeScope, row.class_id)) return refuse();
    }
    if (entityType === "student" || localPayload.className) {
      const cls = await first<any>(env.DB, "SELECT id FROM classes WHERE tenant_id = ? AND lower(name) = lower(?) LIMIT 1", [sync.tenantId, localPayload.className || ""]);
      if (!inClassScope(writeScope, cls?.id)) return refuse();
    }
  }

  if (entityType === "student") {
    const foreign = await first<any>(env.DB, "SELECT id FROM students WHERE id = ? AND tenant_id <> ?", [entityId, sync.tenantId]);
    if (foreign) return finalize({ eventId, status: "rejected", entityType, entityId, error: "This record belongs to another school.", code: "ENTITY_ID_CONFLICT" });
    if (localPayload.admissionNo) {
      const dup = await first<any>(env.DB, "SELECT id FROM students WHERE tenant_id = ? AND lower(admission_no) = lower(?) AND id <> ?", [sync.tenantId, localPayload.admissionNo, entityId]);
      if (dup) return finalize({ eventId, status: "rejected", entityType, entityId, error: "Another student already uses this admission number.", code: "DUPLICATE_ADMISSION_NO" });
    }
    if (localPayload.dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(localPayload.dateOfBirth)) {
      return finalize({ eventId, status: "rejected", entityType, entityId, error: "Date of birth must use YYYY-MM-DD.", code: "VALIDATION" });
    }
  }
  if (entityType === "attendance") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localPayload.date || "")) return finalize({ eventId, status: "rejected", entityType, entityId, error: "Attendance date must use YYYY-MM-DD.", code: "VALIDATION" });
  }
  if (entityType === "payment") {
    if (!(Number(localPayload.amount) > 0)) return finalize({ eventId, status: "rejected", entityType, entityId, error: "Payment amount must be greater than zero.", code: "VALIDATION" });
  }
  // Students are created by this same event when they do not exist yet. Other
  // records must point at a student that already belongs to this school.
  if (entityType === "attendance" || entityType === "assessment" || entityType === "payment") {
    const stu = await first<any>(env.DB, "SELECT id FROM students WHERE id = ? AND tenant_id = ?", [localPayload.studentId, sync.tenantId]);
    if (!stu) return finalize({ eventId, status: "rejected", entityType, entityId, error: "The student does not exist in this school.", code: "UNKNOWN_STUDENT" });
  }

  if (entityType === "assessment" && (await resultIsLocked(env, sync.tenantId, entityId, localPayload))) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "This result is approved. Ask the school to correct it.", code: "RESULT_LOCKED" });
  }

  const reader = READERS[entityType];
  let current = await reader(env, sync.tenantId, entityId);
  if (!current && baseVersion > 0) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: "The record does not exist in this school.", code: entityType === "student" ? "UNKNOWN_STUDENT" : "UNKNOWN_RECORD" });
  }

  // Duplicate prevention for attendance (tenant, student, date) and assessments
  // (tenant, assessment, student) where the client generated a different id.
  if (!current && entityType === "attendance") {
    const other = await first<any>(env.DB, "SELECT id FROM attendance WHERE tenant_id = ? AND student_id = ? AND date = ?", [sync.tenantId, localPayload.studentId, localPayload.date]);
    if (other) {
      const existing = await readAttendance(env, sync.tenantId, other.id);
      if (existing && existing.payload.status === localPayload.status) {
        return finalize({ eventId, status: "duplicate", entityType, entityId: other.id, version: existing.version, payload: existing.payload });
      }
      return finalize({ eventId, status: "rejected", entityType, entityId, error: "Attendance for this student and date was already recorded with a different status.", code: "DUPLICATE_ATTENDANCE" });
    }
  }
  if (!current && entityType === "assessment") {
    // Ensure the parent assessment exists so the unique (assessment, student) key can be checked.
    const refs = await ensureRefs(env, sync.tenantId, localPayload);
    const parent = await first<any>(env.DB, "SELECT id FROM assessments WHERE tenant_id = ? AND title = ? AND subject_id = ? AND academic_year_id = ? AND term_id = ? LIMIT 1", [sync.tenantId, localPayload.title || localPayload.subject, refs.subject.id, refs.year.id, refs.term.id]);
    if (parent) {
      const other = await first<any>(env.DB, "SELECT id FROM assessment_results WHERE tenant_id = ? AND assessment_id = ? AND student_id = ?", [sync.tenantId, parent.id, localPayload.studentId]);
      if (other) {
        const existing = await readAssessment(env, sync.tenantId, other.id);
        if (existing && Number(existing.payload.score) === Number(localPayload.score)) {
          return finalize({ eventId, status: "duplicate", entityType, entityId: other.id, version: existing.version, payload: existing.payload });
        }
        const conflictId = newId("cfl");
        await run(
          env.DB,
          "INSERT INTO sync_conflicts (id, tenant_id, entity_type, entity_id, event_id, device_id, status, fields, reason, local_payload, server_payload, base_payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
          [conflictId, sync.tenantId, entityType, entityId, eventId, sync.deviceId, "open", JSON.stringify(["score"]), "duplicate_assessment_result", JSON.stringify(localPayload), JSON.stringify(existing?.payload || null), JSON.stringify(ev.basePayload || null)],
        );
        return finalize({ eventId, status: "conflict", entityType, entityId, conflictId, version: existing?.version, payload: existing?.payload });
      }
    }
  }
  if (!current && entityType === "payment" && localPayload.reference) {
    const other = await first<any>(env.DB, "SELECT id FROM offline_payment_records WHERE tenant_id = ? AND reference = ? AND id <> ?", [sync.tenantId, localPayload.reference, entityId]);
    if (other) {
      return finalize({ eventId, status: "rejected", entityType, entityId, error: "A payment with this reference already exists.", code: "DUPLICATE_PAYMENT_REFERENCE" });
    }
  }

  if (current && sameEntityPayload(entityType, current.payload, localPayload)) {
    return finalize({ eventId, status: "duplicate", entityType, entityId: current.id || entityId, version: current.version, payload: current.payload });
  }

  // Financial records are immutable from offline devices. Only creation is allowed.
  if (entityType === "payment" && current) {
    const conflictId = newId("cfl");
    await run(
      env.DB,
      "INSERT INTO sync_conflicts (id, tenant_id, entity_type, entity_id, event_id, device_id, status, fields, reason, local_payload, server_payload, base_payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      [conflictId, sync.tenantId, entityType, entityId, eventId, sync.deviceId, "open", JSON.stringify(Object.keys(localPayload)), "financial_record_immutable", JSON.stringify(localPayload), JSON.stringify(current.payload), JSON.stringify(ev.basePayload || null)],
    );
    return finalize({ eventId, status: "conflict", entityType, entityId, conflictId, version: current.version, payload: current.payload });
  }

  let version: number;
  let payloadToWrite = localPayload;

  if (!current) {
    version = 1;
  } else if (baseVersion === current.version) {
    version = current.version + 1;
  } else {
    const decision = decideConflict(entityType, { base: ev.basePayload || null, local: localPayload, server: current.payload });
    if (decision.action === "apply" || decision.action === "merge") {
      payloadToWrite = decision.payload || localPayload;
      version = current.version + 1;
    } else if (decision.action === "duplicate") {
      return finalize({ eventId, status: "duplicate", entityType, entityId, version: current.version, payload: current.payload });
    } else {
      const conflictId = newId("cfl");
      await run(
        env.DB,
        "INSERT INTO sync_conflicts (id, tenant_id, entity_type, entity_id, event_id, device_id, status, fields, reason, local_payload, server_payload, base_payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        [conflictId, sync.tenantId, entityType, entityId, eventId, sync.deviceId, "open", JSON.stringify(decision.fields || []), decision.reason || "version_conflict", JSON.stringify(localPayload), JSON.stringify(current.payload), JSON.stringify(ev.basePayload || null)],
      );
      return finalize({ eventId, status: "conflict", entityType, entityId, conflictId, version: current.version, payload: current.payload });
    }
  }

  let written: any;
  try {
    written = await writeEntity(c, entityType, entityId, payloadToWrite, version, sync);
  } catch (err: any) {
    return finalize({ eventId, status: "rejected", entityType, entityId, error: err?.message || "Could not save the record.", code: "WRITE_FAILED" });
  }
  const finalVersion = written?.version || version;
  const finalPayload = written?.payload || payloadToWrite;
  await saveEvent(env, sync.tenantId, entityType, entityId, finalVersion, finalPayload, sync, eventId);
  return finalize({ eventId, status: "applied", entityType, entityId, version: finalVersion, payload: finalPayload });
}

// ---------- Snapshot helpers (bootstrap) ----------

async function tenantDataset(env: Env, access: Access) {
  const tenantId = access.tenantId;
  const [mayStudents, mayAttendance, mayResults, mayPayments] = await Promise.all(
    ["student", "attendance", "assessment", "payment"].map((type) => readableStudents(env, access, type)),
  );
  const classReach = classScope(access, "academics.read");
  const [students, classes, subjects, staff, attendance, assessmentRows, payments, feeRows] = await Promise.all([
    all<any>(
      env.DB,
      `SELECT s.*, c.name AS class_name,
              (SELECT g.full_name FROM guardians g WHERE g.student_id = s.id AND g.tenant_id = s.tenant_id ORDER BY g.rowid LIMIT 1) AS guardian
         FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.tenant_id = ? ORDER BY s.created_at`,
      [tenantId],
    ),
    all<any>(env.DB, "SELECT id, name FROM classes WHERE tenant_id = ? ORDER BY name", [tenantId]),
    all<any>(env.DB, "SELECT id, name, code FROM subjects WHERE tenant_id = ? ORDER BY name", [tenantId]),
    all<any>(env.DB, "SELECT id, full_name, role, department FROM staff WHERE tenant_id = ? ORDER BY full_name", [tenantId]),
    all<any>(env.DB, "SELECT a.*, c.name AS class_name FROM attendance a LEFT JOIN classes c ON c.id = a.class_id WHERE a.tenant_id = ? ORDER BY a.date, a.created_at", [tenantId]),
    all<any>(
      env.DB,
      `SELECT ar.*, a.title, a.max_marks, sub.name AS subject_name, ay.name AS year_name, tm.name AS term_name
         FROM assessment_results ar JOIN assessments a ON a.id = ar.assessment_id
         LEFT JOIN subjects sub ON sub.id = a.subject_id
         LEFT JOIN academic_years ay ON ay.id = a.academic_year_id
         LEFT JOIN terms tm ON tm.id = a.term_id
        WHERE ar.tenant_id = ? ORDER BY ar.recorded_at`,
      [tenantId],
    ),
    all<any>(env.DB, "SELECT * FROM offline_payment_records WHERE tenant_id = ? ORDER BY created_at", [tenantId]),
    all<any>(env.DB, "SELECT fs.*, c.name AS class_name FROM fee_schedules fs LEFT JOIN classes c ON c.id = fs.class_id WHERE fs.tenant_id = ? ORDER BY fs.name", [tenantId]),
  ]);
  return {
    students: students.filter((s) => mayReceive(mayStudents, s.id)).map((s) => ({
      id: s.id, version: s.version || 1, updatedAt: s.updated_at || s.created_at,
      payload: { admissionNo: s.admission_no || "", firstName: s.first_name, lastName: s.last_name, gender: s.gender || "", dateOfBirth: s.date_of_birth || "", className: s.class_name || "", guardian: s.guardian || "", status: s.status || "active" },
    })),
    classes: classes.filter((r) => inClassScope(classReach, r.id)).map((r) => ({ id: r.id, name: r.name })),
    subjects: subjects.map((r) => ({ id: r.id, name: r.name, code: r.code || "" })),
    staff: (can(access, "staff.read") ? staff : []).map((r) => ({ id: r.id, fullName: r.full_name, role: r.role || "", department: r.department || "" })),
    attendance: attendance.filter((a) => mayReceive(mayAttendance, a.student_id)).map((a) => ({
      id: a.id, version: a.version || 1, updatedAt: a.updated_at || a.created_at,
      payload: { studentId: a.student_id, className: a.class_name || "", date: a.date, status: a.status },
    })),
    assessments: assessmentRows.filter((r) => mayReceive(mayResults, r.student_id)).map((r) => ({
      id: r.id, version: r.version || 1, updatedAt: r.updated_at || r.recorded_at,
      payload: { studentId: r.student_id, subject: r.subject_name || "", academicYear: r.year_name || "", term: r.term_name || "", title: r.title || "", score: r.raw_mark, maxScore: r.max_marks, grade: r.grade || "" },
    })),
    payments: payments.filter((r) => mayReceive(mayPayments, r.student_id)).map((r) => ({
      id: r.id, version: r.version || 1, updatedAt: r.updated_at || r.created_at,
      payload: { studentId: r.student_id, amount: r.amount, currency: r.currency, method: r.method, reference: r.reference || "", status: r.status, receiptNo: r.receipt_no || "" },
    })),
    feeItems: (can(access, "fees.read") ? feeRows : []).map((r) => ({
      id: r.id, version: 1, updatedAt: r.created_at,
      payload: { className: r.class_name || "", name: r.name, amount: r.amount, currency: r.currency || "UGX", term: "", academicYear: "" },
    })),
  };
}

// ---------- Routes ----------

app.post("/handshake", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  const tenant = await first<any>(c.env.DB, "SELECT id, slug, name, branding_json, status FROM tenants WHERE id = ?", [sync.tenantId]);
  if (!tenant) return c.json({ error: "tenant not found" }, 404);
  const cursorRow = await first<any>(c.env.DB, "SELECT COALESCE(MAX(cursor), 0) AS c FROM sync_events WHERE tenant_id = ?", [sync.tenantId]);
  const snapshot = await signedSnapshot(c.env, { tenantId: tenant.id, slug: tenant.slug, name: tenant.name });
  return c.json({
    serverTime: now(),
    platform: PLATFORM.name,
    minDesktopVersion: PLATFORM.minDesktopVersion,
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name, status: tenant.status, branding: parseJson(tenant.branding_json) || {} },
    cursor: cursorRow?.c || 0,
    snapshot,
  });
});

app.get("/entitlements", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  return c.json({ snapshot: await signedSnapshot(c.env, { tenantId: sync.tenantId, slug: "", name: "" }) });
});

// Subscription changes are authoritative online only (owner/admin session).
app.put("/subscription", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), "tenant.write")) return c.json({ error: "Only a school owner or administrator can change the subscription." }, 403);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid input" }, 400);
  const result: any = await updateSubscription(c.env, tenant, body, user.id);
  if (result.error) return c.json({ error: result.error }, result.status || 400);
  return c.json(result);
});

// Device registration uses the normal signed-in session.
app.post("/devices", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), ...OFFLINE_USERS)) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const deviceKey = String(body?.deviceKey || "").trim();
  const name = String(body?.name || "").trim().slice(0, 120);
  const platform = String(body?.platform || "").trim().slice(0, 40);
  const appVersion = String(body?.appVersion || "").trim().slice(0, 30);
  if (!/^[A-Za-z0-9_.:-]{8,90}$/.test(deviceKey)) return c.json({ error: "A valid device key is required." }, 400);

  const existing = await first<any>(c.env.DB, "SELECT * FROM sync_devices WHERE device_key = ?", [deviceKey]);
  if (existing && existing.tenant_id !== tenant.tenantId) return c.json({ error: "This device is registered to another school." }, 409);
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  let deviceId: string;
  if (existing) {
    deviceId = existing.id;
    await run(c.env.DB, "UPDATE sync_devices SET user_id = ?, name = ?, platform = ?, app_version = ?, token_hash = ?, status = 'active', revoked_at = NULL, two_step_at = ? WHERE id = ?", [user.id, name, platform, appVersion, tokenHash, c.get("mfaMethod") ? now() : null, deviceId]);
  } else {
    deviceId = newId("dev");
    await run(
      c.env.DB,
      "INSERT INTO sync_devices (id, tenant_id, user_id, name, platform, app_version, device_key, token_hash, status, two_step_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [deviceId, tenant.tenantId, user.id, name, platform, appVersion, deviceKey, tokenHash, "active", c.get("mfaMethod") ? now() : null],
    );
  }
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: user.id, action: existing ? "sync.device_reregistered" : "sync.device_registered", targetType: "device", targetId: deviceId, metadata: { platform, name } });
  const cursorRow = await first<any>(c.env.DB, "SELECT COALESCE(MAX(cursor), 0) AS c FROM sync_events WHERE tenant_id = ?", [tenant.tenantId]);
  const snapshot = await signedSnapshot(c.env, tenant);
  return c.json({ deviceId, deviceToken: token, deviceKey, tenantId: tenant.tenantId, cursor: cursorRow?.c || 0, snapshot }, existing ? 200 : 201);
});

app.get("/devices", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), "tenant.write")) return c.json({ error: "forbidden" }, 403);
  const rows = await all<any>(c.env.DB, "SELECT id, user_id, name, platform, app_version, device_key, status, registered_at, last_seen_at, revoked_at FROM sync_devices WHERE tenant_id = ? ORDER BY registered_at DESC", [tenant.tenantId]);
  return c.json({ devices: rows.map((r) => ({ id: r.id, userId: r.user_id, name: r.name, platform: r.platform, appVersion: r.app_version, deviceKey: r.device_key, status: r.status, registeredAt: r.registered_at, lastSeenAt: r.last_seen_at, revokedAt: r.revoked_at })) });
});

app.post("/devices/:id/revoke", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), "tenant.write")) return c.json({ error: "forbidden" }, 403);
  const device = await first<any>(c.env.DB, "SELECT * FROM sync_devices WHERE id = ? AND tenant_id = ?", [c.req.param("id"), tenant.tenantId]);
  if (!device) return c.json({ error: "not found" }, 404);
  await run(c.env.DB, "UPDATE sync_devices SET status = 'revoked', revoked_at = ? WHERE id = ?", [now(), device.id]);
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: user.id, action: "sync.device_revoked", targetType: "device", targetId: device.id });
  return c.json({ ok: true });
});

app.get("/bootstrap", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  const tenant = await first<any>(c.env.DB, "SELECT id, slug, name, branding_json, status FROM tenants WHERE id = ?", [sync.tenantId]);
  if (!tenant) return c.json({ error: "tenant not found" }, 404);
  const cursorRow = await first<any>(c.env.DB, "SELECT COALESCE(MAX(cursor), 0) AS c FROM sync_events WHERE tenant_id = ?", [sync.tenantId]);
  const dataset = await tenantDataset(c.env, sync.access);
  const snapshot = await signedSnapshot(c.env, { tenantId: tenant.id, slug: tenant.slug, name: tenant.name });
  const uganda = countryProfile("UG");
  return c.json({
    serverTime: now(),
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name, status: tenant.status, branding: parseJson(tenant.branding_json) || {} },
    cursor: cursorRow?.c || 0,
    snapshot,
    education: { countryCode: uganda.code, gradingScheme: uganda.gradingSchemes[0] },
    dataset,
    onlineOnly: ["admissions", "finance", "communications", "timetable", "library", "grading", "analytics", "lms", "transport", "elearning", "sms", "whatsapp", "gateway", "platform", "workforce", "school_email"],
  });
});

app.get("/changes", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  const since = Math.max(0, Math.floor(Number(c.req.query("since")) || 0));
  const limit = Math.min(500, Math.max(1, Math.floor(Number(c.req.query("limit")) || 200)));
  const rows = await all<any>(c.env.DB, "SELECT * FROM sync_events WHERE tenant_id = ? AND cursor > ? ORDER BY cursor ASC LIMIT ?", [sync.tenantId, since, limit + 1]);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const cursor = page.length ? page[page.length - 1].cursor : since;
  if (sync.deviceId && cursor > since) {
    await run(c.env.DB, "UPDATE sync_devices SET last_cursor = ? WHERE id = ? AND last_cursor < ?", [cursor, sync.deviceId, cursor]);
  }
  return c.json({
    cursor,
    hasMore,
    events: (await filterReadable(c.env, sync.access, page, (r) => parseJson(r.payload)?.studentId)).map((r) => ({
      cursor: r.cursor, entityType: r.entity_type, entityId: r.entity_id, operation: r.operation,
      version: r.version, payload: parseJson(r.payload) || {}, deviceId: r.device_id, eventId: r.event_id, createdAt: r.created_at,
    })),
  });
});

app.post("/push", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  // The device keeps its changes and sends them again when the limit ends.
  const limited = await first(c.env.DB, "SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM platform_users WHERE id = ? AND limited_at IS NOT NULL) OR EXISTS (SELECT 1 FROM tenants WHERE id = ? AND limited_at IS NOT NULL)", [sync.userId, sync.tenantId]);
  if (limited) return c.json({ error: "Changes cannot be sent now, because the account or the school is limited to reading.", code: "limited" }, 403);
  const body = await c.req.json().catch(() => null);
  const events = Array.isArray(body?.events) ? body.events : null;
  if (!events) return c.json({ error: "events array is required" }, 400);
  if (events.length > 500) return c.json({ error: "At most 500 events can be pushed at once." }, 400);
  const results: EventResult[] = [];
  for (const ev of events) results.push(await applyIncomingEvent(c, sync, ev as PushEvent));
  return c.json({ results, serverTime: now() });
});

app.get("/conflicts", async (c) => {
  const sync = c.get("sync");
  if (!sync) return c.json({ error: "unauthorized" }, 401);
  const status = c.req.query("status");
  const rows = status
    ? await all<any>(c.env.DB, "SELECT * FROM sync_conflicts WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT 200", [sync.tenantId, status])
    : await all<any>(c.env.DB, "SELECT * FROM sync_conflicts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200", [sync.tenantId]);
  const visible = await filterReadable(c.env, sync.access, rows, (r) => parseJson(r.server_payload)?.studentId || parseJson(r.local_payload)?.studentId);
  return c.json({
    conflicts: visible.map((r) => ({
      id: r.id, entityType: r.entity_type, entityId: r.entity_id, eventId: r.event_id, deviceId: r.device_id,
      status: r.status, fields: parseJson(r.fields) || [], reason: r.reason,
      localPayload: parseJson(r.local_payload), serverPayload: parseJson(r.server_payload), basePayload: parseJson(r.base_payload),
      resolution: r.resolution, resolvedPayload: parseJson(r.resolved_payload), resolvedBy: r.resolved_by, resolvedAt: r.resolved_at, createdAt: r.created_at,
    })),
  });
});

app.post("/conflicts/:id/resolve", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), "tenant.write")) return c.json({ error: "Only a school administrator can resolve conflicts." }, 403);
  const conflict = await first<any>(c.env.DB, "SELECT * FROM sync_conflicts WHERE id = ? AND tenant_id = ?", [c.req.param("id"), tenant.tenantId]);
  if (!conflict) return c.json({ error: "not found" }, 404);
  if (conflict.status !== "open") return c.json({ error: "This conflict is already resolved." }, 409);
  const body = await c.req.json().catch(() => null);
  const resolution = body?.resolution;
  if (!["keep_local", "keep_server", "merged"].includes(resolution)) {
    return c.json({ error: "resolution must be keep_local, keep_server or merged." }, 400);
  }
  const sync: SyncCtx = { tenantId: tenant.tenantId, userId: user.id, access: c.get("access")!, deviceId: null };
  const ts = now();
  let resolvedPayload: any = parseJson(conflict.server_payload);
  const entityType = conflict.entity_type;
  const entityId = conflict.entity_id;

  if (resolution !== "keep_server") {
    const source = resolution === "keep_local" ? parseJson(conflict.local_payload) : body?.payload;
    const check = validateEntityPayload(entityType, source, { operation: "upsert" });
    if (!check.ok) return c.json({ error: check.error }, 400);
    const current = await READERS[entityType](c.env, tenant.tenantId, entityId);
    const version = current ? current.version + 1 : 1;
    if (entityType === "assessment" && (await resultIsLocked(c.env, tenant.tenantId, entityId, check.value))) {
      return c.json({ error: "This result is approved. Use the correction process instead.", code: "RESULT_LOCKED" }, 409);
    }
    if (entityType === "payment") return c.json({ error: "Provisional payments cannot be edited. Reconcile or reverse the payment instead." }, 409);
    try {
      const written = await writeEntity(c, entityType, entityId, check.value, version, sync);
      resolvedPayload = written?.payload || check.value;
      await saveEvent(c.env, tenant.tenantId, entityType, entityId, written?.version || version, resolvedPayload, sync, null);
    } catch (err: any) {
      return c.json({ error: err?.message || "Could not apply the resolution." }, 400);
    }
  } else {
    // Keep the server record and publish an authoritative event so devices clear
    // their local conflict marker and converge on the server state.
    const current = await READERS[entityType](c.env, tenant.tenantId, entityId);
    resolvedPayload = parseJson(conflict.server_payload) || current?.payload || null;
    if (resolvedPayload) await saveEvent(c.env, tenant.tenantId, entityType, entityId, current?.version || 1, resolvedPayload, sync, null);
  }
  await run(c.env.DB, "UPDATE sync_conflicts SET status = 'resolved', resolution = ?, resolved_payload = ?, resolved_by = ?, resolved_at = ? WHERE id = ?", [resolution, JSON.stringify(resolvedPayload), user.id, ts, conflict.id]);
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: user.id, action: "sync.conflict_resolved", targetType: entityType, targetId: entityId, metadata: { conflictId: conflict.id, resolution } });
  return c.json({ ok: true, conflict: { id: conflict.id, status: "resolved", resolution, resolvedPayload } });
});

// Reconcile a provisional offline payment. Never marks a gateway payment as paid.
app.post("/payments/:id/reconcile", async (c) => {
  const user = c.get("user");
  const tenant = c.get("tenant");
  if (!user || !tenant) return c.json({ error: "unauthorized" }, 401);
  if (!can(c.get("access"), "invoices.write")) return c.json({ error: "forbidden" }, 403);
  const payment = await first<any>(c.env.DB, "SELECT * FROM offline_payment_records WHERE id = ? AND tenant_id = ?", [c.req.param("id"), tenant.tenantId]);
  if (!payment) return c.json({ error: "not found" }, 404);
  const body = await c.req.json().catch(() => null);
  const action = body?.action === "reverse" ? "reverse" : body?.action === "verify" ? "verify" : null;
  if (!action) return c.json({ error: "action must be verify or reverse." }, 400);
  if (payment.status !== "provisional") return c.json({ error: "Only provisional payments can be reconciled." }, 409);
  const status = action === "verify" ? "reconciled" : "reversed";
  const ts = now();
  await run(c.env.DB, "UPDATE offline_payment_records SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND tenant_id = ?", [status, ts, payment.id, tenant.tenantId]);
  const written = await readPayment(c.env, tenant.tenantId, payment.id);
  const sync: SyncCtx = { tenantId: tenant.tenantId, userId: user.id, access: c.get("access")!, deviceId: null };
  await saveEvent(c.env, tenant.tenantId, "payment", payment.id, written?.version || 1, { ...written?.payload, status, receiptNo: payment.receipt_no || "" }, sync, null);
  await audit(c.env, { tenantId: tenant.tenantId, actorUserId: user.id, action: "sync.payment_reconciled", targetType: "payment", targetId: payment.id, metadata: { action, status, amount: payment.amount } });
  return c.json({ ok: true, payment: written });
});

export default app;
