// Transactional email via the Resend API.
// RESEND_API_KEY is a protected Worker secret, never an ordinary Wrangler var.
// The sender domain (bigschools.space) must be verified in Resend.
// Nothing in this module logs message content, codes or reset links.
import type { Env } from "../types";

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
  E_RECIPIENT_PLAN_RESTRICTED: "plan_restricted",
  EMAIL_SENDER_NOT_VERIFIED: "configuration",
  EMAIL_SENDER_DOMAIN_NOT_VERIFIED: "configuration",
  EMAIL_RATE_LIMIT: "rate_limited",
  E_DAILY_LIMIT_EXCEEDED: "rate_limited",
  EMAIL_INTERNAL_ERROR: "unavailable",
  E_EMAIL_SENDING_NOT_READY: "unavailable",
  EMAIL_RECIPIENT_INVALID: "recipient",
  E_RECIPIENT_INVALID: "recipient",
  E_RECIPIENT_SUPPRESSED: "recipient",
};

/** Classifies a send failure into our DeliveryFailureKind without exposing payload. */
export function classifyResendFailure(error: unknown): string {
  if (!(error instanceof EmailDeliveryError)) return "rejected";
  const code = error.code;
  if (code === "email_unavailable") return "unavailable";
  return RESAND_CODE_TO_KIND[code] || "rejected";
}

/** Whether retrying (without any platform change) can plausibly succeed. */
export function isRetryableDeliveryFailure(kind: string): boolean {
  return kind === "quota" || kind === "rate_limited" || kind === "unavailable" || kind === "rejected";
}

type OutgoingEmail = {
  to: string;
  from: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  headers?: Record<string, string>;
};

/** Makes the HTTP call to the Resend API using the Worker secret. */
async function sendViaResend(apiKey: string, message: OutgoingEmail): Promise<EmailResult> {
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: `${EMAIL_FROM_NAME} <${message.from}>`,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        ...(message.headers ? { headers: message.headers } : {}),
      }),
    });
  } catch {
    throw new EmailDeliveryError("email_unavailable", "email provider unreachable");
  }

  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.error?.code || (res.status === 429 ? "EMAIL_RATE_LIMIT" : "email_send_failed");
    throw new EmailDeliveryError(code, res.statusText || "email rejected");
  }
  return { messageId: data?.id || "" };
}

/**
 * Delivers through Resend when the secret is configured. The EMAIL binding is a
 * local/integration-test transport only; production always uses Resend.
 */
async function deliver(env: Env, message: OutgoingEmail): Promise<EmailResult> {
  if (env.RESEND_API_KEY) return sendViaResend(env.RESEND_API_KEY, message);

  const binding = (env as any).EMAIL;
  if (binding && typeof binding.send === "function") {
    try {
      const result = await binding.send({
        to: message.to,
        from: { email: message.from, name: EMAIL_FROM_NAME },
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { replyTo: { email: message.replyTo } } : {}),
        ...(message.headers ? { headers: message.headers } : {}),
      });
      return { messageId: result?.messageId || result?.message_id || "" };
    } catch (error: any) {
      throw new EmailDeliveryError(error?.code || "email_send_failed", "email rejected");
    }
  }

  throw new EmailDeliveryError("email_unavailable", "no email transport configured");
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

