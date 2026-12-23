import { describe, it, expect } from "vitest";
import { baseUrl, createTestEnv, provisionSchool, workerFetch } from "./harness";

const INSTITUTION_DOCS = [
  { id: "terms", version: "1.0" },
  { id: "privacy", version: "1.0" },
  { id: "service_agreement", version: "1.0" },
  { id: "dpa", version: "1.0" },
];

describe("public tenant access and legal acceptance", () => {
  it("serves public admissions, public courses, announcements and inquiries", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Public School", slug: "public-school", email: "admin@public.test" });
    const auth = { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug, "Content-Type": "application/json" };

    await env.DB.prepare("UPDATE tenants SET listing_review = 'approved' WHERE id = ?").bind(school.tenantId).run();
    const listing = await workerFetch(env, `${baseUrl()}/api/school/public-listing`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        isPublicListing: true,
        admissionsOpen: true,
        publicDescription: "A public school",
        institutionType: "secondary",
      }),
    });
    expect(listing.status).toBe(200);

    await env.DB.prepare(
      "INSERT INTO admission_intakes (id, tenant_id, name, status, admission_fee, currency) VALUES (?,?,?,?,?,?)",
    ).bind("int_public", school.tenantId, "Term 1 Intake", "open", 10000, "UGX").run();
    await env.DB.prepare(
      "INSERT INTO announcements (id, tenant_id, title, body, audience) VALUES (?,?,?,?,?)",
    ).bind("ann_public", school.tenantId, "Open Day", "Visit us on Saturday", "public").run();

    const course = await workerFetch(env, `${baseUrl()}/api/lms/courses`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: "Mathematics Basics", description: "Public course", isPublic: true }),
    });
    expect(course.status).toBe(201);

    const list = await workerFetch(env, `${baseUrl()}/api/public/schools`);
    expect(list.status).toBe(200);
    expect(((await list.json()) as any).schools.length).toBe(1);

    const profile = await workerFetch(env, `${baseUrl()}/api/public/schools/${school.slug}`);
    expect(profile.status).toBe(200);
    const profileBody = (await profile.json()) as any;
    expect(profileBody.school.admissionsOpen).toBe(true);
    expect(profileBody.school.announcements[0].title).toBe("Open Day");

    const intakes = await workerFetch(env, `${baseUrl()}/api/public/schools/${school.slug}/intakes`);
    expect(intakes.status).toBe(200);
    expect(((await intakes.json()) as any).intakes[0].id).toBe("int_public");

    const courses = await workerFetch(env, `${baseUrl()}/api/public/schools/${school.slug}/courses`);
    expect(courses.status).toBe(200);
    expect(((await courses.json()) as any).courses[0].title).toBe("Mathematics Basics");

    const inquiry = await workerFetch(env, `${baseUrl()}/api/public/schools/${school.slug}/inquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Parent", email: "parent@test.com", message: "Please call me" }),
    });
    expect(inquiry.status).toBe(201);

    const admission = await workerFetch(env, `${baseUrl()}/api/public/admissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        schoolSlug: school.slug,
        intakeId: "int_public",
        firstName: "New",
        lastName: "Learner",
      }),
    });
    expect(admission.status).toBe(201);

    await env.DB.prepare("UPDATE tenants SET admissions_open = 0 WHERE id = ?").bind(school.tenantId).run();
    const closed = await workerFetch(env, `${baseUrl()}/api/public/admissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schoolSlug: school.slug, firstName: "Other", lastName: "Learner" }),
    });
    expect(closed.status).toBe(403);
  });

  it("requires explicit legal acceptance and records a verifiable audit trail", async () => {
    const { env } = await createTestEnv();
    const school = await provisionSchool(env, { name: "Legal School", slug: "legal-school", email: "admin@legal.test" });
    const auth = { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug, "Content-Type": "application/json" };

    const status = await workerFetch(env, `${baseUrl()}/api/legal/status`, { headers: auth });
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as any;
    expect(statusBody.pending.map((d: any) => d.id).sort()).toEqual([
      "dpa",
      "privacy",
      "service_agreement",
      "terms",
    ]);

    const refused = await workerFetch(env, `${baseUrl()}/api/legal/accept`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ legalAcceptance: { accepted: false, documents: INSTITUTION_DOCS } }),
    });
    expect(refused.status).toBe(400);

    const accepted = await workerFetch(env, `${baseUrl()}/api/legal/accept`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ legalAcceptance: { accepted: true, documents: INSTITUTION_DOCS } }),
    });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as any).pending.length).toBe(0);

    const history = await workerFetch(env, `${baseUrl()}/api/legal/acceptances`, { headers: auth });
    expect(history.status).toBe(200);
    const historyBody = (await history.json()) as any;
    expect(historyBody.acceptances.length).toBe(4);
    expect(historyBody.acceptances[0].accepted_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Institution-controlled guardian consent workflow.
    const request = await workerFetch(env, `${baseUrl()}/api/legal/consents/request`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ guardianName: "Mama Learner", guardianEmail: "mama@test.com" }),
    });
    expect(request.status).toBe(201);
    const requestBody = (await request.json()) as any;
    const token = requestBody.consentUrl.split("/").pop();

    const view = await workerFetch(env, `${baseUrl()}/api/legal/consents/${token}`);
    expect(view.status).toBe(200);

    const respond = await workerFetch(env, `${baseUrl()}/api/legal/consents/${token}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ granted: true }),
    });
    expect(respond.status).toBe(200);
    expect(((await respond.json()) as any).status).toBe("granted");

    const repeat = await workerFetch(env, `${baseUrl()}/api/legal/consents/${token}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ granted: false }),
    });
    expect(repeat.status).toBe(409);
  });
});
