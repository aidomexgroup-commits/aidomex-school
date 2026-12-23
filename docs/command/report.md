# Command center: report

Branch `feature/command-center`. Nothing was pushed or deployed, and no live
database or Cloudflare service was used. All tests used sample data.

## 1. Platform roles

Platform roles are separate from school roles. A school owner has no access.
Nobody in the command center can open student records, marks, fees or private
messages. The server checks every request; a missing rule means "refused".

| Area | Owner | Support agent | Moderator | Monitoring |
|---|---|---|---|---|
| Start page | all parts | health, tickets | registrations, listings, sign-ups | health |
| Tickets | yes | yes | no | no |
| Child-safety reports | only if named | only if named | no | no |
| Users and schools: read | yes | yes | yes | no |
| Warn, limit, suspend, reinstate, sign out | yes | no | yes | no |
| Confirm the suspension of a school | yes | no | no | no |
| Appeals (never about own decisions) | yes | no | yes | no |
| Listings to approve, sign-ups to check | yes | no | yes | no |
| Monitoring: read | yes | yes | no | yes |
| Monitoring: settings and limits | yes | no | no | no |
| Staff, answer times, child-safety readers, activity | yes | no | no | no |

Entry needs a platform role, a recent sign-in and a two-step
code. A session ends after 30 minutes without use and after 8 hours at the
latest. Serious actions need a sign-in from the last 10 minutes.

## 2. Database changes

Every change adds something. No existing table or column is removed or renamed.

| Migration | What it adds | Undo file | Lost when undone |
|---|---|---|---|
| 0028 access foundation | status reasons, parent link approval, permissions | `docs/iam/undo/0028_…` | link approvals and reasons |
| 0029 parent requests | requests from parents | `docs/iam/undo/0029_…` | requests |
| 0030 command center | platform staff, sessions | `docs/command/undo/0030_…` | staff list, sessions |
| 0031 instant registration | listing review, sign-up flags | `docs/command/undo/0031_…` | review state, flags |
| 0032 support tickets | tickets, messages, files, answer times | `docs/command/undo/0032_…` | all tickets |
| 0033 moderation | actions, appeals, limits | `docs/command/undo/0033_…` | actions, appeals, limits |
| 0034 monitoring | measurements, limits, alerts, error reference | `docs/command/undo/0034_…` | all measurements |

Two effects on existing data to know before deploying:

- **0028: every existing parent link starts as "waiting".** Parents see no child
  until the school approves them in **Parents & Access, Connected parents**.
- **0030: the published password of the seeded administrator stops working**, if
  it was never changed.

The undo of all seven migrations, newest first, and applying them again was
rehearsed on an empty test database. The structure was the same as before.

## 3. Test results

| Suite | Result |
|---|---|
| Unit | 43 of 43 passed |
| API with a real SQLite database (`npm run test:offline`) | 140 of 140 passed |
| API in the Cloudflare test runtime (`npm run test:integration`) | 44 of 44 passed |
| Type checks, server and browser | no errors |
| Browser journeys in Chrome: registration, tickets, moderation, staff entry, parent approval, monitoring, students not measured, start page | 8 of 8 passed |

After the complete run one text in the parent's request list was corrected. The affected
API tests, the type checks and the parent journey were run again and passed.

New and changed screens were measured at 360, 768 and 1440 pixels: none is wider than the screen.

Failures on the way: the registration and ticket journeys failed at first, because the test
scripts did not know the written reason for approvals, asked for a second code within one
minute, or clicked before the dashboard had opened. The scripts were corrected, not the rules.
The parent journey failed once because of a real fault, listed below.

### What was proved

| Claim | API test | Browser |
|---|---|---|
| Visitors, parents, teachers and school owners are refused on every platform route | yes | teacher, visitor |
| Each platform role reaches only its own areas | yes | yes, all four roles |
| Suspended staff, users and members lose access at the next request | yes | yes |
| Tickets do not leak between users or schools | yes | yes |
| Child-safety reports open only for named people | yes | yes |
| Registration of schools and parents is instant, the public page waits | yes | yes |
| Monitoring stores no personal details; signed-in students are not measured | yes | yes |
| A parent sees only an approved child, and nothing after removal | yes | yes |