/** Sends the welcome email for a newly signed-up user. */
export async function sendWelcomeEmail(env: Env, to: string, name?: string): Promise<EmailResult> {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 12px 0">Thanks for signing up. You can now set up your school, invite your team and start managing admissions.</p>
        <p style="margin:0;color:${MUTED}">If you did not create this account you can ignore this email.</p>`;
  return deliver(env, { to, from: EMAIL_FROM, subject: "Welcome to BIG Schools", html: buildLayout({ heading: "Welcome to BIG Schools", bodyHtml, preheader: "Your school workspace is ready." }), text: `Welcome! ${greeting}\n\nThanks for signing up to BIG Schools.` });
}

/** Sends a one-time sign-in code. The code is short-lived, single use and is never logged by this module. */
export async function sendOtpEmail(env: Env, opts: { to: string; code: string; name?: string | null; schoolName?: string | null; expiresInMinutes?: number }): Promise<EmailResult> {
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

  return deliver(env, { to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: `Your sign-in code: ${opts.code}`, html: buildLayout({ heading: "Your sign-in code", bodyHtml, preheader: `Your code expires in ${minutes} minutes.` }), text: `${greeting}\n\n${opts.schoolName ? `Sign in to ${opts.schoolName} on BIG Schools.` : "Use this code to sign in to BIG Schools."}\n\nYour sign-in code: ${opts.code}\n\nThis code expires in ${minutes} minutes and can only be used once. If you did not request it, ignore this email and do not share the code.` });
}

/**
 * Sends the password reset link. The raw token only ever travels to the
 * recipient; it is never written to logs or stored verbatim.
 */
export async function sendPasswordResetEmail(env: Env, opts: {
  to: string;
  name?: string | null;
  resetUrl: string;
  expiresInMinutes?: number;
}): Promise<EmailResult> {
  const minutes = opts.expiresInMinutes ?? 30;
  const greeting = opts.name ? `Hi ${opts.name},` : "Hi,";
  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 12px 0">You requested a password reset for your BIG SCHOOLS account.</p>
        <p style="margin:0 0 12px 0">Use the secure link below to create a new password. This link expires after ${minutes} minutes and can only be used once.</p>
        <p style="margin:0 0 20px 0">
          <a href="${escapeHtml(opts.resetUrl)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Reset password</a>
        </p>
        <p style="margin:0 0 12px 0;color:${MUTED};word-break:break-all">If the button does not work, paste this link into your browser:<br>${escapeHtml(opts.resetUrl)}</p>
        <p style="margin:0;color:${MUTED}">If you did not request this change, you can safely ignore this email.</p>`;

  return deliver(env, {
    to: opts.to,
    from: EMAIL_FROM_NO_REPLY,
    subject: "Reset your BIG SCHOOLS password",
    html: buildLayout({ heading: "Reset your password", bodyHtml, preheader: `This link expires in ${minutes} minutes.` }),
    text: `${greeting}\n\nYou requested a password reset for your BIG SCHOOLS account.\n\nUse the secure link below to create a new password. This link expires after ${minutes} minutes and can only be used once.\n\n${opts.resetUrl}\n\nIf you did not request this change, you can safely ignore this email.`,
  });
}

const SUPPORT_TEXT: Record<string, [heading: string, body: string]> = {
  received: ["We received your message", "We will answer as soon as we can. Use this private link to read our answer or to add something. Do not share it."],
  reply: ["You have an answer", "Our support team answered your request."],
  resolved: ["Your request is resolved", "Our support team marked your request as resolved. If it is not, open it and write to us again."],
  agent: ["A ticket has a new message", "A ticket assigned to you has a new message."],
  child_safety: ["Urgent: a report needs you", "A report that only named staff can open needs your attention now."],
};

