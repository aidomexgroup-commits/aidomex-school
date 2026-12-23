import { z } from "zod";
import { BROWSERS, BUILT_IN_ERRORS, DEVICES, PAGES, REF, scrubMessage, scrubSource } from "../../shared/rum.js";
import type { Env } from "../types";
import { POLICY } from "./access-policy";
import { all, first, newId, now, run } from "./db";

export const RAW_DAYS = 30;
/** The hours that limits are checked against. */
export const HEALTH_HOURS = 1;

const ms = z.number().min(0).max(600_000).transform(Math.round).nullish();
const page = z.string().transform((p) => (PAGES.includes(p) ? p : "other"));
const ROUTES = new Set(Object.keys(POLICY));
/** The route as registered on the server, or only its first part when no answer came. */
const route = z.string().max(200).transform((r) => (ROUTES.has(r) || /^[A-Z]{3,6} \/api\/[a-z-]{1,30}$/.test(r) ? r : "other"));
const status = z.number().int().min(0).max(599);
const ref = z.string().regex(REF);
const errorName = z.string().max(60).transform((n) => (BUILT_IN_ERRORS.includes(n) ? n : "Error"));

const view = z.object({ kind: z.literal("view"), page, load: ms, lcp: ms, inp: ms, cls: z.number().min(0).max(100).nullish(), calls: z.number().int().min(0).max(100_000).default(0) });
const api = z.object({ kind: z.literal("api"), page, route, status, duration: ms, ref: ref.nullish() });
const error = z.object({ kind: z.literal("error"), page, name: errorName, message: z.string().max(2000).default(""), source: z.string().max(500).default(""), ref: ref.nullish() });
const release = z.string().regex(/^[A-Za-z0-9._-]{1,40}$/).catch("unknown");
const about = { release, device: z.enum(DEVICES as [string, ...string[]]), browser: z.enum(BROWSERS as [string, ...string[]]).catch("Other") };

/** Unknown fields are dropped by zod, so nothing else can reach the database. */
export const batchSchema = z.object({ ...about, visitor: z.string().regex(/^[0-9a-f]{16}$/), events: z.array(z.discriminatedUnion("kind", [view, api, error])).min(1).max(50) });
/** One error that a person attaches to a ticket. */
export const faultSchema = z.object({ ...about, event: z.discriminatedUnion("kind", [api.extend({ ref }), error.extend({ ref })]) });

type Stored = z.output<typeof view> | z.output<typeof api> | z.output<typeof error>;
const row = (e: Stored) =>
  e.kind === "view" ? { ...e, cls: e.cls == null ? null : Math.round(e.cls * 1000) / 1000 }
    : e.kind === "api" ? { ...e, name: e.status ? `HTTP ${e.status}` : "No answer" }
      : { ...e, message: scrubMessage(e.name, e.message), source: scrubSource(`/assets/${e.source}`) || null };

/**
 * An error can arrive twice: with a ticket and as a measurement. It is kept
 * once, and counts as measured in either order.
 * The country comes from Cloudflare. The internet address itself is never stored.
 */
export async function store(env: Env, b: { release: string; device: string; browser: string; visitor: string | null }, events: Stored[], country: string, reported = false): Promise<void> {
  await run(
    env.DB,
    `INSERT INTO rum_events (at, kind, page, visitor, release, device, browser, country, load_ms, lcp_ms, inp_ms, cls, calls, route, status, duration_ms, ref, name, message, source, reported)
     SELECT ?, j.value->>'kind', j.value->>'page', ?, ?, ?, ?, ?, j.value->>'load', j.value->>'lcp', j.value->>'inp', j.value->>'cls', j.value->>'calls', j.value->>'route', j.value->>'status',
            j.value->>'duration', j.value->>'ref', j.value->>'name', j.value->>'message', j.value->>'source', ? FROM json_each(?) j WHERE true
     ON CONFLICT DO UPDATE SET reported = 0, visitor = excluded.visitor WHERE rum_events.reported = 1 AND excluded.reported = 0`,
    [now(), b.visitor, b.release, b.device, b.browser, /^[A-Z]{2}$/.test(country) ? country : "??", reported ? 1 : 0, JSON.stringify(events.map(row))],
  );
}

export type Settings = { is_on: number; sample_percent: number; max_lcp_ms: number; max_inp_ms: number; max_error_percent: number; max_api_fail_percent: number; min_views: number; checked_at: string | null };
export const settings = async (db: D1Database) => (await first<Settings>(db, "SELECT * FROM monitor_settings WHERE id = 1"))!;

/** A request failed when no answer came or the server had a fault. Refusals such as 403 are normal work. */
const FAILED = "(status = 0 OR status >= 500)";
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
export const since = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

/** Only these texts are put into SQL. */
export const GROUPS = { all: "'all'", hour: "substr(at, 1, 13)", day: "substr(at, 1, 10)", page: "page", device: "device", browser: "browser", country: "country", release: "release" } as const;
export type Group = keyof typeof GROUPS;

export type Summary = {
  key: string; views: number; people: number; load: number | null; lcp: number | null; inp: number | null; cls: number | null;
  lcpViews: number; errors: number; errorPeople: number; errorPercent: number | null; calls: number; apiFailed: number; apiSlow: number; apiFailPercent: number | null;
};

/**
 * Totals and 75th percentiles for each group. The 75th percentile means that
 * three of four page views were at least this good.
 */
