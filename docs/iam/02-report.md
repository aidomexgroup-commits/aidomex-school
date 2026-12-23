# School portals: final report

Branch `feature/command-center`, which contains all work of both assignments. Nothing was
pushed or deployed, and no live database or Cloudflare service was used. All tests used
sample data with two schools. The command center has its own report:
`docs/command/report.md`.

## 1. Who may do what

The server decides on every request, from the session and the database. The full list of
all routes is in [`permission-table.md`](permission-table.md); a test keeps it correct.

| Area | Owner, administrator | Bursar | Teacher | Parent |
|---|---|---|---|---|
| Learners | all | no | assigned classes | approved children |
| Attendance | all | no | assigned classes | approved children, read |
| Marks | enter, publish, correct | no | enter for assigned classes, until approved | published only |
| Report cards | prepare, publish | no | read, assigned classes | published only, with PDF |
| Homework and timetable | all | timetable, read | assigned classes | approved children, read |
| Fees and receipts | all | yes | no | approved children, read |
| Announcements | write, remove | no | write | read those for parents |
| Staff records and invitations | yes | no | own file | no |
| Approve parents, assign classes, suspend | yes | no | no | no |
| School page and settings | yes | no | no | no |

- Job roles from **Staff & Invitations** can add rights. Nobody can give a right they do not hold.
- Suspended, revoked, pending and invited people have no access, from the next request.
- A person with several schools or roles sees one at a time.

## 2. What was proved

| Claim | Browser | API |
|---|---|---|
| A visitor sees the public page and no private data | yes | every protected route answers 401 |
| A parent who changes the student or report ID is refused | yes | every route, with 13 kinds of ID |
| A teacher is refused another class and another school | yes | every route; nothing shown, nothing changed |
| A false role or school ID gains nothing | browser storage, header, address | header, address, body |
| A suspended user is refused | yes | every school route |
| A used and an expired invitation are refused | yes | yes, also cancelled ones |
| One person with two schools switches with no mixed data | yes | yes |
| A private file does not open from a copied link | report card PDF | every file route answers 401 |

"Nothing changed" means that all rows of the other school, or of the other class, were
compared before and after thousands of requests.

### Routes without a permission test

**None.** Every route has a rule, and a test fails if one is added without it.
Each rule has at least a test for visitors. School routes are tested with seven
roles, platform routes with four platform roles.

Three limits to know:

- For allowed people the test checks that the route opens and does not leak. It does not
  check that every older module (library, transport, boarding and others) works well.
- Six combinations are refused by the route although the role has the permission, for
  example a bursar creating a payroll run. They are listed in `proof.test.ts`.
- Public routes need no permission. Payment messages are checked by signature instead.

## 3. Test results

All on the final code, unless noted.

| Suite | Result |
|---|---|
| Unit | 48 of 48 passed |
| API with a real SQLite database (`npm run test:offline`) | 161 of 161 passed |
| API in the Cloudflare test runtime (`npm run test:integration`) | 44 of 44 passed |
| Type checks and build | no errors |
| Browser proof of section 2, in Chrome | 8 of 8 points passed |
| Browser, 64 page visits as visitor, owner, teacher and parent at 360, 768 and 1440 px | none wider than the screen |
| Browser, 11 earlier journeys | 11 of 11 passed |

The 64 page visits and the 11 journeys ran just before the last two small fixes (legal documents,
and a message in the desktop app). API tests have no screen size, so they ran once.

### Failures on the way

- **A person could be locked out by the legal documents screen.** It asked only for documents
  not yet accepted, but the server demanded all of them. This hit people who got a second or
  higher role, and would have hit everybody when one document is updated. Found while
  switching between two schools in the browser. Fixed, with a test.
- **13 older school routes ended in a server error** when a required field was missing, for
  example refunds, staff leave and library loans. They now name the missing field.
- **Three public pages were wider than a 360 px phone:** home, the school list and the
  not-found page. On the home page the menu button was half outside. Fixed.
- **One desktop app test failed once.** The clock of the test computer jumps back by up to 14
  seconds, so a subscription created seconds before had "not started". The test passed when
  repeated. The app wrongly said "expired"; it now says to check the computer's clock.