### Faults found and fixed during these tests

- An error screen did not close when the next page had the same address.
- A failed request replaced the reference of the error that a person was reading.
- Errors during the start of a page were not measured.
- An error sent with a ticket and also measured was missing from the statistics.
- After a school removed a child, the parent's own list still said "Approved".
- Two administrators approving one request together caused a server error.

## 4. Not tested

- Real delivery of emails, the real bot check (Turnstile) and the 10-minute job on
  Cloudflare.
- The live or staging database, and the first-owner command against either.
- Browsers other than Chrome, and real phones (only phone screen sizes).
- `scripts/smoke.mjs` and `scripts/integration-test.sh`: they need a running server.
- Behaviour with many users at once.

## 5. Unfinished work

- School portals, Stages 5 to 7: parent and teacher dashboards, the repair of
  `&amp;nbsp;` on school pages, and the final proof. Parents have a simple portal today.
- The desktop app has no version of the new pages.
- Texts for the lawyer: `docs/command/monitoring-policy-texts.md`, and support
  messages, limits and appeals in the Privacy Policy and Terms.
- `TURNSTILE_SITE_KEY` is set for production only. The bot check stays off until
  the secret is set too.

## 6. Staging

Run these from the project folder. Stop at the first error.

```bash
# 1. Back up
mkdir -p backups
npx wrangler d1 export aidomex-staging-db --remote -c wrangler.staging.jsonc --output "backups/staging-$(date +%F-%H%M).sql"
npx wrangler deployments list -c wrangler.staging.jsonc   # write down the current version id

# 2. Database first, then the program
npx wrangler d1 migrations list aidomex-staging-db --remote -c wrangler.staging.jsonc
npx wrangler d1 migrations apply aidomex-staging-db --remote -c wrangler.staging.jsonc
npm run build:client
npx wrangler deploy -c wrangler.staging.jsonc

# 3. First owner
node scripts/platform-owner.mjs --email YOUR_ADDRESS --target staging
```

Then check by hand:

1. Sign in at `/command` with an email code and set up two-step sign-in.
2. Name two people for child-safety reports in **Support settings**, and add a second
   owner or moderator so that appeals can be reviewed.
3. Register a sample school, approve its page, send a ticket and answer it.
4. Send a parent request, approve it in **Parents & Access**, then remove the link.
5. Confirm that each email arrived.

## 7. Production

Only after staging works. Tell schools first that they must approve their parents again.
`backups/` is ignored by Git; keep a copy somewhere safe, because it holds personal data.

```bash
npx wrangler d1 export aidomex-db --remote --output "backups/production-$(date +%F-%H%M).sql"
npx wrangler deployments list
npx wrangler secret put TURNSTILE_SECRET
npx wrangler d1 migrations apply aidomex-db --remote
npm run build:client
npx wrangler deploy
node scripts/platform-owner.mjs --email YOUR_ADDRESS --target production
```

Leave monitoring off until the policy texts are approved and published.

## 8. Undo

Put the old program back **before** changing the database. The changes only
add things, so the old program should run with the new database and step 1 alone may be
enough. This was not tested: try it on staging first.

```bash
# 1. Previous program (use the version id written down before)
npx wrangler rollback VERSION_ID

# 2. Only if the database must go back too: back up again, then newest first
npx wrangler d1 export aidomex-db --remote --output "backups/before-undo-$(date +%F-%H%M).sql"
for f in docs/command/undo/0034_monitoring docs/command/undo/0033_moderation docs/command/undo/0032_support_tickets \
         docs/command/undo/0031_instant_registration docs/command/undo/0030_command_center \
         docs/iam/undo/0029_parent_access_requests docs/iam/undo/0028_access_foundation; do
  npx wrangler d1 execute aidomex-db --remote --file "$f.undo.sql" || break
done
```

For staging, add `-c wrangler.staging.jsonc` and use `aidomex-staging-db`. Files attached
to tickets stay in the storage bucket under `support/`.
