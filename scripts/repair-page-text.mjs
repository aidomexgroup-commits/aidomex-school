#!/usr/bin/env node
/**
 * Repairs school page text that shows "&amp;amp;nbsp;" because older versions
 * encoded it again at every save.
 *
 *   node scripts/repair-page-text.mjs                          preview, local database
 *   node scripts/repair-page-text.mjs --target staging         preview, staging
 *   node scripts/repair-page-text.mjs --target production      preview, production
 *   ... --apply              repair, after showing the preview and asking
 *   ... --undo <file>        put the old text back, from the file --apply wrote
 *
 * Without --apply or --undo it only reads. Only damaged fields are touched, and
 * only while they still hold the text that was shown. The old text is saved in
 * backups/ before anything changes.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { RICH_FIELDS, isOverEncoded, repairRichText, textOfRich } from "../shared/rich-text.js";

const TARGETS = {
  local: ["aidomex-db", "--local"],
  staging: ["aidomex-staging-db", "--remote", "-c", "wrangler.staging.jsonc"],
  production: ["aidomex-db", "--remote"],
};
const MAX_SQL = 90_000; // D1 refuses a statement above 100 KB.

export const SELECT = "SELECT id, slug, name, about_json, admissions_profile_json FROM tenants WHERE about_json LIKE '%&amp;%' OR admissions_profile_json LIKE '%&amp;%' ORDER BY slug";

/** Finds the damaged fields. `cut` means an old save had already dropped the end. */
export function findDamage(rows) {
  const found = [];
  for (const row of rows) {
    for (const [column, fields] of Object.entries(RICH_FIELDS)) {
      let values;
      try { values = JSON.parse(row[column] || "{}"); } catch { continue; }
      for (const [field, max] of Object.entries(fields)) {
        const before = values?.[field];
        if (!isOverEncoded(before)) continue;
        found.push({ id: row.id, slug: row.slug, name: row.name, column, field, before, after: repairRichText(before), cut: before.length >= max });
      }
    }
  }
  return found;
}

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** One guarded statement per field, plus one audit line per school. */
export function buildStatements(changes, action = "tenant.page_text_repaired", now = new Date().toISOString()) {
  const list = changes.map((c) => {
    if (!RICH_FIELDS[c.column] || !Object.hasOwn(RICH_FIELDS[c.column], c.field)) throw new Error(`Unknown field ${c.column}.${c.field}`);
    const path = quote(`$.${c.field}`);
    // The new save time makes an editor that is still open reload before saving.
    return `UPDATE tenants SET ${c.column} = json_set(${c.column}, ${path}, ${quote(c.after)}), profile_updated_at = ${quote(now)}, updated_at = ${quote(now)} WHERE id = ${quote(c.id)} AND json_extract(${c.column}, ${path}) = ${quote(c.before)}`;
  });
  for (const id of new Set(changes.map((c) => c.id))) {
    list.push(`INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id) SELECT 'aud_${randomUUID()}', id, NULL, ${quote(action)}, 'tenant', id FROM tenants WHERE id = ${quote(id)} AND profile_updated_at = ${quote(now)}`);
  }
  return list;
}

export function reverse(changes) {
  return changes.map((c) => ({ ...c, before: c.after, after: c.before }));
}

function d1(target, sql) {
  const run = spawnSync("npx", ["wrangler", "d1", "execute", ...TARGETS[target], "--yes", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`The ${target} database refused the command.\n${(run.stderr || run.stdout || String(run.error)).slice(0, 1500)}`);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf("["))).at(-1).results;
}

function show(changes) {
  const short = (s) => (s.length > 220 ? `${s.slice(0, 220)}…` : s);
  for (const c of changes) {
    console.log(`\n${c.name} (/schools/${c.slug}) — ${c.field}`);
    console.log(`  now:   ${short(textOfRich(c.before))}`);
    console.log(`  after: ${short(textOfRich(c.after))}`);
    if (c.cut) console.log("  note:  an old save may have cut off the end of this text. The school should read it.");
  }
}

async function main(argv) {
  const value = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const target = value("--target") || "local";
  if (!Object.hasOwn(TARGETS, target)) throw new Error("--target must be local, staging or production.");
  const undo = argv.includes("--undo");
  const apply = argv.includes("--apply");
  let changes;
  if (undo) {
    const file = value("--undo");
    if (!file) throw new Error("Give the backup file after --undo.");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (saved.target !== target) throw new Error(`This file belongs to the ${saved.target} database. Add --target ${saved.target}.`);
    changes = reverse(saved.changes);
  } else {
    changes = findDamage(d1(target, SELECT));
  }
  if (!changes.length) { console.log(`No damaged text in the ${target} database.`); return; }
  show(changes);
  console.log(`\n${changes.length} text(s) in ${new Set(changes.map((c) => c.id)).size} school(s), ${target} database.`);
  if (!apply && !undo) { console.log("Preview only. Nothing was changed. Add --apply to repair."); return; }

  const statements = buildStatements(changes, undo ? "tenant.page_text_repair_undone" : undefined);
  const large = statements.find((s) => Buffer.byteLength(s) > MAX_SQL);
  if (large) throw new Error("One text is too long for the database command. Nothing was changed.");
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const typed = await ask.question(`Type ${target} to ${undo ? "put the old text back" : "repair these texts"}: `);
  ask.close();
  if (typed.trim() !== target) throw new Error("Nothing was changed.");

  if (!undo) {
    mkdirSync("backups", { recursive: true });
    const file = `backups/page-text-${target}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    writeFileSync(file, JSON.stringify({ target, changes }, null, 1), { flag: "wx", mode: 0o600 });
    console.log(`The old text is saved in ${file}`);
  }
  let batch = "";
  for (const s of statements) {
    if (batch && Buffer.byteLength(batch) + Buffer.byteLength(s) > MAX_SQL) { d1(target, batch); batch = ""; }
    batch += `${s};\n`;
  }
  d1(target, batch);
  if (undo) { console.log("The old text is back, except where a school has edited it since."); return; }
  const left = findDamage(d1(target, SELECT)).length;
  console.log(left ? `${left} text(s) are still damaged, because they changed meanwhile. Run the preview again.` : "Done. No damaged text is left.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
