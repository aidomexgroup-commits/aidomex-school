import { Hono } from "hono";
import { z } from "zod";
import { REF } from "../../shared/rum.js";
import type { Env, AppVariables } from "../types";
import { afterReply } from "../lib/bot-check";
import { all, first } from "../lib/db";
import { HEALTH_HOURS, RAW_DAYS, batchSchema, checkLimits, compare, settings, since, store, summary, type Group } from "../lib/monitoring";
import { clientIp, hashIdentifier, rateLimit } from "../lib/otp";
import { changeWithAudit } from "../lib/platform";

type App = { Bindings: Env; Variables: AppVariables };
export const countryOf = (c: any): string => String(c.req.raw.cf?.country || c.req.header("cf-ipcountry") || "");

// ---------- Browsers ----------

export const publicRum = new Hono<App>();

/** Tells the browser whether to ask at all, and how many visits to measure. */
publicRum.get("/", async (c) => {
  const s = await settings(c.env.DB);
  c.header("Cache-Control", "public, max-age=600");
  return c.json({ on: !!s.is_on, sample: s.sample_percent });
});

/** Always answers at once and the same way. Whatever is wrong is dropped. */
publicRum.post("/", async (c) => {
  if (Number(c.req.header("content-length") || 0) > 60_000) return c.body(null, 204);
  const text = await c.req.text().catch(() => "");
  const country = countryOf(c);
  const ip = clientIp(c.req.raw);
  await afterReply(c, async () => {
    if (text.length > 60_000) return;
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { return; }
    const parsed = batchSchema.safeParse(json);
    if (!parsed.success || !(await settings(c.env.DB)).is_on) return;
    // A whole school can share one address, so the limit for each address is high.
    const each = await rateLimit(c.env.DB, `rum:ip:${await hashIdentifier(c.env.JWT_SECRET, "ip", ip)}`, 3000, 60 * 60 * 1000);
    if (!each.allowed || !(await rateLimit(c.env.DB, "rum:all", 100_000, 24 * 60 * 60 * 1000)).allowed) return;
    await store(c.env, parsed.data, parsed.data.events, country);
  });
  return c.body(null, 204);
});

// ---------- Command center ----------

const app = new Hono<App>();
const RANGES: Record<string, { hours: number; bucket: Group }> = { "24h": { hours: 24, bucket: "hour" }, "7d": { hours: 7 * 24, bucket: "day" }, "30d": { hours: RAW_DAYS * 24, bucket: "day" } };

app.get("/monitoring", async (c) => {
  const range = c.req.query("range") || "24h";
  if (!Object.hasOwn(RANGES, range)) return c.json({ error: "unknown time range" }, 400);
  const { hours, bucket } = RANGES[range];
  const from = since(hours);
  const s = await settings(c.env.DB);
  const [live, total, trend, pages, devices, browsers, countries, releases, errors, routes, alerts] = await Promise.all([
    summary(c.env.DB, "all", since(HEALTH_HOURS)), summary(c.env.DB, "all", from), summary(c.env.DB, bucket, from), summary(c.env.DB, "page", from),
    summary(c.env.DB, "device", from), summary(c.env.DB, "browser", from), summary(c.env.DB, "country", from), summary(c.env.DB, "release", from),
    all<any>(
      c.env.DB,
      `SELECT name, message, source, page, COUNT(*) AS times, COUNT(DISTINCT visitor) AS people, MAX(at) AS lastAt, MAX(release) AS release, MAX(ref) AS ref
         FROM rum_events WHERE kind = 'error' AND at >= ? AND reported = 0 GROUP BY name, message, source, page ORDER BY people DESC, times DESC LIMIT 20`,
      [from],
    ),
    all<any>(
      c.env.DB,
      `SELECT route, SUM(status = 0 OR status >= 500) AS failed, SUM(status > 0 AND status < 500) AS slow, COUNT(DISTINCT visitor) AS people, MAX(duration_ms) AS longest
         FROM rum_events WHERE kind = 'api' AND at >= ? AND reported = 0 GROUP BY route ORDER BY failed DESC, slow DESC LIMIT 20`,
      [from],
    ),
    all<any>(c.env.DB, "SELECT id, measure, value, max_value AS max, views, started_at AS startedAt, ended_at AS endedAt FROM monitor_alerts ORDER BY ended_at IS NOT NULL, started_at DESC LIMIT 20"),
  ]);
  c.header("Cache-Control", "private, no-store");
  const byViews = (rows: typeof pages) => rows.sort((a, b) => b.views - a.views).slice(0, 15);
  return c.json({
    on: !!s.is_on, samplePercent: s.sample_percent, minViews: s.min_views, checkedAt: s.checked_at, range, from, bucket, healthHours: HEALTH_HOURS, rawDays: RAW_DAYS,
    health: { views: live[0]?.views || 0, enough: (live[0]?.views || 0) >= s.min_views, measures: compare(s, live[0]) },
    total: total[0] || null,
    trend: trend.sort((a, b) => a.key.localeCompare(b.key)),
    // One slow view alone does not make a page slow.
    slowPages: pages.filter((p) => p.lcp !== null && p.lcpViews >= 5).sort((a, b) => b.lcp! - a.lcp!).slice(0, 10),
    devices: byViews(devices), browsers: byViews(browsers), countries: byViews(countries), releases: byViews(releases),
    errors, routes, alerts,
  });
});

app.get("/monitoring/errors/:ref", async (c) => {
  const ref = c.req.param("ref").toUpperCase();
  const row = REF.test(ref) ? await errorByRef(c.env.DB, ref) : null;
  return row ? c.json({ error: row }) : c.json({ error: `No error with this reference. Details are kept for ${RAW_DAYS} days.` }, 404);
});

/** What an agent needs to find the fault. The browser's daily number is left out. */
export const errorByRef = (db: D1Database, ref: string) =>
  first<any>(db, "SELECT ref, at, kind, page, release, device, browser, country, route, status, duration_ms AS duration, name, message, source FROM rum_events WHERE ref = ?", [ref]);

app.get("/monitoring/settings", async (c) => {
  const s = await settings(c.env.DB);
  return c.json({ on: !!s.is_on, sample: s.sample_percent, lcp: s.max_lcp_ms, inp: s.max_inp_ms, errors: s.max_error_percent, api: s.max_api_fail_percent, minViews: s.min_views });
});
const settingsSchema = z.object({
  on: z.boolean(), sample: z.number().int().min(1).max(100), lcp: z.number().int().min(500).max(60_000), inp: z.number().int().min(50).max(10_000),
  errors: z.number().min(0.1).max(100), api: z.number().min(0.1).max(100), minViews: z.number().int().min(5).max(100_000),
});
app.put("/monitoring/settings", async (c) => {
  const parsed = settingsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "One of the values is not possible." }, 400);
  const d = parsed.data;
  await changeWithAudit(
    c.env,
    { sql: "UPDATE monitor_settings SET is_on = ?, sample_percent = ?, max_lcp_ms = ?, max_inp_ms = ?, max_error_percent = ?, max_api_fail_percent = ?, min_views = ? WHERE id = 1", params: [d.on ? 1 : 0, d.sample, d.lcp, d.inp, d.errors, d.api, d.minViews] },
    { actorUserId: c.get("user")!.id, action: "command.monitoring_changed", targetType: "monitor_settings", targetId: "1", metadata: d },
  );
  await checkLimits(c.env);
  return c.json({ ok: true });
});

export default app;
