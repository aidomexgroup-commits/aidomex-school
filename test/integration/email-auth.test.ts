import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";
import { app } from "../../src/index";
import { totp } from "../../src/lib/totp";
import { useKnownInvitationToken } from "./support";

const TEST_SECRET = "integration-test-secret";
const INSTITUTION_LEGAL = {
  accepted: true,
  documents: [
    { id: "terms", version: "1.0" },
    { id: "privacy", version: "1.0" },
    { id: "service_agreement", version: "1.0" },
    { id: "dpa", version: "1.0" },
  ],
};
const USER_LEGAL = {
  accepted: true,
  documents: [
    { id: "terms", version: "1.0" },
    { id: "privacy", version: "1.0" },
  ],
};

type SentEmail = { to: string; from: string; subject: string; html: string; text: string };

/** What a new owner does before the first school page opens. */
async function setUpTwoStep(mailbox: Mailbox, who: { token: string; tenant: { slug: string } }) {
  const at = { token: who.token, tenant: who.tenant.slug };
  const blocked = await call(mailbox, "GET", "/api/students", undefined, at);
  expect(((await blocked.json()) as any).code).toBe("two_step_setup_required");
  const { secret } = (await (await call(mailbox, "POST", "/api/mfa/enroll", {}, at)).json()) as any;
  expect((await call(mailbox, "POST", "/api/mfa/verify", { code: await totp(secret, Math.floor(Date.now() / 30000)) }, at)).status).toBe(200);
}

class Mailbox {
  sent: SentEmail[] = [];
  failWith: { code: string; message: string } | null = null;
  /** Simulates a deployment where the EMAIL binding was never configured. */
  missing = false;

  async send(message: any) {
    if (this.failWith) {
      const error: any = new Error(this.failWith.message);
      error.code = this.failWith.code;
      throw error;
    }
    const to = typeof message.to === "string" ? message.to : message.to?.email;
    const from = typeof message.from === "string" ? message.from : message.from?.email;
    this.sent.push({ to, from, subject: message.subject, html: message.html, text: message.text });
    return { messageId: `msg_${this.sent.length}@test` };
  }

  last(): SentEmail {
    const mail = this.sent[this.sent.length - 1];
    if (!mail) throw new Error("no email was sent");
    return mail;
  }
}

