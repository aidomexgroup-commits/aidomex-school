import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, newId, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant } from "../middleware/auth";
import { EMAIL_DOMAIN, mailboxAccess, provisionSchoolEmail } from "../lib/school-email";
import {
  departmentNotifyEmails,
  replySubject,
  sendFromAddress,
  signAttachmentUrl,
  verifyAttachmentSignature,
} from "../lib/school-mail";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => {
  const a = requireAuth(c);
  if (a) return a;
  const t = requireTenant(c);
  if (t) return t;
  await next();
});

type Access = {
  tenantId: string;
  userId: string;
  manage: boolean;
  canSend: boolean;
  departmentIds: Set<string>;
};

async function access(c: any): Promise<Access | null> {
  const user = c.get("user");
  const tenant = c.get("tenant");
  const membership = c.get("membership");
  if (!user || !tenant) return null;
  if (user.isPlatformAdmin) {
    return { tenantId: tenant.tenantId, userId: user.id, manage: true, canSend: true, departmentIds: new Set() };
  }
  if (!membership) return null;
  const m = await mailboxAccess(c.env.DB, user.id, tenant.tenantId, membership.role);
  return { tenantId: tenant.tenantId, userId: user.id, ...m };
}

/** Department ids the caller may read, or null for "all". */
function visibleDepartments(a: Access): string[] | null {
  return a.manage ? null : [...a.departmentIds];
}

app.get("/overview", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);

  const departments = await all<any>(
    c.env.DB,
    "SELECT id, code, display_name AS displayName, description, enabled, sort_order AS sortOrder FROM school_email_departments WHERE school_id = ? ORDER BY sort_order, code",
    [a.tenantId],
  );
  const addresses = await all<any>(
    c.env.DB,
    `SELECT a.id, a.address, a.display_name AS displayName, a.status, a.department_id AS departmentId,
            a.reply_to AS replyTo, d.code AS departmentCode, d.display_name AS departmentName
       FROM school_email_addresses a LEFT JOIN school_email_departments d ON d.id = a.department_id
      WHERE a.school_id = ? ORDER BY d.sort_order, a.address`,
    [a.tenantId],
  );
  const tenant = await first<any>(c.env.DB, "SELECT email_slug FROM tenants WHERE id = ?", [a.tenantId]);

  const visible = visibleDepartments(a);
  const unreadSql =
    visible === null
      ? "SELECT COUNT(*) AS n FROM school_email_messages WHERE school_id = ? AND direction = 'inbound' AND read_at IS NULL"
      : `SELECT COUNT(*) AS n FROM school_email_messages WHERE school_id = ? AND direction = 'inbound' AND read_at IS NULL AND department_id IN (${visible.map(() => "?").join(",") || "''"})`;
  const unread = await first<any>(c.env.DB, unreadSql, visible === null ? [a.tenantId] : [a.tenantId, ...visible]);

  return c.json({
    domain: EMAIL_DOMAIN,
    emailSlug: tenant?.email_slug || null,
    permissions: { manage: a.manage, canSend: a.canSend, departments: [...a.departmentIds] },
    departments: departments.filter((d) => a.manage || a.departmentIds.has(d.id)),
    addresses: addresses.filter(
      (ad) => a.manage || !ad.departmentId || a.departmentIds.has(ad.departmentId),
    ),
    unread: unread?.n || 0,
  });
});

/** Re-runs departmental provisioning (used after a plan change or a failure). */
app.post("/addresses/sync", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  if (!a.manage) return c.json({ error: "forbidden" }, 403);
  const result = await provisionSchoolEmail(c.env, { tenantId: a.tenantId });
  await audit(c.env, {
    tenantId: a.tenantId,
    actorUserId: a.userId,
    action: "school_email.provisioned",
    targetType: "tenant",
    targetId: a.tenantId,
    metadata: { addresses: result.addresses.length },
  });
  return c.json({ slug: result.slug, addresses: result.addresses });
});

