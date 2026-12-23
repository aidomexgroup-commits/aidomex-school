import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { flagSignup, requestListing, withdrawListing } from "../lib/registration";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { can } from "../lib/access";
import { isReserved } from "../lib/slug";
import { contrastRatio, normalizeHexColour, safePublicUrl, sanitizeRichText } from "../lib/rich-text";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

const ALLOWED_SECTIONS = [
  "hero", "introduction", "about", "mission", "academics", "facilities",
  "gallery", "leadership", "admissions", "contact", "social",
] as const;

const SECTION_LABELS: Record<string, string> = {
  hero: "Campus hero",
  introduction: "Introduction",
  about: "About the institution",
  mission: "Mission, vision and values",
  academics: "Academic programmes",
  facilities: "Campus facilities",
  gallery: "Photo gallery",
  leadership: "Leadership welcome",
  admissions: "Admissions and enquiries",
  contact: "Contact information",
  social: "Social media",
};

const ALLOWED_INSTITUTION_TYPES = [
  "nursery", "primary", "secondary", "college", "university", "technical",
  "vocational", "teacher_training", "nursing", "tertiary", "other",
];

const ALLOWED_CATEGORIES = [
  "school", "college", "university", "technical_institute", "vocational_institute",
  "teacher_training_institute", "nursing_institute", "other",
];

const ALLOWED_OWNERSHIP = [
  "private", "government", "government_aided", "faith_based", "community", "company", "trust", "other",
];

const ALLOWED_STATUS = ["operating", "temporarily_closed", "planned", "closed"];

const ALLOWED_FONTS: Record<string, string> = {
  manrope: '"Manrope", "Inter", ui-sans-serif, system-ui, sans-serif',
  inter: '"Inter", ui-sans-serif, system-ui, sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  merriweather: 'Merriweather, Georgia, serif',
  system: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
};

const IMAGE_KINDS = new Set(["logo", "alt_logo", "emblem", "favicon", "cover", "background", "gallery"]);
const MEDIA_KINDS = new Set([...IMAGE_KINDS, "prospectus"]);

function text(value: unknown, max = 200): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
}

function list(value: unknown, maxItems = 100, maxLength = 120): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => text(v, maxLength)).filter((v): v is string => !!v).slice(0, maxItems);
}

