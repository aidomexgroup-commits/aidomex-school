import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first } from "../lib/db";
import { HEALTH_HOURS, compare, settings, since, summary } from "../lib/monitoring";
import { platformCan } from "../lib/platform";
import { recentActivity } from "./command";
import { COLUMNS, LIST, OVERDUE, VIEWS, isSafetyReader } from "./command_tickets";

/** The first page of the command center: what needs somebody now. */
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const SHORT = 5;
/** Schools and accounts were stored with two date formats, so dates are compared as numbers. */
const after = (column: string, days: number) => `julianday(${column}) > julianday('now') - ${days}`;

async function health(c: any) {
  const [s, [total], open] = await Promise.all([
    settings(c.env.DB),
    summary(c.env.DB, "all", since(HEALTH_HOURS)),
    all<any>(c.env.DB, "SELECT measure, started_at AS startedAt FROM monitor_alerts WHERE ended_at IS NULL"),
  ]);
  const views = total?.views || 0;
  return {
    on: !!s.is_on, views, enough: views >= s.min_views, minViews: s.min_views, checkedAt: s.checked_at,
    // The check runs every 10 minutes. After 30 it is not running.
    checksLate: !!s.is_on && (!s.checked_at || Date.now() - Date.parse(s.checked_at) > 30 * 60_000),
    measures: compare(s, total), alerts: open,
  };
}

async function registrations(c: any) {
  const db = c.env.DB;
  const counts = (table: string, where = "1") => first<any>(db, `SELECT COALESCE(SUM(${after("created_at", 1)}),0) AS day, COUNT(*) AS week FROM ${table} WHERE ${after("created_at", 7)} AND ${where}`);
  const [schools, accounts, newest] = await Promise.all([
    counts("tenants"),
    counts("platform_users", "NOT EXISTS (SELECT 1 FROM platform_staff p WHERE p.user_id = platform_users.id)"),
    all<any>(db, `SELECT id, name, created_at AS registeredAt, listing_review AS review FROM tenants WHERE ${after("created_at", 7)} ORDER BY julianday(created_at) DESC LIMIT ${SHORT}`),
  ]);
  return { schools, accounts, newest };
}

async function listings(c: any) {
  const where = "listing_review = 'pending' AND status NOT IN ('suspended','cancelled')";
  const [n, oldest] = await Promise.all([
    first<any>(c.env.DB, `SELECT COUNT(*) AS n FROM tenants WHERE ${where}`),
    all<any>(c.env.DB, `SELECT id, name, listing_requested_at AS requestedAt FROM tenants WHERE ${where} ORDER BY listing_requested_at LIMIT ${SHORT}`),
  ]);
  return { count: n.n, oldest };
}

async function tickets(c: any) {
  const reader = await isSafetyReader(c);
  const db = c.env.DB;
  // Child-safety reports appear only for the people named to read them.
  const visible = `t.status NOT IN ('resolved','closed') AND (t.category <> 'child_safety' OR ${reader ? 1 : 0} = 1)`;
  const urgent = "(t.priority = 'urgent' OR t.category = 'child_safety')";
  const [n, first_, waiting, readers] = await Promise.all([
    first<any>(db, `SELECT COUNT(*) AS open, COALESCE(SUM(${urgent}),0) AS urgent, COALESCE(SUM(${OVERDUE}),0) AS overdue ${LIST} WHERE ${visible}`),
    all<any>(db, `SELECT ${COLUMNS}, ${OVERDUE} AS overdue ${LIST} WHERE ${visible} AND (${urgent} OR ${OVERDUE}) ORDER BY (t.category = 'child_safety') DESC, overdue DESC, t.created_at LIMIT ${SHORT}`),
    first<any>(db, `SELECT COUNT(*) AS n FROM support_tickets t WHERE ${VIEWS.safety}`),
    first<any>(db, "SELECT COUNT(*) AS n FROM child_safety_readers x JOIN platform_staff p ON p.user_id = x.user_id AND p.status = 'active'"),
  ]);
  return {
    ...n,
    first: first_.map((t) => ({ id: t.id, number: t.number, subject: t.subject, priority: t.priority, category: t.category, overdue: !!t.overdue, dueAt: t.dueAt })),
    ...(c.get("platform")!.role === "owner" ? { unreadableSafety: readers.n === 0 ? waiting.n : 0 } : {}),
  };
}

async function signups(c: any) {
  const [n, newest] = await Promise.all([
    first<any>(c.env.DB, "SELECT COUNT(*) AS n FROM signup_flags WHERE status = 'open'"),
    all<any>(
      c.env.DB,
      `SELECT f.id, f.reason, f.created_at AS createdAt, u.full_name AS name, t.name AS schoolName FROM signup_flags f JOIN platform_users u ON u.id = f.user_id
         LEFT JOIN tenants t ON t.id = f.tenant_id WHERE f.status = 'open' ORDER BY f.created_at DESC LIMIT ${SHORT}`,
    ),
  ]);
  return { count: n.n, newest };
}

/** Each part and the permission it needs. A part the role may not see is not even mentioned. */
const PARTS: [name: string, permission: string, load: (c: any) => Promise<unknown>][] = [
  ["health", "monitoring.read", health],
  ["tickets", "tickets.manage", tickets],
  ["registrations", "registrations.moderate", registrations],
  ["listings", "registrations.moderate", listings],
  ["signups", "registrations.moderate", signups],
  ["activity", "activity.read", async (c) => (await recentActivity(c.env.DB, "9999", "", 6)).activity],
];

app.get("/overview", async (c) => {
  const mine = PARTS.filter(([, permission]) => platformCan(c.get("platform")!, permission));
  // One broken part must not hide the others.
  const loaded = await Promise.all(mine.map(async ([name, , load]) => {
    try { return [name, await load(c)]; } catch (error: any) { console.error("overview part failed", { name, reason: error?.name || "unknown" }); return [name, { failed: true }]; }
  }));
  c.header("Cache-Control", "private, no-store");
  return c.json({ at: new Date().toISOString(), ...Object.fromEntries(loaded) });
});

export default app;
