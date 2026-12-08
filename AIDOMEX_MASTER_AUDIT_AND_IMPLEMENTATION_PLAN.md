# AIDOMEX — Master Audit, Gap Analysis & Implementation Plan

**Directive:** AIDOMEX Master School Management System Expansion Directive
**Audit date:** 8 December 2026
**Repository:** `/home/aidomex/school/assets` (now versioned on `main`)
**Status:** Read-only audit + planning. No production deploy or destructive DB ops performed.

---

## 1. Executive summary

AIDOMEX already has a working **Phase 1 foundation** on Cloudflare Workers (Hono + D1 + R2 + Queues) with a React/Tailwind SPA. Tenant isolation, identity, students, attendance, fees, payments (mock provider), admissions, curriculum catalogue skeleton, portals skeleton and platform console are functional and verified. The expansion directive requires a full school operating system (SIS, academics, assessment, library, boarding, transport, HR, portals, analytics). The largest gaps are: **curriculum content governance, assessment engine, role/permission granularity, HR/operations modules, real payment providers, MFA, tests/CI and mobile/offline**.

**Recommendation:** Do not rewrite. Preserve existing stack and modules. Deliver in controlled phases per §23 of the directive, starting with Phase 1 hardening (org structure, granular roles/permissions, academic calendar/streams/terms) before Phase 2 academics.

---

## 2. Repository & documentation audit

### 2.1 Documentation baseline (all read)
All 8 docx files + README docx + DISCOVERY_ASSESSMENT.md reviewed. Key authoritative sources: Master Blueprint, PRD, Solution Architecture, Curriculum Framework, UI/UX Design System, Security/Privacy/Compliance, Finance/Payments/Subscriptions, Roadmap/QA.

### 2.2 Repository inventory
- **Backend:** `src/index.ts` (Hono app, queue consumer), `src/middleware/{tenant,auth}.ts`, `src/lib/{db,auth,audit,slug}.ts`, `src/routes/{auth,schools,students,guardians,attendance,fees,payments,platform,admissions,curriculum,portals}.ts`, `src/types.ts`.
- **Migrations:** `0001_initial.sql`, `0002_seed.sql`, `0003_phase2.sql`.
- **Frontend:** React 19 + Vite 8 + Tailwind v4 SPA; pages: Landing, Login, RegisterSchool, Dashboard, Students, Attendance, Fees, Payments, Settings, Platform; shells: PublicNavbar, AppShell; UI kit: Button/Card/Input/Badge/StatCard/EmptyState/BrandLogo.
- **Tests:** `src/lib/auth.test.ts`, `src/lib/slug.test.ts` (8 tests, Vitest). No HTTP-level/integration/E2E tests.
- **Tooling:** wrangler 4, tsc, vite. No CI config, no git history (now initialised).

### 2.3 Verification status (current)
- `tsc --noEmit`: pass
- `cd client && npm run build`: pass
- `vitest run`: 8/8 pass
- `wrangler dev`: pass (bindings ok)
- E2E payment flow, cross-tenant isolation, duplicate webhook idempotency, platform admin: verified manually.

---

## 3. Functionality status matrix (existing → directive modules)

Legend: ✅ Implemented · 🟡 Partial · ❌ Not implemented