function jsonParse<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function dateValue(value: unknown): string | null {
  const s = text(value, 32);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function assetUrl(id: string): string {
  return `/api/public/media/${id}`;
}

function adminAsset(a: any) {
  return {
    id: a.id,
    kind: a.kind,
    fileName: a.file_name,
    mimeType: a.mime_type,
    sizeBytes: a.size_bytes,
    width: a.width,
    height: a.height,
    category: a.category,
    caption: a.caption,
    description: a.description,
    altText: a.alt_text,
    sortOrder: a.sort_order,
    isCover: a.is_cover === 1,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}

async function loadMedia(db: D1Database, tenantId: string) {
  return all<any>(
    db,
    "SELECT * FROM tenant_media_assets WHERE tenant_id = ? ORDER BY CASE WHEN kind = 'gallery' THEN 1 ELSE 0 END, sort_order, created_at",
    [tenantId],
  );
}

function buildProfile(row: any, media: any[]) {
  const about = jsonParse<any>(row.about_json, {});
  const academics = jsonParse<any>(row.academic_profile_json, {});
  const admissions = jsonParse<any>(row.admissions_profile_json, {});
  const social = jsonParse<any>(row.social_links_json, {});
  const page = jsonParse<any>(row.public_page_json, {});
  const byKind = (kind: string) => media.find((m) => m.kind === kind) || null;
  const gallery = media.filter((m) => m.kind === "gallery").map((m) => ({
    ...adminAsset(m),
    url: assetUrl(m.id),
  }));
  const cleanSections = Array.isArray(page.sections)
    ? page.sections.filter((s: string) => (ALLOWED_SECTIONS as readonly string[]).includes(s))
    : [...ALLOWED_SECTIONS];
  const sections = cleanSections.length ? cleanSections : [...ALLOWED_SECTIONS];
  // Keep every section once, then append any missing ones in the default order.
  const orderedSections = [...new Set([...sections, ...ALLOWED_SECTIONS])];
  const hiddenSections = Array.isArray(page.hiddenSections)
    ? page.hiddenSections.filter((s: string) => (ALLOWED_SECTIONS as readonly string[]).includes(s))
    : [];

  const checklist = [
    { key: "general", label: "General information", complete: !!(row.name && row.institution_type && row.public_country && (row.public_contact_email || row.official_email || row.public_contact_phone || row.official_phone)) },
    { key: "branding", label: "Brand identity", complete: !!(byKind("logo") || row.brand_tagline || row.brand_motto) },
    { key: "about", label: "About the institution", complete: !!(about.shortIntro || about.fullDescription) },
    { key: "gallery", label: "Campus gallery", complete: gallery.length > 0 },
    { key: "academics", label: "Academic identity", complete: !!(academics.curriculum || academics.educationLevels?.length || academics.programmes?.length || academics.subjects?.length) },
    { key: "admissions", label: "Admissions information", complete: !!(admissions.intro || admissions.contactEmail || admissions.contactPhone) },
    { key: "social", label: "Social media", complete: !!(social.facebook || social.instagram || social.linkedin || social.youtube || social.tiktok || social.x || social.whatsapp || social.otherLinks?.length) },
    { key: "publish", label: "Publish public page", complete: row.public_page_status === "published" },
  ];
  const completed = checklist.filter((x) => x.complete).length;

  return {
    slug: row.slug,
    name: row.name,
    general: {
      name: row.name || "",
      shortName: row.short_name || "",
      registrationNumber: row.registration_number || "",
      institutionCategory: row.institution_category || "school",
      institutionType: row.institution_type || "other",
      country: row.public_country || "",
      region: row.public_region || "",
      district: row.public_district || "",
      municipality: row.municipality || "",
      physicalAddress: row.physical_address || row.public_address || "",
      postalAddress: row.postal_address || "",
      officialPhone: row.official_phone || row.public_contact_phone || "",
      altPhone: row.alt_phone || "",
      officialEmail: row.official_email || row.public_contact_email || "",
      website: row.website || "",
      yearEstablished: row.year_established || null,
      ownershipCategory: row.ownership_category || "",
      operatingStatus: row.operating_status || "operating",
    },
    branding: {
      tagline: row.brand_tagline || "",
      motto: row.brand_motto || "",
      primaryColor: row.brand_primary || "#092C70",
      secondaryColor: row.brand_secondary || "#0753C8",
      accentColor: row.brand_accent || "#F9B900",
      fontPreference: row.font_preference || "manrope",
      logoPresentation: row.logo_presentation || "left",
      headerStyle: row.header_style || "light",
      logo: byKind("logo") ? adminAsset(byKind("logo")) : null,
      altLogo: byKind("alt_logo") ? adminAsset(byKind("alt_logo")) : null,
      emblem: byKind("emblem") ? adminAsset(byKind("emblem")) : null,
      favicon: byKind("favicon") ? adminAsset(byKind("favicon")) : null,
      cover: byKind("cover") ? adminAsset(byKind("cover")) : null,
      background: byKind("background") ? adminAsset(byKind("background")) : null,
    },
    about: {
      shortIntro: about.shortIntro || row.public_description || "",
      fullDescription: about.fullDescription || "",
      history: about.history || "",
      foundingStory: about.foundingStory || "",
      mission: about.mission || "",
      vision: about.vision || "",
      coreValues: about.coreValues || "",
      educationalPhilosophy: about.educationalPhilosophy || "",
      facilities: about.facilities || "",
      leadershipIntro: about.leadershipIntro || "",
      welcomeMessage: about.welcomeMessage || "",
    },
    gallery,
    academics: {
      educationLevels: Array.isArray(academics.educationLevels) ? academics.educationLevels : [],
      curriculum: academics.curriculum || "",
      departments: Array.isArray(academics.departments) ? academics.departments : [],
      subjects: Array.isArray(academics.subjects) ? academics.subjects : [],
      examinations: academics.examinations || "",
      programmes: Array.isArray(academics.programmes) ? academics.programmes : [],
      qualifications: Array.isArray(academics.qualifications) ? academics.qualifications : [],
      studyModes: Array.isArray(academics.studyModes) ? academics.studyModes : [],
      faculties: Array.isArray(academics.faculties) ? academics.faculties : [],
      trades: Array.isArray(academics.trades) ? academics.trades : [],
      clinicalSpecializations: Array.isArray(academics.clinicalSpecializations) ? academics.clinicalSpecializations : [],
      showOfferings: academics.showOfferings !== false,
    },
    admissions: {
      intro: admissions.intro || "",
      requirements: admissions.requirements || "",
      entryLevels: admissions.entryLevels || "",
      instructions: admissions.instructions || "",
      contactName: admissions.contactName || "",
      contactPhone: admissions.contactPhone || "",
      contactEmail: admissions.contactEmail || "",
      applicationUrl: admissions.applicationUrl || "",
      openingDate: admissions.openingDate || "",
      closingDate: admissions.closingDate || "",
      enquiryEmail: admissions.enquiryEmail || "",
      enquiryPhone: admissions.enquiryPhone || "",
      ctaType: admissions.ctaType || "apply",
      ctaLabel: admissions.ctaLabel || "",
      ctaUrl: admissions.ctaUrl || "",
      admissionsOpen: row.admissions_open === 1,
      prospectus: byKind("prospectus") ? adminAsset(byKind("prospectus")) : null,
    },
    social: {
      facebook: social.facebook || "",
      instagram: social.instagram || "",
      linkedin: social.linkedin || "",
      youtube: social.youtube || "",
      tiktok: social.tiktok || "",
      x: social.x || "",
      whatsapp: social.whatsapp || "",
      otherLinks: Array.isArray(social.otherLinks) ? social.otherLinks : [],
    },
    page: {
      status: row.public_page_status || "draft",
      isPublicListing: row.is_public_listing === 1,
      sections: orderedSections,
      hiddenSections,
      sectionLabels: SECTION_LABELS,
      publishedAt: page.publishedAt || null,
      reviewReason: row.listing_review === "declined" ? row.listing_review_reason || null : null,
      customDomain: row.custom_domain || null,
    },
    media: media.map(adminAsset),
    publicUrl: `/schools/${row.slug}`,
    completeness: Math.round((completed / checklist.length) * 100),
    checklist,
    updatedAt: row.profile_updated_at || row.updated_at || null,
  };
}

async function loadProfile(c: any, tenantId: string) {
  const row = await first<any>(c.env.DB, "SELECT * FROM tenants WHERE id = ?", [tenantId]);
  if (!row) return null;
  return buildProfile(row, await loadMedia(c.env.DB, tenantId));
}

// ---------------------------------------------------------------------------
// Profile read / update
// ---------------------------------------------------------------------------
app.get("/profile", async (c) => {
  const t = c.get("tenant")!;
  const profile = await loadProfile(c, t.tenantId);
  if (!profile) return c.json({ error: "not found" }, 404);

  // Existing tenant records used to populate academic selectors. Internal
  // class lists and private records are not returned unless they already exist
  // in the school's own workspace.
  const [classes, subjects, departments, frameworks, courses] = await Promise.all([
    all<any>(c.env.DB, "SELECT name, level FROM classes WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
    all<any>(c.env.DB, "SELECT name, code FROM subjects WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
    all<any>(c.env.DB, "SELECT name FROM departments WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
    all<any>(
      c.env.DB,
      `SELECT DISTINCT f.name, f.version
         FROM school_curriculum_maps m
         JOIN curriculum_frameworks f ON f.id = m.framework_id
        WHERE m.tenant_id = ?
        ORDER BY f.name`,
      [t.tenantId],
    ),
    all<any>(c.env.DB, "SELECT title, is_public FROM courses WHERE tenant_id = ? ORDER BY title", [t.tenantId]),
  ]);

  return c.json({
    profile,
    sources: {
      classes: classes.map((r) => r.name).filter(Boolean),
      classLevels: [...new Set(classes.map((r) => r.level).filter(Boolean))],
      subjects: subjects.map((r) => r.name).filter(Boolean),
      departments: departments.map((r) => r.name).filter(Boolean),
      curricula: frameworks.map((r) => (r.version ? `${r.name} (${r.version})` : r.name)).filter(Boolean),
      courses: courses.map((r) => ({ title: r.title, isPublic: r.is_public === 1 })),
    },
    fonts: Object.keys(ALLOWED_FONTS),
    institutionTypes: ALLOWED_INSTITUTION_TYPES,
    categories: ALLOWED_CATEGORIES,
    ownershipTypes: ALLOWED_OWNERSHIP,
  });
});

/** A page approved under one name must not quietly become another school. */
async function flagWhenApproved(c: any, reason: "name_changed" | "address_changed", detail: string) {
  const t = c.get("tenant")!;
  const row = await first<any>(c.env.DB, "SELECT listing_review FROM tenants WHERE id = ?", [t.tenantId]);
  if (row?.listing_review === "approved") await flagSignup(c.env.DB, c.get("user")!.id, t.tenantId, reason, detail);
}

app.put("/profile", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid input" }, 400);

  const existing = await first<any>(c.env.DB, "SELECT * FROM tenants WHERE id = ?", [t.tenantId]);
  if (!existing) return c.json({ error: "not found" }, 404);
  if (body.expectedUpdatedAt && existing.profile_updated_at && body.expectedUpdatedAt !== existing.profile_updated_at) {
    return c.json({ error: "This profile was updated in another session. Reload the page before saving again.", code: "conflict" }, 409);
  }

  const g = body.general && typeof body.general === "object" ? body.general : {};
  const b = body.branding && typeof body.branding === "object" ? body.branding : {};
  const a = body.about && typeof body.about === "object" ? body.about : {};
  const ac = body.academics && typeof body.academics === "object" ? body.academics : {};
  const ad = body.admissions && typeof body.admissions === "object" ? body.admissions : {};
  const s = body.social && typeof body.social === "object" ? body.social : {};
  const p = body.page && typeof body.page === "object" ? body.page : {};

  const name = text(g.name ?? existing.name, 160);
  if (!name || name.length < 2) return c.json({ error: "Official institution name is required." }, 400);
  const institutionType = text(g.institutionType ?? existing.institution_type, 40) || "other";
  if (!ALLOWED_INSTITUTION_TYPES.includes(institutionType)) return c.json({ error: "Unsupported institution type." }, 400);
  const category = text(g.institutionCategory ?? existing.institution_category, 50) || "school";
  if (!ALLOWED_CATEGORIES.includes(category)) return c.json({ error: "Unsupported institution category." }, 400);
  const ownership = text(g.ownershipCategory ?? existing.ownership_category, 40) || null;
  if (ownership && !ALLOWED_OWNERSHIP.includes(ownership)) return c.json({ error: "Unsupported ownership category." }, 400);
  const operatingStatus = text(g.operatingStatus ?? existing.operating_status, 30) || "operating";
  if (!ALLOWED_STATUS.includes(operatingStatus)) return c.json({ error: "Unsupported operating status." }, 400);
  const year = g.yearEstablished === "" || g.yearEstablished == null ? null : Number(g.yearEstablished);
  if (year !== null && (!Number.isInteger(year) || year < 1000 || year > 2200)) {
    return c.json({ error: "Year established must be a four-digit year." }, 400);
  }
  const website = text(g.website, 300);
  if (website && !safePublicUrl(website)) return c.json({ error: "Website must be a valid http(s) URL." }, 400);
  const email = text(g.officialEmail, 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: "Official email is not valid." }, 400);

  // Brand contrast checks: primary and secondary colours must carry white
  // text legibly; the accent is used with dark text.
  const primary = normalizeHexColour(b.primaryColor ?? existing.brand_primary, "#092C70");
  const secondary = normalizeHexColour(b.secondaryColor ?? existing.brand_secondary, "#0753C8");
  const accent = normalizeHexColour(b.accentColor ?? existing.brand_accent, "#F9B900");
  if (contrastRatio(primary, "#FFFFFF") < 4.5) return c.json({ error: "Primary colour is too light for white button text. Choose a darker colour." }, 400);
  if (contrastRatio(secondary, "#FFFFFF") < 3.0) return c.json({ error: "Secondary colour needs more contrast against white text." }, 400);
  if (contrastRatio(accent, "#17243B") < 4.5) return c.json({ error: "Accent colour needs more contrast against dark text." }, 400);
  const fontPreference = text(b.fontPreference ?? existing.font_preference, 30) || "manrope";
  if (!ALLOWED_FONTS[fontPreference]) return c.json({ error: "Unsupported font choice." }, 400);
  const logoPresentation = text(b.logoPresentation ?? existing.logo_presentation, 20) || "left";
  if (!["left", "center"].includes(logoPresentation)) return c.json({ error: "Unsupported logo presentation." }, 400);
  const headerStyle = text(b.headerStyle ?? existing.header_style, 20) || "light";
  if (!["light", "dark", "brand"].includes(headerStyle)) return c.json({ error: "Unsupported header style." }, 400);

  const about = {
    shortIntro: text(a.shortIntro, 600) || "",
    fullDescription: sanitizeRichText(a.fullDescription),
    history: sanitizeRichText(a.history),
    foundingStory: sanitizeRichText(a.foundingStory),
    mission: sanitizeRichText(a.mission, 4000),
    vision: sanitizeRichText(a.vision, 4000),
    coreValues: sanitizeRichText(a.coreValues, 4000),
    educationalPhilosophy: sanitizeRichText(a.educationalPhilosophy),
    facilities: sanitizeRichText(a.facilities, 5000),
    leadershipIntro: sanitizeRichText(a.leadershipIntro, 6000),
    welcomeMessage: sanitizeRichText(a.welcomeMessage, 8000),
  };

  const academics = {
    educationLevels: list(ac.educationLevels),
    curriculum: text(ac.curriculum, 300) || "",
    departments: list(ac.departments),
    subjects: list(ac.subjects),
    examinations: text(ac.examinations, 300) || "",
    programmes: list(ac.programmes),
    qualifications: list(ac.qualifications),
    studyModes: list(ac.studyModes),
    faculties: list(ac.faculties),
    trades: list(ac.trades),
    clinicalSpecializations: list(ac.clinicalSpecializations),
    showOfferings: ac.showOfferings !== false,
  };

  const applicationUrl = text(ad.applicationUrl, 300);
  if (applicationUrl && !safePublicUrl(applicationUrl)) return c.json({ error: "Application URL must be a valid http(s) URL." }, 400);
  const ctaUrl = text(ad.ctaUrl, 300);
  if (ctaUrl && !safePublicUrl(ctaUrl)) return c.json({ error: "Call-to-action URL must be a valid http(s) URL." }, 400);
  const admissionEmail = text(ad.contactEmail, 254);
  if (admissionEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admissionEmail)) return c.json({ error: "Admissions email is not valid." }, 400);
  const enquiryEmail = text(ad.enquiryEmail, 254);
  if (enquiryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enquiryEmail)) return c.json({ error: "Enquiry email is not valid." }, 400);
  const ctaType = text(ad.ctaType, 30) || "apply";
  if (!["apply", "request_info", "contact_admissions", "visit", "none"].includes(ctaType)) {
    return c.json({ error: "Unsupported call-to-action." }, 400);
  }
  const admissions = {
    intro: sanitizeRichText(ad.intro, 5000),
    requirements: sanitizeRichText(ad.requirements, 5000),
    entryLevels: text(ad.entryLevels, 300) || "",
    instructions: sanitizeRichText(ad.instructions, 6000),
    contactName: text(ad.contactName, 120) || "",
    contactPhone: text(ad.contactPhone, 40) || "",
    contactEmail: admissionEmail || "",
    applicationUrl: applicationUrl || "",
    openingDate: dateValue(ad.openingDate) || "",
    closingDate: dateValue(ad.closingDate) || "",
    enquiryEmail: enquiryEmail || "",
    enquiryPhone: text(ad.enquiryPhone, 40) || "",
    ctaType,
    ctaLabel: text(ad.ctaLabel, 60) || "",
    ctaUrl: ctaUrl || "",
  };

  const socialKeys = ["facebook", "instagram", "linkedin", "youtube", "tiktok", "x", "whatsapp"] as const;
  const social: Record<string, any> = {};
  for (const key of socialKeys) {
    const raw = text(s[key], 300);
    if (raw) {
      const url = safePublicUrl(raw);
      if (!url) return c.json({ error: `${key[0].toUpperCase() + key.slice(1)} link must be a valid http(s) URL.` }, 400);
      social[key] = url;
    } else {
      social[key] = "";
    }
  }
  social.otherLinks = Array.isArray(s.otherLinks)
    ? s.otherLinks.slice(0, 12).map((item: any) => {
        const label = text(item?.label, 80);
        const url = safePublicUrl(item?.url);
        return label && url ? { label, url } : null;
      }).filter(Boolean)
    : [];

  const requestedSections = Array.isArray(p.sections)
    ? p.sections.filter((x: string) => (ALLOWED_SECTIONS as readonly string[]).includes(x))
    : jsonParse<any>(existing.public_page_json, {}).sections;
  const sections = [...new Set([...(requestedSections || []), ...ALLOWED_SECTIONS])];
  const hiddenSections = Array.isArray(p.hiddenSections)
    ? [...new Set(p.hiddenSections.filter((x: string) => (ALLOWED_SECTIONS as readonly string[]).includes(x)))]
    : jsonParse<any>(existing.public_page_json, {}).hiddenSections || [];
  const existingPage = jsonParse<any>(existing.public_page_json, {});
  const pageJson = { ...existingPage, sections, hiddenSections };

  const now = new Date().toISOString();
  await run(
    c.env.DB,
    `UPDATE tenants SET
       name=?, short_name=?, registration_number=?, institution_category=?, institution_type=?,
       public_country=?, public_region=?, public_district=?, municipality=?,
       physical_address=?, public_address=?, postal_address=?,
       official_phone=?, public_contact_phone=?, alt_phone=?,
       official_email=?, public_contact_email=?, website=?, year_established=?, ownership_category=?, operating_status=?,
       brand_tagline=?, brand_motto=?, brand_primary=?, brand_secondary=?, brand_accent=?,
       font_preference=?, logo_presentation=?, header_style=?,
       public_description=?, about_json=?, academic_profile_json=?, admissions_profile_json=?, social_links_json=?,
       admissions_open=?, public_page_json=?, profile_updated_at=?, updated_at=?
     WHERE id=?`,
    [
      name, text(g.shortName, 80), text(g.registrationNumber, 80), category, institutionType,
      text(g.country, 100), text(g.region, 100), text(g.district, 100), text(g.municipality, 100),
      text(g.physicalAddress, 300), text(g.physicalAddress, 300) || existing.public_address || null, text(g.postalAddress, 120),
      text(g.officialPhone, 40), text(g.officialPhone, 40) || existing.public_contact_phone || null, text(g.altPhone, 40),
      email, email || existing.public_contact_email || null, website || null, year, ownership, operatingStatus,
      text(b.tagline, 160), text(b.motto, 200), primary, secondary, accent,
      fontPreference, logoPresentation, headerStyle,
      about.shortIntro || existing.public_description || null, JSON.stringify(about), JSON.stringify(academics), JSON.stringify(admissions), JSON.stringify(social),
      ad.admissionsOpen === undefined ? existing.admissions_open : ad.admissionsOpen ? 1 : 0,
      JSON.stringify(pageJson), now, now, t.tenantId,
    ],
  );

  await audit(c.env, {
    tenantId: t.tenantId,
    actorUserId: user.id,
    action: "tenant.institution_profile_updated",
    targetType: "tenant",
    targetId: t.tenantId,
    metadata: { fields: Object.keys(body).filter((k) => k !== "expectedUpdatedAt") },
  });
  if (name !== existing.name) await flagWhenApproved(c, "name_changed", `${existing.name} → ${name}`);

  const profile = await loadProfile(c, t.tenantId);
  return c.json({ ok: true, profile });
});

// Safe slug change for the public page URL.
app.post("/slug", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const slug = String(body?.slug || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  if (!slug || slug.length < 3) return c.json({ error: "Use at least 3 letters or numbers for the page address." }, 400);
  if (isReserved(slug)) return c.json({ error: "That page address is reserved." }, 400);
  const taken = await first(c.env.DB, "SELECT id FROM tenants WHERE slug = ? AND id <> ?", [slug, t.tenantId]);
  if (taken) return c.json({ error: "That page address is already in use." }, 409);
  await run(c.env.DB, "UPDATE tenants SET slug = ?, updated_at = ? WHERE id = ?", [slug, new Date().toISOString(), t.tenantId]);
  if (slug !== t.slug) await flagWhenApproved(c, "address_changed", `${t.slug} → ${slug}`);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.slug_changed", targetType: "tenant", targetId: t.tenantId, metadata: { from: t.slug, to: slug } });
  return c.json({ ok: true, slug });
});

// Publish / unpublish / draft state
app.post("/publish", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const row = await first<any>(c.env.DB, "SELECT * FROM tenants WHERE id = ?", [t.tenantId]);
  if (!row) return c.json({ error: "not found" }, 404);
  if (!row.name || !row.institution_type || !row.public_country) {
    return c.json({ error: "Complete the institution name, type and country before publishing.", code: "incomplete" }, 422);
  }
  const status = await requestListing(c.env.DB, t.tenantId);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: status === "published" ? "tenant.public_page_published" : "tenant.public_page_review_requested", targetType: "tenant", targetId: t.tenantId });
  return c.json({ ok: true, status });
});

