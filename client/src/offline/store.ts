import type { SqlDriver, SqlStatement } from "./driver";
import { migrateLocalDatabase } from "./schema";
import {
  DEFAULT_OFFLINE_POLICY, countryProfile, entitlementState, canWriteWithEntitlement, gradeFor,
  makeReceiptNo, validateEntityPayload, type EntitlementSnapshot, type EntitlementState, type OfflinePolicy, type SignedSnapshot,
} from "../../../shared/domain.js";

export const nowIso = () => new Date().toISOString();
export const newLocalId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
const newEventId = () => `evt_${crypto.randomUUID()}`;

export class OfflineError extends Error {
  code: string;
  constructor(message: string, code = "OFFLINE_ERROR") {
    super(message);
    this.code = code;
  }
}

type RemoteEntity = { id: string; version: number; payload: Record<string, any>; updatedAt?: string | null };
export type PushResult = {
  eventId: string;
  status: "applied" | "duplicate" | "conflict" | "rejected";
  entityType?: string;
  entityId?: string;
  version?: number;
  payload?: Record<string, any>;
  conflictId?: string;
  error?: string;
  code?: string;
  duplicate?: boolean;
};

type StoredConflict = { id: string };

function hex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(value.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256BytesHex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** Derives the offline password verifier. The password itself is never stored. */
export async function deriveOfflineCredential(password: string, saltHex?: string, iterations = 100000) {
  const salt = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations, hash: "SHA-256" }, key, 256);
  return { salt, iterations, verifier: hex(bits) };
}

export async function verifySignedSnapshot(signed: SignedSnapshot): Promise<EntitlementSnapshot> {
  const key = await crypto.subtle.importKey(
    "spki", pemToDer(signed.publicKey), { name: "RSA-PSS", hash: "SHA-256" }, false, ["verify"],
  );
  const ok = await crypto.subtle.verify(
    { name: "RSA-PSS", saltLength: 32 }, key, base64UrlToBytes(signed.signature), new TextEncoder().encode(signed.payload),
  );
  if (!ok) throw new OfflineError("The subscription entitlement snapshot has an invalid signature.", "ENTITLEMENT_SIGNATURE");
  const json = new TextDecoder().decode(base64UrlToBytes(signed.payload));
  return JSON.parse(json) as EntitlementSnapshot;
}

export type OfflineSession = { userId: string; email: string; name: string; role: string; expiresAt: string };
export type OfflineEntitlement = {
  snapshot: EntitlementSnapshot | null;
  state: EntitlementState;
  canWrite: boolean;
  graceDaysRemaining: number;
  fetchedAt: string | null;
};

/**
 * Local-first store for one institution's desktop installation.
 * Every local write and its outbox event are committed in the same SQLite
 * transaction, so unsynchronised work survives crashes and restarts.
 */
export class OfflineStore {
  readonly driver: SqlDriver;
  private tenantIdCache: string | null = null;

  private constructor(driver: SqlDriver) {
    this.driver = driver;
  }

  static async open(driver: SqlDriver): Promise<OfflineStore> {
    await migrateLocalDatabase(driver);
    return new OfflineStore(driver);
  }

  async close(): Promise<void> {
    // Node drivers close the handle; Tauri owns the connection for the app lifetime.
    const maybeClose = (this.driver as any).close;
    if (typeof maybeClose === "function") await maybeClose.call(this.driver);
  }

  async integrityCheck(): Promise<string> {
    return this.driver.integrityCheck();
  }

  async backupTo(destination: string): Promise<{ destination: string; integrity: string }> {
    if (!this.driver.backupTo) throw new OfflineError("This driver does not support backups.", "BACKUP_UNSUPPORTED");
    const pending = await this.pendingCount();
    await this.driver.backupTo(destination);
    const integrity = await this.driver.integrityCheck();
    if (integrity !== "ok") throw new OfflineError(`Backup integrity check failed: ${integrity}`, "BACKUP_INTEGRITY");
    return { destination, integrity: `${integrity} (${pending} pending change(s) included)` };
  }

  /** Checks whether it is safe to replace the current database with a backup. */
  async evaluateRestore(force = false): Promise<{ allowed: boolean; pendingChanges: number; reason?: string }> {
    const pending = await this.pendingCount();
    if (pending > 0 && !force) {
      return { allowed: false, pendingChanges: pending, reason: `The current database has ${pending} unsynchronised change(s). Synchronise them or confirm a forced restore.` };
    }
    return { allowed: true, pendingChanges: pending };
  }

