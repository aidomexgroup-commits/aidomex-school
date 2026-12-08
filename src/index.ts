import { Hono } from "hono";
import type { Env, AppVariables } from "./types";
import { tenantMiddleware } from "./middleware/tenant";
import { authMiddleware } from "./middleware/auth";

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
app.route("/api/onboarding", onboardingRoutes);
app.route("/api/workforce", workforceRoutes);
app.route("/api/mfa", mfaRoutes);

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

// Queue consumer
export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<any>, env: Env) {
    for (const msg of batch.messages) {
      const body = msg.body;
      console.log("notification", JSON.stringify(body));
      // TODO: dispatch email/SMS via providers
      msg.ack();
    }
  },
};