app.post("/unpublish", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  await withdrawListing(c.env.DB, t.tenantId);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.public_page_unpublished", targetType: "tenant", targetId: t.tenantId });
  return c.json({ ok: true, status: "unpublished" });
});

// ---------------------------------------------------------------------------
// Secure public media management (tenant scoped, stored in R2)
// ---------------------------------------------------------------------------
export function magicMatches(mime: string, bytes: Uint8Array): boolean {
  if (mime === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/webp") {
    return bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  if (mime === "application/pdf") return bytes.length > 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  return false;
}

function parseSvg(bytes: Uint8Array): string | null {
  try {
    let textValue = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    const trimmed = textValue.trim();
    if (!/^(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(trimmed)) return null;
    if (trimmed.length > 1_000_000) return null;
    textValue = trimmed
      .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<style[\s\S]*?<\/style\s*>/gi, "")
      .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
      .replace(/<(iframe|object|embed|use)[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, "")
      .replace(/javascript:/gi, "");
    if (/<script|<foreignObject|\son[a-z]+\s*=/i.test(textValue)) return null;
    return textValue;
  } catch {
    return null;
  }
}

function readImageDimensions(mime: string, bytes: Uint8Array): { width: number; height: number } | null {
  try {
    if (mime === "image/png" && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (mime === "image/jpeg") {
      let i = 2;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: view.getUint16(i + 7), height: view.getUint16(i + 5) };
        }
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const len = view.getUint16(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch { /* fall through */ }
  return null;
}

app.get("/media", async (c) => {
  const t = c.get("tenant")!;
  return c.json({ media: (await loadMedia(c.env.DB, t.tenantId)).map(adminAsset) });
});

app.post("/media", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "multipart form data required" }, 400);
  const file = form.get("file") as unknown as File | null;
  if (!file || typeof file.arrayBuffer !== "function") return c.json({ error: "file required" }, 400);
  const kind = String(form.get("kind") || "");
  if (!MEDIA_KINDS.has(kind)) return c.json({ error: "unsupported media kind" }, 400);

  const declared = String(file.type || "").toLowerCase();
  const isSvg = declared === "image/svg+xml";
  const allowed = kind === "prospectus"
    ? ["application/pdf"]
    : ["image/jpeg", "image/png", "image/webp", "image/svg+xml"];
  if (!allowed.includes(declared)) return c.json({ error: kind === "prospectus" ? "Prospectus must be a PDF file." : "Use a JPEG, PNG, WebP or SVG image." }, 415);
  const maxBytes = kind === "prospectus" ? 8 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size <= 0) return c.json({ error: "The file is empty." }, 400);
  if (file.size > maxBytes) return c.json({ error: `File exceeds the ${kind === "prospectus" ? "8MB" : "5MB"} limit.` }, 413);

  const originalBytes = new Uint8Array(await file.arrayBuffer());
  let bytes: Uint8Array | BodyInit = originalBytes;
  if (isSvg) {
    const sanitized = parseSvg(originalBytes);
    if (!sanitized) return c.json({ error: "SVG file is not safe or not valid." }, 400);
    bytes = sanitized;
  } else if (!magicMatches(declared, originalBytes)) {
    return c.json({ error: "File contents do not match its type." }, 400);
  }

  const providedWidth = Number(form.get("width") || 0);
  const providedHeight = Number(form.get("height") || 0);
  const parsedDims = isSvg || kind === "prospectus" ? null : readImageDimensions(declared, originalBytes);
  const width = parsedDims?.width || (Number.isFinite(providedWidth) && providedWidth > 0 ? Math.round(providedWidth) : null);
  const height = parsedDims?.height || (Number.isFinite(providedHeight) && providedHeight > 0 ? Math.round(providedHeight) : null);
  if (width && height && (width > 12000 || height > 12000)) return c.json({ error: "Image dimensions exceed the 12000px limit." }, 400);
  if (width && height && width * height > 64_000_000) return c.json({ error: "Image is too large in pixel area." }, 400);

  const ext = isSvg ? "svg" : declared === "image/jpeg" ? "jpg" : declared === "image/png" ? "png" : declared === "image/webp" ? "webp" : "pdf";
  const id = newId("med");
  const r2Key = `tenants/${t.tenantId}/public-media/${id}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const isGallery = kind === "gallery";
  const isCover = form.get("isCover") === "true" || form.get("isCover") === "1";
  const category = text(form.get("category"), 80);
  const caption = text(form.get("caption"), 300);
  const description = text(form.get("description"), 1000);
  const altText = text(form.get("altText"), 250) || caption || null;
  const now = new Date().toISOString();

  // Replace single-instance brand assets and prospectus safely.
  if (!isGallery) {
    const old = await all<any>(c.env.DB, "SELECT id, r2_key FROM tenant_media_assets WHERE tenant_id = ? AND kind = ?", [t.tenantId, kind]);
    for (const item of old) {
      await c.env.FILES.delete(item.r2_key).catch(() => {});
      await run(c.env.DB, "DELETE FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, item.id]);
    }
  }
  if (isGallery && isCover) {
    await run(c.env.DB, "UPDATE tenant_media_assets SET is_cover = 0 WHERE tenant_id = ? AND kind = 'gallery'", [t.tenantId]);
  }
  let sortOrder = 0;
  if (isGallery) {
    const max = await first<any>(c.env.DB, "SELECT COALESCE(MAX(sort_order), -1) AS m FROM tenant_media_assets WHERE tenant_id = ? AND kind = 'gallery'", [t.tenantId]);
    sortOrder = Number(max?.m ?? -1) + 1;
  }

  await c.env.FILES.put(r2Key, bytes, {
    httpMetadata: { contentType: declared, cacheControl: "public, max-age=31536000, immutable" },
    customMetadata: { tenantId: t.tenantId, kind, assetId: id },
  });
  await run(
    c.env.DB,
    `INSERT INTO tenant_media_assets
       (id, tenant_id, kind, r2_key, file_name, mime_type, size_bytes, width, height, category, caption, description, alt_text, sort_order, is_cover, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, t.tenantId, kind, r2Key, text(file.name, 180) || `upload.${ext}`, declared, file.size, width, height, category, caption, description, altText, sortOrder, isCover ? 1 : 0, user.id, now, now],
  );
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.media_uploaded", targetType: "tenant_media_asset", targetId: id, metadata: { kind, mime: declared, size: file.size } });
  const row = await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, id]);
  return c.json({ asset: adminAsset(row) }, 201);
});

