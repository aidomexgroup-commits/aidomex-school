import { describe, it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs";
import { OfflineStore, SyncEngine } from "../../client/src/offline";
import {
  baseUrl, createNodeSqlDriver, createTestEnv, deviceHeaders, onlineFetch, provisionSchool, registerDevice, tempDir, workerFetch,
} from "./harness";

async function openDevice(env: any, school: any, deviceKey: string, dbFile: string) {
  const registered = await registerDevice(env, school, deviceKey);
  const store = await OfflineStore.open(createNodeSqlDriver(dbFile));
  await store.setDevice({ deviceId: registered.deviceId, deviceKey, token: registered.deviceToken, appVersion: "2.0.0" });
  const engine = new SyncEngine({ store, baseUrl: baseUrl(), fetchImpl: onlineFetch(env) });
  const result = await engine.syncNow();
  expect(result.ok).toBe(true);
  return { registered, store, engine };
}

describe("conflict resolution, financial integrity and offline entitlements", () => {
  it("handles disjoint merges, same-field conflicts and administrator resolution across devices", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Merge Academy", slug: "merge-academy", email: "admin@merge.test" });
    const raw = env.DB._raw;
    raw.prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, gender, status) VALUES ('stu_shared_0001', ?, 'MA-001', 'Amina', 'Nabirye', 'female', 'active')").run(school.tenantId);

    const dir = tempDir();
    const d1 = await openDevice(env, school, "device-merge-0001", path.join(dir, "d1.db"));
    const d2 = await openDevice(env, school, "device-merge-0002", path.join(dir, "d2.db"));
    expect(await d1.store.listStudents()).toHaveLength(1);
    expect((await d2.store.listStudents())[0].firstName).toBe("Amina");

    // Both devices edit different fields from the same base version while offline.
    await d1.store.updateStudent("stu_shared_0001", { guardian: "Mrs. Grace Nabirye" });
    await d2.store.updateStudent("stu_shared_0001", { gender: "female", className: "Senior 2" });

    expect((await d1.engine.syncNow()).pushed.applied).toBe(1);
    const d2Result = await d2.engine.syncNow();
    expect(d2Result.pushed.applied).toBe(1); // auto-merged, not a conflict
    expect(d2Result.pushed.conflict).toBe(0);
    const row = raw.prepare("SELECT * FROM students WHERE id = 'stu_shared_0001'").get() as any;
    expect(row.version).toBe(3);
    expect((raw.prepare("SELECT full_name FROM guardians WHERE student_id = 'stu_shared_0001'").get() as any).full_name).toBe("Mrs. Grace Nabirye");
    expect(row.class_id).toBeTruthy();
    const mergedClass = raw.prepare("SELECT name FROM classes WHERE id = ?").get(row.class_id) as any;
    expect(mergedClass.name).toBe("Senior 2");

    // d1 pulls the merged record.
    await d1.engine.syncNow();
    const d1Student = await d1.store.getStudent("stu_shared_0001");
    expect(d1Student.guardian).toBe("Mrs. Grace Nabirye");
    expect(d1Student.className).toBe("Senior 2");

    // Now two devices change the SAME field from the same base version.
    const d3 = await openDevice(env, school, "device-merge-0003", path.join(dir, "d3.db"));
    await d1.store.updateStudent("stu_shared_0001", { firstName: "Amina Grace" });
    await d3.store.updateStudent("stu_shared_0001", { firstName: "Amina Local" });
    expect((await d1.engine.syncNow()).pushed.applied).toBe(1); // server version 4

    const conflictSync = await d3.engine.syncNow();
    expect(conflictSync.pushed.conflict).toBe(1);
    expect((await d3.store.outboxSummary()).conflicts).toBe(1);
    const localConflicts = await d3.store.listConflicts();
    expect(localConflicts.length).toBe(1);
    expect(localConflicts[0].status).toBe("open");
    // The device keeps the user's local value until an administrator decides.
    expect((await d3.store.getStudent("stu_shared_0001")).firstName).toBe("Amina Local");
    expect((raw.prepare("SELECT first_name FROM students WHERE id = 'stu_shared_0001'").get() as any).first_name).toBe("Amina Grace");

    // Administrator resolves the conflict online: keep the offline (device) value.
    const conflictRow = raw.prepare("SELECT id FROM sync_conflicts WHERE tenant_id = ? AND status = 'open'").get(school.tenantId) as any;
    expect(conflictRow).toBeTruthy();
    const resolve = await workerFetch(env, `${baseUrl()}/api/sync/conflicts/${conflictRow.id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug },
      body: JSON.stringify({ resolution: "keep_local" }),
    });
    expect(resolve.status).toBe(200);

    // The deciding device converges and clears its conflict marker.
    const afterResolve = await d3.engine.syncNow();
    expect(afterResolve.ok).toBe(true);
    expect((await d3.store.getStudent("stu_shared_0001")).firstName).toBe("Amina Local");
    expect((await d3.store.getStudent("stu_shared_0001")).version).toBe(5);
    expect((await d3.store.outboxSummary()).conflicts).toBe(0);
    expect((await d3.store.listConflicts())[0].status).toBe("resolved");

    // The other device receives the resolution too; the server holds one value.
    await d1.engine.syncNow();
    expect((await d1.store.getStudent("stu_shared_0001")).firstName).toBe("Amina Local");
    expect((raw.prepare("SELECT COUNT(*) AS c FROM students WHERE tenant_id = ?").get(school.tenantId) as any).c).toBe(1);

    await d1.store.close();
    await d2.store.close();
    await d3.store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("never overwrites financial records from an offline device and separates provisional receipts", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Finance School", slug: "finance-school", email: "admin@finance.test" });
    const raw = env.DB._raw;
    raw.prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, status) VALUES ('stu_fin_0001', ?, 'FS-001', 'Brian', 'Omondi', 'active')").run(school.tenantId);

    const dir = tempDir();
    const device = await openDevice(env, school, "device-finance-001", path.join(dir, "f1.db"));
    const payment = await device.store.recordPayment({ studentId: "stu_fin_0001", amount: 75000, method: "cash", reference: "RCPT-77" });
    expect(payment.status).toBe("provisional");
    const sync = await device.engine.syncNow();
    expect(sync.pushed.applied).toBe(1);

    // Trying to change an existing payment amount from the device is a conflict, not an edit.
    const tamper = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(device.registered),
      body: JSON.stringify({
        events: [{
          eventId: "evt_tamper_payment_01", entityType: "payment", entityId: payment.id, baseVersion: 1,
          basePayload: { studentId: "stu_fin_0001", amount: 75000, method: "cash", reference: "RCPT-77", status: "provisional", receiptNo: payment.receiptNo },
          payload: { studentId: "stu_fin_0001", amount: 1, method: "cash", reference: "RCPT-77", receiptNo: payment.receiptNo },
        }],
      }),
    });
    const body: any = await tamper.json();
    expect(body.results[0].status).toBe("conflict");
    const stored = raw.prepare("SELECT amount, status, receipt_no, version FROM offline_payment_records WHERE id = ?").get(payment.id) as any;
    expect(stored.amount).toBe(75000);
    expect(stored.status).toBe("provisional");
    expect(stored.receipt_no).toBe(payment.receiptNo);

    // A second payment with the same reference is refused (no duplicate money).
    const duplicateRef = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(device.registered),
      body: JSON.stringify({
        events: [{ eventId: "evt_dup_payment_ref_1", entityType: "payment", entityId: "pay_duplicate_ref_1", baseVersion: 0, payload: { studentId: "stu_fin_0001", amount: 75000, method: "cash", reference: "RCPT-77" } }],
      }),
    });
    const dupBody: any = await duplicateRef.json();
    expect(dupBody.results[0].status).toBe("rejected");
    expect(dupBody.results[0].code).toBe("DUPLICATE_PAYMENT_REFERENCE");
    expect((raw.prepare("SELECT COUNT(*) AS c FROM offline_payment_records WHERE tenant_id = ?").get(school.tenantId) as any).c).toBe(1);

    // The conflicting payment change is recorded for review; it does not change the ledger.
    const conflictList = await (await workerFetch(env, `${baseUrl()}/api/sync/conflicts?status=open`, { headers: deviceHeaders(device.registered) })).json() as any;
    expect(conflictList.conflicts.length).toBe(1);
    expect(conflictList.conflicts[0].entityType).toBe("payment");
    expect((await device.store.listPayments("stu_fin_0001"))[0].amount).toBe(75000);

    // Subscription payments are a different system: provisional fee records cannot alter them.
    const subBefore = raw.prepare("SELECT plan_id, status, version FROM subscriptions WHERE tenant_id = ?").get(school.tenantId) as any;
    const subPush = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(device.registered),
      body: JSON.stringify({ events: [{ eventId: "evt_sub_attack_0001", entityType: "subscription", entityId: "sub_attack_000001", baseVersion: 0, payload: { plan: "advanced", status: "active" } }] }),
    });
    expect(((await subPush.json()) as any).results[0].code).toBe("NOT_SYNCABLE");
    const subAfter = raw.prepare("SELECT plan_id, status, version FROM subscriptions WHERE tenant_id = ?").get(school.tenantId) as any;
    expect(subAfter).toEqual(subBefore);

    await device.store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("enforces signed entitlements offline: plan modules, tamper detection, expiry grace and read-only mode", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Entitlement School", slug: "ent-school", email: "admin@ent.test" });
    const raw = env.DB._raw;
    raw.prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, status) VALUES ('stu_ent_0001', ?, 'ES-001', 'Claire', 'Atim', 'active')").run(school.tenantId);
    raw.prepare("INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, status) VALUES ('stu_ent_0002', ?, 'ES-002', 'Daniel', 'Kato', 'active')").run(school.tenantId);

    const dir = tempDir();
    const device = await openDevice(env, school, "device-ent-0001", path.join(dir, "e1.db"));
    const sessionHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug };

    // Upgrade to Standard, billed annually, on the authoritative server.
    const upgrade = await workerFetch(env, `${baseUrl()}/api/sync/subscription`, {
      method: "PUT", headers: sessionHeaders, body: JSON.stringify({ plan: "standard", billing: "annual" }),
    });
    expect(upgrade.status).toBe(200);
    const upgradeBody: any = await upgrade.json();
    expect(upgradeBody.subscription.plan).toBe("standard");
    expect(upgradeBody.subscription.studentCount).toBe(2);
    expect(upgradeBody.subscription.quote.billing).toBe("annual");
    expect(upgradeBody.subscription.quote.discount).toBeGreaterThan(0);
    expect(upgradeBody.subscription.quote.amount).toBe(2 * 2100 - Math.round(2 * 2100 * 0.05));

    const invalid = await workerFetch(env, `${baseUrl()}/api/sync/subscription`, {
      method: "PUT", headers: sessionHeaders, body: JSON.stringify({ plan: "free-forever" }),
    });
    expect(invalid.status).toBe(400);

    // Device receives the new signed snapshot on reconnect.
    expect((await device.engine.syncNow()).ok).toBe(true);
    let ent = await device.store.getEntitlement();
    expect(ent.snapshot?.plan).toBe("standard");
    expect(ent.snapshot?.modules).toContain("grading");
    expect(ent.state).toBe("active");
    expect(ent.canWrite).toBe(true);

    // Tampering with the stored snapshot is detected locally and locks writes.
    const original = await device.store.driver.select<any>("SELECT payload FROM entitlement_snapshot WHERE id = 1");
    await device.store.driver.execute("UPDATE entitlement_snapshot SET payload = ? WHERE id = 1", ["tampered-by-user"]);
    ent = await device.store.getEntitlement();
    expect(ent.state).toBe("invalid");
    expect(ent.canWrite).toBe(false);
    await expect(device.store.createStudent({ firstName: "Blocked", lastName: "Pupil" })).rejects.toThrow(/No valid subscription snapshot/);
    await device.store.driver.execute("UPDATE entitlement_snapshot SET payload = ? WHERE id = 1", [original[0].payload]);
    expect((await device.store.getEntitlement()).state).toBe("active");

    // Subscription expired one day ago: grace period allows continued work.
    raw.prepare("UPDATE subscriptions SET expires_at = ? WHERE tenant_id = ?").run(new Date(Date.now() - 86400000).toISOString(), school.tenantId);
    expect((await device.engine.syncNow()).ok).toBe(true);
    ent = await device.store.getEntitlement();
    expect(ent.state).toBe("grace");
    expect(ent.canWrite).toBe(true);
    expect(ent.graceDaysRemaining).toBeGreaterThan(0);
    const inGrace = await device.store.createStudent({ firstName: "Grace", lastName: "Period" });
    expect(inGrace.id).toBeTruthy();

    // Far past expiry and grace: records stay readable, new changes are locked.
    raw.prepare("UPDATE subscriptions SET expires_at = ? WHERE tenant_id = ?").run(new Date(Date.now() - 20 * 86400000).toISOString(), school.tenantId);
    expect((await device.engine.syncNow()).ok).toBe(true);
    ent = await device.store.getEntitlement();
    expect(ent.state).toBe("expired");
    expect(ent.canWrite).toBe(false);
    await expect(device.store.recordPayment({ studentId: "stu_ent_0001", amount: 1000, method: "cash" })).rejects.toThrow(/expired/i);
    expect((await device.store.listStudents()).length).toBe(3); // reading still works

    // Renewal online restores write access at the next sync.
    const renew = await workerFetch(env, `${baseUrl()}/api/sync/subscription`, {
      method: "PUT", headers: sessionHeaders, body: JSON.stringify({ plan: "advanced", billing: "termly" }),
    });
    expect(renew.status).toBe(200);
    expect((await device.engine.syncNow()).ok).toBe(true);
    ent = await device.store.getEntitlement();
    expect(ent.snapshot?.plan).toBe("advanced");
    expect(ent.state).toBe("active");
    const afterRenew = await device.store.createStudent({ firstName: "Renewed", lastName: "Pupil" });
    expect(afterRenew.id).toBeTruthy();

    await device.store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("backs up local data including unsynchronised changes and guards restore over pending work", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Backup School", slug: "backup-school", email: "admin@backup.test" });
    const dir = tempDir();
    const device = await openDevice(env, school, "device-backup-001", path.join(dir, "b1.db"));

    await device.store.createStudent({ admissionNo: "BS-001", firstName: "Pending", lastName: "Pupil" });
    expect(await device.store.pendingCount()).toBe(1);

    const backup = await device.store.backupTo("backup-1.db");
    expect(backup.integrity).toMatch(/^ok \(1 pending change/);
    expect(await device.store.evaluateRestore(false)).toEqual({ allowed: false, pendingChanges: 1, reason: expect.stringMatching(/unsynchronised/i) });
    expect((await device.store.evaluateRestore(true)).allowed).toBe(true);

    // The backup opens as a valid database and contains the unsynced record.
    const backupStore = await OfflineStore.open(createNodeSqlDriver(path.join(dir, "backups", "backup-1.db")));
    expect(await backupStore.integrityCheck()).toBe("ok");
    expect((await backupStore.listStudents())[0].firstName).toBe("Pending");
    expect(await backupStore.pendingCount()).toBe(1);
    await backupStore.close();

    // Older app versions are told to update without losing data.
    const dev = await device.store.getDevice();
    await device.store.setDevice({ deviceId: dev.deviceId!, deviceKey: dev.deviceKey!, token: dev.token, appVersion: "1.0.0" });
    await device.engine.syncNow();
    expect((await device.engine.status()).updateRequired).toBe(true);
    await device.store.setDevice({ deviceId: dev.deviceId!, deviceKey: dev.deviceKey!, token: dev.token, appVersion: "2.0.0" });
    await device.engine.syncNow();
    expect((await device.engine.status()).updateRequired).toBe(false);
    expect((await device.store.listStudents()).length).toBe(1);

    await device.store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
