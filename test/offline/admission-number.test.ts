import { describe, it, expect } from "vitest";
import { baseUrl, createTestEnv, provisionSchool, workerFetch } from "./harness";

describe("automatic admission numbers", () => {
  it("stay unique after deletions, manual entries and parallel adds, per school", async () => {
    const { env } = await createTestEnv();
    const alpha = await provisionSchool(env, { name: "Alpha School", slug: "alpha", email: "admin@alpha.test" });
    const annex = await provisionSchool(env, { name: "Annex School", slug: "annex", email: "admin@annex.test" });
    const yy = String(new Date().getFullYear()).slice(-2);

    const call = (school: any, method: string, path = "", body?: any) =>
      workerFetch(env, `${baseUrl()}/api/students${path}`, {
        method,
        headers: { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    const add = async (school: any, admissionNo?: string) => {
      const res = await call(school, "POST", "", { firstName: "Test", lastName: "Learner", admissionNo });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as any;
      const got = (await (await call(school, "GET", `/${id}`)).json()) as any;
      return { id, no: got.student.admission_no as string };
    };

    const first = await add(alpha);
    expect(first.no).toBe(`BA001${yy}`);
    expect((await add(alpha)).no).toBe(`BA002${yy}`);

    // The old count-based serial reissued 002 here.
    expect((await call(alpha, "DELETE", `/${first.id}`)).status).toBe(200);
    expect((await add(alpha)).no).toBe(`BA003${yy}`);

    // Manual numbers in the same format are skipped; other formats are ignored.
    await add(alpha, `BA004${yy}`);
    await add(alpha, `BA-99-${yy}`);
    expect((await add(alpha)).no).toBe(`BA005${yy}`);

    const parallel = await Promise.all(Array.from({ length: 5 }, () => add(alpha)));
    expect(new Set(parallel.map((s) => s.no)).size).toBe(5);

    expect((await add(annex)).no).toBe(`BA001${yy}`);
  });
});
