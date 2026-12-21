import { describe, it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs";
import { OfflineStore, SyncEngine, registerDevice as engineRegisterDevice, OfflineError } from "../../client/src/offline";
import {
  addTeacher, baseUrl, count, createNodeSqlDriver, createTestEnv, deviceHeaders, offlineFetch, onlineFetch,
  provisionSchool, registerDevice, tempDir, workerFetch,
} from "./harness";

describe("offline-first desktop workflow and synchronisation", () => {
  it("release gate: works fully offline, survives restart, then syncs every change exactly once after reconnect", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Mulanda Secondary School", slug: "mulanda", email: "admin@mulanda.ac.ug" });
    // Existing online setup: one class with a fee schedule.
    await env.DB.prepare("INSERT INTO classes (id, tenant_id, name) VALUES ('cls_senior1', ?, 'Senior 1')").bind(school.tenantId).run();
    await env.DB.prepare("INSERT INTO fee_schedules (id, tenant_id, name, class_id, amount, currency) VALUES ('fee_term1', ?, 'Term 1 Tuition', 'cls_senior1', 500000, 'UGX')").bind(school.tenantId).run();

    const dir = tempDir();
    const dbFile = path.join(dir, "big-schools-offline.db");
    const registered = await registerDevice(env, school, "device-office-001", "School Office PC");

    // First online run: register device on the store, handshake, initial download.
    let store = await OfflineStore.open(createNodeSqlDriver(dbFile));
    await store.setDevice({ deviceId: registered.deviceId, deviceKey: registered.deviceKey, token: registered.deviceToken, appVersion: "2.0.0" });
    let engine = new SyncEngine({ store, baseUrl: baseUrl(), fetchImpl: onlineFetch(env) });
    const first = await engine.syncNow();
    expect(first.ok).toBe(true);
    expect(first.phase).toBe("synced");

    await store.cacheUser({ id: school.userId, email: school.email, name: "Admin", role: "owner", credential: registered.credential });
    const boot = await engine.bootstrap();
    expect(boot.counts.feeItems).toBe(1);
    expect((await store.listFeeItems())[0].name).toBe("Term 1 Tuition");

    // ---- INTERNET IS NOW DISCONNECTED ----
    const offline = new SyncEngine({ store, baseUrl: baseUrl(), fetchImpl: offlineFetch() });
    const offlineResult = await offline.syncNow();
    expect(offlineResult.ok).toBe(false);
    expect(offlineResult.phase).toBe("offline");

    // Offline authentication only allows previously authorised users.
    const session = await store.loginOffline(school.email, school.password);
    expect(session.role).toBe("owner");
    await expect(store.loginOffline(school.email, "WrongPassword1!")).rejects.toThrow(/Invalid email or password/);
    await expect(store.loginOffline("stranger@evil.test", school.password)).rejects.toThrow(/not been authorised/);

    // Offline academic + financial operations.
    const studentA = await store.createStudent({ admissionNo: "MSS/2027/101", firstName: "Amina", lastName: "Nabirye", gender: "female", dateOfBirth: "2012-04-03", className: "Senior 1", guardian: "Mr. Joseph Nabirye" });
    const studentB = await store.createStudent({ admissionNo: "MSS/2027/102", firstName: "Brian", lastName: "Omondi", gender: "male", className: "Senior 1" });
    await store.updateStudent(studentA.id, { guardian: "Mrs. Grace Nabirye" });

    await store.recordAttendance({ studentId: studentA.id, date: "2027-02-08", status: "absent" });
    const attendance = await store.recordAttendance({ studentId: studentA.id, date: "2027-02-08", status: "present" }); // edit same day
    await store.recordAttendance({ studentId: studentB.id, date: "2027-02-08", status: "present" });

    const assessment = await store.recordAssessment({ studentId: studentA.id, subject: "Mathematics", title: "Mid-term Test", score: 82, maxScore: 100, term: "Term 1", academicYear: "2027" });
    expect(assessment.grade).toBeTruthy();

    const payment = await store.recordPayment({ studentId: studentA.id, amount: 150000, method: "cash", reference: "CASH-0001" });
    expect(payment.status).toBe("provisional");
    expect(payment.receiptNo).toMatch(/^PROV-/);

    const account = await store.studentAccount(studentA.id);
    expect(account.assessed).toBe(500000);
    expect(account.provisional).toBe(150000);
    expect(account.balance).toBe(350000);

    // Perspective: reports work offline from local data.
    expect((await store.listStudents()).length).toBe(2);
    expect((await store.listAttendance("2027-02-08")).length).toBe(2);
    expect((await store.listAssessments(studentA.id)).length).toBe(1);

    // Outbox holds every change and is committed with the records. Repeated edits
    // to the same local record coalesce into one pending event (2 students, 2
    // attendance days, 1 assessment, 1 payment = 6).
    const summaryBefore = await store.outboxSummary();
    expect(summaryBefore.pending).toBe(6);
    expect(summaryBefore.synchronized).toBe(0);
    expect(await store.pendingCount()).toBe(6);

    // ---- APP AND COMPUTER RESTART (same SQLite file) ----
    await store.close();
    store = await OfflineStore.open(createNodeSqlDriver(dbFile));
    expect((await store.listStudents()).length).toBe(2);
    expect((await store.listPayments(studentA.id)).length).toBe(1);
    const persistedSession = await store.getOfflineSession();
    expect(persistedSession?.email).toBe(school.email);
    expect((await store.outboxSummary()).pending).toBe(6);
    expect((await store.integrityCheck())).toBe("ok");

    // ---- INTERNET RETURNS ----
    engine = new SyncEngine({ store, baseUrl: baseUrl(), fetchImpl: onlineFetch(env) });
    const synced = await engine.syncNow();
    expect(synced.ok).toBe(true);
    expect(synced.pushed.applied).toBe(6);
    expect(synced.pushed.duplicate).toBe(0);
    expect(synced.pushed.rejected).toBe(0);
    expect(synced.pushed.conflict).toBe(0);
    expect(synced.phase).toBe("synced");
    expect((await store.outboxSummary()).pending).toBe(0);
    expect((await store.outboxSummary()).conflicts).toBe(0);

    // Server now holds exactly one copy of every record.
    const raw = env.DB._raw;
    expect(count(raw, "SELECT COUNT(*) AS c FROM students WHERE tenant_id = ?", [school.tenantId])).toBe(2);
    expect(count(raw, "SELECT COUNT(*) AS c FROM attendance WHERE tenant_id = ?", [school.tenantId])).toBe(2);
    expect(count(raw, "SELECT COUNT(*) AS c FROM assessment_results WHERE tenant_id = ?", [school.tenantId])).toBe(1);
    expect(count(raw, "SELECT COUNT(*) AS c FROM offline_payment_records WHERE tenant_id = ? AND status = 'provisional'", [school.tenantId])).toBe(1);
    expect(count(raw, "SELECT COUNT(*) AS c FROM sync_conflicts WHERE tenant_id = ?", [school.tenantId])).toBe(0);

    const serverStudent = raw.prepare("SELECT * FROM students WHERE id = ?").get(studentA.id) as any;
    expect(serverStudent.first_name).toBe("Amina");
    expect(serverStudent.version).toBe(1); // create + local edit coalesced before the first sync
    expect((raw.prepare("SELECT full_name FROM guardians WHERE student_id = ?").get(studentA.id) as any).full_name).toBe("Mrs. Grace Nabirye");
    const serverAttendance = raw.prepare("SELECT * FROM attendance WHERE id = ?").get(attendance.id) as any;
    expect(serverAttendance.status).toBe("present"); // edit replaced the earlier absent mark
    const serverPayment = raw.prepare("SELECT * FROM offline_payment_records WHERE id = ?").get(payment.id) as any;
    expect(serverPayment.status).toBe("provisional");
    expect(serverPayment.receipt_no).toBe(payment.receiptNo);

    // Syncing again sends nothing and creates no duplicates.
    const second = await engine.syncNow();
    expect(second.ok).toBe(true);
    expect(second.pushed.applied).toBe(0);
    expect(second.pushed.duplicate).toBe(0);
    expect(count(raw, "SELECT COUNT(*) AS c FROM students WHERE tenant_id = ?", [school.tenantId])).toBe(2);
    expect(count(raw, "SELECT COUNT(*) AS c FROM attendance WHERE tenant_id = ?", [school.tenantId])).toBe(2);
    expect(count(raw, "SELECT COUNT(*) AS c FROM assessment_results WHERE tenant_id = ?", [school.tenantId])).toBe(1);
    expect(count(raw, "SELECT COUNT(*) AS c FROM offline_payment_records WHERE tenant_id = ?", [school.tenantId])).toBe(1);

    // Submitting the same event twice by hand is idempotent (no duplicate student).
    const duplicateRes = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(registered),
      body: JSON.stringify({
        events: [{
          eventId: "evt_manual_replay_0001", entityType: "student", entityId: "stu_replayed_0001", operation: "upsert",
          baseVersion: 0, payload: { admissionNo: "MSS/2027/101", firstName: "Amina", lastName: "Nabirye", className: "Senior 1", status: "active" },
        }],
      }),
    });
    const dupBody: any = await duplicateRes.json();
    expect(dupBody.results[0].status).toBe("rejected"); // duplicate admission number, not a second student
    expect(dupBody.results[0].code).toBe("DUPLICATE_ADMISSION_NO");
    expect(count(raw, "SELECT COUNT(*) AS c FROM students WHERE tenant_id = ?", [school.tenantId])).toBe(2);

    // A second authorised device downloads the school data and sees the same records.
    const secondDevice = await registerDevice(env, school, "device-office-002", "Bursar Laptop");
    const store2 = await OfflineStore.open(createNodeSqlDriver(path.join(dir, "second-device.db")));
    await store2.setDevice({ deviceId: secondDevice.deviceId, deviceKey: secondDevice.deviceKey, token: secondDevice.deviceToken, appVersion: "2.0.0" });
    const engine2 = new SyncEngine({ store: store2, baseUrl: baseUrl(), fetchImpl: onlineFetch(env) });
    expect((await engine2.syncNow()).ok).toBe(true);
    expect((await store2.listStudents()).length).toBe(2);
    expect((await store2.listPayments(studentA.id))[0].receiptNo).toBe(payment.receiptNo);

    // Online reconciliation propagates back to both devices.
    const rec = await workerFetch(env, `${baseUrl()}/api/sync/payments/${payment.id}/reconcile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug },
      body: JSON.stringify({ action: "verify" }),
    });
    expect(rec.status).toBe(200);
    expect((await engine.syncNow()).ok).toBe(true);
    expect((await engine2.syncNow()).ok).toBe(true);
    const reconciled = (await store.listPayments(studentA.id))[0];
    expect(reconciled.status).toBe("reconciled");
    expect(reconciled.receiptNo).toBe(payment.receiptNo);
    expect((await store2.listPayments(studentA.id))[0].status).toBe("reconciled");
    const accountAfter = await store.studentAccount(studentA.id);
    expect(accountAfter.paid).toBe(150000);
    expect(accountAfter.provisional).toBe(0);
    expect(accountAfter.balance).toBe(350000);

    // Device revocation is enforced at the next sync and locks the device.
    const revoke = await workerFetch(env, `${baseUrl()}/api/sync/devices/${secondDevice.deviceId}/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug },
    });
    expect(revoke.status).toBe(200);
    const revokedResult = await engine2.syncNow();
    expect(revokedResult.ok).toBe(false);
    expect(revokedResult.phase).toBe("revoked");
    expect(await store2.isDeviceRevoked()).toBe(true);
    expect(await store2.getOfflineSession()).toBeNull();
    await expect(store2.createStudent({ firstName: "Blocked", lastName: "Pupil" })).rejects.toThrow(/revoked/i);
    // Server refuses API access from the revoked device token.
    const afterRevoke = await workerFetch(env, `${baseUrl()}/api/sync/handshake`, { method: "POST", headers: deviceHeaders(secondDevice) });
    expect(afterRevoke.status).toBe(401);
    await store2.close();
    await store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("isolates tenants: a device only sees and changes its own school's data", async () => {
    const { env } = await createTestEnv();
    const schoolA = await provisionSchool(env, { name: "School A", slug: "school-a", email: "admin@a.test" });
    const schoolB = await provisionSchool(env, { name: "School B", slug: "school-b", email: "admin@b.test" });

    const deviceA = await registerDevice(env, schoolA, "device-school-a-01");
    const deviceB = await registerDevice(env, schoolB, "device-school-b-01");

    const pushed = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(deviceA),
      body: JSON.stringify({ events: [{ eventId: "evt_iso_student_a1", entityType: "student", entityId: "stu_iso_student_a1", baseVersion: 0, payload: { admissionNo: "A-001", firstName: "Private", lastName: "Pupil" } }] }),
    });
    expect(((await pushed.json()) as any).results[0].status).toBe("applied");

    // Device B's bootstrap and change feed contain nothing from school A.
    const bootB = await (await workerFetch(env, `${baseUrl()}/api/sync/bootstrap`, { headers: deviceHeaders(deviceB) })).json() as any;
    expect(bootB.dataset.students.length).toBe(0);
    const changesB = await (await workerFetch(env, `${baseUrl()}/api/sync/changes?since=0`, { headers: deviceHeaders(deviceB) })).json() as any;
    expect(changesB.events.length).toBe(0);
    expect(bootB.tenant.slug).toBe("school-b");

    // Device B cannot touch school A's student, even by supplying A's ids.
    const cross = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(deviceB),
      body: JSON.stringify({ events: [{ eventId: "evt_iso_cross_001", entityType: "student", entityId: "stu_iso_student_a1", baseVersion: 1, payload: { admissionNo: "A-001", firstName: "Hacked", lastName: "Pupil" } }] }),
    });
    const crossBody: any = await cross.json();
    expect(crossBody.results[0].status).toBe("rejected");
    expect(crossBody.results[0].code).toBe("ENTITY_ID_CONFLICT");
    const raw = env.DB._raw;
    expect((raw.prepare("SELECT first_name FROM students WHERE id = 'stu_iso_student_a1'").get() as any).first_name).toBe("Private");

    // Replaying school A's event id from another tenant is refused.
    const replay = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(deviceB),
      body: JSON.stringify({ events: [{ eventId: "evt_iso_student_a1", entityType: "student", entityId: "stu_iso_other_001", baseVersion: 0, payload: { firstName: "Other", lastName: "Pupil" } }] }),
    });
    const replayBody: any = await replay.json();
    expect(replayBody.results[0].status).toBe("rejected");
    expect(replayBody.results[0].code).toBe("EVENT_CONFLICT");

    // Without device credentials or a session, sync APIs refuse access.
    const anon = await workerFetch(env, `${baseUrl()}/api/sync/bootstrap`, { headers: {} });
    expect(anon.status).toBe(401);
    const badToken = await workerFetch(env, `${baseUrl()}/api/sync/bootstrap`, { headers: { "X-Device-Id": deviceA.deviceId, Authorization: "Bearer not-the-token" } });
    expect(badToken.status).toBe(401);

    // Role limits: a teacher device cannot record fee payments.
    const teacher = await addTeacher(env, schoolA, "teacher@a.test", "teacher");
    const teacherDevice = await registerDevice(env, { ...schoolA, token: teacher.token, email: teacher.email, password: "Staff12345!" }, "device-teacher-001");
    const payAttempt = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(teacherDevice),
      body: JSON.stringify({ events: [{ eventId: "evt_teacher_pay_001", entityType: "payment", entityId: "pay_teacher_0001", baseVersion: 0, payload: { studentId: "stu_iso_student_a1", amount: 1000, method: "cash" } }] }),
    });
    const payBody: any = await payAttempt.json();
    expect(payBody.results[0].status).toBe("rejected");
    expect(payBody.results[0].code).toBe("FORBIDDEN");
  });

  it("validates payloads and rejects subscription changes from offline devices", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Validation School", slug: "validation", email: "admin@validation.test" });
    const device = await registerDevice(env, school, "device-validation-01");

    const bad = await workerFetch(env, `${baseUrl()}/api/sync/push`, {
      method: "POST",
      headers: deviceHeaders(device),
      body: JSON.stringify({
        events: [
          { eventId: "evt_bad_student_001", entityType: "student", entityId: "stu_bad_payload_1", baseVersion: 0, payload: { firstName: "", lastName: "X" } },
          { eventId: "evt_bad_field_0001", entityType: "student", entityId: "stu_bad_payload_2", baseVersion: 0, payload: { firstName: "A", lastName: "B", isAdmin: true } },
          { eventId: "evt_sub_hack_00001", entityType: "subscription", entityId: "sub_hack_000001", baseVersion: 0, payload: { plan: "advanced" } },
          { eventId: "evt_fee_hack_00001", entityType: "fee_item", entityId: "fee_hack_0000001", baseVersion: 0, payload: { className: "S1", name: "Free", amount: 0 } },
        ],
      }),
    });
    const body: any = await bad.json();
    expect(body.results.map((r: any) => r.status)).toEqual(["rejected", "rejected", "rejected", "rejected"]);
    expect(body.results[0].code).toBe("VALIDATION");
    expect(body.results[1].code).toBe("VALIDATION");
    expect(body.results[2].code).toBe("NOT_SYNCABLE");
    expect(body.results[3].code).toBe("NOT_ALLOWED_FROM_DEVICE");

    // Device tokens cannot change the subscription (online admin session only).
    const viaDevice = await workerFetch(env, `${baseUrl()}/api/sync/subscription`, {
      method: "PUT", headers: deviceHeaders(device), body: JSON.stringify({ plan: "advanced" }),
    });
    expect(viaDevice.status).toBe(401);
    const viaTeacher = await addTeacher(env, school, "teacher@validation.test", "teacher");
    const viaTeacherRes = await workerFetch(env, `${baseUrl()}/api/sync/subscription`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${viaTeacher.token}`, "X-Tenant-Slug": school.slug },
      body: JSON.stringify({ plan: "advanced" }),
    });
    expect(viaTeacherRes.status).toBe(403);
    const raw = env.DB._raw;
    expect((raw.prepare("SELECT plan_id FROM subscriptions WHERE tenant_id = ?").get(school.tenantId) as any).plan_id).toBe("plan_basic");

    const offline = await engineRegisterDevice;
    expect(typeof offline).toBe("function");
    expect(typeof OfflineError).toBe("function");
  });
});