- The other failures were mistakes in new test scripts: wrong column names in sample data,
  a wrong expected status, and steps that ran before a page had loaded. Rules were not
  loosened to make a test pass.

### Not tested

- Real email delivery, the real bot check and the scheduled job on Cloudflare.
- The live and staging databases. The page text repair was tried on a throwaway one only.
- Browsers other than Chrome, and real phones (only phone screen sizes).
- Many users at once. `scripts/smoke.mjs` and `scripts/integration-test.sh` need a running server.

The browser scripts are not in the project, because it has no browser test tool yet.

## 4. Database changes

Seven additions, 0028 to 0034. No table or column is removed or renamed. The school
portals need 0028 and 0029; Stages 5, 6 and 7 needed none.

| Migration | Adds | Undo file |
|---|---|---|
| 0028 | status reasons, parent link approval, permissions | `docs/iam/undo/0028_access_foundation.undo.sql` |
| 0029 | requests from parents | `docs/iam/undo/0029_parent_access_requests.undo.sql` |
| 0030 to 0034 | command center | `docs/command/undo/` |

**0028 changes what existing users see:** every existing parent link starts as "waiting",
so parents see no child until the school approves them again. It also takes from teachers the
right to assign classes and change the timetable.

## 5. Unfinished

**Decide before going live**

1. **Two-step sign-in does not protect school accounts.** A school user can turn it on, but
   the school sign-in never asks for the code. Only the command center does. Either finish
   it or remove the page from the school menu.
2. The sign-in token is kept in browser storage, where harmful script could read it. The
   page text cleaner lowers that risk; a cookie that scripts cannot read would be better.
3. Whoever has the ID of an admission application can see and continue it without
   signing in. The ID is long and random, and requests are limited, but it works like a password.

**Missing features**

- Paying fees online: only a test connection exists.
- Recording cash payments. Without it, cash never shows as paid or gives a receipt.
- Handing in homework online, and changing one's own name or email.
- The older whole-school attendance page marks everybody present by default and lists only
  the first 200 learners. Teachers have the new page.
- Portals for students and other roles are not part of Release 1.

**After deploying**

- Repair stored page texts: `docs/iam/repair-page-text.md`. Texts that old saves cut off cannot be restored.
- The lawyer's texts and the bot check keys: see `docs/command/report.md`.

## 6. Staging, backup and undo

Run from the project folder. Stop at the first error.

```bash
# 1. Back up, and write down the current version id
mkdir -p backups
npx wrangler d1 export aidomex-staging-db --remote -c wrangler.staging.jsonc --output "backups/staging-$(date +%F-%H%M).sql"
npx wrangler deployments list -c wrangler.staging.jsonc

# 2. Database first, then the program
npx wrangler d1 migrations list aidomex-staging-db --remote -c wrangler.staging.jsonc
npx wrangler d1 migrations apply aidomex-staging-db --remote -c wrangler.staging.jsonc
npm run build:client
npx wrangler deploy -c wrangler.staging.jsonc

# 3. Page texts: preview, then repair
node scripts/repair-page-text.mjs --target staging
node scripts/repair-page-text.mjs --target staging --apply
```

Check by hand on staging:

1. A parent asks for access on a school page; the school approves; the parent sees one child.
2. Invite a teacher, assign a class, take a register and enter marks.
3. Publish the marks and a report card. The parent opens it and saves the PDF.
4. Suspend the teacher. Their next click is refused.
5. Every email arrived.

**Production:** the same steps, only after staging works. Tell schools first that they
must approve their parents again. The exact commands are in `docs/command/report.md`,
section 7.

**Undo:** put the old program back first, then the database only if needed.

```bash
npx wrangler rollback VERSION_ID -c wrangler.staging.jsonc
node scripts/repair-page-text.mjs --target staging --undo backups/THE_FILE.json   # only if texts were repaired
```

The database undo runs the files from newest (0034) to oldest (0028): see
`docs/command/report.md`, section 8. It deletes what was added since, including parent
approvals and tickets. Undoing and applying all seven again was rehearsed on an empty test
database. An old program with the new database was not tested: try it on staging.