const addressPatch = z.object({
  displayName: z.string().min(2).max(120).optional(),
  replyTo: z.string().email().max(254).nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

app.patch("/addresses/:id", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  if (!a.manage) return c.json({ error: "forbidden" }, 403);
  const parsed = addressPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const row = await first<any>(c.env.DB, "SELECT id FROM school_email_addresses WHERE id = ? AND school_id = ?", [
    c.req.param("id"),
    a.tenantId,
  ]);
  if (!row) return c.json({ error: "not found" }, 404);

  const sets: string[] = [];
  const params: any[] = [];
  if (parsed.data.displayName !== undefined) {
    sets.push("display_name = ?");
    params.push(parsed.data.displayName);
  }
  if (parsed.data.replyTo !== undefined) {
    sets.push("reply_to = ?");
    params.push(parsed.data.replyTo);
  }
  if (parsed.data.status !== undefined) {
    sets.push("status = ?");
    params.push(parsed.data.status);
  }
  if (!sets.length) return c.json({ ok: true });
  sets.push("updated_at = ?");
  params.push(now(), c.req.param("id"), a.tenantId);
  await run(c.env.DB, `UPDATE school_email_addresses SET ${sets.join(", ")} WHERE id = ? AND school_id = ?`, params);

  await audit(c.env, {
    tenantId: a.tenantId,
    actorUserId: a.userId,
    action: "school_email.address_updated",
    targetType: "school_email_address",
    targetId: c.req.param("id"),
    metadata: parsed.data,
  });
  return c.json({ ok: true });
});

app.get("/departments/:id/members", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  if (!a.manage && !a.departmentIds.has(c.req.param("id"))) return c.json({ error: "forbidden" }, 403);
  const rows = await all<any>(
    c.env.DB,
    `SELECT m.user_id AS userId, m.can_send AS canSend, u.full_name AS name, u.email
       FROM school_email_department_members m JOIN platform_users u ON u.id = m.user_id
      WHERE m.school_id = ? AND m.department_id = ?`,
    [a.tenantId, c.req.param("id")],
  );
  return c.json({ members: rows });
});

