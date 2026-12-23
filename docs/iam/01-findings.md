# Stage 1 findings: how access works today

Branch `feature/school-portal-iam`, 23 December 2026. This stage was study only: no application code, migration or stored data was changed.

## 1. Summary

- **The foundation is usable.** Sessions, email codes, password reset, memberships, roles, permissions, invitations and audit tables all exist. No second system is needed.
- **The portals are not safe to open yet.** I found 3 critical, 11 high and 11 medium problems.
- **Most urgent:** anyone on the internet who knows a school's slug can read its last 100 payment receipts without signing in.
- **The main pattern:** routes check that you belong to the school, but often not what you may do there. Of 320 API routes, 91 lack a check they need. A parent with no linked child can read staff records, salaries, invoices and report cards.
- **School separation mostly holds.** A member of one school is refused at another when they use its slug. The exceptions are C2 (account takeover) and M6 (records linked by unchecked IDs).
- **Database changes are small:** one additive migration with one new table (section 6).

### How each finding was checked

- **Confirmed**: I ran it against the real API code with an in-memory database and two made-up schools.
- **Read**: seen in the code, not run.

Nothing was tested against production. I do not know whether anyone has used these holes.

## 2. How it works today

**Schools.** A school is a row in `tenants`. The server finds it from the subdomain, then the `X-Tenant-Slug` header, then `?tenant=` outside production (`src/middleware/tenant.ts`), and turns the slug into an ID itself. It does not check whether the school is suspended.

**Users.** One `platform_users` row per person across all schools, with a unique email and an account `status`.

**Login.** Three ways in, all in `src/routes/auth.ts`:

| Method | Protection today |
|---|---|
| Password | No rate limit |
| Six-digit email code | Hashed, 10 minutes, 5 attempts, rate-limited |
| Password reset | Single use, 30 minutes, ends all sessions, rate-limited |

MFA can be set up, but neither sign-in method asks for it. The sign-in page is `/login`; there is no per-school page, and the school slug is typed by hand.

**Sessions.** A signed token lasts 7 days and is kept in the browser's `localStorage`. Normal tokens point to an `auth_sessions` row, which is checked on every request, so logout works at once. Tokens without a session ID are also accepted.

**Memberships and roles.** `memberships` holds one row per user and school, with one role: owner, admin, teacher, bursar, staff, parent or student. The membership is looked up on every request and must be `active`, except under `/api/portal` (`src/middleware/auth.ts:71-81`).

**Permissions.** There are two parallel systems:

- `requireRole(...)` compares only the membership role.
- `requirePermission(...)` uses `role_permissions`, a catalogue of 53 roles, custom roles and scoped assignments (`src/lib/permissions.ts`).

Sync, school email and some Workforce routes add their own checks. There is no single central check.

**Guardians.** `guardians` holds one row per student and guardian. There is no approval or status. A parent is matched by `user_id` **or by email alone** (`src/routes/portals.ts:18`). No route sets `user_id`, so in practice every link is an email match.

**Teacher classes.** Two sources: `class_subjects.teacher_user_id`, and class-scoped rows in `staff_role_assignments`. `getScopeEnvelope` combines them, but only the student list and student page use it.

**Invitations.** `staff_invitations` stores a hashed token with a 7-day expiry. Schools can create, list and revoke, but not resend. Parents have no invitation or request route.

**Audit.** `audit_logs` records many actions and `auth_events` records sign-in events. Failed audit writes are ignored silently, several sensitive actions are missing (M9), and no route reads the log.

**Menus.** `AppShell.tsx` has a fixed list. Every user sees every link, including Finance and Settings.

## 3. Security holes, ranked

### Critical

