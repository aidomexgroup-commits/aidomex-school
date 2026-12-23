import { describe, it, expect } from "vitest";
import { baseUrl, createTestEnv, provisionSchool, workerFetch } from "./harness";

const PNG_1X1 = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
));

function authFor(school: { token: string; slug: string }) {
  return { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug, "Content-Type": "application/json" };
}

function formHeaders(school: { token: string; slug: string }) {
  return { Authorization: `Bearer ${school.token}`, "X-Tenant-Slug": school.slug };
}

function profilePayload(overrides: Record<string, any> = {}) {
  return {
    general: {
      name: "Alpha Academy",
      shortName: "Alpha",
      registrationNumber: "REG-001",
      institutionCategory: "school",
      institutionType: "secondary",
      country: "Uganda",
      region: "Central",
      district: "Wakiso",
      municipality: "Entebbe",
      physicalAddress: "Plot 4, School Road",
      postalAddress: "P.O. Box 123",
      officialPhone: "0700000000",
      altPhone: "0700000001",
      officialEmail: "info@alpha.test",
      website: "https://alpha.test",
      yearEstablished: 1998,
      ownershipCategory: "private",
      operatingStatus: "operating",
    },
    branding: {
      tagline: "Learn and lead",
      motto: "Knowledge and service",
      primaryColor: "#092C70",
      secondaryColor: "#0753C8",
      accentColor: "#F9B900",
      fontPreference: "manrope",
      logoPresentation: "left",
      headerStyle: "light",
    },
    about: {
      shortIntro: "A community secondary school in Entebbe.",
      fullDescription: "<script>alert('xss')</script><p>We teach <strong>confident</strong> learners.</p>",
      mission: "<p>To nurture responsible citizens.</p>",
    },
    academics: {
      educationLevels: ["O-Level", "A-Level"],
      curriculum: "National curriculum",
      departments: ["Sciences"],
      subjects: ["Mathematics", "Physics"],
      examinations: "UNEB",
      programmes: ["Science stream"],
      showOfferings: true,
    },
    admissions: {
      intro: "<p>Join Alpha Academy.</p>",
      requirements: "<p>Birth certificate and report card.</p>",
      contactPhone: "0700000000",
      contactEmail: "admissions@alpha.test",
      ctaType: "apply",
      admissionsOpen: true,
    },
    social: {
      facebook: "https://facebook.com/alpha",
      instagram: "",
      linkedin: "",
      youtube: "",
      tiktok: "",
      x: "",
      whatsapp: "",
      otherLinks: [{ label: "Alumni", url: "https://alumni.alpha.test" }],
    },
    page: { sections: ["hero", "about", "academics", "gallery", "admissions", "contact", "social"], hiddenSections: [] as string[] },
    ...overrides,
  };
}

