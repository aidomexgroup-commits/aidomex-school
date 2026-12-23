# School portals and command center: consolidated report

23 December 2026. Branch `feature/school-portal-iam`, on top of commit `ac7e49f`.
Nothing is staged, committed, pushed or deployed. No live or staging database was used.
The earlier version of this report is in the Git history (`git show ac7e49f:docs/iam/02-report.md`).

Words used here: **implemented** = the code exists. **Tested** = a test or browser run passed
on it. **Prepared** = written, but only for you to run. **Unverified** = nobody has tried it.

## 1. Executive summary

| Part | State |
|---|---|
| Two-step sign-in for school accounts, with recovery codes | implemented, tested |
| Cash payments, numbered receipts, reversals | implemented, tested |
| Review of parent links, one by one or several | implemented, tested |
| Online payment hidden from people | implemented, tested |
| Permissions from `ac7e49f` | unchanged; new routes added; all tests pass |
| Live and staging | unverified |

**A fault that would have stopped the live site was found and fixed.** Since commit `30252f2`
the setting `run_worker_first` listed only `/command`. Cloudflare then answers every other
address from the static files, so no request to `/api` arrives and nobody can sign in. It was
seen in the local Cloudflare runtime (sign-in answered 405). **Do not deploy any earlier
commit of this work that has that setting.** Both configuration files are corrected, and a test checks them.

**Before going live you must know:**

1. Every existing parent link waits for approval (migration 0028). Parents see no child until a school decides.
2. Existing staff have 14 days to set up two-step sign-in. New owners, administrators and finance staff must do it at once.
3. Once cash has been recorded, putting the old database back loses those records (section 18).

## 2. Previous commit

`ac7e49f` exists, holds 11 files and was not repeated or changed. It was only on
`feature/command-center`; `feature/school-portal-iam` stood at an ancestor. That branch was moved
forward to `ac7e49f` without a new commit. `feature/command-center` was not touched.
In the permission list, no line of `ac7e49f` was removed or changed; there are only additions.

## 3. Files changed

| Area | Files |
|---|---|
| Two-step sign-in | `src/lib/mfa.ts` (new), `src/lib/{totp,session,email}.ts`, `src/routes/{auth,mfa,command,moderation,sync,access}.ts`, `src/middleware/*`, `src/types.ts`, `src/index.ts`, `scripts/platform-owner.mjs` |
| Cash | `src/lib/cash.ts` (new), `src/routes/{payments,fees,portals,students}.ts` |
| Parent links | `src/routes/{people,guardians}.ts`, `scripts/parent-link-impact.sql` (new) |
| Permissions | `src/lib/access-policy.ts`, `docs/iam/permission-table.md` |
| Pages | `client/src/components/TwoStep.tsx` (new), `Payments`, `People`, `MFA`, `Parent`, `Fees`, `Settings`, `OnboardingWizard`, sign-in, menu frame, home page, command center, desktop app, `shared/rum.js` |
| Database | `migrations/0035_two_step.sql`, `migrations/0036_cash_payments.sql`, and an undo file for each |
| Configuration | `wrangler.jsonc`, `wrangler.staging.jsonc` |
| Tests | 4 new files, 13 changed |

## 4. Before and now

| Before | Now |
|---|---|
| A school user could turn on two-step, but the sign-in never asked for the code | No session exists before the second step |
| No recovery codes and no reset for school users | 10 recovery codes; reset by the school or by support |
| No way to record cash on the web | Cash form, receipt, print page, reversal |
| Invoice list without paid amount | Shows paid and still to pay; can be searched |
| Pending and approved links in one list | Waiting, approved, and not approved or removed, with counts and history |
| One approval at a time | Up to 50 ticked links, each recorded separately |
| "Create payment intent" with MTN, Airtel and card; gateway settings | Removed from the pages; the server code stays |
| Deleting a learner also deleted payments | Refused when there are receipts |

## 5. Two-step sign-in and recovery

**Sign-in.** A right password or email code gives a challenge, not a session. The challenge
lasts 10 minutes, allows 5 tries and works once. Only `POST /api/auth/mfa/verify` turns it into
a session. All four places that create sessions were checked; there is no OAuth. As a second
layer, the server ignores any session without the second step when the account has it on.
A password reset does not turn it off.

**Limits.** 10 codes in 10 minutes and 60 a day for each person; recovery codes have their own limit. A code works once.