  async getMeta(key: string): Promise<string | null> {
    const rows = await this.driver.select<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key]);
    return rows.length ? rows[0].value : null;
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    if (value === null) await this.driver.execute("DELETE FROM meta WHERE key = ?", [key]);
    else await this.driver.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);
  }

  async setTenant(tenant: { id: string; slug: string; name: string; branding?: any }): Promise<void> {
    const ts = nowIso();
    await this.driver.execute(
      `INSERT INTO tenant_profile (tenant_id, slug, name, branding_json, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(tenant_id) DO UPDATE SET slug = excluded.slug, name = excluded.name, branding_json = excluded.branding_json, updated_at = excluded.updated_at`,
      [tenant.id, tenant.slug, tenant.name, JSON.stringify(tenant.branding || {}), ts],
    );
    this.tenantIdCache = tenant.id;
    await this.setMeta("tenant_id", tenant.id);
  }

  async getTenant(): Promise<{ id: string; slug: string; name: string; branding: any } | null> {
    const rows = await this.driver.select<any>("SELECT * FROM tenant_profile LIMIT 1");
    if (!rows.length) return null;
    let branding: any = {};
    try { branding = JSON.parse(rows[0].branding_json || "{}"); } catch { branding = {}; }
    return { id: rows[0].tenant_id, slug: rows[0].slug, name: rows[0].name, branding };
  }

  async tenantId(): Promise<string> {
    if (this.tenantIdCache) return this.tenantIdCache;
    const id = await this.getMeta("tenant_id");
    if (!id) throw new OfflineError("No school is registered on this device yet. Connect to the internet and sign in once.", "NO_TENANT");
    this.tenantIdCache = id;
    return id;
  }

  async setDevice(device: { deviceId: string; deviceKey: string; token?: string | null; appVersion?: string }): Promise<void> {
    await this.setMeta("device_id", device.deviceId);
    await this.setMeta("device_key", device.deviceKey);
    if (device.token !== undefined) await this.setMeta("device_token", device.token);
    if (device.appVersion) await this.setMeta("app_version", device.appVersion);
  }

  async getDevice(): Promise<{ deviceId: string | null; deviceKey: string | null; token: string | null; appVersion: string | null }> {
    return {
      deviceId: await this.getMeta("device_id"),
      deviceKey: await this.getMeta("device_key"),
      token: await this.getMeta("device_token"),
      appVersion: await this.getMeta("app_version"),
    };
  }

  async markDeviceRevoked(): Promise<void> {
    await this.setMeta("device_revoked", "1");
    await this.setMeta("device_token", null);
    await this.setMeta("offline_session", null);
  }

  async isDeviceRevoked(): Promise<boolean> {
    return (await this.getMeta("device_revoked")) === "1";
  }

  // ---------- Entitlements (signed snapshot, verified locally) ----------

  async saveSignedSnapshot(signed: SignedSnapshot): Promise<EntitlementSnapshot> {
    const snapshot = await verifySignedSnapshot(signed);
    const expectedTenant = await this.getMeta("tenant_id");
    if (expectedTenant && snapshot.tenantId !== expectedTenant) {
      throw new OfflineError("The entitlement snapshot belongs to another school.", "TENANT_MISMATCH");
    }
    const pinnedKey = await this.getMeta("entitlement_public_key");
    if (pinnedKey && pinnedKey !== signed.publicKey) {
      throw new OfflineError("The entitlement signing key changed unexpectedly.", "ENTITLEMENT_KEY_MISMATCH");
    }
    if (!pinnedKey) await this.setMeta("entitlement_public_key", signed.publicKey);
    await this.driver.execute(
      `INSERT INTO entitlement_snapshot (id, payload, signature, key_id, algorithm, public_key, fetched_at) VALUES (1,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, signature = excluded.signature, key_id = excluded.key_id, algorithm = excluded.algorithm, fetched_at = excluded.fetched_at`,
      [signed.payload, signed.signature, signed.keyId, signed.algorithm, signed.publicKey, nowIso()],
    );
    return snapshot;
  }

  async getEntitlement(at: Date = new Date()): Promise<OfflineEntitlement> {
    const rows = await this.driver.select<any>("SELECT * FROM entitlement_snapshot WHERE id = 1");
    if (!rows.length) return { snapshot: null, state: "invalid", canWrite: false, graceDaysRemaining: 0, fetchedAt: null };
    let snapshot: EntitlementSnapshot;
    try {
      snapshot = JSON.parse(new TextDecoder().decode(base64UrlToBytes(rows[0].payload))) as EntitlementSnapshot;
    } catch {
      return { snapshot: null, state: "invalid", canWrite: false, graceDaysRemaining: 0, fetchedAt: rows[0].fetched_at };
    }
    // Re-verify the stored snapshot: a tampered local row must never unlock modules.
    const signed: SignedSnapshot = { payload: rows[0].payload, signature: rows[0].signature, keyId: rows[0].key_id, algorithm: rows[0].algorithm, publicKey: rows[0].public_key };
    try {
      const verified = await verifySignedSnapshot(signed);
      if (JSON.stringify(verified) !== JSON.stringify(snapshot)) throw new Error("mismatch");
    } catch {
      return { snapshot: null, state: "invalid", canWrite: false, graceDaysRemaining: 0, fetchedAt: rows[0].fetched_at };
    }
    const policy: OfflinePolicy = { ...DEFAULT_OFFLINE_POLICY, ...(snapshot.offlinePolicy || {}) };
    const state = entitlementState(snapshot, at, policy);
    const canWrite = canWriteWithEntitlement(state, policy);
    let grace = 0;
    const nowMs = at.getTime();
    const expiryMs = new Date(snapshot.expiresAt).getTime();
    if (state === "grace") grace = Math.max(0, Math.ceil((expiryMs + policy.graceDays * 86400000 - nowMs) / 86400000));
    return { snapshot, state, canWrite, graceDaysRemaining: grace, fetchedAt: rows[0].fetched_at };
  }

  async hasModule(module: string): Promise<boolean> {
    const ent = await this.getEntitlement();
    if (!ent.snapshot) return false;
    if (ent.state === "expired" || ent.state === "suspended" || ent.state === "invalid") return false;
    return ent.snapshot.modules.includes(module);
  }

  private async assertCanWrite(module: string): Promise<void> {
    if (await this.isDeviceRevoked()) {
      throw new OfflineError("This device was revoked by your school. Connect to the internet and sign in again.", "DEVICE_REVOKED");
    }
    const ent = await this.getEntitlement();
    if (!ent.snapshot || ent.state === "invalid") throw new OfflineError("No valid subscription snapshot is stored on this device.", "ENTITLEMENT_INVALID");
    if (ent.state === "suspended") throw new OfflineError("This school's subscription is suspended. Records are read-only.", "SUBSCRIPTION_SUSPENDED");
    if (ent.state === "pending") throw new OfflineError("The subscription has not started yet. Check that the date and time of this computer are right.", "SUBSCRIPTION_NOT_STARTED");
    if (!ent.canWrite) throw new OfflineError("The subscription has expired. Records are read-only until it is renewed online.", "SUBSCRIPTION_EXPIRED");
    if (!ent.snapshot.modules.includes(module)) {
      throw new OfflineError(`Your ${ent.snapshot.planName} subscription does not include this module.`, "ENTITLEMENT_REQUIRED");
    }
  }

  // ---------- Offline authentication (only previously authorised users) ----------

  async cacheUser(user: { id: string; email: string; name: string; role: string; credential: { salt: string; iterations: number; verifier: string } }): Promise<void> {
    const tenantId = await this.tenantId();
    await this.driver.execute(
      `INSERT INTO users_cache (id, email, name, role, tenant_id, credential_salt, credential_iterations, credential_verifier, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name, role = excluded.role,
         credential_salt = excluded.credential_salt, credential_iterations = excluded.credential_iterations, credential_verifier = excluded.credential_verifier, updated_at = excluded.updated_at`,
      [user.id, user.email.toLowerCase(), user.name, user.role, tenantId, user.credential.salt, user.credential.iterations, user.credential.verifier, nowIso()],
    );
  }

  async listCachedUsers(): Promise<Array<{ id: string; email: string; name: string; role: string }>> {
    return this.driver.select("SELECT id, email, name, role FROM users_cache ORDER BY name");
  }

  async loginOffline(email: string, password: string): Promise<OfflineSession> {
    if (await this.isDeviceRevoked()) throw new OfflineError("This device was revoked by your school. Connect to the internet and sign in again.", "DEVICE_REVOKED");
    const rows = await this.driver.select<any>("SELECT * FROM users_cache WHERE lower(email) = lower(?)", [email]);
    const user = rows[0];
    if (!user) throw new OfflineError("This account has not been authorised on this device. Sign in online once first.", "UNKNOWN_OFFLINE_USER");
    const candidate = await deriveOfflineCredential(password, user.credential_salt, user.credential_iterations);
    if (candidate.verifier !== user.credential_verifier) throw new OfflineError("Invalid email or password.", "INVALID_CREDENTIALS");
    const ent = await this.getEntitlement();
    const days = ent.snapshot?.offlinePolicy?.offlineSessionDays || DEFAULT_OFFLINE_POLICY.offlineSessionDays;
    const session: OfflineSession = {
      userId: user.id, email: user.email, name: user.name, role: user.role,
      expiresAt: new Date(Date.now() + days * 86400000).toISOString(),
    };
    await this.setMeta("offline_session", JSON.stringify(session));
    return session;
  }

  async getOfflineSession(at: Date = new Date()): Promise<OfflineSession | null> {
    if (await this.isDeviceRevoked()) return null;
    const raw = await this.getMeta("offline_session");
    if (!raw) return null;
    try {
      const session = JSON.parse(raw) as OfflineSession;
      if (new Date(session.expiresAt).getTime() <= at.getTime()) return null;
      return session;
    } catch {
      return null;
    }
  }

  async logoutOffline(): Promise<void> {
    await this.setMeta("offline_session", null);
  }

  // ---------- Row mapping ----------

  private studentPayload(row: any) {
    return {
      admissionNo: row.admission_no || "", firstName: row.first_name, lastName: row.last_name, gender: row.gender || "",
      dateOfBirth: row.date_of_birth || "", className: row.class_name || "", guardian: row.guardian || "", status: row.status,
    };
  }
  private attendancePayload(row: any) {
    return { studentId: row.student_id, className: row.class_name || "", date: row.date, status: row.status };
  }
  private assessmentPayload(row: any) {
    return { studentId: row.student_id, subject: row.subject, academicYear: row.academic_year || "", term: row.term || "", title: row.title, score: row.score, maxScore: row.max_score, grade: row.grade || "" };
  }
  private paymentPayload(row: any) {
    return { studentId: row.student_id, amount: row.amount, currency: row.currency, method: row.method, reference: row.reference || "", status: row.status, receiptNo: row.receipt_no || "" };
  }
  private feeItemPayload(row: any) {
    return { className: row.class_name || "", name: row.name, amount: row.amount, currency: row.currency, term: row.term || "", academicYear: row.academic_year || "" };
  }

  // ---------- Outbox ----------

  private async addOutbox(stmts: SqlStatement[], event: { eventType: string; entityId: string; baseVersion: number; basePayload: any; payload: any }): Promise<void> {
    const ts = nowIso();
    const existingRows = await this.driver.select<any>(
      "SELECT * FROM outbox WHERE entity_type = ? AND entity_id = ? AND status IN ('pending', 'failed', 'requires_review') ORDER BY created_at LIMIT 1",
      [event.eventType, event.entityId],
    );
    const existing = existingRows[0];
    if (existing) {
      stmts.push({ sql: "UPDATE outbox SET payload = ?, updated_at = ?, status = 'pending', next_attempt_at = NULL WHERE event_id = ?", params: [JSON.stringify(event.payload), ts, existing.event_id] });
    } else {
      stmts.push({
        sql: "INSERT INTO outbox (event_id, entity_type, entity_id, operation, base_version, base_payload, payload, status, retry_count, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?)",
        params: [newEventId(), event.eventType, event.entityId, "upsert", event.baseVersion, event.basePayload ? JSON.stringify(event.basePayload) : null, JSON.stringify(event.payload), "pending", ts, ts],
      });
    }
  }

  async pendingCount(): Promise<number> {
    const rows = await this.driver.select<{ c: number }>("SELECT COUNT(*) AS c FROM outbox WHERE status IN ('pending', 'failed', 'requires_review', 'conflict')");
    return rows[0]?.c || 0;
  }

  async outboxSummary(): Promise<{ pending: number; failed: number; conflicts: number; synchronized: number }> {
    const rows = await this.driver.select<{ status: string; c: number }>("SELECT status, COUNT(*) AS c FROM outbox GROUP BY status");
    const map: Record<string, number> = {};
    for (const r of rows) map[r.status] = r.c;
    return {
      pending: (map.pending || 0) + (map.processing || 0),
      failed: (map.failed || 0) + (map.requires_review || 0),
      conflicts: map.conflict || 0,
      synchronized: map.synchronized || 0,
    };
  }

  async listOutbox(status?: string): Promise<any[]> {
    const rows = status
      ? await this.driver.select<any>("SELECT * FROM outbox WHERE status = ? ORDER BY created_at", [status])
      : await this.driver.select<any>("SELECT * FROM outbox ORDER BY created_at");
    return rows.map((r) => ({
      ...r, basePayload: r.base_payload ? JSON.parse(r.base_payload) : null, payload: JSON.parse(r.payload),
    }));
  }

  async retryFailed(): Promise<number> {
    const res = await this.driver.select<any>("SELECT COUNT(*) AS c FROM outbox WHERE status IN ('failed', 'requires_review')");
    await this.driver.execute("UPDATE outbox SET status = 'pending', next_attempt_at = NULL, retry_count = 0, last_error = NULL, code = NULL WHERE status IN ('failed', 'requires_review')");
    return res[0]?.c || 0;
  }

  // ---------- Local records ----------

  async listStudents(): Promise<any[]> {
    const rows = await this.driver.select<any>("SELECT * FROM students ORDER BY last_name, first_name");
    return rows.map((r) => ({ id: r.id, ...this.studentPayload(r), version: r.version, updatedAt: r.updated_at, pending: false }));
  }

  async getStudent(id: string): Promise<any | null> {
    const rows = await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [id]);
    if (!rows.length) return null;
    return { id: rows[0].id, ...this.studentPayload(rows[0]), version: rows[0].version, updatedAt: rows[0].updated_at };
  }

  async createStudent(input: Record<string, any>): Promise<any> {
    await this.assertCanWrite("students");
    const check = validateEntityPayload("student", { ...input, status: input.status || "active" });
    if (!check.ok) throw new OfflineError(check.error || "Invalid student data.", "VALIDATION");
    const payload = check.value as Record<string, any>;
    if (payload.dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(payload.dateOfBirth)) throw new OfflineError("Date of birth must use YYYY-MM-DD.", "VALIDATION");
    const id = newLocalId("stu");
    const ts = nowIso();
    const stmts: SqlStatement[] = [{
      sql: `INSERT INTO students (id, admission_no, first_name, last_name, gender, date_of_birth, class_name, guardian, status, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
      params: [id, payload.admissionNo || "", payload.firstName, payload.lastName, payload.gender || "", payload.dateOfBirth || "", payload.className || "", payload.guardian || "", payload.status || "active", ts, ts],
    }];
    await this.addOutbox(stmts, { eventType: "student", entityId: id, baseVersion: 0, basePayload: null, payload });
    await this.driver.batch(stmts);
    return this.getStudent(id);
  }

  async updateStudent(id: string, patch: Record<string, any>): Promise<any> {
    await this.assertCanWrite("students");
    const row = (await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [id]))[0];
    if (!row) throw new OfflineError("Student not found.", "NOT_FOUND");
    const before = this.studentPayload(row);
    const merged = { ...before, ...patch };
    const check = validateEntityPayload("student", merged);
    if (!check.ok) throw new OfflineError(check.error || "Invalid student data.", "VALIDATION");
    const payload = check.value as Record<string, any>;
    if (payload.dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(payload.dateOfBirth)) throw new OfflineError("Date of birth must use YYYY-MM-DD.", "VALIDATION");
    const pending = (await this.driver.select<any>("SELECT * FROM outbox WHERE entity_type='student' AND entity_id=? AND status IN ('pending','failed','requires_review') ORDER BY created_at LIMIT 1", [id]))[0];
    const baseVersion = pending ? pending.base_version : row.version;
    const basePayload = pending ? (pending.base_payload ? JSON.parse(pending.base_payload) : null) : before;
    const ts = nowIso();
    const stmts: SqlStatement[] = [{
      sql: "UPDATE students SET admission_no=?, first_name=?, last_name=?, gender=?, date_of_birth=?, class_name=?, guardian=?, status=?, updated_at=? WHERE id=?",
      params: [payload.admissionNo || "", payload.firstName, payload.lastName, payload.gender || "", payload.dateOfBirth || "", payload.className || "", payload.guardian || "", payload.status || "active", ts, id],
    }];
    await this.addOutbox(stmts, { eventType: "student", entityId: id, baseVersion, basePayload, payload });
    await this.driver.batch(stmts);
    return this.getStudent(id);
  }

  async withdrawStudent(id: string): Promise<any> {
    return this.updateStudent(id, { status: "withdrawn" });
  }

  async listAttendance(date?: string): Promise<any[]> {
    const rows = date
      ? await this.driver.select<any>("SELECT * FROM attendance WHERE date = ? ORDER BY class_name, student_id", [date])
      : await this.driver.select<any>("SELECT * FROM attendance ORDER BY date DESC, class_name LIMIT 500");
    return rows.map((r) => ({ id: r.id, ...this.attendancePayload(r), version: r.version, updatedAt: r.updated_at }));
  }

  async recordAttendance(input: { studentId: string; date: string; status: string; className?: string }): Promise<any> {
    await this.assertCanWrite("attendance");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || "")) throw new OfflineError("Attendance date must use YYYY-MM-DD.", "VALIDATION");
    const student = (await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [input.studentId]))[0];
    if (!student) throw new OfflineError("Student not found.", "NOT_FOUND");
    const check = validateEntityPayload("attendance", { studentId: input.studentId, date: input.date, status: input.status, className: input.className ?? student.class_name ?? "" });
    if (!check.ok) throw new OfflineError(check.error || "Invalid attendance data.", "VALIDATION");
    const payload = check.value as Record<string, any>;
    const existing = (await this.driver.select<any>("SELECT * FROM attendance WHERE student_id = ? AND date = ?", [input.studentId, input.date]))[0];
    const ts = nowIso();
    let id: string;
    let baseVersion = 0;
    let basePayload: any = null;
    const stmts: SqlStatement[] = [];
    if (existing) {
      id = existing.id;
      const before = this.attendancePayload(existing);
      const pending = (await this.driver.select<any>("SELECT * FROM outbox WHERE entity_type='attendance' AND entity_id=? AND status IN ('pending','failed','requires_review') ORDER BY created_at LIMIT 1", [id]))[0];
      baseVersion = pending ? pending.base_version : existing.version;
      basePayload = pending ? (pending.base_payload ? JSON.parse(pending.base_payload) : null) : before;
      stmts.push({ sql: "UPDATE attendance SET class_name = ?, status = ?, updated_at = ? WHERE id = ?", params: [payload.className || "", payload.status, ts, id] });
    } else {
      id = newLocalId("att");
      stmts.push({ sql: "INSERT INTO attendance (id, student_id, class_name, date, status, version, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?)", params: [id, payload.studentId, payload.className || "", payload.date, payload.status, ts, ts] });
    }
    await this.addOutbox(stmts, { eventType: "attendance", entityId: id, baseVersion, basePayload, payload });
    await this.driver.batch(stmts);
    const row = (await this.driver.select<any>("SELECT * FROM attendance WHERE id = ?", [id]))[0];
    return { id: row.id, ...this.attendancePayload(row), version: row.version, updatedAt: row.updated_at };
  }

  async listAssessments(studentId?: string): Promise<any[]> {
    const rows = studentId
      ? await this.driver.select<any>("SELECT * FROM assessment_results WHERE student_id = ? ORDER BY academic_year DESC, term, subject", [studentId])
      : await this.driver.select<any>("SELECT * FROM assessment_results ORDER BY updated_at DESC LIMIT 500");
    return rows.map((r) => ({ id: r.id, ...this.assessmentPayload(r), version: r.version, updatedAt: r.updated_at }));
  }

  async recordAssessment(input: { studentId: string; subject: string; title: string; score: number | null; maxScore?: number; term?: string; academicYear?: string }): Promise<any> {
    await this.assertCanWrite("assessments");
    const student = (await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [input.studentId]))[0];
    if (!student) throw new OfflineError("Student not found.", "NOT_FOUND");
    const maxScore = Number(input.maxScore) > 0 ? Number(input.maxScore) : 100;
    let grade = "";
    if (input.score !== null && input.score !== undefined) {
      const raw = await this.getMeta("grading_scheme_json");
      const scheme = raw ? JSON.parse(raw) : countryProfile("UG").gradingSchemes[0];
      grade = gradeFor(scheme, Number(input.score));
    }
    const check = validateEntityPayload("assessment", {
      studentId: input.studentId, subject: input.subject, title: input.title, score: input.score ?? 0, maxScore,
      grade, term: input.term || "", academicYear: input.academicYear || "",
    });
    if (!check.ok) throw new OfflineError(check.error || "Invalid assessment data.", "VALIDATION");
    const payload: Record<string, any> = { ...((check.value || {}) as Record<string, any>), score: input.score === null || input.score === undefined ? null : Number(input.score) };
    if (payload.score !== null && (payload.score < 0 || payload.score > maxScore)) throw new OfflineError(`Score must be between 0 and ${maxScore}.`, "VALIDATION");
    const id = newLocalId("asm");
    const ts = nowIso();
    const stmts: SqlStatement[] = [{
      sql: "INSERT INTO assessment_results (id, student_id, subject, academic_year, term, title, score, max_score, grade, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)",
      params: [id, payload.studentId, payload.subject, payload.academicYear || "", payload.term || "", payload.title, payload.score, maxScore, payload.grade || "", ts, ts],
    }];
    await this.addOutbox(stmts, { eventType: "assessment", entityId: id, baseVersion: 0, basePayload: null, payload });
    await this.driver.batch(stmts);
    const row = (await this.driver.select<any>("SELECT * FROM assessment_results WHERE id = ?", [id]))[0];
    return { id: row.id, ...this.assessmentPayload(row), version: row.version, updatedAt: row.updated_at };
  }

  async listPayments(studentId?: string): Promise<any[]> {
    const rows = studentId
      ? await this.driver.select<any>("SELECT * FROM payments WHERE student_id = ? ORDER BY created_at DESC", [studentId])
      : await this.driver.select<any>("SELECT * FROM payments ORDER BY created_at DESC LIMIT 500");
    return rows.map((r) => ({ id: r.id, ...this.paymentPayload(r), version: r.version, createdAt: r.created_at, updatedAt: r.updated_at }));
  }

  async recordPayment(input: { studentId: string; amount: number; method: string; reference?: string; currency?: string }): Promise<any> {
    await this.assertCanWrite("fees");
    const amount = Number(input.amount);
    if (!(amount > 0)) throw new OfflineError("Payment amount must be greater than zero.", "VALIDATION");
    const student = (await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [input.studentId]))[0];
    if (!student) throw new OfflineError("Student not found.", "NOT_FOUND");
    if (input.reference) {
      const dup = await this.driver.select<any>("SELECT id FROM payments WHERE reference = ? AND status <> 'reversed'", [input.reference]);
      if (dup.length) throw new OfflineError("A payment with this reference already exists.", "DUPLICATE_PAYMENT_REFERENCE");
    }
    const device = await this.getDevice();
    const seq = Number((await this.getMeta("receipt_seq")) || 0) + 1;
    const receiptNo = makeReceiptNo(device.deviceKey || "LOCAL", seq);
    const check = validateEntityPayload("payment", {
      studentId: input.studentId, amount, currency: input.currency || "UGX", method: input.method, reference: input.reference || "",
      status: "provisional", receiptNo,
    });
    if (!check.ok) throw new OfflineError(check.error || "Invalid payment data.", "VALIDATION");
    const payload: Record<string, any> = { ...((check.value || {}) as Record<string, any>), status: "provisional", receiptNo };
    const id = newLocalId("pay");
    const ts = nowIso();
    const stmts: SqlStatement[] = [
      { sql: "INSERT INTO payments (id, student_id, amount, currency, method, reference, status, receipt_no, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)", params: [id, payload.studentId, amount, payload.currency || "UGX", payload.method, payload.reference || "", "provisional", receiptNo, ts, ts] },
      { sql: "INSERT INTO meta (key, value) VALUES ('receipt_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params: [String(seq)] },
    ];
    await this.addOutbox(stmts, { eventType: "payment", entityId: id, baseVersion: 0, basePayload: null, payload });
    await this.driver.batch(stmts);
    const row = (await this.driver.select<any>("SELECT * FROM payments WHERE id = ?", [id]))[0];
    return { id: row.id, ...this.paymentPayload(row), version: row.version, createdAt: row.created_at };
  }

  async listFeeItems(): Promise<any[]> {
    const rows = await this.driver.select<any>("SELECT * FROM fee_items ORDER BY class_name, name");
    return rows.map((r) => ({ id: r.id, ...this.feeItemPayload(r), version: r.version }));
  }

  async listStaff(): Promise<any[]> {
    return this.driver.select("SELECT id, full_name AS fullName, role, department FROM staff ORDER BY full_name");
  }

  async listClasses(): Promise<any[]> {
    return this.driver.select("SELECT id, name FROM classes ORDER BY name");
  }

  async listSubjects(): Promise<any[]> {
    return this.driver.select("SELECT id, name, code FROM subjects ORDER BY name");
  }

  /** Fee assessment minus payments received; provisional payments are included but clearly marked. */
  async studentAccount(studentId: string): Promise<{ assessed: number; paid: number; provisional: number; balance: number; currency: string; payments: any[] }> {
    const student = (await this.driver.select<any>("SELECT * FROM students WHERE id = ?", [studentId]))[0];
    const classFeeRows = student
      ? await this.driver.select<any>("SELECT amount, currency FROM fee_items WHERE class_name = ? OR class_name = ''", [student.class_name || ""])
      : [];
    const assessed = classFeeRows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const payments = await this.listPayments(studentId);
    const active = payments.filter((p) => p.status !== "reversed");
    const paid = active.filter((p) => p.status === "reconciled").reduce((s, p) => s + Number(p.amount), 0);
    const provisional = active.filter((p) => p.status === "provisional").reduce((s, p) => s + Number(p.amount), 0);
    return {
      assessed, paid, provisional, balance: assessed - paid - provisional,
      currency: classFeeRows[0]?.currency || "UGX", payments,
    };
  }

  // ---------- Applying server events ----------

  private async hasPendingFor(entityType: string, entityId: string): Promise<boolean> {
    const rows = await this.driver.select<any>("SELECT 1 AS x FROM outbox WHERE entity_type = ? AND entity_id = ? AND status IN ('pending', 'failed', 'requires_review', 'conflict') LIMIT 1", [entityType, entityId]);
    return rows.length > 0;
  }

  private upsertStmts(entityType: string, entity: RemoteEntity, ev: { eventId?: string | null; createdAt?: string | null }): SqlStatement[] {
    const ts = ev.createdAt || nowIso();
    const p = entity.payload || {};
    const version = entity.version || 1;
    const stmts: SqlStatement[] = [];
    switch (entityType) {
      case "student":
        stmts.push({
          sql: `INSERT INTO students (id, admission_no, first_name, last_name, gender, date_of_birth, class_name, guardian, status, version, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET admission_no=excluded.admission_no, first_name=excluded.first_name, last_name=excluded.last_name,
                  gender=excluded.gender, date_of_birth=excluded.date_of_birth, class_name=excluded.class_name, guardian=excluded.guardian,
                  status=excluded.status, version=excluded.version, updated_at=excluded.updated_at`,
          params: [entity.id, p.admissionNo || "", p.firstName || "", p.lastName || "", p.gender || "", p.dateOfBirth || "", p.className || "", p.guardian || "", p.status || "active", version, ts, entity.updatedAt || ts],
        });
        break;
      case "attendance":
        stmts.push({
          sql: `INSERT INTO attendance (id, student_id, class_name, date, status, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET class_name=excluded.class_name, date=excluded.date, status=excluded.status, version=excluded.version, updated_at=excluded.updated_at`,
          params: [entity.id, p.studentId, p.className || "", p.date, p.status, version, ts, entity.updatedAt || ts],
        });
        break;
      case "assessment":
        stmts.push({
          sql: `INSERT INTO assessment_results (id, student_id, subject, academic_year, term, title, score, max_score, grade, version, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET subject=excluded.subject, academic_year=excluded.academic_year, term=excluded.term, title=excluded.title,
                  score=excluded.score, max_score=excluded.max_score, grade=excluded.grade, version=excluded.version, updated_at=excluded.updated_at`,
          params: [entity.id, p.studentId, p.subject || "", p.academicYear || "", p.term || "", p.title || "", p.score ?? null, p.maxScore ?? null, p.grade || "", version, ts, entity.updatedAt || ts],
        });
        break;
      case "payment":
        stmts.push({
          sql: `INSERT INTO payments (id, student_id, amount, currency, method, reference, status, receipt_no, version, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET status=excluded.status, receipt_no=excluded.receipt_no, version=excluded.version, updated_at=excluded.updated_at`,
          params: [entity.id, p.studentId, Number(p.amount), p.currency || "UGX", p.method, p.reference || "", p.status || "provisional", p.receiptNo || "", version, ts, entity.updatedAt || ts],
        });
        break;
      case "fee_item":
        stmts.push({
          sql: `INSERT INTO fee_items (id, class_name, name, amount, currency, term, academic_year, version) VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET class_name=excluded.class_name, name=excluded.name, amount=excluded.amount, currency=excluded.currency, term=excluded.term, academic_year=excluded.academic_year, version=excluded.version`,
          params: [entity.id, p.className || "", p.name || "", Number(p.amount) || 0, p.currency || "UGX", p.term || "", p.academicYear || "", version],
        });
        break;
      default:
        break;
    }
    if (ev.eventId) {
      stmts.push({ sql: "INSERT OR IGNORE INTO applied_events (event_id, applied_at) VALUES (?, ?)", params: [ev.eventId, nowIso()] });
    }
    return stmts;
  }

  private async alreadyApplied(eventId: string | null | undefined): Promise<boolean> {
    if (!eventId) return false;
    const rows = await this.driver.select<any>("SELECT 1 AS x FROM applied_events WHERE event_id = ?", [eventId]);
    if (rows.length) return true;
    const own = await this.driver.select<any>("SELECT 1 AS x FROM outbox WHERE event_id = ?", [eventId]);
    return own.length > 0;
  }

  /** Applies a change feed event. Returns false when it was skipped or already applied. */
  async applyRemoteEvent(ev: { entityType: string; entityId: string; operation?: string; version: number; payload: Record<string, any>; eventId?: string | null; createdAt?: string | null }): Promise<boolean> {
    if (await this.alreadyApplied(ev.eventId)) return false;
    if (!["student", "attendance", "assessment", "payment", "fee_item"].includes(ev.entityType)) return false;
    if (await this.hasPendingFor(ev.entityType, ev.entityId)) return false;
    const stmts = this.upsertStmts(ev.entityType, { id: ev.entityId, version: ev.version, payload: ev.payload }, ev);
    if (stmts.length) await this.driver.batch(stmts);
    return true;
  }

  /** Applies the result of a push for one outbox event atomically. */
  async applyPushResult(result: PushResult): Promise<void> {
    const rows = await this.driver.select<any>("SELECT * FROM outbox WHERE event_id = ?", [result.eventId]);
    const item = rows[0];
    if (!item) return;
    const ts = nowIso();
    const stmts: SqlStatement[] = [];
    if (result.status === "applied" || result.status === "duplicate") {
      const entityType = result.entityType || item.entity_type;
      const entityId = result.entityId || item.entity_id;
      if (result.payload) {
        stmts.push(...this.upsertStmts(entityType, { id: entityId, version: result.version || 1, payload: result.payload }, { eventId: item.event_id, createdAt: ts }).filter((s) => !s.sql.startsWith("INSERT OR IGNORE INTO applied_events") || true));
      }
      stmts.push({ sql: "UPDATE outbox SET status = 'synchronized', last_error = NULL, code = NULL, conflict_id = NULL, updated_at = ? WHERE event_id = ?", params: [ts, item.event_id] });
      stmts.push({ sql: "INSERT OR IGNORE INTO applied_events (event_id, applied_at) VALUES (?, ?)", params: [item.event_id, ts] });
    } else if (result.status === "conflict") {
      const conflictId = result.conflictId || newLocalId("cfl");
      const serverPayload = result.payload ? JSON.stringify(result.payload) : null;
      stmts.push({ sql: "UPDATE outbox SET status = 'conflict', conflict_id = ?, last_error = ?, code = 'CONFLICT', updated_at = ? WHERE event_id = ?", params: [conflictId, result.error || "This change conflicts with a newer online record and needs administrator review.", ts, item.event_id] });
      stmts.push({
        sql: "INSERT OR IGNORE INTO conflicts (id, event_id, entity_type, entity_id, reason, fields, local_payload, server_payload, base_payload, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'open', ?)",
        params: [conflictId, item.event_id, item.entity_type, item.entity_id, result.error || "version_conflict", JSON.stringify([]), item.payload, serverPayload, item.base_payload, ts],
      });
    } else {
      // Rejected by validation, permissions or entitlements. Keep the local record
      // and the event; the user decides whether to fix or discard it.
      stmts.push({
        sql: "UPDATE outbox SET status = 'failed', retry_count = retry_count + 1, last_error = ?, code = ?, next_attempt_at = NULL, updated_at = ? WHERE event_id = ?",
        params: [result.error || "The server rejected this change.", result.code || "REJECTED", ts, item.event_id],
      });
    }
    if (stmts.length) await this.driver.batch(stmts);
  }

  async listConflicts(): Promise<any[]> {
    const rows = await this.driver.select<any>("SELECT * FROM conflicts ORDER BY created_at DESC");
    return rows.map((r) => ({ ...r, fields: JSON.parse(r.fields || "[]"), localPayload: r.local_payload ? JSON.parse(r.local_payload) : null, serverPayload: r.server_payload ? JSON.parse(r.server_payload) : null }));
  }

  /** Removes conflict markers once the administrator resolved them online. */
  async reconcileConflicts(resolvedEntityKeys: string[]): Promise<void> {
    for (const key of resolvedEntityKeys) {
      const [entityType, entityId] = key.split("::");
      const rows = await this.driver.select<any>("SELECT event_id FROM outbox WHERE entity_type = ? AND entity_id = ? AND status = 'conflict'", [entityType, entityId]);
      for (const row of rows) {
        await this.driver.execute("UPDATE outbox SET status = 'synchronized', conflict_id = NULL, last_error = NULL, code = NULL, updated_at = ? WHERE event_id = ?", [nowIso(), row.event_id]);
        await this.driver.execute("UPDATE conflicts SET status = 'resolved', resolved_at = ? WHERE event_id = ? AND status = 'open'", [nowIso(), row.event_id]);
      }
    }
  }

  async syncState(key: string): Promise<string | null> {
    const rows = await this.driver.select<{ value: string }>("SELECT value FROM sync_state WHERE key = ?", [key]);
    return rows.length ? rows[0].value : null;
  }

  async setSyncState(key: string, value: string | null): Promise<void> {
    if (value === null) await this.driver.execute("DELETE FROM sync_state WHERE key = ?", [key]);
    else await this.driver.execute("INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);
  }

  async diagnose(): Promise<{ schemaVersion: number; integrity: string; pending: number; failed: number; conflicts: number; lastSyncAt: string | null; cursor: number; deviceRevoked: boolean; entitlement: OfflineEntitlement }> {
    const versions = await this.driver.select<{ version: number }>("SELECT MAX(version) AS version FROM schema_migrations");
    const summary = await this.outboxSummary();
    return {
      schemaVersion: versions[0]?.version || 0,
      integrity: await this.integrityCheck(),
      pending: summary.pending,
      failed: summary.failed,
      conflicts: summary.conflicts,
      lastSyncAt: await this.syncState("last_sync_at"),
      cursor: Number((await this.syncState("cursor")) || 0),
      deviceRevoked: await this.isDeviceRevoked(),
      entitlement: await this.getEntitlement(),
    };
  }
}

export async function deviceTokenFingerprint(token: string): Promise<string> {
  return sha256BytesHex(token);
}

export type { StoredConflict };