| Directive module | Existing status | Notes |
|---|---|---|
| Public website & onboarding | 🟡 | Landing/Login/Register exist; no plans page, email verification, setup wizard |
| Tenant administration | 🟡 | Tenant GET, branding PUT, campuses/classes/subjects/academic years/staff CRUD; no streams, departments, positions, calendar |
| Multi-tenant isolation | ✅ | App-level tenant scoping; dev override; tests manual |
| Auth & RBAC | 🟡 | JWT + 8 roles; no MFA, no granular permissions, no role templates |
| Admissions | 🟡 | Backend applicants CRUD + enrol conversion; no frontend UI, no document upload |
| SIS (students/guardians) | 🟡 | CRUD + detail; no photo, medical/welfare, transfer/promotion/alumni, multiple guardians linked to user |
| Staff & HR | 🟡 | Staff CRUD; no contracts, qualifications, leave, payroll prep |
| Academic operations | 🟡 | Classes/subjects/years; no streams, teacher allocation, timetable, schemes of work, lesson plans |
| Assessment & reporting | ❌ | No assessment engine, rubrics, report cards, transcripts |
| Competency curriculum | 🟡 | Backend catalogue (jurisdiction/framework/level/subject/strand/outcome/competency) + school mapping + evidence; no content seeded; no frontend authoring |
| Learning platform (LMS) | ❌ | None |
| Finance (fees) | 🟡 | Schedules, invoices; no instalments, discounts/scholarships, payment plans |
| Payments | 🟡 | Intents, webhook (placeholder signature), receipts, ledger; mock provider only |
| Parent/student portals | 🟡 | Backend endpoints (children, attendance, invoices, student me); no dedicated UI |
| Operations (library/transport/health/sports/clubs/boarding) | ❌ | None |
| Communication & calendar | ❌ | Queue consumer logs only; no notifications, events, calendar |
| Platform administration | 🟡 | Tenants/plans/stats; no usage/billing, support, audit viewer |
| Analytics & AI | ❌ | None |
| Mobile/offline | ❌ | Responsive web only; no PWA/offline sync |

---

## 4. Demo vs actual data distinction

- **Demo/seed data:** `platform_users` super admin (`admin@aidomex.com`), `platform_plans` (Starter/Growth/Enterprise), `curriculum_jurisdictions` (UG only). Local D1 may contain test school `greenfielddemoschool` and sample students created during verification.
- **Actual school records:** Any data created via `/api/auth/register-school` and subsequent tenant operations are real tenant records in that environment. No separation flag exists; treat all non-seed rows as real.
- **Action needed:** Add `is_demo`/`environment` tagging or separate demo tenant seeding for QA; document in runbook. Do not delete without approval.

---

## 5. Gap analysis (high-level)

### 5.1 Architecture / platform
- No git/CI initially (now git init + push done; CI still missing).
- No OpenAPI spec, ERD, role/permission matrix, threat model.
- No MFA for privileged roles; no session rotation.
- Webhook signature verification placeholder.
- No real provider adapters.
- No automated tenant-isolation or workflow tests.
- `.dev.vars` excluded; production secrets via `wrangler secret put` (documented).

### 5.2 Data model gaps (notable)
- No streams, departments, positions/reporting lines, staff contracts/qualifications/leave.
- No academic calendar/events, terms linkage UI, timetable.
- No assessment entities (plans, tasks, rubrics, criteria, submissions, evidence, moderation, report cards, transcripts).
- No LMS entities (courses, resources, assignments, submissions).
- No library, transport, boarding, health, sports, clubs entities.
- No payment plans, refunds/reversals, settlement batches, reconciliation items.
- No notifications/messages/templates, audit viewer queries.
- No `outcome_competencies` usage in seed (table exists).

### 5.3 UX gaps
- No dedicated parent/student portals UI.
- No admissions UI.
- No curriculum authoring UI.
- No role-based dashboards beyond generic.
- Sidebar grouping not yet implemented in AppShell (flat nav).

---

## 6. Role & permission matrix (draft)

Roles (platform + tenant):
- `platform_admin` (platform scope)
- Tenant roles: `owner`, `admin`, `teacher`, `class_teacher`, `hod`, `bursar`, `accountant`, `librarian`, `nurse`, `warden`, `transport_officer`, `hr_officer`, `counsellor`, `prefect` (restricted student), `parent`, `student`, `staff`.

Granular permissions (proposed, enforced backend):
- `tenant.read`, `tenant.branding.write`
- `students.read/write/delete`, `guardians.write`
- `attendance.mark/correct/approve`
- `fees.schedule.write`, `invoices.write`, `payments.refund`
- `academics.classes.write`, `subjects.write`, `timetable.write`
- `curriculum.map.write`, `assessment.enter/moderate/publish`
- `reports.view/export`
- `staff.read/write`, `payroll.prepare`
- `library.*`, `transport.*`, `boarding.*`, `health.*`
- `announcements.write`, `messages.send`
- `platform.tenants.manage`, `platform.plans.manage`

