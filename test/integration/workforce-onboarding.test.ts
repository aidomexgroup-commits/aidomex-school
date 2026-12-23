import { describe, it, expect } from "vitest";
import { env, SELF } from "cloudflare:test";
import { createSession } from "../../src/lib/session";
import { registerSchool, useKnownInvitationToken, type TestSession } from "./support";

type Session = TestSession;

function register(label: string): Promise<Session> {
  return registerSchool(`wf-${label}`);
}

async function req(s: Session, path: string, method = "GET", body?: any) {
  const res = await SELF.fetch(`http://localhost/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.token}`, "X-Tenant-Slug": s.slug },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

const completedSections = {
  identity: { legalName: "Test Academy", schoolType: "Day & Boarding", yearFounded: "2001" },
  ownership: { ownerName: "Founder Trust", registrationNumber: "REG-123" },
  classification: { classification: "Secondary", genderPolicy: "Mixed" },
  levels: { levels: "O-Level, A-Level", curriculum: "National" },
  campuses: { mainCampus: "Main Campus", list: ["Main Campus", "North Campus"] },
  governance: { headTeacher: "Head Teacher" },
  departments: { list: ["Sciences", "Languages"] },
  academic: {
    academicYear: { name: "2026", startDate: "2026-01-05", endDate: "2026-12-05" },
    terms: ["Term 1", "Term 2", "Term 3"], classes: ["Senior 1", "Senior 2"],
  },
  finance: { currency: "UGX", feePolicy: "Termly" },
  hr: { employmentTypes: "Permanent, Contract", payrollCycle: "Monthly" },
  facilities: { facilities: ["Library", "Laboratory"] },
  policies: { policies: ["Child protection", "Fees"] },
  administration: { adminContact: "admin@test.com", dataProtectionOfficer: "dpo@test.com" },
  review: { confirmed: true },
};

describe("workforce & institutional onboarding", () => {
  it("seeds the 26 standard role categories and supports tenant-specific roles", async () => {
    const a = await register("catalogue");
    const cat = await req(a, "/workforce/catalogue");
    expect(cat.status).toBe(200);
    expect(cat.json.categories.length).toBe(26);
    expect(cat.json.roles.length).toBeGreaterThan(40);
    expect(cat.json.roles.some((r: any) => r.code === "teacher")).toBe(true);
    expect(cat.json.permissions.some((p: any) => p.code === "documents.verify")).toBe(true);

    const created = await req(a, "/workforce/roles", "POST", {
      code: "bus_router", name: "Bus Route Supervisor", categoryCode: "transport",
      permissions: ["transport.read", "students.read"],
    });
    expect(created.status).toBe(201);
    expect(created.json.code).toBe("bus_router");

    const roles = await req(a, "/workforce/roles");
    expect(roles.json.roles.some((r: any) => r.code === "bus_router" && r.custom)).toBe(true);

    const deactivated = await req(a, "/workforce/roles/teacher", "PUT", { isActive: false });
    expect(deactivated.status).toBe(200);
    const after = await req(a, "/workforce/roles");
    expect(after.json.roles.find((r: any) => r.code === "teacher").is_active).toBe(false);
  });

  it("saves, resumes, submits and activates the institutional onboarding wizard", async () => {
    const a = await register("wizard");
    const saved = await req(a, "/onboarding/school", "PUT", {
      section: "identity", data: { legalName: "Partial" }, currentSection: "identity",
    });
    expect(saved.status).toBe(200);
    expect(saved.json.readiness).toBeGreaterThan(0);
    expect(saved.json.readiness).toBeLessThan(100);

    const resumed = await req(a, "/onboarding/school");
    expect(resumed.json.onboarding.sections.identity.legalName).toBe("Partial");

    const incomplete = await req(a, "/onboarding/school/submit", "POST", {});
    expect(incomplete.status).toBe(422);
    expect(incomplete.json.missing).toContain("finance");

    const full = await req(a, "/onboarding/school", "PUT", { sections: completedSections, currentSection: "review" });
    expect(full.json.readiness).toBe(100);

    const submitted = await req(a, "/onboarding/school/submit", "POST", {});
    expect(submitted.status).toBe(200);
    expect(submitted.json.status).toBe("submitted");

    const activated = await req(a, "/onboarding/school/activate", "POST", {});
    expect(activated.status).toBe(200);
    expect(activated.json.status).toBe("active");
    expect(activated.json.applied.campuses).toBe(2);
    expect(activated.json.applied.departments).toBe(2);
    expect(activated.json.applied.classes).toBe(2);

    const tenant = await req(a, "/school");
    expect(tenant.json.tenant.status).toBe("active");
    const camps = await req(a, "/school/campuses");
    expect(camps.json.campuses.length).toBe(2);
  });

  it("onboards staff with multiple roles and activates them only after approval", async () => {
    const a = await register("staff");
    await req(a, "/onboarding/school", "PUT", { sections: completedSections });
    await req(a, "/onboarding/school/submit", "POST", {});
    await req(a, "/onboarding/school/activate", "POST", {});

    const camps = await req(a, "/school/campuses");
    const campusId = camps.json.campuses[0].id;
    const created = await req(a, "/workforce/staff", "POST", {
      fullName: "Jane Teacher",
      email: `jane-${Date.now()}@test.com`,
      phone: "+256700000000",
      employeeNo: "EMP-001",
      categoryCode: "teaching",
      campusId,
      employmentType: "permanent",
      startDate: "2026-01-10",
      nationalId: "ID-999",
      roles: [
        { roleCode: "teacher", scopeType: "campus", scopeId: campusId, details: { subjects: ["Mathematics"] } },
        { roleCode: "class_teacher", scopeType: "tenant" },
      ],
      qualifications: [{ qualification: "BSc Education", registrationNo: "REG-1" }],
      emergencyContacts: [{ fullName: "John Teacher", phone: "+256711111111" }],
    });
    expect(created.status).toBe(201);

    const detail = await req(a, `/workforce/staff/${created.json.id}`);
    expect(detail.status).toBe(200);
    expect(detail.json.roles.length).toBe(2);
    expect(detail.json.qualifications.length).toBe(1);
    expect(detail.json.staff.status).toBe("pending_approval");

    const approvals = await req(a, "/workforce/approvals");
    const roleApproval = approvals.json.approvals.find((x: any) => x.stage === "role_approval");
    const decided = await req(a, `/workforce/approvals/${roleApproval.id}`, "POST", { decision: "approved" });
    expect(decided.status).toBe(200);
    const after = await req(a, `/workforce/staff/${created.json.id}`);
    expect(after.json.staff.status).toBe("active");

    // Another tenant cannot read or address this staff record.
    const b = await register("staff-b");
    const cross = await req({ ...b, slug: a.slug }, `/workforce/staff/${created.json.id}`);
    expect(cross.status).toBe(403);
    const wrongTenant = await req(b, `/workforce/staff/${created.json.id}`);
    expect(wrongTenant.status).toBe(404);

    const dashboard = await req(a, "/workforce/dashboard");
    expect(dashboard.status).toBe(200);
    expect(dashboard.json.totals.total).toBe(1);
    expect(dashboard.json.totals.active).toBe(1);
  });

  it("detects duplicates during CSV bulk import", async () => {
    const a = await register("import");
    await req(a, "/workforce/staff", "POST", {
      fullName: "Existing Person", email: `existing-${Date.now()}@test.com`, categoryCode: "teaching", roleCode: "teacher",
    });
    const existing = (await req(a, "/workforce/staff")).json.staff[0];
    const csv = [
      "full_name,email,employee_no,category_code,role_code",
      `Duplicate Person,${existing.email},EMP-2,teaching,teacher`,
      "New Person,new-person@test.com,EMP-3,finance,accountant",
    ].join("\n");
    const imported = await req(a, "/workforce/import", "POST", { csv });
    expect(imported.status).toBe(200);
    expect(imported.json.created).toBe(1);
    expect(imported.json.skipped.length).toBe(1);
    expect(imported.json.skipped[0].reason).toContain("duplicate");
  });

  it("limits a teacher to learners in their assigned class", async () => {
    const a = await register("scope");
    const c1 = await req(a, "/school/classes", "POST", { name: "Scoped A" });
    const c2 = await req(a, "/school/classes", "POST", { name: "Scoped B" });
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(201);
    await req(a, "/students", "POST", { firstName: "In", lastName: "ClassA", classId: c1.json.id });
    await req(a, "/students", "POST", { firstName: "Out", lastName: "ClassB", classId: c2.json.id });

    const email = `scoped-teacher-${Date.now()}@test.com`;
    const staff = await req(a, "/workforce/staff", "POST", {
      fullName: "Scoped Teacher", email, categoryCode: "teaching",
      roles: [{ roleCode: "teacher", scopeType: "class", scopeId: c1.json.id }],
    });
    expect(staff.status).toBe(201);

    const invite = await req(a, "/workforce/invitations", "POST", { email, roleCode: "teacher", staffId: staff.json.id });
    expect(invite.status).toBe(201);

    expect(invite.json.token).toBeUndefined();

    // The invited person signs in with an email code first; the session is
    // opened here with the helper the Worker uses after checking that code.
    const userId = `usr_${crypto.randomUUID()}`;
    await (env as any).DB.prepare("INSERT INTO platform_users (id, email, password_hash, full_name) VALUES (?,?,'','Scoped Teacher')").bind(userId, email).run();
    const session = await createSession(env as any, { id: userId, email, fullName: "Scoped Teacher", isPlatformAdmin: false }, { tenantSlug: null });

    const accepted = await SELF.fetch("http://localhost/api/auth/invitation/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({
        token: await useKnownInvitationToken(invite.json.id),
        legalAcceptance: {
          accepted: true,
          documents: [
            { id: "terms", version: "1.0" },
            { id: "privacy", version: "1.0" },
          ],
        },
      }),
    });
    expect(accepted.status).toBe(200);
    const acceptedJson = (await accepted.json()) as any;

    const students = await SELF.fetch("http://localhost/api/students", {
      headers: { Authorization: `Bearer ${acceptedJson.token}`, "X-Tenant-Slug": a.slug },
    });
    expect(students.status).toBe(200);
    const body = (await students.json()) as any;
    expect(body.students.length).toBe(1);
    expect(body.students[0].last_name).toBe("ClassA");
  });
});