app.post("/departments/:id/members", async (c) => {
  const a = await access(c);
  if (!a || !a.manage) return c.json({ error: "forbidden" }, 403);
  const parsed = z
    .object({ email: z.string().email(), canSend: z.boolean().optional() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const department = await first<any>(c.env.DB, "SELECT id FROM school_email_departments WHERE id = ? AND school_id = ?", [
    c.req.param("id"),
    a.tenantId,
  ]);
  if (!department) return c.json({ error: "not found" }, 404);

  const member = await first<any>(
    c.env.DB,
    `SELECT u.id FROM platform_users u JOIN memberships m ON m.user_id = u.id
      WHERE lower(u.email) = ? AND m.tenant_id = ? AND m.status = 'active'`,
    [parsed.data.email.toLowerCase(), a.tenantId],
  );
  if (!member) return c.json({ error: "member not found in this school", code: "not_a_member" }, 404);

  await run(
    c.env.DB,
    `INSERT INTO school_email_department_members (id, school_id, department_id, user_id, can_send)
     VALUES (?,?,?,?,?)
     ON CONFLICT(school_id, department_id, user_id) DO UPDATE SET can_send = excluded.can_send`,
    [newId("sdm"), a.tenantId, department.id, member.id, parsed.data.canSend === false ? 0 : 1],
  );
  await audit(c.env, {
    tenantId: a.tenantId,
    actorUserId: a.userId,
    action: "school_email.department_member_added",
    targetType: "school_email_department",
    targetId: department.id,
    metadata: { userId: member.id },
  });
  return c.json({ ok: true }, 201);
});

app.delete("/departments/:id/members/:userId", async (c) => {
  const a = await access(c);
  if (!a || !a.manage) return c.json({ error: "forbidden" }, 403);
  await run(
    c.env.DB,
    "DELETE FROM school_email_department_members WHERE school_id = ? AND department_id = ? AND user_id = ?",
    [a.tenantId, c.req.param("id"), c.req.param("userId")],
  );
  return c.json({ ok: true });
});

app.get("/messages", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);

  const direction = c.req.query("direction");
  const departmentId = c.req.query("departmentId");
  const status = c.req.query("status");
  const q = (c.req.query("q") || "").trim();
  const limit = Math.min(Number(c.req.query("limit") || 25) || 25, 100);
  const offset = Math.max(Number(c.req.query("offset") || 0) || 0, 0);

  const where: string[] = ["school_id = ?"];
  const params: any[] = [a.tenantId];
  if (direction === "inbound" || direction === "outbound") {
    where.push("direction = ?");
    params.push(direction);
  }
  if (departmentId) {
    where.push("department_id = ?");
    params.push(departmentId);
  }
  if (status) {
    where.push("status = ?");
    params.push(status);
  }
  if (q) {
    where.push("(lower(subject) LIKE ? OR lower(from_address) LIKE ? OR lower(snippet) LIKE ?)");
    const like = `%${q.toLowerCase()}%`;
    params.push(like, like, like);
  }
  const visible = visibleDepartments(a);
  if (visible !== null) {
    if (!visible.length) return c.json({ messages: [], total: 0 });
    where.push(`department_id IN (${visible.map(() => "?").join(",")})`);
    params.push(...visible);
  }

  const rows = await all<any>(
    c.env.DB,
    `SELECT id, address_id AS addressId, department_id AS departmentId, direction, thread_id AS threadId,
            from_address AS fromAddress, from_name AS fromName, subject, snippet, status, read_at AS readAt,
            assigned_user_id AS assignedUserId, received_at AS receivedAt
       FROM school_email_messages WHERE ${where.join(" AND ")}
      ORDER BY received_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const total = await first<any>(c.env.DB, `SELECT COUNT(*) AS n FROM school_email_messages WHERE ${where.join(" AND ")}`, params);
  return c.json({ messages: rows, total: total?.n || 0, limit, offset });
});

async function loadVisibleMessage(c: any, a: Access) {
  const row = await first<any>(
    c.env.DB,
    `SELECT m.*, d.code AS departmentCode FROM school_email_messages m
       LEFT JOIN school_email_departments d ON d.id = m.department_id
      WHERE m.id = ? AND m.school_id = ?`,
    [c.req.param("id"), a.tenantId],
  );
  if (!row) return null;
  if (!a.manage && (!row.department_id || !a.departmentIds.has(row.department_id))) return null;
  return row;
}

app.get("/messages/:id", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  const message = await loadVisibleMessage(c, a);
  if (!message) return c.json({ error: "not found" }, 404);

  const thread = await all<any>(
    c.env.DB,
    `SELECT id, direction, from_address AS fromAddress, from_name AS fromName, to_json AS toJson, subject,
            body_text AS bodyText, status, received_at AS receivedAt
       FROM school_email_messages WHERE school_id = ? AND thread_id = ? ORDER BY received_at ASC`,
    [a.tenantId, message.thread_id],
  );
  const attachments = await all<any>(
    c.env.DB,
    "SELECT id, filename, content_type AS contentType, size_bytes AS sizeBytes FROM school_email_attachments WHERE school_id = ? AND message_id = ?",
    [a.tenantId, message.id],
  );
  const signed = await Promise.all(
    attachments.map(async (att) => ({ ...att, url: await signAttachmentUrl(c.env, att.id) })),
  );
  const events = await all<any>(
    c.env.DB,
    "SELECT event, reason, created_at AS createdAt FROM school_email_delivery_events WHERE school_id = ? AND message_id = ? ORDER BY created_at",
    [a.tenantId, message.id],
  );

  return c.json({
    message: {
      id: message.id,
      direction: message.direction,
      fromAddress: message.from_address,
      fromName: message.from_name,
      to: JSON.parse(message.to_json || "[]"),
      cc: JSON.parse(message.cc_json || "[]"),
      subject: message.subject,
      bodyText: message.body_text,
      hasHtml: !!message.body_html,
      status: message.status,
      departmentId: message.department_id,
      departmentCode: message.departmentCode,
      assignedUserId: message.assigned_user_id,
      readAt: message.read_at,
      receivedAt: message.received_at,
    },
    thread: thread.map((t) => ({ ...t, to: JSON.parse(t.toJson || "[]") })),
    attachments: signed,
    events,
  });
});

app.post("/messages/:id/read", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  const message = await loadVisibleMessage(c, a);
  if (!message) return c.json({ error: "not found" }, 404);
  if (!message.read_at) {
    await run(c.env.DB, "UPDATE school_email_messages SET read_at = ?, status = CASE WHEN status = 'new' THEN 'read' ELSE status END WHERE id = ? AND school_id = ?", [
      now(),
      message.id,
      a.tenantId,
    ]);
  }
  return c.json({ ok: true });
});

app.post("/messages/:id/assign", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  const parsed = z.object({ userId: z.string().min(3).nullable().optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const message = await loadVisibleMessage(c, a);
  if (!message) return c.json({ error: "not found" }, 404);
  if (!a.manage && !message.department_id) return c.json({ error: "forbidden" }, 403);

  if (parsed.data.userId) {
    const member = await first<any>(
      c.env.DB,
      "SELECT user_id FROM memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'",
      [a.tenantId, parsed.data.userId],
    );
    if (!member) return c.json({ error: "not a member of this school" }, 400);
  }
  await run(c.env.DB, "UPDATE school_email_messages SET assigned_user_id = ? WHERE id = ? AND school_id = ?", [
    parsed.data.userId || null,
    message.id,
    a.tenantId,
  ]);
  await audit(c.env, {
    tenantId: a.tenantId,
    actorUserId: a.userId,
    action: "school_email.assigned",
    targetType: "school_email_message",
    targetId: message.id,
    metadata: { assignedTo: parsed.data.userId || null },
  });
  return c.json({ ok: true });
});

const sendSchema = z.object({
  addressId: z.string().min(3),
  to: z.string().email().max(254),
  subject: z.string().min(1).max(200),
  text: z.string().min(1).max(20000),
  html: z.string().max(100000).optional().nullable(),
});

app.post("/send", async (c) => {
  const a = await access(c);
  if (!a) return c.json({ error: "forbidden" }, 403);
  if (!a.canSend) return c.json({ error: "forbidden: send not permitted for this department" }, 403);
  const parsed = sendSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const address = await first<any>(c.env.DB, "SELECT department_id FROM school_email_addresses WHERE id = ? AND school_id = ?", [
    parsed.data.addressId,
    a.tenantId,
  ]);
  if (!address) return c.json({ error: "address not found" }, 404);
  if (!a.manage && (!address.department_id || !a.departmentIds.has(address.department_id))) {
    return c.json({ error: "forbidden" }, 403);
  }

  try {
    const result = await sendFromAddress(c.env, {
      schoolId: a.tenantId,
      addressId: parsed.data.addressId,
      to: parsed.data.to,
      subject: parsed.data.subject,
      text: parsed.data.text,
      html: parsed.data.html || null,
      actorUserId: a.userId,
    });
    return c.json(result, 201);
  } catch (error: any) {
    if (error?.status === 404 || error?.status === 409) return c.json({ error: error.code }, error.status);
    return c.json({ error: "Email delivery failed. The message was not sent.", code: "email_send_failed" }, 502);
  }
});

app.post("/messages/:id/reply", async (c) => {
  const a = await access(c);
  if (!a || !a.canSend) return c.json({ error: "forbidden" }, 403);
  const parsed = z
    .object({ text: z.string().min(1).max(20000), html: z.string().max(100000).optional().nullable() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const message = await loadVisibleMessage(c, a);
  if (!message) return c.json({ error: "not found" }, 404);
  if (message.direction !== "inbound") return c.json({ error: "only received messages can be replied to" }, 400);
  if (!a.manage && (!message.department_id || !a.departmentIds.has(message.department_id))) {
    return c.json({ error: "forbidden" }, 403);
  }

  try {
    const result = await sendFromAddress(c.env, {
      schoolId: a.tenantId,
      addressId: message.address_id,
      to: message.from_address,
      subject: replySubject(message.subject),
      text: parsed.data.text,
      html: parsed.data.html || null,
      threadId: message.thread_id,
      inReplyTo: message.rfc_message_id,
      actorUserId: a.userId,
    });
    await run(c.env.DB, "UPDATE school_email_messages SET status = 'replied' WHERE id = ? AND school_id = ?", [
      message.id,
      a.tenantId,
    ]);
    return c.json(result, 201);
  } catch {
    return c.json({ error: "Email delivery failed. The message was not sent.", code: "email_send_failed" }, 502);
  }
});

app.post("/messages/:id/forward", async (c) => {
  const a = await access(c);
  if (!a || !a.canSend) return c.json({ error: "forbidden" }, 403);
  const parsed = z
    .object({ to: z.string().email().max(254), text: z.string().max(20000).optional() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const message = await loadVisibleMessage(c, a);
  if (!message) return c.json({ error: "not found" }, 404);

  try {
    const result = await sendFromAddress(c.env, {
      schoolId: a.tenantId,
      addressId: message.address_id,
      to: parsed.data.to,
      subject: `Fwd: ${(message.subject || "").replace(/^((re|fwd|fw)\s*:\s*)+/i, "")}`.slice(0, 200),
      text: `${parsed.data.text ? `${parsed.data.text}\n\n` : ""}---------- Forwarded message ----------\nFrom: ${message.from_address}\nSubject: ${message.subject || ""}\n\n${message.body_text || ""}`,
      actorUserId: a.userId,
    });
    return c.json(result, 201);
  } catch {
    return c.json({ error: "Email delivery failed. The message was not sent.", code: "email_send_failed" }, 502);
  }
});

app.get("/attachments/:id", async (c) => {
  const exp = c.req.query("exp") || "";
  const sig = c.req.query("sig") || "";
  const id = c.req.param("id");
  if (!(await verifyAttachmentSignature(c.env, id, exp, sig))) return c.json({ error: "invalid or expired link" }, 403);

  const row = await first<any>(
    c.env.DB,
    "SELECT filename, content_type, r2_key FROM school_email_attachments WHERE id = ?",
    [id],
  );
  if (!row) return c.json({ error: "not found" }, 404);
  const object = await c.env.FILES.get(row.r2_key);
  if (!object) return c.json({ error: "not found" }, 404);

  return new Response(object.body, {
    headers: {
      "Content-Type": row.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${row.filename.replace(/["\\]/g, "_")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=60",
    },
  });
});

app.get("/forwarding", async (c) => {
  const a = await access(c);
  if (!a || !a.manage) return c.json({ error: "forbidden" }, 403);
  const rows = await all<any>(
    c.env.DB,
    `SELECT f.id, f.to_email AS toEmail, f.enabled, f.address_id AS addressId, a.address
       FROM school_email_forwarding_rules f JOIN school_email_addresses a ON a.id = f.address_id
      WHERE f.school_id = ? ORDER BY f.created_at`,
    [a.tenantId],
  );
  return c.json({ rules: rows });
});

app.post("/forwarding", async (c) => {
  const a = await access(c);
  if (!a || !a.manage) return c.json({ error: "forbidden" }, 403);
  const parsed = z
    .object({ addressId: z.string().min(3), toEmail: z.string().email().max(254) })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const address = await first<any>(c.env.DB, "SELECT id FROM school_email_addresses WHERE id = ? AND school_id = ?", [
    parsed.data.addressId,
    a.tenantId,
  ]);
  if (!address) return c.json({ error: "address not found" }, 404);

  await run(
    c.env.DB,
    `INSERT INTO school_email_forwarding_rules (id, school_id, address_id, to_email, created_by)
     VALUES (?,?,?,?,?) ON CONFLICT(address_id, to_email) DO NOTHING`,
    [newId("sfr"), a.tenantId, parsed.data.addressId, parsed.data.toEmail.toLowerCase(), a.userId],
  );
  return c.json({ ok: true }, 201);
});

app.delete("/forwarding/:id", async (c) => {
  const a = await access(c);
  if (!a || !a.manage) return c.json({ error: "forbidden" }, 403);
  await run(c.env.DB, "DELETE FROM school_email_forwarding_rules WHERE id = ? AND school_id = ?", [
    c.req.param("id"),
    a.tenantId,
  ]);
  return c.json({ ok: true });
});

/** Notify list for a department, used by the queue dispatcher. */
export async function notifyRecipients(env: Env, schoolId: string, departmentId: string) {
  return departmentNotifyEmails(env.DB, schoolId, departmentId);
}

export default app;
