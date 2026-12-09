import { describe, it, expect } from "vitest";
import { SELF } from "cloudflare:test";
import { registerSchool } from "./support";

describe("grading locking and correction", () => {
  it("locks approved results and allows correction", async () => {
    const { token, slug } = await registerSchool("grading");
    const H = { Authorization: `Bearer ${token}`, "X-Tenant-Slug": slug, "Content-Type": "application/json" };
    const stuRes = await SELF.fetch("http://localhost/api/students", { method: "POST", headers: H, body: JSON.stringify({ firstName: "Ann", lastName: "A" }) });
    const stu: any = await stuRes.json();
    const asmRes = await SELF.fetch("http://localhost/api/grading/assessments", { method: "POST", headers: H, body: JSON.stringify({ title: "T", category: "continuous", maxMarks: 100 }) });
    const asm: any = await asmRes.json();
    await SELF.fetch("http://localhost/api/grading/results", { method: "POST", headers: H, body: JSON.stringify({ assessmentId: asm.id, records: [{ studentId: stu.id, rawMark: 80 }] }) });
    // approve assessment
    await SELF.fetch(`http://localhost/api/grading/assessments/${asm.id}/status`, { method: "PUT", headers: H, body: JSON.stringify({ status: "approved" }) });
    // modifying results should fail
    const mod = await SELF.fetch("http://localhost/api/grading/results", { method: "POST", headers: H, body: JSON.stringify({ assessmentId: asm.id, records: [{ studentId: stu.id, rawMark: 90 }] }) });
    expect(mod.status).toBe(409);
    // correction requires reason
    const listed: any = await (await SELF.fetch(`http://localhost/api/grading/results?assessmentId=${asm.id}`, { headers: H })).json();
    const corrNoReason = await SELF.fetch(`http://localhost/api/grading/results/${listed.results[0].id}/correct`, { method: "POST", headers: H, body: JSON.stringify({ rawMark: 90 }) });
    expect(corrNoReason.status).toBe(400);
  });
});
