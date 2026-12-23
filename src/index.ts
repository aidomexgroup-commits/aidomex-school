import { Hono } from "hono";
import type { Env, AppVariables } from "./types";
import { tenantMiddleware } from "./middleware/tenant";
import { authMiddleware } from "./middleware/auth";
import { accessControl } from "./middleware/access-control";
import { sendDepartmentEmail, sendInvitationEmail, sendAccessUpdate, sendAccountNotice, sendMonitorAlert, sendSecurityNotice, sendSupportEmail, sendWelcomeEmail } from "./lib/email";
import { all, first } from "./lib/db";
import { handleInboundEmail, departmentNotifyEmails } from "./lib/school-mail";

import accessRoutes from "./routes/access";
import authRoutes from "./routes/auth";
import schoolRoutes from "./routes/schools";
import studentRoutes from "./routes/students";
import guardianRoutes from "./routes/guardians";
import attendanceRoutes from "./routes/attendance";
import feeRoutes from "./routes/fees";
import paymentRoutes from "./routes/payments";
import commandRoutes from "./routes/command";
import commandTicketRoutes from "./routes/command_tickets";
import moderationRoutes, { accountNotices, appeals } from "./routes/moderation";
import monitoringRoutes, { publicRum } from "./routes/monitoring";
import { checkLimits, deleteOld } from "./lib/monitoring";
import overviewRoutes from "./routes/command_overview";
import peopleRoutes from "./routes/people";
import supportRoutes, { visitorSupport } from "./routes/support";
import { loadPlatform } from "./lib/platform";
import platformRoutes from "./routes/platform";
import admissionRoutes from "./routes/admissions";
import curriculumRoutes from "./routes/curriculum";
import portalRoutes from "./routes/portals";
import teacherRoutes from "./routes/teacher";
import orgRoutes from "./routes/org";
import academicRoutes from "./routes/academic";
import operationsRoutes from "./routes/operations";
import operationsExtRoutes from "./routes/operations_ext";
import financeRoutes from "./routes/finance";
import communicationRoutes from "./routes/communication";
import analyticsRoutes from "./routes/analytics";
import lmsRoutes from "./routes/lms";
import gradingRoutes from "./routes/grading";
import onboardingRoutes from "./routes/onboarding";
import workforceRoutes from "./routes/workforce";
import mfaRoutes from "./routes/mfa";
import schoolEmailRoutes from "./routes/school_email";
import legalRoutes from "./routes/legal";
import publicRoutes from "./routes/public";
import publicAdmissionsRoutes from "./routes/public_admissions";
import indexNumbersRoutes from "./routes/index_numbers";
import syncRoutes from "./routes/sync";
import institutionRoutes from "./routes/institution";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Baseline security headers for every response (API and SPA).
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
});

app.use("*", tenantMiddleware);
app.use("*", authMiddleware);
// Must stay before every route: it refuses whatever lib/access-policy.ts does not allow.
app.use("/api/*", accessControl);

// health
app.get("/api/health", (c) => c.json({ ok: true, env: c.env.ENVIRONMENT }));