| ID | Problem | Where | Checked |
|---|---|---|---|
| C1 | **Receipts are public.** `GET /api/payments/receipts` needs no sign-in, only a school slug. | `src/routes/payments.ts:140` | Confirmed |
| C2 | **Account takeover across schools.** The inviter receives the raw invitation token. They can use it to create an account for someone else's email, with a password they choose, and it is marked as verified. If that email is a guardian at another school, they can read that child's records. Anyone can register a school, so anyone can be the inviter. Affects emails with no account yet. | `workforce.ts:597`, `auth.ts:1047-1083`, `portals.ts:18` | Confirmed end to end |
| C3 | **Any member can read most of a school's data.** A parent with no linked child read staff records (including national ID), guardians, attendance, invoices, contracts with salaries, draft report cards, results and the full offline data download. | Section 4 | Confirmed |

### High

| ID | Problem | Where | Checked |
|---|---|---|---|
| H1 | A parent can read any child's attendance in the school: the guardian check is skipped for members. | `portals.ts:28` | Confirmed |
| H2 | Suspended parents keep portal access, because the portal does not need a membership. An email match is enough, with no approval. | `auth.ts:81` (middleware), `portals.ts` | Confirmed |
| H3 | People can raise access. An HR officer invited a new proprietor (owner). A system administrator created a role with every permission and gave it to themselves. | `workforce.ts:80,396,564` | Confirmed |
| H4 | A teacher can assign themselves to any class and then see its students. | `academic.ts`, migration `0006` | Confirmed |
| H5 | Teachers added through Workforce with a role and no scope see **every** student, because scope defaults to the whole school. | `permissions.ts` `getScopeEnvelope` | Confirmed |
| H6 | Teachers can change students, attendance and marks outside their classes. A teacher refused permission to *view* a student could still edit that student. | `students.ts`, `attendance.ts`, `grading.ts`, `lms.ts` | Confirmed for student and attendance; rest read |
| H7 | Teachers can change published results. Offline sync overwrote a published mark. Separately, a teacher reopened a published assessment and overwrote a corrected mark. | `sync.ts:279`, `grading.ts:97,472` | Confirmed |
| H8 | A disabled account still works: existing sessions continue and email-code sign-in succeeds. | `middleware/auth.ts`, `auth.ts:616` | Confirmed |
| H9 | Tokens without a session ID cannot be ended by logout or password reset. The old invitation route still issues them. | `auth.ts:1100`, `middleware/auth.ts:52` | Token accepted: confirmed. Rest read |
| H10 | An old invitation reactivates a suspended member. | `auth.ts:840,1082` | Confirmed |
| H11 | A school can lose its last administrator. The only owner could suspend themselves through staff exit, and was demoted to teacher by accepting an invitation. | `workforce.ts:692`, `auth.ts:1082` | Confirmed |

### Medium

| ID | Problem | Checked |
|---|---|---|
| M1 | Password sign-in has no rate limit: 12 wrong passwords in a row were all processed. | Confirmed |
| M2 | Suspended schools keep working. | Confirmed |
| M3 | Two people using one invitation at the same moment could both succeed, because it is checked and then updated separately. Normal reuse is refused. | Read |
| M4 | Public admissions rely on knowing the application ID. Submitting a matching name and birth date returns that ID, which then shows the application. The ID also allows adding documents, paying, and accepting or declining an offer. | ID and view confirmed; rest read |
| M5 | No rate limit on public applications or enquiries. | Read |
| M6 | Many writes do not check that an ID belongs to the school. School A created an invoice and a discipline record for School B's student. The attacker must know the ID. | Confirmed |
| M7 | A message can be sent to a user in another school. | Confirmed |
| M8 | Any member can create or edit onboarding tasks, and submit homework for any student. | Task creation confirmed; rest read |
| M9 | Audit gaps: student edits, guardian removal, result status, attendance, refunds, leave decisions and others. The invitation entry stores the person's email. | Read |
| M10 | MFA is not enforced, and setting it up again replaces the old secret without a check. | Read |
| M11 | The session token is in `localStorage`, so any script injected into the page could steal it. | Read |

### Low

