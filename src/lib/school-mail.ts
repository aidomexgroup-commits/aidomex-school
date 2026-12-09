// Inbound and outbound handling for school departmental mailboxes.

import type { Env } from "../types";
import { all, first, newId, now, run } from "./db";
import { EMAIL_DOMAIN, resolveInboundAddress } from "./school-email";
import { htmlToText, parseEmail, type ParsedEmail } from "./mime";
import { sendDepartmentEmail } from "./email";
import { audit } from "./audit";

const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENTS = 20;

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeFilename(name: string): string {
  const cleaned = (name || "attachment")
    .replace(/[^\w.\- ]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "attachment";
}

function snippetOf(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Normalizes a subject for thread display without changing stored content. */
export function replySubject(subject: string | null): string {
  const base = (subject || "(no subject)").replace(/^((re|fwd|fw)\s*:\s*)+/i, "").trim();
  return `Re: ${base}`.slice(0, 200);
}

async function resolveThreadId(db: D1Database, schoolId: string, parsed: ParsedEmail): Promise<string> {
  const candidates = [parsed.inReplyTo, ...parsed.references].filter(Boolean) as string[];
  for (const candidate of candidates) {
    const previous = await first<any>(
      db,
      "SELECT thread_id FROM school_email_messages WHERE school_id = ? AND rfc_message_id = ? LIMIT 1",
      [schoolId, candidate],
    );
    if (previous?.thread_id) return previous.thread_id;
  }
  return newId("thr");
}

/**
 * Handles a message delivered by Cloudflare Email Routing for the central
 * domain. Unknown or inactive identities are rejected at SMTP time; duplicate
 * deliveries are acknowledged without being stored twice.
 */
export async function handleInboundEmail(message: ForwardableEmailMessage, env: Env): Promise<void> {
  const recipient = (message.to || "").trim().toLowerCase();
  const target = await resolveInboundAddress(env.DB, recipient);
  if (!target) {
    // Do not reveal whether a mailbox exists.
    try {
      message.setReject("No such mailbox");
    } catch {
      /* older runtimes ignore setReject */
    }
    return;
  }

  const buffer = await new Response(message.raw).arrayBuffer();
  if (buffer.byteLength > MAX_MESSAGE_BYTES) {
    message.setReject("Message too large");
    return;
  }
  const raw = new TextDecoder("utf-8").decode(new Uint8Array(buffer));
  const parsed = parseEmail(raw);

  const dedupeKey = await sha256Hex(
    `${recipient}|${parsed.rfcMessageId || (await sha256Hex(raw.slice(0, 4096)))}`,
  );

  const existing = await first<any>(env.DB, "SELECT id FROM school_email_messages WHERE dedupe_key = ?", [dedupeKey]);
  if (existing) return;

  const threadId = await resolveThreadId(env.DB, target.schoolId, parsed);
  const messageId = newId("sem");
  const receivedAt = now();
  const bodyText = parsed.text || (parsed.html ? htmlToText(parsed.html) : "");

  await run(
    env.DB,
    `INSERT INTO school_email_messages
      (id, school_id, address_id, department_id, direction, thread_id, rfc_message_id, in_reply_to,
       references_json, from_address, from_name, to_json, cc_json, subject, snippet, body_text, body_html,
       status, received_at, created_at, dedupe_key)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      messageId,
      target.schoolId,
      target.addressId,
      target.departmentId,
      "inbound",
      threadId,
      parsed.rfcMessageId,
      parsed.inReplyTo,
      parsed.references.length ? JSON.stringify(parsed.references) : null,
      parsed.fromAddress || "unknown@unknown",
      parsed.fromName,
      JSON.stringify(parsed.to.length ? parsed.to : [recipient]),
      parsed.cc.length ? JSON.stringify(parsed.cc) : null,
      parsed.subject || "(no subject)",
      snippetOf(bodyText),
      bodyText,
      parsed.html,
      "new",
      receivedAt,
      receivedAt,
      dedupeKey,
    ],
  );

  // Attachments are stored privately and only reachable through a signed URL.
  let stored = 0;
  for (const attachment of parsed.attachments.slice(0, MAX_ATTACHMENTS)) {
    if (stored >= MAX_ATTACHMENTS) break;
    if (!attachment.bytes.byteLength || attachment.bytes.byteLength > MAX_ATTACHMENT_BYTES) continue;
    const key = `school-email/${target.schoolId}/${messageId}/${stored}-${safeFilename(attachment.filename)}`;
    await env.FILES.put(key, attachment.bytes, {
      httpMetadata: { contentType: attachment.contentType },
    });
    await run(
      env.DB,
      `INSERT INTO school_email_attachments (id, school_id, message_id, filename, content_type, size_bytes, r2_key, content_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        newId("att"),
        target.schoolId,
        messageId,
        safeFilename(attachment.filename),
        attachment.contentType.slice(0, 120),
        attachment.bytes.byteLength,
        key,
        attachment.contentId,
      ],
    );
    stored++;
  }

  await run(
    env.DB,
    `INSERT INTO school_email_delivery_events (id, school_id, message_id, provider_message_id, event, reason)
     VALUES (?,?,?,?,?,?)`,
    [newId("evt"), target.schoolId, messageId, parsed.rfcMessageId, "received", null],
  );

  // Explicit, school-owned forwarding rules only: nobody can redirect another
  // school's correspondence, and a rule always carries the verified sender.
  const rules = await all<any>(
    env.DB,
    "SELECT id, to_email FROM school_email_forwarding_rules WHERE school_id = ? AND address_id = ? AND enabled = 1",
    [target.schoolId, target.addressId],
  );
  for (const rule of rules) {
    if ((rule.to_email || "").toLowerCase() === recipient) continue;
    try {
      await sendDepartmentEmail(env.EMAIL, {
        to: rule.to_email,
        from: { email: target.address, name: target.displayName },
        replyTo: parsed.fromAddress || target.address,
        subject: `Fwd: ${parsed.subject || "(no subject)"}`.slice(0, 200),
        text: `Forwarded from ${target.address}\n\nFrom: ${parsed.fromAddress}\nSubject: ${parsed.subject || ""}\n\n${bodyText}`,
      });
      await run(
        env.DB,
        `INSERT INTO school_email_delivery_events (id, school_id, message_id, event, reason) VALUES (?,?,?,?,?)`,
        [newId("evt"), target.schoolId, messageId, "forwarded", rule.to_email],
      );
    } catch (error: any) {
      await run(
        env.DB,
        `INSERT INTO school_email_delivery_events (id, school_id, message_id, event, reason) VALUES (?,?,?,?,?)`,
        [newId("evt"), target.schoolId, messageId, "forward_failed", String(error?.code || "unknown").slice(0, 120)],
      );
    }
  }

  // Notify the school's mail team; queue failures must not lose the message.
  try {
    await env.NOTIFICATIONS.send({
      type: "school_email_received",
      tenantId: target.schoolId,
      messageId,
      addressId: target.addressId,
      departmentCode: target.departmentCode,
      from: parsed.fromAddress,
      subject: parsed.subject,
    });
  } catch (error: any) {
    console.error("school email notification enqueue failed", { reason: error?.code || "unknown" });
  }
}

export type SendFromAddressInput = {
  schoolId: string;
  addressId: string;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  replyTo?: string | null;
  threadId?: string | null;
  inReplyTo?: string | null;
  actorUserId?: string | null;
};

/**
 * Sends from a school identity and records the result. The address row is always
 * resolved from the authenticated school, so a caller cannot send as another
 * school's department.
 */
export async function sendFromAddress(env: Env, input: SendFromAddressInput) {
  const address = await first<any>(
    env.DB,
    `SELECT a.id, a.school_id, a.address, a.display_name, a.status, a.reply_to, a.department_id, t.name AS school_name
       FROM school_email_addresses a JOIN tenants t ON t.id = a.school_id
      WHERE a.id = ? AND a.school_id = ?`,
    [input.addressId, input.schoolId],
  );
  if (!address) {
    const error: any = new Error("address not found");
    error.code = "address_not_found";
    error.status = 404;
    throw error;
  }
  if (address.status !== "active") {
    const error: any = new Error("address inactive");
    error.code = "address_inactive";
    error.status = 409;
    throw error;
  }

  const threadId = input.threadId || newId("thr");
  const messageId = newId("sem");
  const subject = (input.subject || "(no subject)").slice(0, 200);
  const text = input.text || "";
  const createdAt = now();

  await run(
    env.DB,
    `INSERT INTO school_email_messages
      (id, school_id, address_id, department_id, direction, thread_id, in_reply_to, from_address, from_name,
       to_json, subject, snippet, body_text, body_html, status, sent_at, created_at, dedupe_key)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      messageId,
      input.schoolId,
      address.id,
      address.department_id,
      "outbound",
      threadId,
      input.inReplyTo || null,
      address.address,
      address.display_name,
      JSON.stringify([input.to.toLowerCase()]),
      subject,
      snippetOf(text),
      text,
      input.html || null,
      "sending",
      createdAt,
      createdAt,
      `out:${messageId}`,
    ],
  );

  try {
    const result = await sendDepartmentEmail(env.EMAIL, {
      to: input.to,
      from: { email: address.address, name: address.display_name },
      replyTo: input.replyTo || address.reply_to || address.address,
      subject,
      text,
      html: input.html,
      headers: input.inReplyTo ? { "In-Reply-To": input.inReplyTo, References: input.inReplyTo } : undefined,
    });

    await run(env.DB, "UPDATE school_email_messages SET status = 'sent', provider_message_id = ? WHERE id = ?", [
      result.messageId || null,
      messageId,
    ]);
    await run(
      env.DB,
      `INSERT INTO school_email_delivery_events (id, school_id, message_id, provider_message_id, event, reason)
       VALUES (?,?,?,?,?,?)`,
      [newId("evt"), input.schoolId, messageId, result.messageId || null, "sent", null],
    );
    await audit(env, {
      tenantId: input.schoolId,
      actorUserId: input.actorUserId || null,
      action: "school_email.sent",
      targetType: "school_email_message",
      targetId: messageId,
      metadata: { address: address.address, department: address.department_id },
    });
    return { id: messageId, threadId, providerMessageId: result.messageId || null };
  } catch (error: any) {
    const reason = error?.code || "email_send_failed";
    await run(env.DB, "UPDATE school_email_messages SET status = 'failed' WHERE id = ?", [messageId]);
    await run(
      env.DB,
      `INSERT INTO school_email_delivery_events (id, school_id, message_id, provider_message_id, event, reason)
       VALUES (?,?,?,?,?,?)`,
      [newId("evt"), input.schoolId, messageId, null, "failed", String(reason).slice(0, 120)],
    );
    console.error("school email send failed", { code: reason });
    error.status = error.status || 502;
    throw error;
  }
}

/** Recipients who should hear about new correspondence in a department. */
export async function departmentNotifyEmails(
  db: D1Database,
  schoolId: string,
  departmentId: string,
): Promise<string[]> {
  const rows = await all<any>(
    db,
    `SELECT DISTINCT u.email
       FROM school_email_department_members m JOIN platform_users u ON u.id = m.user_id
      WHERE m.school_id = ? AND m.department_id = ?`,
    [schoolId, departmentId],
  );
  if (rows.length) return rows.map((r) => r.email).slice(0, 10);
  const admins = await all<any>(
    db,
    `SELECT u.email FROM memberships m JOIN platform_users u ON u.id = m.user_id
      WHERE m.tenant_id = ? AND m.status = 'active' AND m.role IN ('owner','admin')`,
    [schoolId],
  );
  return admins.map((a) => a.email).slice(0, 10);
}

async function signPayload(env: Env, attachmentId: string, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.JWT_SECRET || "school-email"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${attachmentId}.${exp}`));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signed, expiring URL for an attachment. */
export async function signAttachmentUrl(env: Env, attachmentId: string, ttlSeconds = 300): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await signPayload(env, attachmentId, exp);
  return `/api/school-email/attachments/${attachmentId}?exp=${exp}&sig=${sig}`;
}

export async function verifyAttachmentSignature(
  env: Env,
  attachmentId: string,
  exp: string,
  sig: string,
): Promise<boolean> {
  const expires = Number(exp);
  if (!Number.isFinite(expires) || expires * 1000 < Date.now()) return false;
  const expected = await signPayload(env, attachmentId, expires);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export { EMAIL_DOMAIN };