**Who needs it.** Owners, administrators, bursars, platform staff, and everybody whose job role
may handle money, roles or parent links. The server enforces it. Teachers and parents may use it.

**Nobody is locked out:**

- Setup changes nothing until the first code is right. Recovery codes come with that same answer, and the page asks the person to keep them.
- Everybody who is staff at a school when 0035 runs gets 14 days, counted from their first visit after the release. A notice shows the date.
- After that, setup, help and sign-out stay open; other school pages wait.

**Lost phone:**

1. A recovery code. Each works once; the database holds only keyed hashes.
2. An owner or administrator resets it under Parents & Access, Members, with a reason. Not for themselves, and not for somebody who also belongs to another school or is platform staff.
3. Platform staff with a recent sign-in reset it in the command center, with a note on how they checked the person. This is the way for the only owner of a school.

A reset signs the person out everywhere and sends an email. Setup, success, failure, limits,
recovery, change and reset are recorded, without codes.

**Effects on release:** people who already have two-step on are signed out once. They have no
recovery codes until they make some. Their desktop devices must be connected again with a code; records on the device stay.

## 6. Cash: what existed

**Was cash payment previously functional, partially implemented or never built? Partially implemented.**

- The desktop app could note cash for a learner as "provisional", since `f91be27`. It was never tied to an invoice, balance or school receipt.
- The web had no way to record cash. The type "manual" existed in the server, but nothing completed such a payment.
- Receipts were made only by messages from a payment provider.

**Now.** Owners, administrators, bursars, accountants and finance officers record cash under
**Payments**. Two new permissions, `payments.cash.write` and `payments.cash.reverse`, were needed
because `invoices.write` is also held by roles that never handle money. Payment, receipt number,
ledger, invoice status and audit entry are one transaction: all or nothing.

- More than the balance is refused, also when two people record at once.
- A form sent twice records one payment. The same amount for the same invoice within 10 minutes needs a clear yes.
- The desktop app's provisional cash is still separate. It does not change balances.

## 7. Receipts and reversals

- Each school has one series without gaps: `RCT-000001`, `REV-000002`. A refused payment uses no number.
- A recorded cash payment, its receipt and its ledger rows cannot be changed or deleted. Database triggers refuse it, whichever program tries.
- A mistake is corrected by a reversal with a reason: a second record with the negative amount. Both stay and point to each other. A payment is reversed once; a reversal cannot be reversed.
- Receipts can be read and printed. A parent sees those of approved children, without the school's reason. Opening a receipt is recorded.
- The ledger keeps the sides of the older code (cash as credit), which is unusual in accounting. Nothing reads the ledger yet. Have an accountant decide before exporting it.

## 8. Parent links

Under **Parents & Access, Parent links**, owners and administrators see learner, class, number,
parent, relationship, email, phone and account name, for their own school only.

- Approve or refuse one, always with a reason. A confirmed email address is needed.
- Tick up to 50 and approve them together. Nothing is ticked in advance and there is no "select all". The server checks and records each link by itself and names those it refused.
- Two people cannot decide the same waiting link; the second gets a message.
- History shows every decision. Deleting a contact keeps its decision in the audit record.

Nothing approves a link automatically.

## 9. Impact in test and development data

| Data | Contacts | Links | Waiting | Approved | Rejected | Invalid | Schools waiting |
|---|---|---|---|---|---|---|---|
| Local development database 1 (copy) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Local development database 2 (copy) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Browser test data, after the test | 6 | 6 | 1 | 4 | 1 | 0 | 1 |

These figures say nothing about live. **The live number is unknown.** Both copies also accepted
all missing migrations, 0035 and 0036 included.

## 10. Counting on live (prepared)

`scripts/parent-link-impact.sql` holds two `SELECT` statements and no others. It shows no names.
It joins `guardians` to `students` by `student_id` and to `platform_users` by `user_id`, or by
email for older contacts. It needs migration 0028; without it you get "no such column: link_status".

```bash
npx wrangler d1 execute aidomex-db --remote --file scripts/parent-link-impact.sql
```

With `--file`, Wrangler may print only a summary. If so, paste each statement into the D1 console of the
Cloudflare dashboard. Before 0028 is applied, this gives a first idea; every one of these contacts will wait:

