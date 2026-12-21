import { describe, it, expect } from "vitest";
import { baseUrl, createTestEnv, provisionSchool, registerDevice, workerFetch, deviceHeaders } from "./harness";

describe("offline harness smoke", () => {
  it("boots the worker router against the node D1 shim and registers a device", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Smoke School", slug: "smoke", email: "admin@smoke.test" });
    const device = await registerDevice(env, school, "device-smoke-001");
    expect(device.deviceId).toBeTruthy();
    const res = await workerFetch(env, `${baseUrl()}/api/sync/handshake`, { method: "POST", headers: deviceHeaders(device) });
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.tenant.slug).toBe("smoke");
    const snapshot = JSON.parse(Buffer.from(body.snapshot.payload, "base64url").toString("utf8"));
    expect(snapshot.plan).toBe("basic");
  });
});