Staff may hold multiple authorised responsibilities. Prefects get restricted student-level accounts only (no confidential records).

---

## 7. Data model & architecture decisions

- Preserve Cloudflare Workers + D1 + R2 + Queues. Re-evaluate Postgres/Hyperdrive only if enterprise RLS/residency required.
- Keep `tenant_id NOT NULL` on all tenant tables; add composite FKs where useful.
- Add new migrations per phase (never edit applied migrations).
- Curriculum: versioned frameworks; preserve historical results against applied version.
- Finance: keep school fees and platform subscriptions separate ledgers.
- File keys: `tenants/<tenant_id>/...` in R2.

---

## 8. Phased implementation plan (aligned to directive §23)

### Phase 1 — Foundation (next)
1. Org structure: departments, positions, reporting lines, staff appointments (multi-role).
2. Granular RBAC: permission tables, role templates, enforcement middleware helpers.
3. Academic structure: streams, terms linkage, academic calendar.
4. Student/staff record enrichment (photo ref, medical restricted, status transitions).
5. Audit logging wired into all mutations.
6. Tests: cross-tenant isolation HTTP tests, RBAC tests.
7. Docs: ERD, OpenAPI (partial), role matrix final.

### Phase 2 — Academic operations
- Teacher allocation, timetables, lesson planning, schemes of work, attendance by lesson.
### Phase 3 — School operations
- Library, prefects, boarding, discipline, welfare, transport, health, sports/clubs.
### Phase 4 — Finance & HR
- Payment plans, refunds/reversals, reconciliation, expenditure, procurement, payroll prep.
### Phase 5 — Portals & communication
- Parent/student portal UI, notifications, calendar, messaging.
### Phase 6 — Analytics & intelligence
- Dashboards per role, analytics, AI-assisted (teacher-controlled).

Each phase ends with: migrations applied locally, typecheck, client build, tests, demo verification, docs update, user approval before deploy.

---

## 9. Quality gates (per module)
- Data model + migrations + backend APIs + UI + permissions + business rules + tests.
- Tenant isolation tests pass.
- Mobile layout checked.
- Audit trail verified.
- No fabricated statistics.

---

## 10. Phase 1 implementation status (in progress)
Completed in this iteration:
- Migration `0004_phase1_foundation.sql`: departments, positions, staff_appointments (multi-role), streams, academic_calendar_events, student_status_history, student_medical_records, role_permissions (seeded matrix), student stream/photo/status columns.
- Backend `src/routes/org.ts`: org/calendar/streams/permissions/student status/medical endpoints with tenant scoping, RBAC via `requirePermission`, audit logging.
- `requirePermission` helper added to `src/middleware/auth.ts` backed by `role_permissions`.
- Audit logging wired into schools/fees/payments/platform mutations.
- Frontend `Org.tsx` + route + nav entry for departments/positions/streams/calendar.
- Verified endpoints against local dev tenant.

Remaining Phase 1 items:
- Streams/terms UI linkage and class stream assignment.
- HTTP-level cross-tenant + RBAC automated tests (test infra TBD).
- ERD + OpenAPI + final role matrix docs.
- Student/staff enrichment UI (photo upload via R2, medical restricted access hardening).

## 11. Immediate next steps (recommended)
1. Add automated tests for tenant isolation and RBAC (consider `@cloudflare/vitest-pool-workers`).
2. Produce ERD + OpenAPI + final role matrix.
3. Implement streams/terms assignment to students/classes.
4. One real payment provider PoC with verified signatures.
5. Begin Phase 2 (timetables, teacher allocation, lesson planning).

---

## 12. Risks & blockers (carried)
- Provider due diligence (MTN/Airtel/card/bank) pending.
- Curriculum content import pending specialist validation/licensing.
- Legal/compliance review (Uganda DPPA 2019) pending.
- Hosting region/residency, pricing/tiers pending approval.

---

## Appendix — verification commands
- Worker typecheck: `npm run typecheck`
- Client build: `npm run build:client`
- Tests: `npm test`
- Local dev: `npx wrangler dev --port 8787`
- Migrations: `npm run db:migrate:local`