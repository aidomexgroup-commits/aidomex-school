import type { OfflineEntitlement, OfflineStore } from "./store";
import { OfflineError, nowIso } from "./store";
import { PLATFORM } from "../../../shared/domain.js";

export type FetchLike = (url: string, init?: any) => Promise<any>;

export type SyncPhase = "synced" | "syncing" | "sync_pending" | "sync_failed" | "offline" | "revoked" | "not_configured";

export type SyncStatus = {
  phase: SyncPhase;
  lastSyncAt: string | null;
  lastError: string | null;
  pending: number;
  failed: number;
  conflicts: number;
  synchronized: number;
  cursor: number;
  deviceRevoked: boolean;
  updateRequired: boolean;
  entitlement: OfflineEntitlement;
};

export class HttpError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function compareVersions(a: string, b: string): number {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

async function parseBody(res: any): Promise<any> {
  try { return await res.json(); } catch { return null; }
}

export type RegisterDeviceInput = {
  store: OfflineStore;
  baseUrl: string;
  sessionToken: string;
  tenantSlug: string;
  deviceKey: string;
  name: string;
  platform: string;
  appVersion?: string;
  credential: { salt: string; iterations: number; verifier: string };
  fetchImpl?: FetchLike;
};

/** Registers this desktop installation for a signed-in user over the online API. */
export async function registerDevice(input: RegisterDeviceInput): Promise<{ deviceId: string; deviceToken: string; cursor: number }> {
  const doFetch: FetchLike = input.fetchImpl || ((url, init) => fetch(url, init));
  const res = await doFetch(`${input.baseUrl.replace(/\/$/, "")}/api/sync/devices`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.sessionToken}`,
      "X-Tenant-Slug": input.tenantSlug,
    },
    body: JSON.stringify({
      deviceKey: input.deviceKey,
      name: input.name,
      platform: input.platform,
      appVersion: input.appVersion || PLATFORM.version,
      offlineCredential: input.credential,
    }),
  });
  const body = await parseBody(res);
  if (!res.ok) throw new HttpError(res.status, body?.error || "Device registration failed.", body?.code);
  await input.store.setDevice({ deviceId: body.deviceId, deviceKey: input.deviceKey, token: body.deviceToken, appVersion: input.appVersion || PLATFORM.version });
  await input.store.setMeta("device_revoked", null);
  return { deviceId: body.deviceId, deviceToken: body.deviceToken, cursor: body.cursor || 0 };
}

/**
 * Bidirectional synchronisation engine for one desktop installation.
 * Order per sync: handshake (new entitlements + revocation check) → push outbox
 * → pull incremental changes. Everything is idempotent and resumable.
 */
export class SyncEngine {
  readonly store: OfflineStore;
  readonly baseUrl: string;
  private doFetch: FetchLike;
  private onPhase?: (phase: SyncPhase) => void;

  constructor(opts: { store: OfflineStore; baseUrl: string; fetchImpl?: FetchLike; onPhase?: (phase: SyncPhase) => void }) {
    this.store = opts.store;
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.doFetch = opts.fetchImpl || ((url, init) => fetch(url, init));
    this.onPhase = opts.onPhase;
  }

  private async headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    const device = await this.store.getDevice();
    if (!device.deviceId || !device.token) throw new OfflineError("This device is not registered. Sign in online first.", "NOT_REGISTERED");
    return { "Content-Type": "application/json", "X-Device-Id": device.deviceId, Authorization: `Bearer ${device.token}`, ...extra };
  }

  private async request(method: string, path: string, body?: any): Promise<any> {
    let res: any;
    try {
      res = await this.doFetch(`${this.baseUrl}${path}`, { method, headers: await this.headers(), body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (error: any) {
      throw new OfflineError(`The server could not be reached: ${error?.message || "network error"}`, "NETWORK");
    }
    const data = await parseBody(res);
    if (!res.ok) throw new HttpError(res.status, data?.error || `Request failed (${res.status}).`, data?.code);
    return data;
  }

  private setPhase(phase: SyncPhase) {
    this.onPhase?.(phase);
  }

  async handshake(): Promise<{ cursor: number; tenant: any; snapshot: any }> {
    const res = await this.request("POST", "/api/sync/handshake");
    if (res.tenant) await this.store.setTenant(res.tenant);
    if (res.snapshot) await this.store.saveSignedSnapshot(res.snapshot);
    if (res.minDesktopVersion) {
      const appVersion = (await this.store.getDevice()).appVersion || PLATFORM.version;
      const updateRequired = compareVersions(appVersion, res.minDesktopVersion) < 0;
      await this.store.setMeta("update_required", updateRequired ? "1" : null);
    }
    return res;
  }

  async refreshEntitlements(): Promise<void> {
    await this.handshake();
  }

  async bootstrap(): Promise<{ cursor: number; counts: Record<string, number> }> {
    const res = await this.request("GET", "/api/sync/bootstrap");
    if (res.tenant) await this.store.setTenant(res.tenant);
    if (res.snapshot) await this.store.saveSignedSnapshot(res.snapshot);
    if (res.education?.gradingScheme) await this.store.setMeta("grading_scheme_json", JSON.stringify(res.education.gradingScheme));

    const ds = res.dataset || {};
    for (const [entityType, list] of Object.entries(ds)) {
      const mapped: Record<string, string> = { students: "student", attendance: "attendance", assessments: "assessment", payments: "payment", feeItems: "fee_item" };
      const type = mapped[entityType];
      if (!type || !Array.isArray(list)) continue;
      for (const row of list as any[]) {
        await this.store.applyRemoteEvent({ entityType: type, entityId: row.id, version: row.version || 1, payload: row.payload || {}, eventId: null, createdAt: row.updatedAt || null });
      }
    }
    for (const cls of ds.classes || []) {
      await this.store.driver.execute("INSERT INTO classes (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name", [cls.id, cls.name]);
    }
    for (const sub of ds.subjects || []) {
      await this.store.driver.execute("INSERT INTO subjects (id, name, code) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, code = excluded.code", [sub.id, sub.name, sub.code || ""]);
    }
    for (const member of ds.staff || []) {
      await this.store.driver.execute("INSERT INTO staff (id, full_name, role, department) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET full_name = excluded.full_name, role = excluded.role, department = excluded.department", [member.id, member.fullName || "", member.role || "", member.department || ""]);
    }
    await this.store.setSyncState("cursor", String(res.cursor || 0));
    await this.store.setMeta("bootstrapped", "1");
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(ds)) if (Array.isArray(v)) counts[k] = (v as any[]).length;
    return { cursor: res.cursor || 0, counts };
  }

  /** Pushes pending local changes. Uses exponential backoff for retryable failures. */
  async pushOutbox(): Promise<{ applied: number; duplicate: number; conflict: number; rejected: number }> {
    const rows = await this.store.listOutbox("pending");
    const now = Date.now();
    const due = rows.filter((r) => !r.next_attempt_at || new Date(r.next_attempt_at).getTime() <= now).slice(0, 100);
    const summary = { applied: 0, duplicate: 0, conflict: 0, rejected: 0 };
    if (!due.length) return summary;

    const events = due.map((r) => ({
      eventId: r.event_id, entityType: r.entity_type, entityId: r.entity_id, operation: r.operation,
      baseVersion: r.base_version, basePayload: r.basePayload, payload: r.payload, clientTimestamp: r.created_at,
    }));
    let results: any[];
    try {
      const res = await this.request("POST", "/api/sync/push", { events });
      results = res.results || [];
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // Network failure: keep events pending, schedule a backoff retry.
      for (const r of due) {
        const attempts = Number(r.retry_count || 0) + 1;
        const delayMs = Math.min(300000, 5000 * 2 ** Math.min(attempts, 6));
        await this.store.driver.execute(
          "UPDATE outbox SET retry_count = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE event_id = ? AND status = 'pending'",
          [attempts, new Date(Date.now() + delayMs).toISOString(), error instanceof Error ? error.message : "Network error", nowIso(), r.event_id],
        );
      }
      throw error;
    }
    for (const result of results) {
      await this.store.applyPushResult(result);
      if (result.status === "applied") summary.applied++;
      else if (result.status === "duplicate") summary.duplicate++;
      else if (result.status === "conflict") summary.conflict++;
      else summary.rejected++;
    }
    return summary;
  }

  /** Pulls server changes since the stored cursor. Idempotent per event id. */
  async pullChanges(): Promise<{ applied: number; skipped: number; cursor: number }> {
    let cursor = Number((await this.store.syncState("cursor")) || 0);
    let applied = 0;
    let skipped = 0;
    for (let page = 0; page < 100; page++) {
      const res = await this.request("GET", `/api/sync/changes?since=${cursor}&limit=200`);
      const events: any[] = res.events || [];
      for (const ev of events) {
        if (!ev.eventId) {
          // Server-generated resolution/reconciliation: clear any local conflict marker first.
          await this.store.reconcileConflicts([`${ev.entityType}::${ev.entityId}`]);
        }
        const ok = await this.store.applyRemoteEvent({
          entityType: ev.entityType, entityId: ev.entityId, operation: ev.operation, version: ev.version,
          payload: ev.payload || {}, eventId: ev.eventId || null, createdAt: ev.createdAt || null,
        });
        if (ok) applied++;
        else skipped++;
      }
      cursor = Number(res.cursor ?? cursor);
      await this.store.setSyncState("cursor", String(cursor));
      if (!res.hasMore) break;
    }
    return { applied, skipped, cursor };
  }

  async syncNow(): Promise<{ ok: boolean; phase: SyncPhase; error?: string; pushed?: any; pulled?: any }> {
    const device = await this.store.getDevice();
    if (!device.deviceId || !device.token) {
      this.setPhase("not_configured");
      return { ok: false, phase: "not_configured", error: "This device is not registered." };
    }
    if (await this.store.isDeviceRevoked()) {
      this.setPhase("revoked");
      return { ok: false, phase: "revoked", error: "This device was revoked by your school." };
    }
    this.setPhase("syncing");
    await this.store.setSyncState("last_sync_status", "syncing");
    try {
      await this.handshake();
      if ((await this.store.getMeta("bootstrapped")) !== "1") await this.bootstrap();
      const pushed = await this.pushOutbox();
      const pulled = await this.pullChanges();
      await this.store.setSyncState("last_sync_at", nowIso());
      await this.store.setSyncState("last_sync_error", null);
      const summary = await this.store.outboxSummary();
      const phase: SyncPhase = summary.conflicts > 0 || summary.failed > 0 ? "sync_failed" : summary.pending > 0 ? "sync_pending" : "synced";
      await this.store.setSyncState("last_sync_status", phase === "synced" ? "synced" : phase === "sync_failed" ? "sync_failed" : "online");
      this.setPhase(phase);
      return { ok: true, phase, pushed, pulled };
    } catch (error: any) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
        await this.store.markDeviceRevoked();
        await this.store.setSyncState("last_sync_status", "revoked");
        await this.store.setSyncState("last_sync_error", "This device was signed out. Sign in online again. Your records on it are kept.");
        this.setPhase("revoked");
        return { ok: false, phase: "revoked", error: "This device was signed out. Sign in online again. Your records on it are kept." };
      }
      const offline = error?.code === "NETWORK";
      const phase: SyncPhase = offline ? "offline" : "sync_failed";
      await this.store.setSyncState("last_sync_status", phase);
      await this.store.setSyncState("last_sync_error", error?.message || "Synchronisation failed.");
      this.setPhase(phase);
      return { ok: false, phase, error: error?.message || "Synchronisation failed." };
    }
  }

  async retryFailed(): Promise<number> {
    return this.store.retryFailed();
  }

  /** Re-downloads the full server dataset without touching unsynchronised local changes. */
  async fullReconcile(): Promise<{ cursor: number; counts: Record<string, number> }> {
    await this.store.setSyncState("cursor", "0");
    return this.bootstrap();
  }

  async status(): Promise<SyncStatus> {
    const summary = await this.store.outboxSummary();
    const lastSyncAt = await this.store.syncState("last_sync_at");
    const lastStatus = await this.store.syncState("last_sync_status");
    const lastError = await this.store.syncState("last_sync_error");
    const cursor = Number((await this.store.syncState("cursor")) || 0);
    const device = await this.store.getDevice();
    const deviceRevoked = await this.store.isDeviceRevoked();
    const updateRequired = (await this.store.getMeta("update_required")) === "1";
    const entitlement = await this.store.getEntitlement();
    let phase: SyncPhase;
    if (deviceRevoked) phase = "revoked";
    else if (!device.token) phase = "not_configured";
    else if (lastStatus === "syncing") phase = "syncing";
    else if (summary.failed > 0) phase = "sync_failed";
    else if (summary.pending > 0) phase = lastSyncAt ? "sync_pending" : "not_configured";
    else if (lastStatus === "offline") phase = "offline";
    else if (lastSyncAt) phase = "synced";
    else phase = "not_configured";
    return { phase, lastSyncAt, lastError, pending: summary.pending, failed: summary.failed, conflicts: summary.conflicts, synchronized: summary.synchronized, cursor, deviceRevoked, updateRequired, entitlement };
  }
}
