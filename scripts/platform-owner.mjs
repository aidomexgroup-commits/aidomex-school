#!/usr/bin/env node
/**
 * Creates the FIRST owner of the command center. There is no web page for this.
 *
 *   node scripts/platform-owner.mjs --email you@example.com                    local database
 *   node scripts/platform-owner.mjs --email you@example.com --target staging
 *   node scripts/platform-owner.mjs --email you@example.com --target production
 *   ... --print             only show the SQL, change nothing
 *   ... --recover           an existing owner lost their phone: reset their two-step sign-in
 *
 * It works once: when an owner exists it changes nothing. Further staff are
 * added by an owner inside the command center. No password is made or shown: the
 * owner signs in with an email code and then sets up two-step sign-in.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

const TARGETS = {
  local: ["aidomex-db", "--local"],
  staging: ["aidomex-staging-db", "--remote", "-c", "wrangler.staging.jsonc"],
  production: ["aidomex-db", "--remote"],
};

export function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  // Narrow on purpose: the address is written into SQL.
  if (!/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}$/.test(email)) throw new Error("Give a valid email address with --email.");
  return email;
}

export function buildSql(rawEmail, { recover = false } = {}) {
  const email = cleanEmail(rawEmail);
  const ts = new Date().toISOString();
  const user = `(SELECT id FROM platform_users WHERE lower(email) = '${email}')`;
  // The account may have been made earlier by somebody who knew the address, so
  // its password, two-step secret and sessions are cleared.
  const clean = (when) => [
    `UPDATE platform_users SET password_hash = '!passwordless', mfa_secret = NULL, mfa_pending_secret = NULL, mfa_enabled = 0, mfa_last_step = NULL WHERE lower(email) = '${email}' AND ${when}`,
    `DELETE FROM mfa_recovery_codes WHERE user_id = ${user} AND ${when}`,
    `UPDATE auth_sessions SET revoked_at = '${ts}' WHERE user_id = ${user} AND revoked_at IS NULL AND ${when}`,
    `UPDATE password_reset_tokens SET used_at = '${ts}' WHERE user_id = ${user} AND used_at IS NULL AND ${when}`,
  ];
  const log = (action, when) =>
    `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id) SELECT 'aud_${randomUUID()}', NULL, '${action}', 'platform_user', ${user} WHERE ${when}`;
  const result = `SELECT u.email, p.role, p.status FROM platform_staff p JOIN platform_users u ON u.id = p.user_id WHERE lower(u.email) = '${email}'`;

  if (recover) {
    const isOwner = `EXISTS (SELECT 1 FROM platform_staff WHERE user_id = ${user} AND role = 'owner' AND status = 'active')`;
    return [...clean(isOwner), log("command.owner_recovered", isOwner), result].join(";\n") + ";";
  }
  const noOwner = "NOT EXISTS (SELECT 1 FROM platform_staff WHERE role = 'owner')";
  return [
    `INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) SELECT 'usr_${randomUUID()}', '${email}', '!passwordless', '${email.split("@")[0]}', 0 WHERE ${noOwner} AND ${user} IS NULL`,
    ...clean(noOwner),
    log("command.first_owner_created", `${noOwner} AND EXISTS (SELECT 1 FROM platform_users WHERE id = ${user} AND status = 'active')`),
    `INSERT INTO platform_staff (user_id, role, status, granted_by, granted_at) SELECT id, 'owner', 'active', 'one-time command', '${ts}' FROM platform_users WHERE id = ${user} AND status = 'active' AND ${noOwner} AND NOT EXISTS (SELECT 1 FROM platform_staff WHERE user_id = ${user})`,
    result,
  ].join(";\n") + ";";
}

async function main(argv) {
  const value = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const email = cleanEmail(value("--email"));
  const target = value("--target") || "local";
  if (!Object.hasOwn(TARGETS, target)) throw new Error("--target must be local, staging or production.");
  const recover = argv.includes("--recover");
  const sql = buildSql(email, { recover });
  if (argv.includes("--print")) { console.log(sql); return; }

  if (target !== "local") {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const typed = await ask.question(`This changes the ${target} database. Type the email address again to go on: `);
    ask.close();
    if (typed.trim().toLowerCase() !== email) throw new Error("The addresses differ. Nothing was changed.");
  }
  const run = spawnSync("npx", ["wrangler", "d1", "execute", ...TARGETS[target], "--yes", "--json", "--command", sql], { encoding: "utf8" });
  if (run.status !== 0) {
    throw new Error(`The database refused the command. Have the migrations been applied to ${target}?\n${(run.stderr || run.stdout || "").slice(0, 1500)}`);
  }
  let row = null;
  try { row = JSON.parse(run.stdout.slice(run.stdout.indexOf("["))).at(-1).results[0]; } catch { /* reported below */ }
  if (row?.role === "owner" && row.status === "active") {
    console.log(recover ? `Two-step sign-in was reset for ${email}.` : `${email} is an owner of the command center.`);
    console.log("Next: open /command, sign in with an email code and set up two-step sign-in.");
  } else {
    throw new Error(recover ? `${email} is not an active owner. Nothing was changed.` : "An owner already exists, or this account is suspended. Nothing was changed.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
