import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";
import { app } from "../../src/index";
import { hashPassword } from "../../src/lib/auth";

const TEST_SECRET = "integration-test-secret";

type SentEmail = { to: string; from: string; subject: string; html: string; text: string };

class Mailbox {
  sent: SentEmail[] = [];

  async send(message: any) {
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
    EMAIL: mailbox as any,
    ENVIRONMENT: "staging",
    JWT_ISSUER: "bigschools",
    JWT_SECRET: TEST_SECRET,
    APP_URL: "https://staging.bigschools.space",
  } as any;
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.20.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

async function call(
  mailbox: Mailbox,
  method: string,
  path: string,
  body?: unknown,
  opts: { token?: string; tenant?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "CF-Connecting-IP": nextIp(),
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
function uniqueEmail(label = "reset"): string {
  emailCounter += 1;
  return `reset-${label}-${Date.now()}-${emailCounter}-${Math.random().toString(36).slice(2, 7)}@example.test`;
}

async function createPasswordAccount(mailbox: Mailbox, password = "Pass12345!"): Promise<string> {
  const email = uniqueEmail("owner");
  const res = await call(mailbox, "POST", "/api/auth/register-school", {
    schoolName: `Reset School ${email}`,
    adminName: "Reset Owner",
    email,
    password,
    legalAcceptance: {
      accepted: true,
      documents: [
        { id: "terms", version: "1.0" },
        { id: "privacy", version: "1.0" },
        { id: "service_agreement", version: "1.0" },
        { id: "dpa", version: "1.0" },
      ],
    },
  });
  expect(res.status).toBe(202);
  // Registration no longer takes a password: the owner chooses one after confirming the address.
  await (env as any).DB.prepare("UPDATE platform_users SET password_hash = ? WHERE email = ?").bind(await hashPassword(password), email).run();
  return email;
}

function tokenFrom(mailbox: Mailbox): string {
  const match = /reset-password\?token=([A-Za-z0-9]+)/.exec(mailbox.last().text);
  if (!match) throw new Error("no reset token in the email body");
  return match[1];
}

describe("password recovery", () => {
  it("emails a reset link for a known account and returns a generic response", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox);

    const res = await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.message).toMatch(/If an account exists/i);
    expect(JSON.stringify(body)).not.toContain("token");

    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.last().to).toBe(email);
    expect(mailbox.last().subject).toBe("Reset your BIG SCHOOLS password");
    const token = tokenFrom(mailbox);
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    // Only the hash is stored.
    const row = await env.DB.prepare("SELECT token_hash FROM password_reset_tokens WHERE user_id = (SELECT id FROM platform_users WHERE lower(email)=?)")
      .bind(email)
      .first<any>();
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.token_hash).not.toBe(token);
  });

  it("returns the same response for unknown addresses and sends nothing", async () => {
    const mailbox = new Mailbox();
    const known = await createPasswordAccount(mailbox);
    const before = mailbox.sent.length;

    const knownRes = await call(mailbox, "POST", "/api/auth/forgot-password", { email: known });
    const unknownRes = await call(mailbox, "POST", "/api/auth/forgot-password", { email: uniqueEmail("ghost") });

    expect(knownRes.status).toBe(200);
    expect(unknownRes.status).toBe(200);
    expect(await knownRes.json()).toEqual(await unknownRes.json());
    expect(mailbox.sent.length).toBe(before + 1);
  });

  it("resets the password, signs in with it and rejects the old password", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox, "OldPass123!");

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const token = tokenFrom(mailbox);

    const reset = await call(mailbox, "POST", "/api/auth/reset-password", {
      token,
      password: "NewPass456!",
    });
    expect(reset.status).toBe(200);
    expect(((await reset.json()) as any).message).toMatch(/You can now sign in/i);

    // Case-insensitive email lookup is part of the login fix.
    const login = await call(mailbox, "POST", "/api/auth/login", {
      email: email.toUpperCase(),
      password: "NewPass456!",
    });
    expect(login.status).toBe(200);
    expect(((await login.json()) as any).token).toBeTruthy();

    const old = await call(mailbox, "POST", "/api/auth/login", { email, password: "OldPass123!" });
    expect(old.status).toBe(401);
  });

  it("lets a passwordless account set a password and then sign in", async () => {
    const mailbox = new Mailbox();
    const email = uniqueEmail("passwordless");

    // Create a passwordless account through the email-code flow.
    await call(mailbox, "POST", "/api/auth/otp/request", { email });
    const code = /Your sign-in code: (\d{6})/.exec(mailbox.last().text)![1];
    const verify = await call(mailbox, "POST", "/api/auth/otp/verify", { email, code });
    expect(verify.status).toBe(200);

    const denied = await call(mailbox, "POST", "/api/auth/login", { email, password: "Whatever123!" });
    expect(denied.status).toBe(401);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const token = tokenFrom(mailbox);
    const reset = await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "NowUsable1!" });
    expect(reset.status).toBe(200);

    const login = await call(mailbox, "POST", "/api/auth/login", { email, password: "NowUsable1!" });
    expect(login.status).toBe(200);
  });

  it("rejects reused and expired tokens", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const token = tokenFrom(mailbox);

    const first = await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "FirstPass1!" });
    expect(first.status).toBe(200);

    const replay = await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "SecondPass2!" });
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as any).code).toBe("invalid_token");

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const expiredToken = tokenFrom(mailbox);
    await env.DB.prepare("UPDATE password_reset_tokens SET expires_at = ? WHERE token_hash IS NOT NULL")
      .bind(new Date(Date.now() - 1000).toISOString())
      .run();

    const expired = await call(mailbox, "POST", "/api/auth/reset-password", {
      token: expiredToken,
      password: "ThirdPass3!",
    });
    expect(expired.status).toBe(400);
    expect(((await expired.json()) as any).code).toBe("expired_token");
  });

  it("rejects a weak password without consuming the token", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const token = tokenFrom(mailbox);

    const weak = await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "short" });
    expect(weak.status).toBe(400);

    const strong = await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "StrongPass9!" });
    expect(strong.status).toBe(200);
  });

  it("revokes existing sessions when the password changes", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox);
    const login = await call(mailbox, "POST", "/api/auth/login", { email, password: "Pass12345!" });
    const session = (await login.json()) as any;

    expect((await call(mailbox, "GET", "/api/auth/me", undefined, { token: session.token })).status).toBe(200);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const token = tokenFrom(mailbox);
    await call(mailbox, "POST", "/api/auth/reset-password", { token, password: "ChangedPass1!" });

    const after = await call(mailbox, "GET", "/api/auth/me", undefined, { token: session.token });
    expect(after.status).toBe(401);
  });

  it("supersedes an earlier outstanding token when a new one is requested", async () => {
    const mailbox = new Mailbox();
    const email = await createPasswordAccount(mailbox);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const firstToken = tokenFrom(mailbox);

    await call(mailbox, "POST", "/api/auth/forgot-password", { email });
    const secondToken = tokenFrom(mailbox);

    const old = await call(mailbox, "POST", "/api/auth/reset-password", { token: firstToken, password: "OldToken1!" });
    expect(old.status).toBe(400);

    const fresh = await call(mailbox, "POST", "/api/auth/reset-password", { token: secondToken, password: "NewToken1!" });
    expect(fresh.status).toBe(200);
  });
});
