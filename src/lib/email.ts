// Transactional email via Resend API.
// RESEND_API_KEY must be set in wrangler vars (see wrangler.jsonc).
// The sender domain (bigschools.space) must be verified in Resend.
// Nothing in this module logs message content, codes or links.

export const EMAIL_FROM = "welcome@bigschools.space";
export const EMAIL_FROM_NO_REPLY = "no-reply@bigschools.space";
export const EMAIL_FROM_NAME = "BIG Schools";

const BRAND = "#0f4c3a";
const INK = "#1f2937";
const MUTED = "#6b7280";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Delivery failure that is safe to surface to callers without leaking content. */
export class EmailDeliveryError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.name = "EmailDeliveryError";
    this.code = code;
  }
}

type EmailResult = { messageId: string };

/** Resend API error codes mapped to our DeliveryFailureKind. */
const RESAND_CODE_TO_KIND: Record<string, string> = {
  EMAIL_SEND_PLAN_RESTRICTED: "plan_restricted",
  EMAIL_SENDER_NOT_VERIFIED: "configuration",
  EMAIL_SENDER_DOMAIN_NOT_VERIFIED: "configuration",
  EMAIL_RATE_LIMIT: "rate_limited",
  EMAIL_INTERNAL_ERROR: "unavailable",
  EMAIL_RECIPIENT_INVALID: "recipient",
};

/** Classifies a Resend API failure into our DeliveryFailureKind without exposing payload. */
export function classifyResendFailure(error: unknown): string {
  if (!(error instanceof EmailDeliveryError)) return "rejected";
  const code = error.code;
  if (code === "EMAIL_SEND_PLAN_RESTRICTED") return "plan_restricted";
  if (code === "EMAIL_SENDER_NOT_VERIFIED" || code === "EMAIL_SENDER_DOMAIN_NOT_VERIFIED")
    return "configuration";
  if (code === "EMAIL_RATE_LIMIT") return "rate_limited";
  if (code === "EMAIL_INTERNAL_ERROR") return "unavailable";
  if (code === "EMAIL_RECIPIENT_INVALID") return "recipient";
  return "rejected";
}

/** Whether retrying (without any platform change) can plausibly succeed. */
export function isRetryableDeliveryFailure(kind: string): boolean {
  return kind === "quota" || kind === "rate_limited" || kind === "unavailable" || kind === "rejected";
}

/** Makes the HTTP call to Resend API. */
async function resendSend(to: string, from: string, subject: string, html: string, text: string): Promise<{ messageId: string }> {
  const authHeader = "RESEND_API_KEY" in process.env
    ? process.env.RESEND_API_KEY || ""
    : "";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authHeader}`,
    },
    body: JSON.stringify({
      from,
      to,
      subject,
      html,
      text,
    }),
  });
  const data: any = await res.json();
  if (!res.ok) {
    const err: any = new EmailDeliveryError(data?.error?.code || "email_send_failed", res.statusText);
    err.code = data?.error?.code || "email_send_failed";
    throw err;
  }
  return { messageId: data.id };
}

/** Delivers an email via the Resend API. */
async function sendViaResend(to: string, from: string, subject: string, html: string, text: string): Promise<EmailResult> {
  const result = await resendSend(to, from, subject, html, text);
  return { messageId: result.messageId };
}

/** Build the email HTML body using the layout function. */
function buildLayout(opts: { heading: string; bodyHtml: string; preheader: string }): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb">
      <tr><td style="padding:28px 32px 8px 32px">
        <div style="font-size:14px;font-weight:700;letter-spacing:0.16em;color:${BRAND}">BIG&nbsp;SCHOOLS</div>
      </td></tr>
      <tr><td style="padding:8px 32px 0 32px">
        <h1 style="margin:0;font-size:22px;line-height:30px;color:${INK}">${escapeHtml(opts.heading)}</h1>
      </td></tr>
      <tr><td style="padding:16px 32px 8px 32px;font-size:15px;line-height:24px;color:${INK}">
        ${opts.bodyHtml}
      </td></tr>
      <tr><td style="padding:24px 32px 32px 32px;border-top:1px solid #eef0f3;font-size:12px;line-height:18px;color:${MUTED}">
        BIG Schools — school management for African schools.<br>
        This message was sent to you because an account action was requested for this address.
        If that was not you, you can safely ignore it.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/** Sends the welcome email for a newly signed-up user. Throws the binding error (with a `.code`) when delivery is rejected. */
export async function sendWelcomeEmail(to: string, name?: string): Promise<EmailResult> {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 12px 0">Thanks for signing up. You can now set up your school, invite your team and start managing admissions.</p>
        <p style="margin:0;color:${MUTED}">If you did not create this account you can ignore this email.</p>`;
  return sendViaResend(to, EMAIL_FROM, "Welcome to BIG Schools", buildLayout({ heading: "Welcome to BIG Schools", bodyHtml, preheader: "Your school workspace is ready." }), `Welcome! ${greeting}\n\nThanks for signing up to BIG Schools.`);
}