export async function summary(db: D1Database, group: Group, from: string): Promise<Summary[]> {
  const g = GROUPS[group];
  const p75 = (column: string) => all<any>(
    db,
    `SELECT k, v, n FROM (SELECT ${g} AS k, ${column} AS v, ROW_NUMBER() OVER (PARTITION BY ${g} ORDER BY ${column}) AS r, COUNT(*) OVER (PARTITION BY ${g}) AS n
       FROM rum_events WHERE kind = 'view' AND at >= ? AND ${column} IS NOT NULL) WHERE r = (3 * n + 3) / 4`,
    [from],
  );
  const [views, faults, load, lcp, inp, cls] = await Promise.all([
    all<any>(db, `SELECT ${g} AS k, COUNT(*) AS views, COUNT(DISTINCT visitor) AS people, COALESCE(SUM(calls),0) AS calls FROM rum_events WHERE kind = 'view' AND at >= ? GROUP BY k`, [from]),
    all<any>(
      db,
      `SELECT ${g} AS k, SUM(kind = 'error') AS errors, COUNT(DISTINCT CASE WHEN kind = 'error' OR ${FAILED} THEN visitor END) AS errorPeople,
              SUM(kind = 'api' AND ${FAILED}) AS apiFailed, SUM(kind = 'api' AND NOT ${FAILED}) AS apiSlow
         FROM rum_events WHERE kind IN ('api','error') AND at >= ? AND reported = 0 GROUP BY k`,
      [from],
    ),
    p75("load_ms"), p75("lcp_ms"), p75("inp_ms"), p75("cls"),
  ]);
  const find = (rows: any[], k: string) => rows.find((r) => r.k === k);
  const keys = [...new Set([...views, ...faults].map((r) => r.k as string))];
  return keys.map((k) => {
    const v = find(views, k) || { views: 0, people: 0, calls: 0 };
    const f = find(faults, k) || { errors: 0, errorPeople: 0, apiFailed: 0, apiSlow: 0 };
    return {
      key: k, views: v.views, people: v.people, load: find(load, k)?.v ?? null, lcp: find(lcp, k)?.v ?? null, inp: find(inp, k)?.v ?? null, cls: find(cls, k)?.v ?? null,
      lcpViews: find(lcp, k)?.n ?? 0, errors: f.errors, errorPeople: f.errorPeople, errorPercent: v.people ? Math.min(100, percent(f.errorPeople, v.people)!) : null,
      calls: v.calls, apiFailed: f.apiFailed, apiSlow: f.apiSlow, apiFailPercent: v.calls ? Math.min(100, percent(f.apiFailed, v.calls)!) : null,
    };
  });
}

export const MEASURES = ["lcp", "inp", "errors", "api"] as const;
export function compare(s: Settings, t: Summary | undefined) {
  const of = { lcp: [t?.lcp, s.max_lcp_ms], inp: [t?.inp, s.max_inp_ms], errors: [t?.errorPercent, s.max_error_percent], api: [t?.apiFailPercent, s.max_api_fail_percent] } as Record<string, [number | null | undefined, number]>;
  return MEASURES.map((measure) => ({ measure, value: of[measure][0] ?? null, max: of[measure][1] }));
}

/** Runs every 10 minutes. Opens an alert once, tells the owners, and ends it when the value is normal again. */
export async function checkLimits(env: Env): Promise<void> {
  const s = await settings(env.DB);
  const ts = now();
  await run(env.DB, "UPDATE monitor_settings SET checked_at = ? WHERE id = 1", [ts]);
  if (!s.is_on) { await run(env.DB, "UPDATE monitor_alerts SET ended_at = ? WHERE ended_at IS NULL", [ts]); return; }
  const [total] = await summary(env.DB, "all", since(HEALTH_HOURS));
  // Too few page views say nothing, in either direction.
  if (!total || total.views < s.min_views) return;
  for (const { measure, value, max } of compare(s, total)) {
    if (value === null) continue;
    if (value <= max) { await run(env.DB, "UPDATE monitor_alerts SET ended_at = ? WHERE measure = ? AND ended_at IS NULL", [ts, measure]); continue; }
    const res = await run(env.DB, "INSERT OR IGNORE INTO monitor_alerts (id, measure, value, max_value, views, started_at) VALUES (?,?,?,?,?,?)", [newId("alr"), measure, value, max, total.views, ts]);
    if (!res.meta?.changes) continue;
    const owners = await all<any>(env.DB, "SELECT u.email FROM platform_staff p JOIN platform_users u ON u.id = p.user_id WHERE p.role IN ('owner','monitoring') AND p.status = 'active' AND u.status = 'active'");
    for (const { email } of owners) {
      try { await env.NOTIFICATIONS.send({ type: "monitor_alert", to: email, measure, value, max, views: total.views }); }
      catch (error: any) { console.error("monitoring alert not queued", { measure, name: error?.name || "unknown" }); }
    }
  }
}

/** In small parts, so that one run never holds the database for long. */
export async function deleteOld(env: Env): Promise<void> {
  const before = since(RAW_DAYS * 24);
  for (let i = 0; i < 10; i++) {
    const res = await run(env.DB, "DELETE FROM rum_events WHERE id IN (SELECT id FROM rum_events WHERE at < ? ORDER BY at LIMIT 2000)", [before]);
    if ((res.meta?.changes || 0) < 2000) return;
  }
}