| ID | Problem | Checked |
|---|---|---|
| L1 | Report-card HTML does not escape the admission number, class name, status or brand colour. | Read |
| L2 | School-email attachments open by a signed link (5 minutes) without sign-in. A copied link works until it expires. | Read |
| L3 | A consent link shows its details without checking expiry. | Read |
| L4 | A platform administrator has no membership, so some routes refuse them and others may crash. | Read |

**Functional fault:** a teacher assigned to a class but without a `staff` record sees no students (confirmed).

**Business risk, not an access hole:** a school owner can move their school to the Advanced plan with no payment step (confirmed, `PUT /api/sync/subscription`).

**Checked and found safe:**

- `GET /api/payments/intents/:id` refuses visitors who are not signed in, though any member can read any intent.
- Payment webhooks require a valid signature.
- Used invitations are refused.
- Suspended members are refused outside the portal.
- Private staff documents check permission and record access.

## 4. Routes lacking a check

I listed all 320 route handlers with a script, then compared the results with my reading of the code.

| Group | Routes |
|---|---|
| Have a role, permission or mailbox check | 177 |
| Public, sign-in, own-data or self-checked by design | 52 |
| **Need a check they do not have** | **91** |

Having a check does not mean it is the right one: H3 to H7 are all on routes that have one. The 52 also include faulty routes, such as the portal and public admissions.

**No sign-in or school check:** `GET /api/payments/receipts`.

**Signed-in member of the school, but no role or permission check:** the other 90, listed here.

| Area | Routes (GET unless stated) |
|---|---|
| `/api/academic` | `/allocations`, `/timetable`, `/schemes`, `/lessons`, `/lesson-attendance` |
| `/api/admissions` | `/`, `/:id` |
| `/api/analytics` | `/summary` |
| `/api/attendance` | `/` |
| `/api/comm` | `/announcements`, `POST /messages`, `/inquiries` |
| `/api/curriculum` | `/school-mappings`, `/evidence` |
| `/api/fees` | `/schedules`, `/invoices`, `/invoices/:id` |
| `/api/finance` | `/payment-plans`, `/refunds`, `/suppliers`, `/expenditures`, `/contracts`, `/leave`, `/payroll` |
| `/api/grading` | `/schemes`, `/schemes/:id`, `/schemes/:id/boundaries`, `/assessments`, `/results`, `/approvals`, `/report-cards`, `/progression`, `/exams`, `/exams/:id/entries`, `/report-cards/:id/data`, `/report-cards/:id/html`, `/report-cards/:id/pdf`, `/analytics/class/:classId`, `/analytics/subject/:subjectId` |
| `/api/guardians` | `/` |
| `/api/index-numbers` | `/student/:studentId` |
| `/api/institution` | `/profile`, `/media`, `/media/:id` |
| `/api/lms` | `/courses`, `/resources`, `/assignments`, `/submissions`, `POST /submissions` |
| `/api/onboarding` | `/steps`, `/school`, `/session`, `PUT /session`, `/tasks`, `POST /tasks`, `PUT /tasks/:id` |
| `/api/ops` | `/library/sections`, `/library/books`, `/library/copies`, `/library/loans`, `/discipline`, `/welfare`, `/prefects` |
| `/api/opsx` | `/transport/vehicles`, `/transport/routes`, `/boarding/houses`, `/boarding/rooms`, `/health`, `/sports/houses`, `/sports/teams`, `/clubs` |
| `/api/org` | `/departments`, `/positions`, `/staff/:staffId/appointments`, `/streams`, `/calendar-events`, `/permissions` |
| `/api/payments` | `/intents/:id` |
| `/api/school` | `/`, `/campuses`, `/classes`, `/subjects`, `/academic-years`, `/staff` |
| `/api/sync` | `POST /handshake`, `/entitlements`, `POST /devices`, `/bootstrap`, `/changes`, `/conflicts` |

`/api/students` is not listed because it limits results by class scope, subject to H5.

## 5. What can be reused