// Authenticated media preview (works for drafts and private uploads in the wizard).
app.get("/media/:id", async (c) => {
  const t = c.get("tenant")!;
  const asset = await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  // Every member sees the logo; drafts and other uploads need the profile permission.
  if (!asset || (asset.kind !== "logo" && !can(c.get("access"), "tenant.read"))) return c.json({ error: "not found" }, 404);
  const obj = await c.env.FILES.get(asset.r2_key);
  if (!obj) return c.json({ error: "not found" }, 404);
  return streamAsset(asset, obj, false);
});

app.patch("/media/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const asset = await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!asset) return c.json({ error: "not found" }, 404);
  const body = await c.req.json().catch(() => null) || {};
  const category = body.category === undefined ? asset.category : text(body.category, 80);
  const caption = body.caption === undefined ? asset.caption : text(body.caption, 300);
  const description = body.description === undefined ? asset.description : text(body.description, 1000);
  const altText = body.altText === undefined ? asset.alt_text : text(body.altText, 250);
  let sortOrder = asset.sort_order;
  if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))) sortOrder = Math.max(0, Math.round(Number(body.sortOrder)));
  let isCover = asset.is_cover;
  if (asset.kind === "gallery" && body.isCover !== undefined) {
    isCover = body.isCover ? 1 : 0;
    if (isCover) await run(c.env.DB, "UPDATE tenant_media_assets SET is_cover = 0 WHERE tenant_id = ? AND kind = 'gallery' AND id <> ?", [t.tenantId, asset.id]);
  }
  await run(
    c.env.DB,
    "UPDATE tenant_media_assets SET category=?, caption=?, description=?, alt_text=?, sort_order=?, is_cover=?, updated_at=? WHERE tenant_id=? AND id=?",
    [category, caption, description, altText, sortOrder, isCover, new Date().toISOString(), t.tenantId, asset.id],
  );
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.media_updated", targetType: "tenant_media_asset", targetId: asset.id });
  const row = await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, asset.id]);
  return c.json({ asset: adminAsset(row) });
});

