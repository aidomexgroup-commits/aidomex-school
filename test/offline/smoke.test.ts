import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { app } from "../../src/index";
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

it.each(["wrangler.jsonc", "wrangler.staging.jsonc"])("%s sends every address of the Worker to the Worker", (file) => {
  const first = JSON.parse(/"run_worker_first": (\[.*\])/.exec(fs.readFileSync(file, "utf8"))![1]) as string[];
  const arrives = (path: string) => first.some((p) => (p.endsWith("/*") ? path.startsWith(p.slice(0, -1)) : path === p));
  const paths = [...new Set(app.routes.filter((r) => r.method !== "ALL" || r.path.startsWith("/api")).map((r) => r.path))].filter((p) => p !== "*" && p !== "/*");
  expect(paths.length).toBeGreaterThan(200);
  expect([...paths, "/schools/some-school"].filter((p) => !arrives(p))).toEqual([]);
});