// routes
app.route("/api/access", accessRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/school", schoolRoutes);
app.route("/api/students", studentRoutes);
app.route("/api/guardians", guardianRoutes);
app.route("/api/attendance", attendanceRoutes);
app.route("/api/fees", feeRoutes);
app.route("/api/payments", paymentRoutes);
app.route("/api/platform", platformRoutes);
app.route("/api/command", commandRoutes);
app.route("/api/command", commandTicketRoutes);
app.route("/api/support", supportRoutes);
app.route("/api/public/support", visitorSupport);
app.route("/api/command", moderationRoutes);
app.route("/api/account", accountNotices);
app.route("/api/public/appeals", appeals);
app.route("/api/public/rum", publicRum);
app.route("/api/people", peopleRoutes);
app.route("/api/command", monitoringRoutes);
app.route("/api/command", overviewRoutes);
app.route("/api/admissions", admissionRoutes);
app.route("/api/curriculum", curriculumRoutes);
app.route("/api/portal", portalRoutes);
app.route("/api/teacher", teacherRoutes);
app.route("/api/org", orgRoutes);
app.route("/api/academic", academicRoutes);
app.route("/api/ops", operationsRoutes);
app.route("/api/opsx", operationsExtRoutes);
app.route("/api/finance", financeRoutes);
app.route("/api/comm", communicationRoutes);
app.route("/api/analytics", analyticsRoutes);
app.route("/api/lms", lmsRoutes);
app.route("/api/grading", gradingRoutes);
app.route("/api/index-numbers", indexNumbersRoutes);
app.route("/api/onboarding", onboardingRoutes);
app.route("/api/workforce", workforceRoutes);
app.route("/api/mfa", mfaRoutes);
app.route("/api/school-email", schoolEmailRoutes);
app.route("/api/sync", syncRoutes);
app.route("/api/legal", legalRoutes);
app.route("/api/institution", institutionRoutes);
app.route("/api/public", publicRoutes);
app.route("/api/public/admissions", publicAdmissionsRoutes);

// 404 for api
app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

// Sitemap: published institutions only.
app.get("/sitemap.xml", async (c) => {
  const base = appUrl(c.env);
  const results = await all<any>(
    c.env.DB,
    "SELECT slug, updated_at FROM tenants WHERE is_public_listing = 1 AND public_page_status = 'published' AND status NOT IN ('suspended','cancelled') ORDER BY updated_at DESC LIMIT 5000",
  );
  const urls = [
    `<url><loc>${base}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${base}/schools</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`,
    ...results.map((r) => `<url><loc>${base}/schools/${encodeURIComponent(r.slug)}</loc><lastmod>${String(r.updated_at || "").slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`),
  ].join("");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
});

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Injects per-institution SEO metadata into the SPA shell for published pages. */
async function injectInstitutionHead(html: string, env: Env, slug: string, origin: string): Promise<string> {
  const row = await first<any>(
    env.DB,
    "SELECT * FROM tenants WHERE slug = ? AND is_public_listing = 1 AND public_page_status = 'published' AND status NOT IN ('suspended','cancelled')",
    [slug],
  );
  if (!row) {
    return html
      .replace(/<title>[\s\S]*?<\/title>/, "<title>Institution page not found — BIG SCHOOLS</title>")
      .replace("</head>", `<meta name="robots" content="noindex, nofollow" />\n</head>`);
  }
  const about = (() => { try { return JSON.parse(row.about_json || "{}"); } catch { return {}; } })();
  const name = row.name || "Institution";
  const description = String(about.shortIntro || row.public_description || row.brand_tagline || `Learn more about ${name} on BIG SCHOOLS.`).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  const canonical = `${origin}/schools/${encodeURIComponent(row.slug)}`;
  const assets = await all<any>(
    env.DB,
    "SELECT id, kind FROM tenant_media_assets WHERE tenant_id = ? AND kind IN ('cover','logo') ORDER BY CASE WHEN kind = 'cover' THEN 0 ELSE 1 END",
    [row.id],
  );
  const imageAsset = assets[0];
  const image = imageAsset ? `${origin}/api/public/media/${imageAsset.id}` : `${origin}/assets/approved/approved-campus-1280.webp`;
  const type = ["university", "college", "tertiary"].includes(row.institution_type) ? "CollegeOrUniversity" : "EducationalOrganization";
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": type,
    name,
    url: canonical,
    description,
    image,
    logo: assets.find((a: any) => a.kind === "logo") ? `${origin}/api/public/media/${assets.find((a: any) => a.kind === "logo").id}` : undefined,
    address: [row.physical_address, row.public_district, row.public_region, row.public_country].filter(Boolean).join(", ") || undefined,
    telephone: row.official_phone || row.public_contact_phone || undefined,
    email: row.official_email || row.public_contact_email || undefined,
  }).replace(/</g, "\\u003c");
  const titleTag = `<title>${escapeHtml(name)} — ${escapeHtml(String(row.institution_category || row.institution_type || "Institution").replace(/_/g, " "))} | BIG SCHOOLS</title>`;
  const headTags = [
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(name)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(name)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(name)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<script type="application/ld+json" id="institution-jsonld">${ld}</script>`,
  ].join("\n    ");
  return html
    .replace(/<title>[\s\S]*?<\/title>/, titleTag)
    .replace(/<link rel="canonical"[^>]*>/, "")
    .replace(/<meta\s+name="description"[\s\S]*?\/>/, "")
    .replace(/<meta\s+property="og:(title|description|type|url|site_name|image)"[\s\S]*?\/>/g, "")
    .replace(/<meta\s+name="twitter:(card|title|description|image)"[\s\S]*?\/>/g, "")
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace("</head>", `${headTags}\n  </head>`);
}

/**
 * Pages of the command center. wrangler.jsonc sends these addresses here before
 * the static files. Without an open session only the sign-in page is served.
 */
const COMMAND_CSP = [
  "default-src 'self'", "script-src 'self' https://challenges.cloudflare.com", "frame-src https://challenges.cloudflare.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
app.on("GET", ["/command", "/command/*"], async (c) => {
  const url = new URL(c.req.url);
  const signIn = /^\/command\/sign-in\/?$/.test(url.pathname);
  const allowed = signIn || !!(await loadPlatform(c));
  const page = allowed ? await (c.env as any).ASSETS?.fetch(new Request(url.origin + "/", c.req.raw)) : null;
  const res = !allowed
    ? c.redirect(`/command/sign-in?next=${encodeURIComponent(url.pathname)}`, 302)
    : page ? new Response(page.body, page) : c.text("Frontend not built.", 200);
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("Content-Security-Policy", COMMAND_CSP);
  return res;
});

// static assets fallback
app.get("*", async (c) => {
  // @ts-ignore
  const assets = c.env.ASSETS;
  if (assets) {
    const res = await assets.fetch(c.req.raw);
    if (res.status !== 404) {
      const path = new URL(c.req.url).pathname;
      const match = /^\/schools\/([^/]+)\/?$/.exec(path);
      if (match && c.req.method === "GET" && (res.headers.get("content-type") || "").includes("text/html")) {
        try {
          const html = await injectInstitutionHead(await res.text(), c.env, decodeURIComponent(match[1]), appUrl(c.env));
          return new Response(html, { status: res.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" } });
        } catch { /* fall through to the original SPA response */ }
      }
      return res;
    }
  }
  return c.text("BIG SCHOOLS API running. Frontend not built.", 200);
});

function appUrl(env: Env): string {
  return (env.APP_URL || "https://www.bigschools.space").replace(/\/$/, "");
}

/**
 * Dispatches queued notifications through the email provider.
 *
 * Messages may contain one-time invitation links, so the body is never logged.
 * Failures are retried by the queue and logged by type only.
 */
async function dispatchNotification(env: Env, body: any): Promise<void> {
  switch (body?.type) {
    case "staff_invitation":
      await sendInvitationEmail(env, {
        to: body.email,
        schoolName: body.schoolName,
        inviterName: body.inviterName,
        roleName: body.roleName,
        acceptUrl: `${appUrl(env)}/accept-invitation?token=${encodeURIComponent(body.token || "")}`,
        expiresAt: body.expiresAt,
      });
      return;
    case "monitor_alert":
      await sendMonitorAlert(env, { to: body.to, measure: body.measure, value: body.value, max: body.max, views: body.views, url: `${appUrl(env)}/command/monitoring` });
      return;
    case "access_update":
      await sendAccessUpdate(env, { to: body.to, kind: body.kind, schoolName: body.schoolName, url: `${appUrl(env)}${body.path}` });
      return;
    case "security_notice":
      await sendSecurityNotice(env, { to: body.to, kind: body.kind, url: `${appUrl(env)}/contact` });
      return;
    case "account_notice":
      await sendAccountNotice(env, { to: body.to, about: body.about, kind: body.kind, url: `${appUrl(env)}${body.path}` });
      return;
    case "support_update":
      await sendSupportEmail(env, { to: body.to, kind: body.kind, number: body.number, url: `${appUrl(env)}${body.path}` });
      return;
    case "welcome":
      await sendWelcomeEmail(env, body.email, body.name);
      return;
    case "school_email_received": {
      // A departmental mailbox received a message: tell the people responsible
      // for that department (or the school's owners when nobody is assigned).
      const address = await first<any>(
        env.DB,
        "SELECT address, display_name, department_id FROM school_email_addresses WHERE id = ? AND school_id = ?",
        [body.addressId, body.tenantId],
      );
      if (!address || !address.department_id) return;
      const recipients = await departmentNotifyEmails(env.DB, body.tenantId, address.department_id);
      for (const recipient of recipients.slice(0, 5)) {
        await sendDepartmentEmail(env, {
          to: recipient,
          from: { email: address.address, name: address.display_name || "BIG Schools" },
          replyTo: address.address,
          subject: `New message for ${address.address}`,
          text: `A new message was received for ${address.address}.\n\nFrom: ${body.from || "unknown"}\nSubject: ${body.subject || "(no subject)"}\n\nOpen Communications in your school dashboard to read and reply.`,
        });
      }
      return;
    }
    default:
      // Notification types without an email channel are acknowledged as-is.
      return;
  }
}

// Queue consumer
export default {
  fetch: app.fetch,
  /**
   * Cloudflare Email Routing handler for the central domain catch-all. One
   * handler serves every school, so no per-school routing rule or DNS record is
   * created. Unknown identities are rejected at SMTP time.
   */
  async email(message: ForwardableEmailMessage, env: Env) {
    try {
      await handleInboundEmail(message, env);
    } catch (error: any) {
      console.error("inbound email handling failed", { reason: error?.code || error?.message || "unknown" });
      try {
        message.setReject("Temporary failure, please retry");
      } catch {
        /* ignore */
      }
    }
  },
  /** Every 10 minutes: compare the last hour with the limits, and delete old measurements. */
  async scheduled(_event: unknown, env: Env) {
    for (const [name, job] of [["check limits", checkLimits], ["delete old measurements", deleteOld]] as const) {
      try { await job(env); } catch (error: any) { console.error("scheduled work failed", { name, reason: error?.name || "unknown" }); }
    }
  },
  async queue(batch: MessageBatch<any>, env: Env) {
    for (const msg of batch.messages) {
      const body: any = msg.body || {};
      try {
        await dispatchNotification(env, body);
        msg.ack();
      } catch (error: any) {
        console.error("notification dispatch failed", {
          type: body.type || "unknown",
          tenantId: body.tenantId || null,
          reason: error?.code || error?.message || "unknown",
        });
        msg.retry({ delaySeconds: 60 });
      }
    }
  },
};

// Exported for integration tests, which exercise the real router with a fake
// email binding instead of going through the network.
export { app };