function bindings(mailbox: Mailbox) {
  return {
    DB: env.DB,
    FILES: (env as any).FILES,
    NOTIFICATIONS: { send: async () => {} },
    EMAIL: mailbox.missing ? undefined : (mailbox as any),
    ENVIRONMENT: "staging",
    JWT_ISSUER: "bigschools",
    JWT_SECRET: TEST_SECRET,
    APP_URL: "https://staging.bigschools.space",
  } as any;
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.10.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

async function call(
  mailbox: Mailbox,
  method: string,
  path: string,
  body?: unknown,
  opts: { token?: string; tenant?: string; ip?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "CF-Connecting-IP": opts.ip || nextIp(),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.tenant) headers["X-Tenant-Slug"] = opts.tenant;
  return app.request(
    `http://localhost${path}`,
    {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    },
    bindings(mailbox),
  );
}

let emailCounter = 0;
function uniqueEmail(label = "user"): string {
  emailCounter += 1;
  return `otp-${label}-${Date.now()}-${emailCounter}-${Math.random().toString(36).slice(2, 7)}@example.test`;
}

function codeFrom(mail: SentEmail): string {
  const match = /Your sign-in code: (\d{6})/.exec(mail.text);
  if (!match) throw new Error("no one-time code in the email body");
  return match[1];
}

async function requestCode(mailbox: Mailbox, email: string): Promise<Response> {
  return call(mailbox, "POST", "/api/auth/otp/request", { email });
}

async function signIn(mailbox: Mailbox, email: string, extra: Record<string, unknown> = {}) {
  const requested = await requestCode(mailbox, email);
  expect(requested.status).toBe(200);
  const code = codeFrom(mailbox.last());
  const res = await call(mailbox, "POST", "/api/auth/otp/verify", { email, code, ...extra });
  return { res, code };
}

describe("passwordless email authentication", () => {
  it("delivers a six-digit code without storing or returning the plaintext", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail();

    const res = await requestCode(mailbox, email);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(res.headers.get("cache-control")).toBe("no-store");

    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.last().to).toBe(email);
    expect(mailbox.last().from).toBe("no-reply@bigschools.space");
    expect(mailbox.last().text).toContain("BIG Schools");

    const code = codeFrom(mailbox.last());
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(body)).not.toContain(code);

    const row = await env.DB.prepare(
      "SELECT code_hash, attempts, consumed_at FROM email_otp_challenges WHERE email = ?",
    )
      .bind(email)
      .first<any>();
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.code_hash).not.toContain(code);
    expect(row.consumed_at).toBeNull();
  });

  it("creates a verified account with a session but no roles", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("new");

    const { res } = await signIn(mailbox, email);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.token).toBeTruthy();
    expect(data.isNewUser).toBe(true);
    expect(data.membership).toBeNull();
    expect(data.tenantSlug).toBeNull();

    const me = await call(mailbox, "GET", "/api/auth/me", undefined, { token: data.token });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).user.email).toBe(email);

    const user = await env.DB.prepare(
      "SELECT email_verified_at, password_hash FROM platform_users WHERE email = ?",
    )
      .bind(email)
      .first<any>();
    expect(user.email_verified_at).toBeTruthy();
    // A passwordless account can never satisfy the password route.
    expect(user.password_hash).toBe("!passwordless");

    const memberships = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE u.email = ?",
    )
      .bind(email)
      .first<any>();
    expect(memberships.n).toBe(0);
  });

  it("rejects a replayed code", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("replay");
    const { res, code } = await signIn(mailbox, email);
    expect(res.status).toBe(200);

    const replay = await call(mailbox, "POST", "/api/auth/otp/verify", { email, code });
    expect(replay.status).toBe(401);
    expect(((await replay.json()) as any).error).toMatch(/invalid or expired/i);
  });

  it("rejects an expired code", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("expiry");
    await requestCode(mailbox, email);
    const code = codeFrom(mailbox.last());

    await env.DB.prepare("UPDATE email_otp_challenges SET expires_at = ? WHERE email = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), email)
      .run();

    const res = await call(mailbox, "POST", "/api/auth/otp/verify", { email, code });
    expect(res.status).toBe(401);
  });

  it("locks the challenge after five wrong attempts", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("lock");
    await requestCode(mailbox, email);
    const code = codeFrom(mailbox.last());

    for (let i = 0; i < 5; i++) {
      const wrong = await call(mailbox, "POST", "/api/auth/otp/verify", {
        email,
        code: String(100000 + i),
      });
      expect(wrong.status).toBe(401);
    }

    // The real code no longer works once the attempt budget is spent.
    const afterLock = await call(mailbox, "POST", "/api/auth/otp/verify", { email, code });
    expect(afterLock.status).toBe(401);

    const row = await env.DB.prepare(
      "SELECT attempts, consumed_at FROM email_otp_challenges WHERE email = ?",
    )
      .bind(email)
      .first<any>();
    expect(row.attempts).toBe(5);
    expect(row.consumed_at).toBeTruthy();
  });

  it("enforces the resend cooldown without sending a second email", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("cooldown");

    expect((await requestCode(mailbox, email)).status).toBe(200);
    const second = await requestCode(mailbox, email);
    expect(second.status).toBe(429);
    expect(Number(second.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(mailbox.sent).toHaveLength(1);
  });

  it("rejects malformed requests", async () => {
    const mailbox = new Mailbox();

    expect((await call(mailbox, "POST", "/api/auth/otp/request", { email: "not-an-email" })).status).toBe(400);
    expect((await call(mailbox, "POST", "/api/auth/otp/request", {})).status).toBe(400);
    expect((await call(mailbox, "POST", "/api/auth/otp/request", "{not json")).status).toBe(400);

    const email = uniqueEmail("malformed");
    await requestCode(mailbox, email);
    expect((await call(mailbox, "POST", "/api/auth/otp/verify", { email, code: "12345" })).status).toBe(400);
    expect((await call(mailbox, "POST", "/api/auth/otp/verify", { email, code: "abcdef" })).status).toBe(400);
    expect((await call(mailbox, "POST", "/api/auth/otp/verify", { code: "123456" })).status).toBe(400);
    expect((await call(mailbox, "POST", "/api/auth/otp/verify", null)).status).toBe(400);
  });

  it("returns the same response for known and unknown addresses", async () => {
    const mailbox = new Mailbox();
    const known = uniqueEmail("known");
    await signIn(mailbox, known);

    // Move the earlier request outside the resend cooldown.
    await env.DB.prepare("UPDATE email_otp_challenges SET created_at = ? WHERE email = ?")
      .bind(new Date(Date.now() - 10 * 60 * 1000).toISOString(), known)
      .run();

    const knownRes = await requestCode(mailbox, known);
    const unknownRes = await requestCode(mailbox, uniqueEmail("unknown"));
    expect(knownRes.status).toBe(200);
    expect(unknownRes.status).toBe(200);
    expect(await knownRes.json()).toEqual(await unknownRes.json());
    expect(mailbox.sent.length).toBe(3);
  });

  it("surfaces provider failures as a generic 502 and leaves no usable challenge", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("provider");
    mailbox.failWith = { code: "E_PROVIDER_DOWN", message: "upstream unavailable" };

    const res = await requestCode(mailbox, email);
    expect(res.status).toBe(502);
    const body = (await res.json()) as any;
    expect(body.error).toBe("We could not send your verification email right now. Your registration details have been saved. Please try again.");
    expect(body.code).toBe("email_send_failed");
    expect(JSON.stringify(body)).not.toContain("E_PROVIDER_DOWN");

    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_otp_challenges WHERE email = ?")
      .bind(email)
      .first<any>();
    expect(rows.n).toBe(0);

    // No stale challenge and no resend cooldown after a failed delivery.
    mailbox.failWith = null;
    expect((await requestCode(mailbox, email)).status).toBe(200);
  });

  it("reports a plan-restricted recipient as retryable unavailability, not a crash", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("restricted");
    // Exactly what Cloudflare returns on the free plan for an address that is
    // not a verified destination.
    mailbox.failWith = { code: "E_RECIPIENT_PLAN_RESTRICTED", message: "recipient not verified" };

    const res = await requestCode(mailbox, email);
    expect(res.status).toBe(503);
    const body = (await res.json()) as any;
    expect(body.code).toBe("email_recipient_restricted");
    expect(body.error).toContain("temporarily unavailable");
    expect(JSON.stringify(body)).not.toContain("E_RECIPIENT_PLAN_RESTRICTED");
    expect(JSON.stringify(body)).not.toContain("not verified");

    // No challenge survives, so a later attempt is not blocked by a cooldown.
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_otp_challenges WHERE email = ?")
      .bind(email)
      .first<any>();
    expect(rows.n).toBe(0);

    mailbox.failWith = null;
    expect((await requestCode(mailbox, email)).status).toBe(200);
  });

  it("classifies quota, suppressed and not-ready provider codes accurately", async () => {
    const quotaBox = new Mailbox();
    const quotaEmail = uniqueEmail("quota");
    quotaBox.failWith = { code: "E_DAILY_LIMIT_EXCEEDED", message: "daily limit" };
    const quotaRes = await requestCode(quotaBox, quotaEmail);
    expect(quotaRes.status).toBe(429);
    const quotaBody = (await quotaRes.json()) as any;
    expect(quotaBody.code).toBe("email_rate_limited");
    expect(quotaBody.retryable).toBe(true);
    expect(quotaBody.retryAfter).toBe(60);
    expect(JSON.stringify(quotaBody)).not.toContain("E_DAILY_LIMIT_EXCEEDED");

    const suppressedBox = new Mailbox();
    const suppressedEmail = uniqueEmail("suppressed");
    suppressedBox.failWith = { code: "E_RECIPIENT_SUPPRESSED", message: "suppressed" };
    const suppressedRes = await requestCode(suppressedBox, suppressedEmail);
    expect(suppressedRes.status).toBe(422);
    const suppressedBody = (await suppressedRes.json()) as any;
    expect(suppressedBody.code).toBe("email_recipient_rejected");
    expect(suppressedBody.retryable).toBe(false);
    expect(JSON.stringify(suppressedBody)).not.toContain("E_RECIPIENT_SUPPRESSED");

    const notReadyBox = new Mailbox();
    const notReadyEmail = uniqueEmail("notready");
    notReadyBox.failWith = { code: "E_EMAIL_SENDING_NOT_READY", message: "not ready" };
    const notReadyRes = await requestCode(notReadyBox, notReadyEmail);
    expect(notReadyRes.status).toBe(503);
    const notReadyBody = (await notReadyRes.json()) as any;
    expect(notReadyBody.code).toBe("email_unavailable");
    expect(notReadyBody.retryable).toBe(true);
    expect(JSON.stringify(notReadyBody)).not.toContain("E_EMAIL_SENDING_NOT_READY");
  });

  it("reports a missing EMAIL binding as unavailability", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("nobinding");
    mailbox.missing = true;

    const res = await requestCode(mailbox, email);
    expect(res.status).toBe(503);
    expect(((await res.json()) as any).code).toBe("email_unavailable");
    expect(mailbox.sent.length).toBe(0);
  });

  it("revokes the session on logout", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("logout");
    const { res } = await signIn(mailbox, email);
    const data = (await res.json()) as any;

    expect((await call(mailbox, "GET", "/api/auth/me", undefined, { token: data.token })).status).toBe(200);

    const logout = await call(mailbox, "POST", "/api/auth/logout", {}, { token: data.token });
    expect(logout.status).toBe(200);
    expect((await call(mailbox, "GET", "/api/auth/me", undefined, { token: data.token })).status).toBe(401);

    const session = await env.DB.prepare(
      "SELECT s.revoked_at FROM auth_sessions s JOIN platform_users u ON u.id = s.user_id WHERE u.email = ?",
    )
      .bind(email)
      .first<any>();
    expect(session.revoked_at).toBeTruthy();
  });

  it("accepts a staff invitation for the matching email and grants only the invited role", async () => {
    const mailbox = new Mailbox();

    const ownerEmail = uniqueEmail("owner");
    const ownerSignIn = await signIn(mailbox, ownerEmail);
    const ownerSession = (await ownerSignIn.res.json()) as any;

    const register = await call(
      mailbox,
      "POST",
      "/api/auth/school/register",
      { schoolName: `Invite School ${ownerEmail}`, legalAcceptance: INSTITUTION_LEGAL },
      { token: ownerSession.token },
    );
    expect(register.status).toBe(201);
    const owner = (await register.json()) as any;
    await setUpTwoStep(mailbox, owner);

    const inviteeEmail = uniqueEmail("teacher");
    const invite = await call(
      mailbox,
      "POST",
      "/api/workforce/invitations",
      { email: inviteeEmail, roleCode: "teacher" },
      { token: owner.token, tenant: owner.tenant.slug },
    );
    expect(invite.status).toBe(201);
    const inviteBody = (await invite.json()) as any;
    expect(inviteBody.token).toBeUndefined();
    const inviteToken = await useKnownInvitationToken(inviteBody.id);

    const { res } = await signIn(mailbox, inviteeEmail);
    const session = (await res.json()) as any;
    expect(session.membership).toBeNull();

    const accepted = await call(
      mailbox,
      "POST",
      "/api/auth/invitation/accept",
      { token: inviteToken, legalAcceptance: USER_LEGAL },
      { token: session.token },
    );
    expect(accepted.status).toBe(200);
    const acceptedBody = (await accepted.json()) as any;
    expect(acceptedBody.role).toBe("teacher");
    expect(acceptedBody.tenant.slug).toBe(owner.tenant.slug);

    const membership = await env.DB.prepare(
      "SELECT m.role, m.status FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE u.email = ?",
    )
      .bind(inviteeEmail)
      .first<any>();
    expect(membership).toMatchObject({ role: "teacher", status: "active" });

    // The new tenant-scoped session can read students but not touch finance.
    const students = await call(mailbox, "GET", "/api/students", undefined, {
      token: acceptedBody.token,
      tenant: owner.tenant.slug,
    });
    expect(students.status).toBe(200);

    const finance = await call(mailbox, "POST", "/api/finance/payment-plans", { instalments: 2 }, {
      token: acceptedBody.token,
      tenant: owner.tenant.slug,
    });
    expect(finance.status).toBe(403);

    // The invitation is single use.
    const again = await call(mailbox, "POST", "/api/auth/invitation/accept", { token: inviteToken, legalAcceptance: USER_LEGAL }, {
      token: acceptedBody.token,
    });
    expect(again.status).toBe(409);

    // Another invite cannot be redeemed by a different signed-in account.
    const otherEmail = uniqueEmail("other");
    const otherInvite = await call(
      mailbox,
      "POST",
      "/api/workforce/invitations",
      { email: otherEmail, roleCode: "teacher" },
      { token: owner.token, tenant: owner.tenant.slug },
    );
    const otherToken = await useKnownInvitationToken(((await otherInvite.json()) as any).id);
    const wrongAccount = await call(mailbox, "POST", "/api/auth/invitation/accept", { token: otherToken, legalAcceptance: USER_LEGAL }, {
      token: acceptedBody.token,
    });
    expect(wrongAccount.status).toBe(403);
  });

  it("registers a school only through an explicit step after verification", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("founder");

    const { res } = await signIn(mailbox, email);
    const session = (await res.json()) as any;

    const schoolName = `Founders Academy ${Date.now()}`;
    const created = await call(mailbox, "POST", "/api/auth/school/register", { schoolName, legalAcceptance: INSTITUTION_LEGAL }, { token: session.token });
    expect(created.status).toBe(201);
    const body = (await created.json()) as any;
    expect(body.tenant.slug).toBeTruthy();

    await setUpTwoStep(mailbox, body);
    const onboarding = await call(mailbox, "GET", "/api/onboarding/school", undefined, {
      token: body.token,
      tenant: body.tenant.slug,
    });
    expect(onboarding.status).toBe(200);

    const duplicate = await call(mailbox, "POST", "/api/auth/school/register", { schoolName, legalAcceptance: INSTITUTION_LEGAL }, { token: body.token });
    expect(duplicate.status).toBe(409);
  });

  it("provisions a legacy registration but issues no session until sign-in", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("legacy");
    const register = await call(mailbox, "POST", "/api/auth/register-school", {
      schoolName: `Legacy School ${email}`,
      adminName: "Legacy Owner",
      email,
      password: "Pass12345!",
      legalAcceptance: INSTITUTION_LEGAL,
    });
    expect(register.status).toBe(202);
    expect(register.headers.get("deprecation")).toBe("true");
    const registerBody = (await register.json()) as any;
    expect(registerBody.token).toBeUndefined();

    // Nobody has proved the address yet, so the password sent above opens nothing.
    const login = await call(mailbox, "POST", "/api/auth/login", { email, password: "Pass12345!" });
    expect(login.status).toBe(401);
    const { res } = await signIn(mailbox, email);
    const data = (await res.json()) as any;
    expect(data.membership.role).toBe("owner");
    const me = await call(mailbox, "GET", "/api/auth/me", undefined, { token: data.token });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).user.email).toBe(email);
  });

  it("answers legacy registration identically for new and existing addresses", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("enum");
    const payload = {
      schoolName: `Enumeration School ${email}`,
      adminName: "Owner",
      email,
      password: "Pass12345!",
      legalAcceptance: INSTITUTION_LEGAL,
    };

    const fresh = await call(mailbox, "POST", "/api/auth/register-school", payload);
    const existing = await call(mailbox, "POST", "/api/auth/register-school", payload);

    expect(fresh.status).toBe(202);
    expect(existing.status).toBe(202);
    expect(await fresh.json()).toEqual(await existing.json());

    const tenants = await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE name = ?")
      .bind(payload.schoolName)
      .first<any>();
    expect(tenants.n).toBe(1);
  });

  it("refuses to found a school with a role that must be invited", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("teacher-founder");
    const { res } = await signIn(mailbox, email);
    const session = (await res.json()) as any;

    const attempt = await call(
      mailbox,
      "POST",
      "/api/auth/school/register",
      { schoolName: `Teacher Founded ${Date.now()}`, roleCode: "teacher", legalAcceptance: INSTITUTION_LEGAL },
      { token: session.token },
    );
    expect(attempt.status).toBe(403);
    expect(((await attempt.json()) as any).code).toBe("invitation_required");

    const memberships = await env.DB.prepare("SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?")
      .bind(session.user.id)
      .first<any>();
    expect(memberships.n).toBe(0);
  });

  it("records the founding member's leadership role as staff", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("head");
    const { res } = await signIn(mailbox, email);
    const session = (await res.json()) as any;

    const created = await call(
      mailbox,
      "POST",
      "/api/auth/school/register",
      { schoolName: `Headed School ${Date.now()}`, roleCode: "head_teacher", legalAcceptance: INSTITUTION_LEGAL },
      { token: session.token },
    );
    expect(created.status).toBe(201);
    const body = (await created.json()) as any;
    expect(body.role.code).toBe("head_teacher");
    expect(body.role.membershipRole).toBe("admin");

    const membership = await env.DB.prepare(
      "SELECT role, status FROM memberships WHERE tenant_id = ? AND user_id = ?",
    )
      .bind(body.tenant.id, session.user.id)
      .first<any>();
    expect(membership).toEqual({ role: "admin", status: "active" });

    const assignment = await env.DB.prepare(
      "SELECT role_code FROM staff_role_assignments WHERE tenant_id = ?",
    )
      .bind(body.tenant.id)
      .first<any>();
    expect(assignment.role_code).toBe("head_teacher");
  });
});
