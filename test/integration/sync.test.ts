import { describe, it, expect } from "vitest";
import { SELF } from "cloudflare:test";
import { registerSchool } from "./support";

function decodeSnapshot(snapshot: { payload: string }): any {
  const b64 = snapshot.payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(snapshot.payload.length / 4) * 4, "=");
  return JSON.parse(atob(b64));
}

function deviceHeaders(device: { deviceId: string; deviceToken: string }) {
  return { "Content-Type": "application/json", "X-Device-Id": device.deviceId, Authorization: `Bearer ${device.deviceToken}` };
}

describe("offline sync API on the Cloudflare Worker runtime", () => {
  it("registers a device, syncs offline student/attendance/payment records into the existing tables and is idempotent", async () => {
    const school = await registerSchool("sync");
    const sessionHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug };

    const reg = await SELF.fetch("http://localhost/api/sync/devices", {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({ deviceKey: "integration-device-001", name: "Office PC", platform: "linux", appVersion: "2.0.0" }),
    });
    expect(reg.status).toBe(201);
    const device: any = await reg.json();
    expect(device.deviceToken).toBeTruthy();
    expect(decodeSnapshot(device.snapshot).plan).toBe("basic");

    const handshake = await SELF.fetch("http://localhost/api/sync/handshake", { method: "POST", headers: deviceHeaders(device) });
    expect(handshake.status).toBe(200);
    const hs: any = await handshake.json();
    expect(hs.tenant.slug).toBe(school.slug);
    expect(hs.snapshot.payload).toBeTruthy();
    expect(hs.snapshot.signature).toBeTruthy();

    const bootRes = await SELF.fetch("http://localhost/api/sync/bootstrap", { headers: deviceHeaders(device) });
    expect(bootRes.status).toBe(200);
    const boot: any = await bootRes.json();
    expect(boot.dataset.students.length).toBe(0);
    expect(boot.cursor).toBe(0);

    const studentEvent = {
      eventId: "evt_integration_stu_01", entityType: "student", entityId: "stu_integration_0001", operation: "upsert",
      baseVersion: 0, payload: { admissionNo: "INT-001", firstName: "Amina", lastName: "Nabirye", gender: "female", className: "Senior 1", guardian: "Mr. Nabirye", status: "active" },
    };
    const push = await SELF.fetch("http://localhost/api/sync/push", {
      method: "POST", headers: deviceHeaders(device), body: JSON.stringify({ events: [studentEvent] }),
    });
    expect(push.status).toBe(200);
    const pushed: any = await push.json();
    expect(pushed.results[0].status).toBe("applied");
    expect(pushed.results[0].version).toBe(1);

    // The existing online students API now returns the synced student.
    const list = await SELF.fetch("http://localhost/api/students", { headers: { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug } });
    expect(list.status).toBe(200);
    const students: any = await list.json();
    expect(students.students.length).toBe(1);
    expect(students.students[0].first_name).toBe("Amina");

    // Attendance and provisional payment for that student.
    const push2 = await SELF.fetch("http://localhost/api/sync/push", {
      method: "POST",
      headers: deviceHeaders(device),
      body: JSON.stringify({
        events: [
          { eventId: "evt_integration_att_01", entityType: "attendance", entityId: "att_integration_0001", baseVersion: 0, payload: { studentId: "stu_integration_0001", date: "2027-02-08", status: "present", className: "Senior 1" } },
          { eventId: "evt_integration_pay_01", entityType: "payment", entityId: "pay_integration_0001", baseVersion: 0, payload: { studentId: "stu_integration_0001", amount: 50000, method: "cash", reference: "INT-RCPT-1", receiptNo: "PROV-INT-0001" } },
        ],
      }),
    });
    const pushed2: any = await push2.json();
    expect(pushed2.results.map((r: any) => r.status)).toEqual(["applied", "applied"]);
    expect(pushed2.results[1].payload.status).toBe("provisional");
    expect(pushed2.results[1].payload.receiptNo).toBe("PROV-INT-0001");

    // Replaying the same events is idempotent and does not duplicate records.
    const replay = await SELF.fetch("http://localhost/api/sync/push", {
      method: "POST", headers: deviceHeaders(device), body: JSON.stringify({ events: [studentEvent] }),
    });
    const replayBody: any = await replay.json();
    expect(replayBody.results[0].duplicate).toBe(true);
    expect(replayBody.results[0].status).toBe("applied");

    const changesRes = await SELF.fetch("http://localhost/api/sync/changes?since=0", { headers: deviceHeaders(device) });
    const changes: any = await changesRes.json();
    expect(changes.events.length).toBe(3);
    expect(changes.cursor).toBeGreaterThan(0);

    // A second school cannot read these changes with its own device.
    const other = await registerSchool("sync-other");
    const otherReg = await SELF.fetch("http://localhost/api/sync/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${other.token}`, "X-Tenant-Slug": other.slug },
      body: JSON.stringify({ deviceKey: "integration-device-002", name: "Other PC", platform: "linux" }),
    });
    const otherDevice: any = await otherReg.json();
    const otherChanges = await (await SELF.fetch("http://localhost/api/sync/changes?since=0", { headers: deviceHeaders(otherDevice) })).json() as any;
    expect(otherChanges.events.length).toBe(0);
    const otherBoot = await (await SELF.fetch("http://localhost/api/sync/bootstrap", { headers: deviceHeaders(otherDevice) })).json() as any;
    expect(otherBoot.dataset.students.length).toBe(0);

    // Subscription change is online-only and produces a new signed snapshot.
    const sub = await SELF.fetch("http://localhost/api/sync/subscription", {
      method: "PUT", headers: sessionHeaders, body: JSON.stringify({ plan: "standard", billing: "annual" }),
    });
    expect(sub.status).toBe(200);
    const subBody: any = await sub.json();
    expect(subBody.subscription.plan).toBe("standard");
    expect(subBody.snapshot.payload).toBeTruthy();
    const secondHandshake = await (await SELF.fetch("http://localhost/api/sync/handshake", { method: "POST", headers: deviceHeaders(device) })).json() as any;
    const payload = decodeSnapshot(secondHandshake.snapshot);
    expect(payload.plan).toBe("standard");
    expect(payload.modules).toContain("grading");

    // Revoking the device stops its sync access immediately.
    const revoke = await SELF.fetch(`http://localhost/api/sync/devices/${device.deviceId}/revoke`, { method: "POST", headers: sessionHeaders });
    expect(revoke.status).toBe(200);
    const denied = await SELF.fetch("http://localhost/api/sync/bootstrap", { headers: deviceHeaders(device) });
    expect(denied.status).toBe(401);
  });
});
