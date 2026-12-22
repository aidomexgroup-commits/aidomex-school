import { Hono } from "hono";
import type { Env, AppVariables } from "./types";
import { tenantMiddleware } from "./middleware/tenant";
import { authMiddleware } from "./middleware/auth";
import { sendDepartmentEmail, sendInvitationEmail, sendWelcomeEmail } from "./lib/email";
import { first } from "./lib/db";
import { handleInboundEmail, departmentNotifyEmails } from "./lib/school-mail";

import authRoutes from "./routes/auth";
import schoolRoutes from "./routes/schools";
import studentRoutes from "./routes/students";
import guardianRoutes from "./routes/guardians";
import attendanceRoutes from "./routes/attendance";
import feeRoutes from "./routes/fees";
import paymentRoutes from "./routes/payments";
import platformRoutes from "./routes/platform";
import admissionRoutes from "./routes/admissions";
import curriculumRoutes from "./routes/curriculum";
import portalRoutes from "./routes/portals";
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

// health
app.get("/api/health", (c) => c.json({ ok: true, env: c.env.ENVIRONMENT }));

// routes
app.route("/api/auth", authRoutes);
app.route("/api/school", schoolRoutes);
app.route("/api/students", studentRoutes);
app.route("/api/guardians", guardianRoutes);
app.route("/api/attendance", attendanceRoutes);
app.route("/api/fees", feeRoutes);
app.route("/api/payments", paymentRoutes);
app.route("/api/platform", platformRoutes);
app.route("/api/admissions", admissionRoutes);
app.route("/api/curriculum", curriculumRoutes);
app.route("/api/portal", portalRoutes);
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
app.route("/api/public", publicRoutes);
app.route("/api/public/admissions", publicAdmissionsRoutes);

// 404 for api
app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

// static assets fallback
app.get("*", async (c) => {
  // @ts-ignore
  const assets = c.env.ASSETS;
  if (assets) {
    const res = await assets.fetch(c.req.raw);
    if (res.status !== 404) return res;
  }
  return c.text("BIG SCHOOLS API running. Frontend not built.", 200);
});

function appUrl(env: Env): string {
  return (env.APP_URL || "https://bigschools.space").replace(/\/$/, "");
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