```sql
SELECT COUNT(DISTINCT g.id) AS links, COUNT(DISTINCT g.tenant_id) AS schools
  FROM guardians g JOIN platform_users u ON u.id = g.user_id OR u.email = lower(trim(g.email));
```

## 11. Online payment

Removed from view: the "Create payment intent" form, the gateway settings, the list of channels on
the home page and the hint in the setup wizard. Parents read "Ask the school office how to pay".
Kept: provider message handling, routes, tables, and the names MTN, Airtel, card and bank on old
payments. Someone with invoice rights, or a parent, who calls the old test route directly can still
create an unpaid entry; it never counts as paid.

## 12. Permission and security checks

| Check | Result |
|---|---|
| Every protected route refuses visitors and signed-out people | passed |
| 7 school roles on every school route | passed |
| Owner, teacher and parent with ids of another school: nothing shown, nothing changed | passed |
| Teacher and parent with ids of another class or child | passed |
| Platform roles, devices of suspended people, revoked devices | passed |
| Cash, reversal, receipts, links and resets with the wrong role or school | passed |
| Second step: replay, two at once, expiry, guessing, borrowed session | passed |

The table of all routes is [`permission-table.md`](permission-table.md).

## 13. Test results

| # | Check | Command | Result |
|---|---|---|---|
| 1 | Types | `npm run typecheck`; `npx tsc -b` in `client` | no errors |
| 2 | Lint | `npm run lint` in `client` | passed with warnings, about as many as before (71 lines). The server code has no lint tool |
| 3, 5 | Unit, main | `npm test` | 48 of 48 |
| 4 | Offline | `npm run test:offline -- --shard=1/3` (also 2/3, 3/3) | 202 of 202 |
| 6 | Integration, Cloudflare runtime | `npm run test:integration` | 47 of 47 |
| 7, 12 | Permissions, other schools | `proof`, `iam-isolation`; part of 4 | passed |
| 8 | Two-step | `mfa`; part of 4. Also in 6 | 19 of 19 |
| 9, 10 | Cash, reversal, receipt numbers | `cash`; part of 4. Also in 6 | 12 of 12 |
| 11 | Parent links | `parent-links`; part of 4 | all passed |
| 13 to 15 | Browser | section 14 | 87 of 87 |
| 16 | Build | `npm run build:client`; desktop build | no errors |
| | Undo files | 0035 and 0036 applied and undone on an empty database | tables and permissions identical to before |

Skipped: none.

**Failures on the way, all fixed and run again:** the routing fault (section 1); a reversed receipt
linked to a wrong address; accountants with the basic role could not open the payments page; the
page header was too wide at 320 px. Some old tests expected owners to get in without a second step
and now do the setup. One old test demanded the faulty routing setting. The rest were mistakes in new tests.

## 14. Browser results

Chromium 1260 without a window, against the local Cloudflare runtime with a throwaway database.

- **43 steps of journeys:** sign-in with a wrong and a right code; setup; recovery code; new codes; reset by the school and by support; command center with one code; cash with double click; duplicate warning; print view; reversal; approving, refusing and approving several; parent views; pages refused to the wrong role.
- **44 page visits** at 320, 360, 768 and 1440 px: none wider than the screen, none mentioning online payment.
- No page error and no server error.

The scripts are not in the project, because it has no browser test tool yet.

**Not run:** Firefox, Safari, real phones, a real printer, the installed desktop app (only its build),
real email, the bot check, staging, live, many users at once.

## 15. Known issues and risks

1. **Parents lose sight of children until schools approve them.** Count first (section 10) and tell schools before the release.
2. The authenticator keys are stored readable in the database. Whoever gets a copy of it can make codes. Encrypting them needs a new secret.
3. Changing `JWT_SECRET` makes all recovery codes useless.
4. The sign-in token is in browser storage, where harmful script could read it.
5. The setup shows a key to type and a link for the phone, no QR picture.
6. An administrator can reset an equal colleague's second step. It is recorded and emailed.
7. `POST /api/public/admissions/:id/pay` fails, as before; no page uses it. An admission can still be opened by whoever has its long random id.
8. A large school approves its parents in steps of 50.

## 16. Database changes (prepared)

Only additions. No table or column is removed or renamed, and no payment is changed.

| Migration | Adds | Effect on existing data |
|---|---|---|
| 0035 | recovery codes, open sign-ins, setup time, 3 columns | one row of setup time for each active staff member |
| 0036 | 5 payment columns, number counter, unique rules, 6 triggers, 2 permissions | rights for 5 roles; accountants and finance officers may also read fees |

