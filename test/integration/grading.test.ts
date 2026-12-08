import { describe, it, expect } from "vitest";

const BASE = "http://localhost:8787";

async function register() {
  const r = await fetch(`${BASE}/api/auth/register-school`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ schoolName: "G School", adminName: "Admin", email: `g${Date.now()}@test.com`, password: "Pass12345!" }),
  });
  const j: any = await r.json();
  return { token: j.token, slug: j.tenant.slug };
}

describe("grading locking and correction", () => {
  it("locks approved results and allows correction", async () => {
    const { token, slug } = await register();
    const H = { Authorization: `Bearer ${token}`, "X-Tenant-Slug": slug, "Content-Type": "application/json" };
    const stuRes = await fetch(`${BASE}/api/students`, { method: "POST", headers: H, body: JSON.stringify({ firstName: "Ann", lastName: "A" }) });
    const stu: any = await stuRes.json();
    const asmRes = await fetch(`${BASE}/api/grading/assessments`, { method: "POST", headers: H, body: JSON.stringify({ title: "T", category: "continuous", maxMarks: 100 }) });
    const asm: any = await asmRes.json();
    await fetch(`${BASE}/api/grading/results`, { method: "POST", headers: H, body: JSON.stringify({ assessmentId: asm.id, records: [{ studentId: stu.id, rawMark: 80 }] }) });
    // approve assessment
    await fetch(`${BASE}/api/grading/assessments/${asm.id}/status`, { method: "PUT", headers: H, body: JSON.stringify({ status: "approved" }) });
    // modifying results should fail
    const mod = await fetch(`${BASE}/api/grading/results`, { method: "POST", headers: H, body: JSON.stringify({ assessmentId: asm.id, records: [{ studentId: stu.id, rawMark: 90 }] }) });
    expect(mod.status).toBe(409);
    // correction requires reason
    const corrNoReason = await fetch(`${BASE}/api/grading/results/${(await (await fetch(`${BASE}/api/grading/results?assessmentId=${asm.id}`, { headers: H })).json()).results[0].id}/correct`, { method: "POST", headers: H, body: JSON.stringify({ rawMark: 90 }) });
    expect(corrNoReason.status).toBe(400);
  });
});