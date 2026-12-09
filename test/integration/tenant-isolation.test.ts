import { describe, it, expect } from "vitest";
import { SELF } from "cloudflare:test";
import { registerSchool } from "./support";

describe("tenant isolation", () => {
  it("blocks an authenticated user of another school from reading tenant data", async () => {
    const a = await registerSchool("iso-a");
    const b = await registerSchool("iso-b");

    const created = await SELF.fetch("http://localhost/api/students", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${a.token}`, "X-Tenant-Slug": a.slug },
      body: JSON.stringify({ firstName: "Private", lastName: "Pupil" }),
    });
    expect(created.status).toBe(201);

    const own = await SELF.fetch("http://localhost/api/students", {
      headers: { Authorization: `Bearer ${a.token}`, "X-Tenant-Slug": a.slug },
    });
    expect(own.status).toBe(200);
    expect(((await own.json()) as any).students.length).toBe(1);

    // School B's admin supplies school A's slug: must be refused.
    const cross = await SELF.fetch("http://localhost/api/students", {
      headers: { Authorization: `Bearer ${b.token}`, "X-Tenant-Slug": a.slug },
    });
    expect(cross.status).toBe(403);

    const others = await SELF.fetch("http://localhost/api/students", {
      headers: { Authorization: `Bearer ${b.token}`, "X-Tenant-Slug": b.slug },
    });
    expect(others.status).toBe(200);
    expect(((await others.json()) as any).students.length).toBe(0);
  });

  it("rejects unauthenticated and invalid tokens for tenant routes", async () => {
    const a = await registerSchool("iso-c");
    const anon = await SELF.fetch("http://localhost/api/students", { headers: { "X-Tenant-Slug": a.slug } });
    expect(anon.status).toBe(401);

    const bad = await SELF.fetch("http://localhost/api/students", {
      headers: { Authorization: "Bearer garbage", "X-Tenant-Slug": a.slug },
    });
    expect(bad.status).toBe(401);
  });
});
