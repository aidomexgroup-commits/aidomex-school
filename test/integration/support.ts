import { env, SELF } from "cloudflare:test";
import { createSession } from "../../src/lib/session";

export type TestSession = { token: string; slug: string; email: string };

/**
 * Provisions a school through the deprecated registration endpoint and opens a
 * server-side session for its owner.
 *
 * Registration intentionally no longer returns a token (so the endpoint cannot
 * be used to enumerate accounts), and an integration test cannot read the OTP
 * mailbox delivered through the real EMAIL binding — so the session is created
 * here with the same helper the Worker uses in production.
 */
export async function registerSchool(label = "school"): Promise<TestSession> {
  const email = `t-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`;
  const res = await SELF.fetch("http://localhost/api/auth/register-school", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schoolName: `Test ${label} ${email}`,
      adminName: "Admin",
      email,
      password: "Pass12345!",
      legalAcceptance: {
        accepted: true,
        documents: [
          { id: "terms", version: "1.0" },
          { id: "privacy", version: "1.0" },
          { id: "service_agreement", version: "1.0" },
          { id: "dpa", version: "1.0" },
        ],
      },
    }),
  });
  if (res.status !== 202) throw new Error(`registration failed: ${res.status} ${await res.text()}`);

  const row = await (env as any).DB.prepare(
    `SELECT u.id, u.email, u.full_name, u.is_platform_admin, t.slug
       FROM platform_users u
       JOIN memberships m ON m.user_id = u.id
       JOIN tenants t ON t.id = m.tenant_id
      WHERE lower(u.email) = ?
      LIMIT 1`,
  )
    .bind(email.toLowerCase())
    .first();
  if (!row) throw new Error("registration did not provision a school");

  const session = await createSession(env as any, {
    id: row.id,
    email: row.email,
    fullName: row.full_name || "Admin",
    isPlatformAdmin: !!row.is_platform_admin,
  }, { tenantSlug: row.slug });

  return { token: session.token, slug: row.slug, email };
}