app.post("/media/reorder", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: any) => typeof x === "string") : [];
  if (!ids.length) return c.json({ error: "ids required" }, 400);
  const owned = await all<any>(c.env.DB, "SELECT id FROM tenant_media_assets WHERE tenant_id = ? AND kind = 'gallery'", [t.tenantId]);
  const allowed = new Set(owned.map((r) => r.id));
  const now = new Date().toISOString();
  let order = 0;
  for (const id of ids) {
    if (!allowed.has(id)) continue;
    await run(c.env.DB, "UPDATE tenant_media_assets SET sort_order = ?, updated_at = ? WHERE tenant_id = ? AND id = ?", [order++, now, t.tenantId, id]);
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.media_reordered", targetType: "tenant", targetId: t.tenantId });
  return c.json({ ok: true });
});

app.delete("/media/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = requireRole("owner", "admin")(c); if (r) return r;
  const asset = await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!asset) return c.json({ error: "not found" }, 404);
  await c.env.FILES.delete(asset.r2_key).catch(() => {});
  await run(c.env.DB, "DELETE FROM tenant_media_assets WHERE tenant_id = ? AND id = ?", [t.tenantId, asset.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.media_deleted", targetType: "tenant_media_asset", targetId: asset.id, metadata: { kind: asset.kind } });
  return c.json({ ok: true });
});

function streamAsset(asset: any, obj: any, isPublic: boolean): Response {
  const headers = new Headers({
    "Content-Type": asset.mime_type,
    "X-Content-Type-Options": "nosniff",
    "Content-Length": String(asset.size_bytes ?? obj.size ?? 0),
    "Cache-Control": isPublic ? "public, max-age=86400" : "private, max-age=300",
  });
  if (asset.kind === "prospectus") {
    headers.set("Content-Disposition", `attachment; filename="${(asset.file_name || "prospectus.pdf").replace(/[^a-zA-Z0-9._-]/g, "_")}"`);
  } else {
    headers.set("Content-Disposition", "inline");
  }
  if (asset.mime_type === "image/svg+xml") {
    headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  return new Response(obj.body, { headers });
}

export { buildProfile, streamAsset };
export default app;