/** Support updates. They hold a ticket number and a link, and nothing about the problem. */
export async function sendSupportEmail(env: Env, opts: { to: string; kind: string; number: number; url: string }): Promise<EmailResult> {
  const [heading, body] = SUPPORT_TEXT[opts.kind] || SUPPORT_TEXT.reply;
  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(body)}</p>
        <p style="margin:0 0 12px 0">Ticket number: <strong>${Number(opts.number)}</strong></p>
        <p style="margin:0 0 20px 0">
          <a href="${escapeHtml(opts.url)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Open the ticket</a>
        </p>`;
  return deliver(env, {
    to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: `${heading} (ticket ${Number(opts.number)})`,
    html: buildLayout({ heading, bodyHtml, preheader: body }), text: `${heading}\n\n${body}\n\nTicket number: ${Number(opts.number)}\n${opts.url}`,
  });
}

const NOTICE_TEXT: Record<string, (what: string) => [heading: string, body: string]> = {
  warn: (w) => [`A warning about your ${w}`, `Our team sent a warning about your ${w}. Nothing is blocked.`],
  limit: (w) => [`Your ${w} is limited`, `Your ${w} can be read, but nothing can be changed for now. No information was deleted.`],
  suspend: (w) => [`Your ${w} is suspended`, `Your ${w} cannot be used for now. No information was deleted.`],
  sign_out: (w) => [`Your ${w} was signed out`, w === "school" ? "Our team signed everybody at your school out. Everybody can sign in again." : "Our team signed you out on all devices. You can sign in again."],
  reinstate: (w) => [`Your ${w} works again`, `The limit or suspension of your ${w} has ended.`],
  listing_hidden: () => ["Your school's public page is hidden", "Our team declined or hid the public page of your school. Your workspace is not affected."],
  listing_approved: () => ["Your school's public page is approved", "Everybody can now see the public page of your school."],
  appeal_accepted: () => ["We accepted your appeal", "Somebody who was not involved before reviewed your appeal and agreed with you."],
  appeal_refused: () => ["We reviewed your appeal", "Somebody who was not involved before reviewed your appeal. The decision stays."],
};

/** Tells people about a staff decision. The reason is behind the private link, not in the email. */
export async function sendAccountNotice(env: Env, opts: { to: string; about: string; kind: string; url: string }): Promise<EmailResult> {
  const [heading, body] = (NOTICE_TEXT[opts.kind] || NOTICE_TEXT.warn)(opts.about === "school" ? "school" : "account");
  const appeal = ["warn", "limit", "suspend", "sign_out", "listing_hidden"].includes(opts.kind);
  const more = appeal ? "Use this private link to read the reason. If you think this is wrong, you can appeal there. Somebody else will review it." : "Use this private link to read more.";
  const bodyHtml = `<p style="margin:0 0 12px 0">${escapeHtml(body)}</p>
        <p style="margin:0 0 20px 0">${escapeHtml(more)}</p>
        <p style="margin:0 0 20px 0">
          <a href="${escapeHtml(opts.url)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${appeal ? "Read the reason or appeal" : "Read more"}</a>
        </p>`;
  return deliver(env, {
    to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: heading,
    html: buildLayout({ heading, bodyHtml, preheader: body }), text: `${heading}\n\n${body}\n\n${more}\n${opts.url}`,
  });
}

const ACCESS_TEXT: Record<string, (school: string) => [heading: string, body: string, button: string]> = {
  request_waiting: (s) => ["A parent is waiting", `At least one parent asked ${s} for access to a child. Please check the request and decide.`, "Open the requests"],
  parent_approved: (s) => ["Your request was approved", `${s} connected your account to your child. You can sign in now.`, "Sign in"],
  parent_declined: (s) => ["Your request was not approved", `${s} did not approve a request for parent access. Please check the details and send a new one, or ask the school.`, "Open your requests"],
  parent_removed: (s) => ["A child was removed from your account", `${s} ended the connection between your account and a child. Please ask the school if you have questions.`, "Sign in"],
  suspended: (s) => ["Your access was paused", `${s} paused your access to its workspace. Please ask the school if you have questions.`, "Get help"],
  revoked: (s) => ["Your access ended", `${s} ended your access to its workspace. Please ask the school if you have questions.`, "Get help"],
  restored: (s) => ["Your access is back", `${s} opened your access to its workspace again.`, "Sign in"],
};
/** A decision of a school about access. It names no child and gives no reason. */
export async function sendAccessUpdate(env: Env, opts: { to: string; kind: string; schoolName: string; url: string }): Promise<EmailResult> {
  const [heading, body, button] = ACCESS_TEXT[opts.kind](opts.schoolName);
  const bodyHtml = `<p style="margin:0 0 20px 0">${escapeHtml(body)}</p>
        <p style="margin:0 0 20px 0"><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${button}</a></p>`;
  return deliver(env, { to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: heading, html: buildLayout({ heading, bodyHtml, preheader: heading }), text: `${heading}\n\n${body}\n\n${opts.url}` });
}

const SECURITY_TEXT: Record<string, [heading: string, body: string]> = {
  two_step_on: ["Two-step sign-in is on", "Two-step sign-in was turned on for your account. All other browsers were signed out."],
  two_step_off: ["Two-step sign-in is off", "Two-step sign-in was turned off for your account."],
  two_step_replaced: ["Your authenticator app was changed", "Two-step sign-in of your account now uses another authenticator app. All other browsers were signed out."],
  two_step_reset: ["Your two-step sign-in was reset", "An administrator reset two-step sign-in for your account and signed it out everywhere. Sign in again and set it up with your new phone."],
  recovery_code_used: ["A recovery code was used", "Somebody signed in to your account with one of your recovery codes."],
  recovery_codes_new: ["New recovery codes were made", "New recovery codes were made for your account. The old ones no longer work."],
};
/** Says what changed about signing in. It never holds a code or a key. */
export async function sendSecurityNotice(env: Env, opts: { to: string; kind: string; url: string }): Promise<EmailResult> {
  const [heading, text] = SECURITY_TEXT[opts.kind];
  const body = `${text} If this was not you, change your password now and contact support.`;
  const bodyHtml = `<p style="margin:0 0 20px 0">${escapeHtml(body)}</p>
        <p style="margin:0 0 20px 0"><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Get help</a></p>`;
  return deliver(env, { to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: heading, html: buildLayout({ heading, bodyHtml, preheader: heading }), text: `${heading}\n\n${body}\n\n${opts.url}` });
}

const MEASURE_TEXT: Record<string, [name: string, unit: string]> = {
  lcp: ["Pages show their main content slowly", "ms"], inp: ["Pages react slowly", "ms"], errors: ["Many people meet errors", "%"], api: ["Many requests fail", "%"],
};
export async function sendMonitorAlert(env: Env, opts: { to: string; measure: string; value: number; max: number; views: number; url: string }): Promise<EmailResult> {
  const [heading, unit] = MEASURE_TEXT[opts.measure] || MEASURE_TEXT.errors;
  const body = `In the last hour the value was ${Number(opts.value)} ${unit}. Your limit is ${Number(opts.max)} ${unit}. This is based on ${Number(opts.views)} measured page views.`;
  const bodyHtml = `<p style="margin:0 0 20px 0">${escapeHtml(body)}</p>
        <p style="margin:0 0 20px 0"><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Open monitoring</a></p>`;
  return deliver(env, { to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: `BigSchools alert: ${heading}`, html: buildLayout({ heading, bodyHtml, preheader: body }), text: `${heading}\n\n${body}\n\n${opts.url}` });
}

/** Strips header-breaking characters so user input can never inject headers. */
export function sanitizeHeader(value: string, max = 300): string {
  return (value || "").replace(/[\r\n\t]+/g, " ").slice(0, max);
}

/** Code block HTML for sign-in codes. */
function codeBlock(code: string): string {
  return `<div style="margin:20px 0;padding:18px 20px;background:#f7f9f8;border:1px solid #dfe7e3;border-radius:10px;text-align:center">
  <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:${MUTED};margin-bottom:8px">Your sign-in code</div>
  <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;letter-spacing:10px;font-weight:700;color:${BRAND}">${escapeHtml(code)}</div>
