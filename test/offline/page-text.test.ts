import { expect, it } from "vitest";
import { baseUrl, createTestEnv, provisionSchool, workerFetch } from "./harness";
import { SELECT, buildStatements, findDamage, reverse } from "../../scripts/repair-page-text.mjs";

it("page text survives many saves, and the repair touches only damaged text", async () => {
  const { env } = await createTestEnv();
  const a = await provisionSchool(env, { name: "Alpha Academy", slug: "alpha", email: "a@test.com" });
  const b = await provisionSchool(env, { name: "Beta School", slug: "beta", email: "b@test.com" });
  const call = async (method: string, body?: unknown) => {
    const res = await workerFetch(env, `${baseUrl()}/api/institution/profile`, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bearer ${a.token}`, "X-Tenant-Slug": a.slug, "Content-Type": "application/json" },
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  let about: any = { fullDescription: "<p>Boys&nbsp;&amp; girls</p><script>alert(1)</script>", shortIntro: "Fees & rules" };
  let admissions: any = { intro: "<p>Bring&nbsp;a report</p>", contactName: "R&D" };
  for (let i = 0; i < 4; i++) {
    const saved = await call("PUT", { general: { name: "Alpha Academy" }, about, admissions });
    expect(saved.status).toBe(200);
    ({ about, admissions } = saved.body.profile);
  }
  expect(about).toMatchObject({ fullDescription: "<p>Boys &amp; girls</p>", shortIntro: "Fees & rules" });
  expect(admissions).toMatchObject({ intro: "<p>Bring a report</p>", contactName: "R&D" });

  // Text damaged by the older version, at both schools.
  const damage = (id: string, json: unknown) => env.DB.prepare("UPDATE tenants SET about_json = ? WHERE id = ?").bind(JSON.stringify(json), id).run();
  await damage(a.tenantId, { mission: "<p>It's&amp;amp;amp;nbsp;ours</p>", vision: "R&amp;D", shortIntro: "keep" });
  await damage(b.tenantId, { mission: "Old&amp;nbsp;text" });
  const read = async (id: string) => JSON.parse((await env.DB.prepare("SELECT about_json j FROM tenants WHERE id = ?").bind(id).first<any>())!.j);
  const find = async () => findDamage((await env.DB.prepare(SELECT).all<any>()).results);
  const run = async (list: string[]) => { for (const s of list) await env.DB.prepare(s).run(); };

  const changes = await find();
  expect(changes.map((c) => `${c.slug}.${c.field}`)).toEqual(["alpha.mission", "beta.mission"]);
  await damage(b.tenantId, { mission: "Written by the school meanwhile" });
  const open = (await call("GET")).body.profile;
  await run(buildStatements(changes));
  expect(await read(a.tenantId)).toEqual({ mission: "<p>It's ours</p>", vision: "R&amp;D", shortIntro: "keep" });
  expect(await read(b.tenantId)).toEqual({ mission: "Written by the school meanwhile" });
  expect(await find()).toEqual([]);
  const logs = await env.DB.prepare("SELECT tenant_id FROM audit_logs WHERE action = 'tenant.page_text_repaired'").all<any>();
  expect(logs.results.map((r) => r.tenant_id)).toEqual([a.tenantId]);

  // An editor opened before the repair cannot put the damaged text back.
  expect((await call("PUT", { general: { name: "Alpha Academy" }, about: open.about, expectedUpdatedAt: open.updatedAt })).status).toBe(409);

  await run(buildStatements(reverse(changes), "tenant.page_text_repair_undone"));
  expect((await read(a.tenantId)).mission).toBe("<p>It's&amp;amp;amp;nbsp;ours</p>");
  expect((await read(b.tenantId)).mission).toBe("Written by the school meanwhile");
});
