import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";
import { app } from "../../src/index";
import worker from "../../src/index";
import { createSession } from "../../src/lib/session";
import { totp } from "../../src/lib/totp";
import { registerSchool } from "./support";

type SentEmail = { to: string; from: any; subject: string; text?: string; replyTo?: any; headers?: Record<string, string> };

class Mailbox {
  sent: SentEmail[] = [];
  failWith: { code: string } | null = null;

  async send(message: any) {
    if (this.failWith) {
      const error: any = new Error("provider down");
      error.code = this.failWith.code;
      throw error;
    }
    this.sent.push(message);
    return { messageId: `msg_${this.sent.length}@test` };
  }
}

function bindings(mailbox: Mailbox) {
  return { ...(env as any), EMAIL: mailbox as any } as any;
}

async function call(
  mailbox: Mailbox,
  method: string,
  path: string,
  body?: unknown,
  opts: { token?: string; tenant?: string; cookie?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.tenant) headers["X-Tenant-Slug"] = opts.tenant;
  if (opts.cookie) headers.Cookie = opts.cookie;
  return app.request(
    `http://localhost${path}`,
    { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
    bindings(mailbox),
  );
}

function fakeInboundMail(to: string, raw: string) {
  let rejected: string | null = null;
  const message = {
    to,
    from: "parent@example.com",
    raw: new Response(raw).body as ReadableStream,
    headers: new Headers(),
    setReject: (reason: string) => {
      rejected = reason;
    },
    reject: (reason: string) => {
      rejected = reason;
    },
  } as any;
  return { message, rejected: () => rejected };
}

function rawEmail(opts: {
  messageId: string;
  from: string;
  to: string;
  subject: string;
  body?: string;
  inReplyTo?: string;
  attachment?: boolean;
}): string {
  const lines = [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    `Subject: ${opts.subject}`,
    `Message-ID: <${opts.messageId}>`,
    `Date: ${new Date().toUTCString()}`,
    ...(opts.inReplyTo ? [`In-Reply-To: <${opts.inReplyTo}>`] : []),
    "MIME-Version: 1.0",
  ];
  if (opts.attachment) {
    const boundary = "b1";
    return [
      ...lines,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      opts.body || "Hello from a parent.",
      `--${boundary}`,
      "Content-Type: application/pdf; name=report.pdf",
      "Content-Disposition: attachment; filename=report.pdf",
      "Content-Transfer-Encoding: base64",
      "",
      "SGVsbG8gYXR0YWNobWVudA==",
      `--${boundary}--`,
      "",
    ].join("\r\n");
  }
  return [...lines, "Content-Type: text/plain; charset=utf-8", "", opts.body || "Hello from a parent.", ""].join("\r\n");
}

/** A platform owner with an open command center session. */
async function platformOwnerSession() {
  const id = `usr_powner_${Date.now()}`;
  const email = `powner-${Date.now()}@test.com`;
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const db = (env as any).DB;
  await db.prepare("INSERT INTO platform_users (id, email, password_hash, full_name, mfa_secret, mfa_enabled) VALUES (?,?,'!passwordless','Platform Owner',?,1)").bind(id, email, secret).run();
  await db.prepare("INSERT INTO platform_staff (user_id, role, granted_by, granted_at) VALUES (?,'owner','test',?)").bind(id, new Date().toISOString()).run();
  const session = await createSession(env as any, { id, email, fullName: "Platform Owner", isPlatformAdmin: false }, { mfa: "totp" });
  const opened = await call(new Mailbox(), "POST", "/api/command/session", { code: await totp(secret, Math.floor(Date.now() / 30000)) }, { token: session.token });
  if (opened.status !== 200) throw new Error(`command session failed: ${opened.status}`);
  return { token: session.token, cookie: opened.headers.get("set-cookie")!.split(";")[0] };
}

async function overview(mailbox: Mailbox, session: { token: string; slug: string }) {
  const res = await call(mailbox, "GET", "/api/school-email/overview", undefined, {
    token: session.token,
    tenant: session.slug,
  });
  expect(res.status).toBe(200);
  return (await res.json()) as any;
}

describe("centralized multi-tenant school email", () => {
  it("provisions departmental identities under the central domain", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("clever");
    const data = await overview(mailbox, school);

    expect(data.domain).toBe("bigschools.space");
    expect(data.emailSlug).toBeTruthy();
    const addresses: string[] = data.addresses.map((a: any) => a.address);
    // Starter plan: info, admissions, accounts, support.
    expect(addresses).toHaveLength(4);
    for (const code of ["info", "admissions", "accounts", "support"]) {
      expect(addresses).toContain(`${code}.${data.emailSlug}@bigschools.space`);
    }
    // No per-school domain is created.
    expect(addresses.every((a) => a.endsWith("@bigschools.space"))).toBe(true);

    const department = data.departments.find((d: any) => d.code === "admissions");
    const members = await call(
      mailbox,
      "GET",
      `/api/school-email/departments/${department.id}/members`,
      undefined,
      { token: school.token, tenant: school.slug },
    );
    expect(members.status).toBe(200);
  });

  it("keeps identities stable when the school is renamed", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("rename");
    const before = await overview(mailbox, school);

    await env.DB.prepare("UPDATE tenants SET name = ? WHERE slug = ?")
      .bind("Renamed Academy", school.slug)
      .run();

    const sync = await call(mailbox, "POST", "/api/school-email/addresses/sync", {}, {
      token: school.token,
      tenant: school.slug,
    });
    expect(sync.status).toBe(200);
    const after = await overview(mailbox, school);
    expect(after.emailSlug).toBe(before.emailSlug);
    expect(after.addresses.map((a: any) => a.address).sort()).toEqual(
      before.addresses.map((a: any) => a.address).sort(),
    );
  });

  it("lets a platform administrator set a slug but refuses reserved and duplicate ones", async () => {
    const mailbox = new Mailbox();
    const admin = await platformOwnerSession();
    const first = await registerSchool("slugone");
    const second = await registerSchool("slugtwo");

    const tenant = await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(second.slug).first<any>();

    const reserved = await call(mailbox, "POST", `/api/platform/tenants/${tenant.id}/email-slug`, { slug: "admin" }, { token: admin.token, cookie: admin.cookie });
    expect(reserved.status).toBe(400);

    const bad = await call(mailbox, "POST", `/api/platform/tenants/${tenant.id}/email-slug`, { slug: "a!" }, { token: admin.token, cookie: admin.cookie });
    expect(bad.status).toBe(400);

    const firstTenant = await env.DB.prepare("SELECT email_slug FROM tenants WHERE slug = ?").bind(first.slug).first<any>();
    const taken = await call(
      mailbox,
      "POST",
      `/api/platform/tenants/${tenant.id}/email-slug`,
      { slug: firstTenant.email_slug },
      { token: admin.token, cookie: admin.cookie },
    );
    expect(taken.status).toBe(409);

    const ok = await call(
      mailbox,
      "POST",
      `/api/platform/tenants/${tenant.id}/email-slug`,
      { slug: `manual-${Date.now().toString().slice(-6)}` },
      { token: admin.token, cookie: admin.cookie },
    );
    expect(ok.status).toBe(200);
  });

  it("stores an inbound message once, with its attachment, and rejects unknown recipients", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("inbound");
    const data = await overview(mailbox, school);
    const admissions = data.addresses.find((a: any) => a.departmentCode === "admissions");
    expect(admissions).toBeTruthy();

    const messageId = `inbound-${Date.now()}@mail.test`;
    const raw = rawEmail({
      messageId,
      from: "Parent One <parent@example.com>",
      to: admissions.address,
      subject: "Admission enquiry",
      body: "We would like to apply for Grade 4.",
      attachment: true,
    });

    const first = fakeInboundMail(admissions.address, raw);
    await worker.email(first.message, bindings(mailbox));
    expect(first.rejected()).toBeNull();

    const tenantId = (await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(school.slug).first<any>()).id;
    const row = await env.DB.prepare(
      "SELECT id, subject, body_text AS body, direction, school_id AS schoolId FROM school_email_messages WHERE school_id = ? AND rfc_message_id = ?",
    )
      .bind(tenantId, `<${messageId}>`)
      .first<any>();
    expect(row).toBeTruthy();
    expect(row.subject).toBe("Admission enquiry");
    expect(row.direction).toBe("inbound");
    expect(row.body).toContain("Grade 4");

    const attachments = await env.DB.prepare(
      "SELECT filename, size_bytes AS size FROM school_email_attachments WHERE message_id = ?",
    )
      .bind(row.id)
      .all<any>();
    expect(attachments.results?.length).toBe(1);
    expect(attachments.results[0].filename).toBe("report.pdf");

    // Duplicate delivery of the same provider message is acknowledged once.
    const duplicate = fakeInboundMail(admissions.address, raw);
    await worker.email(duplicate.message, bindings(mailbox));
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM school_email_messages WHERE rfc_message_id = ?",
    )
      .bind(`<${messageId}>`)
      .first<any>();
    expect(count.n).toBe(1);

    // Unknown identities are rejected at SMTP time and never stored.
    const unknown = fakeInboundMail(`unknown.${data.emailSlug}@bigschools.space`, raw);
    await worker.email(unknown.message, bindings(mailbox));
    expect(unknown.rejected()).toBeTruthy();

    // A different domain is not ours to accept.
    const foreign = fakeInboundMail(`admissions.${data.emailSlug}@evil.example`, raw);
    await worker.email(foreign.message, bindings(mailbox));
    expect(foreign.rejected()).toBeTruthy();
  });

  it("sends from the departmental identity and records real delivery results", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("outbound");
    const data = await overview(mailbox, school);
    const admissions = data.addresses.find((a: any) => a.departmentCode === "admissions");

    const sent = await call(
      mailbox,
      "POST",
      "/api/school-email/send",
      { addressId: admissions.id, to: "parent@example.com", subject: "Your application", text: "We received it." },
      { token: school.token, tenant: school.slug },
    );
    expect(sent.status).toBe(201);
    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.sent[0].from.email).toBe(admissions.address);
    expect(mailbox.sent[0].replyTo.email).toBe(admissions.address);

    const body = (await sent.json()) as any;
    const stored = await env.DB.prepare(
      "SELECT direction, status, provider_message_id AS providerId FROM school_email_messages WHERE id = ?",
    )
      .bind(body.id)
      .first<any>();
    expect(stored).toMatchObject({ direction: "outbound", status: "sent", providerId: "msg_1@test" });

    const events = await env.DB.prepare(
      "SELECT event FROM school_email_delivery_events WHERE message_id = ? ORDER BY created_at",
    )
      .bind(body.id)
      .all<any>();
    expect(events.results?.map((e: any) => e.event)).toContain("sent");

    // Provider failures are reported, never recorded as delivered.
    mailbox.failWith = { code: "E_RECIPIENT_PLAN_RESTRICTED" };
    const failed = await call(
      mailbox,
      "POST",
      "/api/school-email/send",
      { addressId: admissions.id, to: "parent@example.com", subject: "Nope", text: "Will fail" },
      { token: school.token, tenant: school.slug },
    );
    expect(failed.status).toBe(502);
    const failedBody = (await failed.json()) as any;
    expect(failedBody.code).toBe("email_send_failed");
    expect(JSON.stringify(failedBody)).not.toContain("E_RECIPIENT_PLAN_RESTRICTED");
  });

  it("threads replies and hides another school's correspondence", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("thread");
    const other = await registerSchool("outsider");
    const data = await overview(mailbox, school);
    const admissions = data.addresses.find((a: any) => a.departmentCode === "admissions");

    const messageId = `thread-${Date.now()}@mail.test`;
    const raw = rawEmail({
      messageId,
      from: "parent@example.com",
      to: admissions.address,
      subject: "Fees question",
      body: "How much are the fees?",
    });
    await worker.email(fakeInboundMail(admissions.address, raw).message, bindings(mailbox));

    const tenantId = (await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(school.slug).first<any>()).id;
    const inbound = await env.DB.prepare(
      "SELECT id, thread_id AS threadId FROM school_email_messages WHERE school_id = ? AND rfc_message_id = ?",
    )
      .bind(tenantId, `<${messageId}>`)
      .first<any>();

    const reply = await call(
      mailbox,
      "POST",
      `/api/school-email/messages/${inbound.id}/reply`,
      { text: "Termly fees are 500,000." },
      { token: school.token, tenant: school.slug },
    );
    expect(reply.status).toBe(201);
    const replyBody = (await reply.json()) as any;
    expect(replyBody.threadId).toBe(inbound.threadId);
    expect(mailbox.sent.at(-1)?.headers?.["In-Reply-To"]).toBe(`<${messageId}>`);

    const sameThread = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM school_email_messages WHERE thread_id = ? AND school_id = ?",
    )
      .bind(inbound.threadId, tenantId)
      .first<any>();
    expect(sameThread.n).toBe(2);

    // The second school cannot read the first school's message.
    const leak = await call(mailbox, "GET", `/api/school-email/messages/${inbound.id}`, undefined, {
      token: other.token,
      tenant: other.slug,
    });
    expect(leak.status).toBe(404);

    const otherData = await overview(mailbox, other);
    expect(otherData.addresses.map((a: any) => a.address)).not.toContain(admissions.address);
  });

  it("lets owners grant department access to a teammate", async () => {
    const mailbox = new Mailbox();
    const school = await registerSchool("access");
    const data = await overview(mailbox, school);
    const admissions = data.departments.find((d: any) => d.code === "admissions");

    // A teacher membership without department access sees nothing to manage.
    const teacherEmail = `teacher-${Date.now()}@test.com`;
    const teacherId = `usr_${Date.now()}_t`;
    await env.DB.prepare("INSERT INTO platform_users (id, email, password_hash, full_name) VALUES (?,?,?,?)")
      .bind(teacherId, teacherEmail, "x", "Teacher")
      .run();
    const tenantId = (await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(school.slug).first<any>()).id;
    await env.DB.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?,?)")
      .bind(`mem_${Date.now()}`, tenantId, teacherId, "teacher", "active")
      .run();
    const teacher = await createSession(
      env as any,
      { id: teacherId, email: teacherEmail, fullName: "Teacher", isPlatformAdmin: false },
      { tenantSlug: school.slug },
    );

    const denied = await call(mailbox, "GET", "/api/school-email/overview", undefined, {
      token: teacher.token,
      tenant: school.slug,
    });
    expect(denied.status).toBe(200);
    expect(((await denied.json()) as any).permissions.manage).toBe(false);

    const grant = await call(
      mailbox,
      "POST",
      `/api/school-email/departments/${admissions.id}/members`,
      { email: teacherEmail, canSend: true },
      { token: school.token, tenant: school.slug },
    );
    expect(grant.status).toBe(201);

    const after = await call(mailbox, "GET", "/api/school-email/overview", undefined, {
      token: teacher.token,
      tenant: school.slug,
    });
    const afterBody = (await after.json()) as any;
    expect(afterBody.permissions.departments).toContain(admissions.id);
    expect(afterBody.departments.map((d: any) => d.id)).toEqual([admissions.id]);

    // Only owners and admins may change identities.
    const patch = await call(
      mailbox,
      "PATCH",
      `/api/school-email/addresses/${afterBody.addresses[0].id}`,
      { status: "inactive" },
      { token: teacher.token, tenant: school.slug },
    );
    expect(patch.status).toBe(403);

    // A department member may send, but only from their own department.
    const accounts = data.addresses.find((a: any) => a.departmentCode === "accounts");
    if (accounts) {
      const wrongDept = await call(
        mailbox,
        "POST",
        "/api/school-email/send",
        { addressId: accounts.id, to: "parent@example.com", subject: "Hi", text: "Hello" },
        { token: teacher.token, tenant: school.slug },
      );
      expect(wrongDept.status).toBe(403);
    }
  });
});