| Existing part | Use | Work needed |
|---|---|---|
| `auth_sessions` and the per-request membership lookup | Instant suspension | Remove the portal exception; also check account and school status; refuse tokens without a session |
| Email codes and password reset | School sign-in page | None in the core flow |
| `rateLimit` helper | Password sign-in, access requests, public forms | Apply it |
| `role_permissions`, role catalogue, `hasAnyPermission` | The one central check | Move `requireRole` routes onto it |
| `getScopeEnvelope` | Teacher class limits | Fix the whole-school default and the missing `staff` case |
| `staff_invitations` | Teacher and staff invitations | Atomic use, resend, stop returning the token |
| `onboarding_approvals` | Staff approvals | Check the granter's own rights |
| `audit()` | Audit log | Fill the gaps; add a read page |
| Private document download in `workforce.ts` | Pattern for private files | Copy the pattern |
| `AppShell`, report-card PDF, timetable, homework, attendance, fees and announcements modules | Dashboards | Add child and class filters |
| `test/offline/harness.ts` and `tenant-isolation.test.ts` | Two-school tests | Extend; today's isolation test covers only `/api/students` |

Every Release 1 dashboard item has a table behind it, so none needs to be left out for lack of a module.

## 6. Smallest database changes

One additive migration, `0028`, with a matching undo file. None of the existing 27 migrations has undo steps.

| Change | Why | Undo |
|---|---|---|
| `memberships`: add `status_reason`, `status_changed_by`, `status_changed_at` | Reasons for approve, suspend and revoke. The status column already accepts the five values. | Drop columns |
| `guardians`: add `link_status` (default `pending`), `decided_by`, `decided_at`, `decision_reason` | Approved links only | Drop columns |
| New table `parent_access_requests`: school, user, child reference, status, decision, reason, dates | Parent requests, including ones that match no child | Drop table |
| `staff_invitations`: add `revoked_by`, `revoked_at`, `last_sent_at`, `send_count`, and a unique index on `token_hash` | Cancel and resend | Drop index and columns |
| `role_permissions`: remove `academics.classes.write` and `timetable.write` from `teacher`; add the new portal permissions | Closes H4 | Restore and remove those exact rows |

**No table is needed for people who are both parent and teacher.** Keep one membership with one role, and treat a person as a parent when they have an approved child link. A teacher with an approved child then gets both views.

**No table is needed for teacher classes.** `class_subjects` and class-scoped assignments are enough.

New columns should have no foreign keys, because SQLite cannot drop a column that has one.

## 7. Decisions for you

1. **Existing parents.** All current links are unapproved email matches. I recommend starting them as `pending`, so each school approves them once. Parents using the portal today would lose access until then. The alternative, approving them all automatically, would keep any wrong or malicious links.
2. **Invitation links.** Closing C2 means the inviter no longer sees the link; it goes only to the invited email. Schools that share links by WhatsApp would lose that option.
3. **C1 in production.** If the live site runs this code, receipts are exposed now. I recommend a small separate fix before the rest of this work. I have not checked production.

## 8. Causes already found for Stage 6

- **`&amp;amp;nbsp;`:** `sanitizeRichText` (`src/lib/rich-text.ts:32,53`) encodes text that is already encoded, so each save adds another `amp;` (confirmed over three saves). `safeHtml` in the browser does the same when showing text and loading the editor, so both need fixing.
- **Menu links with no section:** in `InstitutionSite.tsx`, the top "Academics" link and the footer "About" and "Admissions" links can appear when those sections are empty.

## 9. Test results before any change

| Check | Result |
|---|---|
| Type check | Passed, 0 errors |
| Unit tests | 33 of 33 passed |
| Offline tests | 12 of 12 passed |
| Integration tests | 44 of 44 passed |

The integration tests ran on a temporary copy of the project with a made-up secret, so the real `.dev.vars` was not opened. A first run without any secret failed for that reason and was discarded.

These tests pass while the holes above exist, so passing tests do not show that access is safe. Stage 2 needs new permission tests.

Not run: browser tests, the client build, `check:images`, the smoke test (it targets the live site) and `scripts/integration-test.sh`, which CI uses.