</div>`;
}

/** Sends a message from a school's departmental identity (for example admissions.cleverbrains@bigschools.space) with an optional Reply-To and explicit threading headers. */
export async function sendDepartmentEmail(env: Env, opts: {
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
  return deliver(env, {
    to: opts.to,
    from: opts.from.email,
    subject,
    html: buildLayout({ heading: subject, bodyHtml, preheader: subject }),
    text: opts.text,
    replyTo: opts.replyTo || null,
    headers,
  });
}

/** Delivers a staff invitation with the one-time acceptance link. */
export async function sendInvitationEmail(env: Env, opts: {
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

  return deliver(env, { to: opts.to, from: EMAIL_FROM_NO_REPLY, subject: `Invitation to join ${school} on BIG Schools`, html: buildLayout({ heading: "You have been invited", bodyHtml, preheader: `Join ${school} on BIG Schools.` }), text: `${opts.inviterName ? `${opts.inviterName} invited you` : "You have been invited"} to join ${school} on BIG Schools${opts.roleName ? ` as ${opts.roleName}` : ""}.\n\nAccept your invitation: ${opts.acceptUrl}\n${opts.expiresAt ? `\nThis invitation expires on ${new Date(opts.expiresAt).toUTCString()}.` : ""}` });
}

/** @deprecated Use classifyResendFailure instead. */

/** @deprecated Use isRetryableDeliveryFailure instead. */