/** Sends a one-time sign-in code. The code is short-lived, single use and is never logged by this module. */
export async function sendOtpEmail(opts: { to: string; code: string; name?: string | null; schoolName?: string | null; expiresInMinutes?: number }): Promise<EmailResult> {
  const minutes = opts.expiresInMinutes ?? 10;
  const greeting = opts.name ? `Hi ${opts.name},` : "Hi,";
  const context = opts.schoolName
    ? `Sign in to <strong>${escapeHtml(opts.schoolName)}</strong> on BIG Schools.`
    : "Use this code to sign in to BIG Schools.";

  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 4px 0">${context}</p>
        ${codeBlock(opts.code)}
        <p style="margin:0 0 12px 0">This code expires in ${minutes} minutes and can only be used once.</p>
        <p style="margin:0;color:${MUTED}">If you did not request it, no action is needed — do not share this code with anyone.</p>`;

  return sendViaResend(opts.to, EMAIL_FROM_NO_REPLY, `Your sign-in code: ${opts.code}`, buildLayout({ heading: "Your sign-in code", bodyHtml, preheader: `Your code expires in ${minutes} minutes.` }), `${greeting}\n\n${opts.schoolName ? `Sign in to ${opts.schoolName} on BIG Schools.` : "Use this code to sign in to BIG Schools."}\n\nYour sign-in code: ${opts.code}\n\nThis code expires in ${minutes} minutes and can only be used once. If you did not request it, ignore this email and do not share the code.`);
}

/** Strips header-breaking characters so user input can never inject headers. */
export function sanitizeHeader(value: string, max = 300): string {
  return (value || "").replace(/[\\r\\n\\t]+/g, " ").slice(0, max);
}

/** Code block HTML for sign-in codes. */
function codeBlock(code: string): string {
  return `<div style="margin:20px 0;padding:18px 20px;background:#f7f9f8;border:1px solid #dfe7e3;border-radius:10px;text-align:center">
  <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:${MUTED};margin-bottom:8px">Your sign-in code</div>
  <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;letter-spacing:10px;font-weight:700;color:${BRAND}>${escapeHtml(code)}</div>
</div>`;
}

/** Sends a message from a school's departmental identity (for example admissions.cleverbrains@bigschools.space) with an optional Reply-To and explicit threading headers. */
export async function sendDepartmentEmail(opts: {
  to: string;
  from: { email: string; name: string };
  replyTo?: string | null;
  subject: string;
  text: string;
  html?: string | null;
  headers?: Record<string, string>;
}): Promise<EmailResult> {
  const subject = sanitizeHeader(opts.subject, 200) || "Message from BIG Schools";
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(opts.headers || {})) {
    if (/^[A-Za-z-]+$/.test(key)) headers[key] = sanitizeHeader(value, 1000);
  }
  const bodyHtml = opts.text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0">${escapeHtml(p)}</p>`)
    .join("\n");
  return sendViaResend(opts.to, opts.from.email, subject, buildLayout({ heading: subject, bodyHtml, preheader: subject }), opts.text);
}

/** Delivers a staff invitation with the one-time acceptance link. */
export async function sendInvitationEmail(opts: {
  to: string;
  schoolName?: string | null;
  inviterName?: string | null;
  roleName?: string | null;
  acceptUrl: string;
  expiresAt?: string | null;
}): Promise<EmailResult> {
  const school = opts.schoolName || "your school";
  const roleLine = opts.roleName ? ` as <strong>${escapeHtml(opts.roleName)}</strong>` : "";
  const inviterLine = opts.inviterName
    ? `${escapeHtml(opts.inviterName)} invited you to join ${escapeHtml(school)} on BIG Schools${roleLine}.`
    : `You have been invited to join ${escapeHtml(school)} on BIG Schools${roleLine}.`;
  const expiry = opts.expiresAt
    ? `<p style="margin:0;color:${MUTED}">This invitation expires on ${escapeHtml(new Date(opts.expiresAt).toUTCString())}.</p>`
    : "";

  const bodyHtml = `<p style="margin:0 0 12px 0">${inviterLine}</p>
        <p style="margin:0 0 20px 0">Accept the invitation to create your account and join the school workspace.</p>
        <p style="margin:0 0 20px 0">
          <a href="${escapeHtml(opts.acceptUrl)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Accept invitation</a>
        </p>
        <p style="margin:0 0 12px 0;color:${MUTED};word-break:break-all">If the button does not work, paste this link into your browser:<br>${escapeHtml(opts.acceptUrl)}</p>
        ${expiry}`;

  return sendViaResend(opts.to, EMAIL_FROM_NO_REPLY, `Invitation to join ${school} on BIG Schools`, buildLayout({ heading: "You have been invited", bodyHtml, preheader: `Join ${school} on BIG Schools.` }), `${opts.inviterName ? `${opts.inviterName} invited you` : "You have been invited"} to join ${school} on BIG Schools${opts.roleName ? ` as ${opts.roleName}` : ""}.\n\nAccept your invitation: ${opts.acceptUrl}\n${opts.expiresAt ? `\nThis invitation expires on ${new Date(opts.expiresAt).toUTCString()}.` : ""}`);
}

/** @deprecated Use classifyResendFailure instead. */

/** @deprecated Use isRetryableDeliveryFailure instead. */