If 0028 to 0034 are not on the target yet, they run first. 0028 is the one parents notice.

**Order:** back up, database, then program. New program with the old database: sign-in fails.
Old program with the new database: expected to work, **unverified**; try it on staging.

**Interrupted:** Wrangler runs each file as a unit and notes it only when it is complete. Run
`npx wrangler d1 migrations list` to see what is missing, then apply again. If it says "duplicate column",
part of a file was applied: stop, and restore the backup taken just before. This case was not rehearsed.

## 17. Backup

Take it immediately before the migration, with nobody recording payments. It holds personal data:
keep it private and outside Git (`backups/` is ignored). Check that the file is not empty and ends properly.
Note the time too: D1 Time Travel can return to it for a limited number of days.

```bash
mkdir -p backups
npx wrangler d1 export aidomex-staging-db --remote -c wrangler.staging.jsonc --output "backups/staging-$(date +%F-%H%M).sql"
npx wrangler deployments list -c wrangler.staging.jsonc   # note the current version id
```

Staging first, then production. The production commands are in `docs/command/report.md`, section 7.

## 18. Going back

**Program** (first choice, loses no data):

```bash
npx wrangler rollback VERSION_ID -c wrangler.staging.jsonc
```

The old program does not ask school users for a code, so accounts are less protected meanwhile.

**Database** (seldom needed; the additions do not disturb):

- `docs/iam/undo/0036_cash_payments.undo.sql`: only while no cash was recorded. The file shows how to check.
- `docs/iam/undo/0035_two_step.undo.sql`: people keep two-step but lose their recovery codes.
- A full restore is needed only if data is damaged. It also removes everything recorded since the backup.

**Rolling back the program does not undo cash.** The money was received and the family holds a receipt;
the record is in the database, not in the program. Correct it with a reversal. If you must restore
a backup, first export `payment_intents`, `receipts`, `ledger_entries` and `audit_logs`, and compare afterwards.

**A parent approved by mistake:** open Parent links, Approved, and choose **Remove** with a reason. The
parent loses sight of the child at once. The approval, the removal, who and why stay in the history.
Do not delete the contact and do not edit the database. `receipt.viewed` in the audit record shows whether
receipts were opened; opening other pages is not recorded.

## 19. Staging in Git (run only after you approve)

```bash
cd /home/aidomex/school
git status --short      # what is different; nothing is staged yet
git diff --check        # no output is good

# Files that Git already knows, only in these folders
git add -u -- client docs scripts shared src test README.md wrangler.jsonc wrangler.staging.jsonc

# New files, each by name
git add client/src/components/TwoStep.tsx src/lib/cash.ts src/lib/mfa.ts
git add migrations/0035_two_step.sql migrations/0036_cash_payments.sql
git add docs/iam/undo/0035_two_step.undo.sql docs/iam/undo/0036_cash_payments.undo.sql
git add scripts/parent-link-impact.sql
git add test/integration/cash.test.ts test/offline/cash.test.ts test/offline/mfa.test.ts test/offline/parent-links.test.ts
```

They belong together: program, database, pages and tests depend on each other. **Do not use `git add .`**

| Left out | Why |
|---|---|
| `.agents/ .claude/ .cursor/ .vscode/ .mcp.json skills-lock.json` | tools of your computer; no secrets found |
| `assets/` | 17 MB of pictures; would stay in the history for ever |
| `PRODUCTION_READINESS_REPORT.md` | contains an email address and an account id; clean it first |
| `AUDIT_STEP0_ONLINE_ADMISSIONS.md` | a different subject |

Look before you commit:

```bash
git diff --cached --stat     # expect 69 files, none from the table above
git diff --cached            # every line; q closes it
git diff --cached --check
git diff --cached | grep -nE 're_[A-Za-z0-9]{20,}|sk_(live|test)|BEGIN .*PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30}'
```

The last command should print one line only: this command itself, as written in this report. The key `JBSWY3DP…` in tests is a public sample, not a secret.

Undo staging:

```bash
git restore --staged path/to/file   # one file
git restore --staged .              # all
```

This only empties the list for the next commit. **Your files and changes stay as they are.** Without
`--staged` the same command would throw changes away, so always write it.