describe("institution profile, media security and public landing page", () => {
  it("saves a rich profile, handles media safely, publishes and isolates tenants", async () => {
    const { env } = await createTestEnv();
    const alpha = await provisionSchool(env, { name: "Alpha Academy", slug: "alpha-academy", email: "alpha@test.com" });
    const beta = await provisionSchool(env, { name: "Beta College", slug: "beta-college", email: "beta@test.com" });
    const auth = authFor(alpha);
    const betaAuth = authFor(beta);

    // Initial record and defaults.
    const initial = await workerFetch(env, `${baseUrl()}/api/institution/profile`, { headers: auth });
    expect(initial.status).toBe(200);
    const initialBody = (await initial.json()) as any;
    expect(initialBody.profile.slug).toBe("alpha-academy");
    expect(initialBody.profile.page.status).toBe("draft");

    // Update general, branding, about (sanitized), academics, admissions and social.
    const saved = await workerFetch(env, `${baseUrl()}/api/institution/profile`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify(profilePayload()),
    });
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as any;
    expect(savedBody.profile.general.shortName).toBe("Alpha");
    expect(savedBody.profile.branding.primaryColor).toBe("#092C70");
    expect(savedBody.profile.about.fullDescription).toContain("<strong>confident</strong>");
    expect(savedBody.profile.about.fullDescription).not.toContain("<script");
    expect(savedBody.profile.completeness).toBeGreaterThan(30);

    // Weak brand contrast is rejected.
    const badColour = await workerFetch(env, `${baseUrl()}/api/institution/profile`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify(profilePayload({ branding: { ...profilePayload().branding, primaryColor: "#FFFFAA" } })),
    });
    expect(badColour.status).toBe(400);

    // Concurrent edit conflict is reported.
    const conflict = await workerFetch(env, `${baseUrl()}/api/institution/profile`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({ ...profilePayload(), expectedUpdatedAt: "1999-01-01T00:00:00.000Z" }),
    });
    expect(conflict.status).toBe(409);

    // Upload a PNG logo. Content signature is validated.
    const badUpload = new FormData();
    badUpload.append("kind", "logo");
    badUpload.append("file", new File([new TextEncoder().encode("not an image")], "fake.png", { type: "image/png" }));
    const badRes = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
      method: "POST", headers: formHeaders(alpha), body: badUpload,
    });
    expect(badRes.status).toBe(400);

    const logoForm = new FormData();
    logoForm.append("kind", "logo");
    logoForm.append("file", new File([PNG_1X1], "logo.png", { type: "image/png" }));
    logoForm.append("width", "1");
    logoForm.append("height", "1");
    const logoRes = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
      method: "POST", headers: formHeaders(alpha), body: logoForm,
    });
    expect(logoRes.status).toBe(201);
    const logo = ((await logoRes.json()) as any).asset;
    expect(logo.kind).toBe("logo");
    expect(logo.width).toBe(1);

    // Replacing a single brand asset removes the old object.
    const logoForm2 = new FormData();
    logoForm2.append("kind", "logo");
    logoForm2.append("file", new File([PNG_1X1], "logo2.png", { type: "image/png" }));
    const logoRes2 = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
      method: "POST", headers: formHeaders(alpha), body: logoForm2,
    });
    expect(logoRes2.status).toBe(201);
    const logo2 = ((await logoRes2.json()) as any).asset;
    expect(logo2.id).not.toBe(logo.id);
    const oldLogo = await workerFetch(env, `${baseUrl()}/api/institution/media/${logo.id}`, { headers: formHeaders(alpha) });
    expect(oldLogo.status).toBe(404);

    // SVG is sanitized on upload.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><rect width="10" height="10"/></svg>`;
    const svgForm = new FormData();
    svgForm.append("kind", "emblem");
    svgForm.append("file", new File([svg], "emblem.svg", { type: "image/svg+xml" }));
    const svgRes = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
      method: "POST", headers: formHeaders(alpha), body: svgForm,
    });
    expect(svgRes.status).toBe(201);
    const emblem = ((await svgRes.json()) as any).asset;

    // Gallery uploads, captions, cover selection and ordering.
    const galleryIds: string[] = [];
    for (const caption of ["Main hall", "Science lab"]) {
      const form = new FormData();
      form.append("kind", "gallery");
      form.append("category", "Campus and buildings");
      form.append("caption", caption);
      form.append("file", new File([PNG_1X1], `${caption}.png`, { type: "image/png" }));
      const res = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
        method: "POST", headers: formHeaders(alpha), body: form,
      });
      expect(res.status).toBe(201);
      galleryIds.push(((await res.json()) as any).asset.id);
    }
    const coverPatch = await workerFetch(env, `${baseUrl()}/api/institution/media/${galleryIds[1]}`, {
      method: "PATCH", headers: auth, body: JSON.stringify({ isCover: true, caption: "Science laboratory" }),
    });
    expect(coverPatch.status).toBe(200);
    expect(((await coverPatch.json()) as any).asset.isCover).toBe(true);

    const reorder = await workerFetch(env, `${baseUrl()}/api/institution/media/reorder`, {
      method: "POST", headers: auth, body: JSON.stringify({ ids: [galleryIds[1], galleryIds[0]] }),
    });
    expect(reorder.status).toBe(200);

    // Prospectus upload accepts PDF only.
    const pdfForm = new FormData();
    pdfForm.append("kind", "prospectus");
    pdfForm.append("file", new File([new TextEncoder().encode("%PDF-1.4 test")], "prospectus.pdf", { type: "application/pdf" }));
    const pdfRes = await workerFetch(env, `${baseUrl()}/api/institution/media`, {
      method: "POST", headers: formHeaders(alpha), body: pdfForm,
    });
    expect(pdfRes.status).toBe(201);

    // Tenant isolation: another school cannot read, edit or delete Alpha media.
    const crossRead = await workerFetch(env, `${baseUrl()}/api/institution/media/${galleryIds[0]}`, { headers: formHeaders(beta) });
    expect(crossRead.status).toBe(404);
    const crossPatch = await workerFetch(env, `${baseUrl()}/api/institution/media/${galleryIds[0]}`, {
      method: "PATCH", headers: betaAuth, body: JSON.stringify({ caption: "hacked" }),
    });
    expect(crossPatch.status).toBe(404);
    const crossDelete = await workerFetch(env, `${baseUrl()}/api/institution/media/${galleryIds[0]}`, { method: "DELETE", headers: betaAuth });
    expect(crossDelete.status).toBe(404);
    const crossProfile = await workerFetch(env, `${baseUrl()}/api/institution/profile`, { headers: betaAuth });
    expect(((await crossProfile.json()) as any).profile.general.name).toBe("Beta College");

    // Draft pages and their media are not public.
    const draftProfile = await workerFetch(env, `${baseUrl()}/api/public/schools/alpha-academy`);
    expect(draftProfile.status).toBe(404);
    const draftMedia = await workerFetch(env, `${baseUrl()}/api/public/media/${logo2.id}`);
    expect(draftMedia.status).toBe(404);

    // An approved school publishes at once (approval is tested in registration.test.ts).
    await env.DB.prepare("UPDATE tenants SET listing_review = 'approved' WHERE id = ?").bind(alpha.tenantId).run();
    // Publish, then verify public page exposes only approved public data.
    const pub = await workerFetch(env, `${baseUrl()}/api/institution/publish`, { method: "POST", headers: auth, body: "{}" });
    expect(pub.status).toBe(200);

    const publicProfile = await workerFetch(env, `${baseUrl()}/api/public/schools/alpha-academy`);
    expect(publicProfile.status).toBe(200);
    const pubBody = (await publicProfile.json()) as any;
    const school = pubBody.school;
    expect(school.name).toBe("Alpha Academy");
    expect(school.branding.primaryColor).toBe("#092C70");
    expect(school.branding.logo.id).toBe(logo2.id);
    expect(school.branding.logo.url).toBe(`/api/public/media/${logo2.id}`);
    expect(school.about.fullDescription).toContain("<strong>confident</strong>");
    expect(school.gallery.length).toBe(2);
    expect(school.gallery[0].id).toBe(galleryIds[1]);
    expect(school.gallery[0].isCover).toBe(true);
    expect(school.cta.type).toBe("apply");
    expect(school.cta.href).toBe("/schools/alpha-academy/apply");
    expect(school.admissions.prospectus.url).toContain("/api/public/media/");
    expect(JSON.stringify(school)).not.toContain("r2_key");
    expect(JSON.stringify(school)).not.toContain("checklist");
    expect(JSON.stringify(school)).not.toContain("tenant_id");

    const publicLogo = await workerFetch(env, `${baseUrl()}/api/public/media/${logo2.id}`);
    expect(publicLogo.status).toBe(200);
    expect(publicLogo.headers.get("content-type")).toBe("image/png");
    const publicSvg = await workerFetch(env, `${baseUrl()}/api/public/media/${emblem.id}`);
    expect(publicSvg.status).toBe(200);
    const svgText = await publicSvg.text();
    expect(svgText).not.toMatch(/script|onload/i);

    // Directory shows published Alpha but hides draft Beta.
    const directory = await workerFetch(env, `${baseUrl()}/api/public/schools`);
    const list = ((await directory.json()) as any).schools;
    expect(list.map((s: any) => s.slug)).toEqual(["alpha-academy"]);

    // Unpublish hides the page and media again.
    const unpub = await workerFetch(env, `${baseUrl()}/api/institution/unpublish`, { method: "POST", headers: auth, body: "{}" });
    expect(unpub.status).toBe(200);
    expect((await workerFetch(env, `${baseUrl()}/api/public/schools/alpha-academy`)).status).toBe(404);
    expect((await workerFetch(env, `${baseUrl()}/api/public/media/${logo2.id}`)).status).toBe(404);

    // Safe slug change; old URL stops working after publishing.
    const slugChange = await workerFetch(env, `${baseUrl()}/api/institution/slug`, {
      method: "POST", headers: auth, body: JSON.stringify({ slug: "alpha-academy-entebbe" }),
    });
    expect(slugChange.status).toBe(200);
    const newAuth = authFor({ token: alpha.token, slug: "alpha-academy-entebbe" });
    await workerFetch(env, `${baseUrl()}/api/institution/publish`, { method: "POST", headers: newAuth, body: "{}" });
    expect((await workerFetch(env, `${baseUrl()}/api/public/schools/alpha-academy`)).status).toBe(404);
    expect((await workerFetch(env, `${baseUrl()}/api/public/schools/alpha-academy-entebbe`)).status).toBe(200);
  });
});
