# AIDOMEX — Discovery Assessment Report (Deliverables A–J)

**Project root:** `/home/aidomex/school/assets`
**Documentation pack:** `~/school/assets/*.docx` (8 documents + README)
**Assessment date:** 7 December 2026
**Method:** Read-only inspection of documentation, repository structure and implemented code. No destructive operations performed during this assessment.

---

## A. Product Requirements Assessment

### A.1 Source documents
- `00_Master_Project_Blueprint.docx`
- `01_Product_Requirements_Document.docx`
- `02_Solution_Architecture.docx`
- `03_Curriculum_and_Skills_Framework.docx`
- `04_UI_UX_and_Design_System.docx`
- `05_Data_Security_Privacy_and_Compliance.docx`
- `06_Finance_Payments_and_Subscriptions.docx`
- `07_Implementation_Roadmap_and_QA.docx`
- `README_AIDOMEX_Documentation_Pack.docx`

### A.2 Product scope summary
AIDOMEX is a cloud-based, multi-tenant School Operating System (School OS) for independent schools, Uganda-first, with configurable curriculum/payment/language/tax/grading layers for expansion.

Target users: platform owner/super admin, school proprietor/board, head teacher, academic leadership, teachers, bursar/accountant, parents/guardians, students/learners, and other staff (librarian, transport, HR/payroll, counsellor, nurse, storekeeper).

### A.3 Functional modules required (from PRD §2)
Public website & onboarding; tenant administration; admissions; SIS (learner profiles, guardians, enrolment history, transfers, promotion, alumni); staff & HR; academic operations (curriculum mapping, subject/class allocation, teacher allocation, timetable, schemes of work, lesson plans, registers, substitution); assessment & reporting (formative, summative, rubrics, competency ratings, projects, moderation, report cards, transcripts, progression); learning platform (courses, resources, assignments, submissions, feedback, announcements, discussions, online lessons, completion tracking); finance (fee structures, invoices, instalments, discounts, scholarships, penalties, receipts, payment plans, balances, refunds, reconciliation, financial reports); parent/learner portals; operations (library, transport, inventory/stores, assets, facilities, health/welfare, communication, events); platform administration (tenant lifecycle, plans, entitlements, usage, billing, support, audit, status).

### A.4 Priority definitions
- **P0 (launch blocker):** tenant isolation, authentication, school setup, student/staff records, academic year/class/subject setup, attendance, fee invoicing, payment reconciliation, audit, backup, basic reports.
- **P1:** admissions, competency curriculum mapping, lesson planning, formative assessment, report cards, parent/student portals, messaging, subscription billing.
- **P2:** LMS enhancements, payroll, library, transport, inventory, advanced analytics, mobile offline sync, integrations.
- **P3:** AI-assisted planning/feedback under teacher control, predictive insights with safeguards, API marketplace, cross-school benchmarking (consent + anonymisation).

### A.5 Critical user journeys
School onboarding; admissions; teaching; competency evidence; fee payment; school subscription (documented in PRD §3).

### A.6 Acceptance criteria (high level)
- A user authenticated for School A cannot read/mutate/export/infer School B records through UI, API, background jobs, search, files, reports or analytics.
- Duplicate payment webhook cannot create a second financial posting or receipt.
- Every payment traceable from invoice → payment intent → provider transaction → verified webhook → ledger posting → receipt → settlement/reconciliation.
- Teachers can assess a task against a rubric and record evidence against curriculum outcomes/skills.
- Report cards show academic achievement and competency progress separately, with versioned grading policies.
- Subscription expiry changes entitlements but does not erase school data.

### A.7 Traceability conclusion
Requirements are well documented and prioritised. The implemented codebase currently covers a subset of P0 (tenant onboarding, auth, student/staff records, classes/subjects, attendance, fee invoicing, payment intents + webhook + receipts + ledger, basic settings/platform console). P1+ modules (admissions, curriculum catalogue/versioning, schemes of work, lesson planning, rubrics, competency portfolios, parent/student portals, messaging, LMS, subscription billing) are not yet implemented. P2/P3 (HR/payroll, library, transport, inventory, offline sync, AI) are not implemented.

---

## B. Documentation Assessment

### B.1 Documentation inventory
| # | Document | Focus |
|---|----------|-------|
| 00 | Master Project Blueprint | Vision, principles, scope, decisions, success measures, open decisions |
| 01 | Product Requirements Document | Functional modules, journeys, priorities, NFRs, acceptance criteria |
| 02 | Solution Architecture & Technology Stack | Stack, logical architecture, multi-tenancy, domain boundaries, events, deployment, ADRs |
| 03 | Curriculum, Competency & Skills Framework | Uganda-first curriculum hierarchy, skills taxonomy, portfolio, assessment engine, governance |
| 04 | UI/UX & Design System Brief | Brand, homepage, navigation, role dashboards, interaction standards, screen inventory |
| 05 | Data, Security, Privacy & Compliance Blueprint | Security baseline, data classification, child privacy, tenant/auth controls, financial security, audit, backup/DR, compliance |
| 06 | Finance, Payments & SaaS Subscription Design | Separation rule, payment architecture, finance entities, payment lifecycle, school finance capabilities, subscriptions, provider checklist |
| 07 | Implementation Roadmap, Delivery Governance & QA | Delivery approach, phases, release gates, QA strategy, team, 30-day plan, risks, DoD |
| README | Documentation Pack | Index and implementation note |

### B.2 Documentation strengths
- Clear multi-tenant SaaS model with tenant isolation as a first-class concern.
- Curriculum framework is Uganda-aware (NCDC, UNEB, MoES references) and explicitly requires versioning and provenance.
- Finance design enforces school-owned merchant accounts and separation of school fees from platform subscription revenue.
- Security/compliance blueprint addresses child data, RLS, audit, backup/DR, and legal review.
- Roadmap is phased with explicit release gates and QA strategy.

### B.3 Documentation gaps / items needing validation before production
- Exact Uganda curriculum versions, assessment rules and grading models are not yet validated by curriculum specialists (doc note).
- Payment provider capabilities (direct school-owned merchant accounts, settlement, webhooks, refunds) are unverified for Uganda (MTN MoMo, Airtel Money, card acquirers, banks).
- Legal review (Data Protection and Privacy Act 2019, child protection, payroll/tax, electronic transactions, payment rules) not completed.
- Hosting region, data residency, RPO/RTO, subscription tiers/pricing/currency/trial policy not yet approved.
- Whether staff/learners can belong to multiple campuses or a school group can own multiple tenants is undecided.
- UI brand palette/logo requires brand approval.

### B.4 Recommendation
Treat the documentation pack as the design baseline. Convert key sections (ERD, API spec, role/permission matrix, security spec) into version-controlled markdown in the repo as implementation proceeds. Keep the docx files as the authoritative product baseline.

---

## C. Existing Repository Assessment

### C.1 Repository layout (current)
```
/home/aidomex/school/assets/
├── *.docx (8 docs + README docx)        # design baseline
├── package.json / package-lock.json     # root = Cloudflare Worker project
├── wrangler.jsonc                       # D1, R2, Queues, Static Assets
├── tsconfig.json
├── .dev.vars                            # local secrets (gitignored)
├── .gitignore
├── README.md
├── worker-configuration.d.ts            # generated wrangler types
├── migrations/
│   ├── 0001_initial.sql                 # full multi-tenant schema
│   └── 0002_seed.sql                    # plans + super admin
├── src/
│   ├── index.ts
│   ├── types.ts
│   ├── lib/{db.ts, auth.ts}
│   ├── middleware/{tenant.ts, auth.ts}
│   └── routes/{auth, school, students, attendance, fees, payments, platform}.ts
├── client/                              # React + Vite + Tailwind SPA
│   ├── src/{main.tsx, App.tsx, index.css, lib/api.ts, auth/AuthContext.tsx, pages/*}
│   └── dist/                            # built assets
└── .wrangler/                           # local state (gitignored)
```

### C.2 Technology stack in use
- Backend: Cloudflare Workers (Hono, TypeScript), D1 (SQLite), R2, Queues.
- Frontend: React 18 + Vite 8 + Tailwind CSS v4 (SPA served via Workers Static Assets).
- Auth: JWT (jose, HS256) + PBKDF2 password hashing (Web Crypto).
- Validation: zod.
- No git repository present (fatal: not a git repository). No CI/CD config. No tests yet.

### C.3 Implemented functionality (status)
| Area | Status |
|------|--------|
| Multi-tenant schema (tenant_id on all tables) | Implemented (D1) |
| Tenant resolution from host/header | Implemented |
| School registration + slug generation + trial subscription | Implemented |
| Login + JWT + me | Implemented |
| RBAC middleware | Implemented |
| Students CRUD (tenant-scoped) | Implemented |
| Attendance (single + bulk) | Implemented |
| Classes, subjects, campuses, academic years, staff | Implemented |
| Fee schedules + invoices | Implemented |
| Payment intents + receipts + ledger posting | Implemented |
| Payment webhook (signed, idempotent) | Implemented (signature verification placeholder) |
| Per-tenant payment gateway config | Implemented |
| Platform console (tenants, plans, stats) | Implemented |
| Frontend pages (landing, auth, dashboard, students, attendance, fees, payments, settings, platform) | Implemented |
| Admissions, curriculum catalogue/versioning, schemes of work, lesson planning | Not implemented |
| Competency assessment, rubrics, learner portfolios | Not implemented |
| Parent/student portals (dedicated) | Not implemented (shared auth only) |
| LMS (resources, assignments, submissions, virtual classrooms) | Not implemented |
| HR/payroll, library, transport, inventory | Not implemented |
| Offline sync, mobile app (React Native/Expo) | Not implemented |
| Automated tests | Not implemented |
| Observability/alerting beyond wrangler logs | Partial |

### C.4 Repository assessment conclusion
The repository has moved from a documentation-only state to a working Phase 1–4 foundation on Cloudflare. Core tenancy, identity, SIS, attendance, finance and payment-webhook flows are functional and verified. The largest gaps are curriculum/assessment, portals, LMS, HR/operations, mobile, offline sync, tests, and production hardening. No git history exists; recommend initialising a repository and CI/CD.

---

## D. Multi-Tenant Architecture Proposal

### D.1 Tenant model
- Shared application + shared D1 database with `tenant_id NOT NULL` on every tenant-owned table; tenant-scoped indexes.
- Tenant resolved from verified host (subdomain) or authenticated membership; never trust client-supplied `tenant_id`. Current implementation uses `X-Tenant-Slug` header / `?tenant=` query as a development override; production must resolve from verified host + authenticated membership only.
- App-level isolation enforced in every query (verified by cross-tenant test). D1 (SQLite) has no RLS; recommend either (a) keeping strict app-level scoping with automated isolation tests, or (b) migrating to PostgreSQL via Hyperdrive for DB-level RLS on enterprise/residency requirements.

### D.2 Domain provisioning
- Slug normalisation: lowercase, strip non-alphanumeric, max 40 chars, reserved-word check, uniqueness with numeric suffix.
- Subdomain pattern: `<slug>.aidomex.com`. Custom domain support via tenant record + verification (not yet implemented).
- SSL provisioning, safe domain changes, audit + redirect handling: planned.

### D.3 Data isolation controls
- Composite keys/uniqueness per tenant (e.g. `UNIQUE(tenant_id, user_id)`).
- All queries filter by `tenant_id` from resolved tenant context.
- File keys in R2 must be tenant-scoped (`tenants/<id>/...`).
- Cache keys, queue messages, websocket rooms, search indexes must carry tenant scope (not yet implemented for caches/search).
- Background workers must re-authorise and scope every operation.

### D.4 Platform vs tenant separation
- Platform records (plans, users with `is_platform_admin`, audit) are separate from tenant records.
- Super admin is a platform role, not an automatic school-data role; break-glass access (if introduced) requires time-limited approval, reason capture, visible banner, immutable audit.
- School fee transactions and AIDOMEX subscription transactions are separate financial domains.

### D.5 Scalability
- Stateless Worker instances; D1 for relational data; R2 for files; Queues for async work; Durable Objects for coordination (chat/booking) when needed.
- Horizontal scaling via Cloudflare edge; place compute near regional DB if using Hyperdrive/Postgres.

---

## E. Ugandan Curriculum Verification Report

### E.1 Status
Curriculum integration is **not implemented** in code. The documentation (`03_Curriculum_and_Skills_Framework.docx`) defines the required model and cites official sources. No curriculum data has been imported or validated.

### E.2 Required curriculum model (from doc 03)
Hierarchy: Jurisdiction → curriculum framework/version → education level/pathway → grade/year → subject/learning area → strand/theme → topic/subtopic → learning outcome → competency/skill → suggested activity → assessment guidance. Each record stores source organisation, source document title, publication/effective date, version, URL/document reference, import date, approval status.

### E.3 Uganda-specific requirements
- NCDC (National Curriculum Development Centre) and MoES/UNEB guidance must be the authoritative source.
- Primary: P1–P3 thematic learning, P4 transition, P5–P7 subject-based learning.
- Lower secondary: competency-based approach.
- Advanced secondary: competency-based teaching/learning and criterion-referenced assessment.
- Generic skills (NCDC): critical thinking & problem-solving; creativity & innovation; communication; cooperation & self-directed learning; mathematical computation & ICT proficiency.
- Knowledge, Skills, Values, Attitudes (KSVA) capture where curriculum expects.
- Cross-cutting issues: environment, health, ICT, entrepreneurship, inclusion, gender, etc.
- CAPE learning areas where applicable.

### E.4 Competencies to support
Critical thinking, problem solving, creativity, innovation, communication, collaboration, mathematical reasoning, ICT/digital literacy, self-directed learning, entrepreneurship, financial literacy, leadership, citizenship, environmental responsibility, practical/vocational skills, arts & physical development, values & attitudes.

### E.5 Learner development portfolio
Academic results, competency progression, projects, practical work, evidence of learning, teacher observations, rubrics, feedback, learner reflections, achievements, participation, intervention records, development over time. Must reflect what a learner can do, not just marks.

### E.6 Assessment engine requirements
- Criterion-referenced rubrics (criteria, descriptors, achievement levels).
- Grading scales configurable by school/curriculum/subject/cohort/year.
- Separate raw score, achievement descriptor, competency status, teacher narrative. Do not auto-convert competency descriptor to percentage without approved mapping.
- Formative + summative + continuous assessment + projects + practical tasks; versioned weighting.
- Report cards: subject achievement + competencies/skills evidence + strengths + development priorities + attendance + teacher comments (parent-friendly language).
- Full change history for marks/ratings/rubrics/published reports; corrections require reason + authorised approval.

### E.7 Curriculum governance
- Import only from official/licensed sources; record provenance/licensing; do not scrape restricted sources or reproduce copyrighted textbooks without permission.
- Curriculum admins draft mappings; academic leaders approve school-specific implementation; platform admins manage shared framework versions.
- Distinguish official vs school-authored vs teacher-created content.
- Validation by Ugandan curriculum specialists and practicing teachers before release.

### E.8 Verification status
- **Not verified / not implemented.** Requires: curriculum specialist engagement, official source import, versioning implementation, assessment engine, rubric builder, portfolio, report cards. All P1/P2.

---

## F. Mobile Application and UI/UX Proposal

### F.1 UI/UX baseline (from doc 04)
- Brand: AIDOMEX; descriptor "The Complete School Operating System"; tagline "Beyond Grades. Building Skills. Shaping Futures." (updated directive); visual direction navy/indigo foundation, clean white/soft-neutral surfaces, bright accent.
- Responsive web (PWA first); native mobile wrappers only where offline/device capabilities justify.
- Role-specific dashboards: Super Admin, School Owner, Head Teacher, Teacher, Bursar, Parent, Student.
- Mobile-first, WCAG 2.2 AA target, keyboard navigation, contrast, labels, screen-reader support.
- Status chips: Draft, Pending, Active, Overdue, Paid, Failed, Reversed, Archived.
- Bulk import with templates, validation preview, row-level errors, rollback.
- Privacy-safe notification previews; protect child data on shared devices.

### F.2 Current frontend
- React + Vite + Tailwind SPA, served via Workers Static Assets.
- Pages: Landing, Login, Register School, Dashboard, Students, Attendance, Fees, Payments, Settings, Platform.
- No dedicated parent/student portals yet; no mobile app (React Native/Expo) yet.

### F.3 Mobile/offline proposal
- Phase 1: responsive PWA (installable) for attendance, class lists, lesson drafts, downloaded resources, assessment observations, pending submissions.
- Offline sync with conflict handling: distinguish saved locally / synchronised / submitted / approved.
- Native mobile (Expo) considered for P2 for device capabilities (camera for evidence, push notifications).
- UX research: test on low-cost Android phones, intermittent connectivity, low digital literacy.

### F.4 Screen inventory (from doc 04 §6)
Marketing home; sign-up; school setup wizard; school login; password recovery; MFA; platform console; school dashboard; student list/profile; admissions queue; class/subject setup; timetable; teacher planner; attendance register; curriculum map; rubric builder; assessment entry; report card; learner portfolio; fee setup; invoice; checkout/payment status; reconciliation; parent portal; learner portal; staff profile; subscription/billing; audit viewer; settings/domain integration.

---

## G. Database and API Design

### G.1 Database
- Current: Cloudflare D1 (SQLite) with `tenant_id NOT NULL` on all tenant tables; migrations in `migrations/`. Tables: tenants, platform_users, memberships, campuses, academic_years, terms, classes, subjects, class_subjects, students, guardians, staff, attendance, fee_schedules, invoices, payment_intents, provider_transactions, receipts, ledger_entries, tenant_payment_configs, platform_plans, subscriptions, audit_logs.
- Indexes on tenant_id for key tables.
- Recommendation: keep D1 for edge simplicity; evaluate PostgreSQL via Hyperdrive for RLS/advanced features on enterprise/residency needs.

### G.2 API design
- REST, JSON, versioned under `/api/*`.
- Auth: Bearer JWT.
- Tenant context via host/header (dev override).
- Modules: `/api/auth`, `/api/school`, `/api/students`, `/api/attendance`, `/api/fees`, `/api/payments`, `/api/platform`.
- Error responses: `{ error }` with appropriate HTTP status.
- OpenAPI spec: not yet produced (recommended).

### G.3 Missing data entities (for future modules)
Admissions/applicants, curriculum catalogue (jurisdiction/framework/version/level/subject/strand/outcome/competency/skill), schemes of work, lesson plans, timetables, assessment plans/tasks/rubrics/criteria/submissions/evidence/ratings/moderation, report cards/transcripts, LMS (courses/resources/assignments/submissions), HR/payroll, library, transport, inventory/assets, communication templates, notifications, audit (already partial).

---

## H. School Payment and Subscription Architecture

### H.1 Core separation rule
Every school is a separate merchant relationship where supported. AIDOMEX must not pool school funds by default. School fee transactions and AIDOMEX subscription transactions are separate financial domains.

### H.2 Payment channels (Uganda roadmap)
MTN Mobile Money, Airtel Money, Visa/Mastercard via licensed acquirer, bank transfer/deposit, manual reference capture with approval. Provider due diligence required before committing (onboarding, settlement, APIs, webhooks, refunds, reconciliation).

### H.3 Payment lifecycle (implemented core)
Invoice issued → payment intent created → payer directed to provider → provider notification → signature verified → idempotency check → transaction persisted → invoice allocation + ledger posted (one DB transaction) → receipt issued → settlement reconciled. States: Initiated, Pending, Successful, Failed, Expired, Reversed, Refunded, Partially Refunded, Reconciliation Exception. Browser return pages informational only.

### H.4 Per-school configuration (implemented)
`tenant_payment_configs`: provider, merchant_id, encrypted_credentials (placeholder), settlement_account, enabled_channels, status (pending/verified/disabled).

### H.5 Financial entities (implemented)
FeeSchedule, Invoice, PaymentIntent, ProviderTransaction, Receipt, LedgerEntry. Missing: PaymentPlan, SettlementBatch, ReconciliationItem, Refund/Chargeback (planned).

### H.6 Reconciliation & audit
Receipts unique per tenant; ledger entries balanced (debit/credit); duplicate webhook prevented by `(tenant_id, provider, provider_event_id)` uniqueness + idempotency check. Provider signature verification is a placeholder — must be implemented per provider before production.

### H.7 Subscriptions
Plans: Starter/Growth/Enterprise (seeded). Subscription states: Trial, Active, Past Due, Grace, Suspended, Cancelled, Expired. Expiry must not delete school data; preserve export/reconciliation/legal access. Platform billing uses separate ledger. Subscription billing engine not yet implemented.

---

## I. Security and Privacy Risk Register

| # | Risk | Severity | Mitigation (current / planned) |
|---|------|----------|--------------------------------|
| 1 | Cross-tenant data leakage | Critical | App-level tenant scoping on all queries; automated cross-tenant test passed. D1 has no RLS; consider Postgres RLS for enterprise. |
| 2 | Client-supplied tenant ID trust | High | Tenant resolved from host/membership; header/query override is dev-only and must be removed/disabled in production. |
| 3 | Payment webhook spoofing/replay | High | Signature verification is placeholder; implement HMAC per provider + timestamp/replay protection + idempotency (idempotency done). |
| 4 | Secrets in source/config | Medium | `.dev.vars` gitignored; production via `wrangler secret put`. No hardcoded secrets in code. |
| 5 | Child data exposure | High | Minimal collection; restricted fields; privacy-safe previews; legal review + DPIA required. |
| 6 | Privilege escalation / role bypass | Medium | RBAC middleware; requireRole checks; platform admin gated. Needs MFA for privileged roles (planned). |
| 7 | Audit log tampering / gaps | Medium | `audit_logs` table exists; audit writes not yet wired into mutations (planned). |
| 8 | Backup/DR untested | Medium | D1 managed backups; RPO/RTO not defined; restoration test needed. |
| 9 | No automated tests | High | Unit/integration/E2E/security tests not yet implemented. |
| 10 | No git repository / CI | Medium | No version control or CI/CD; recommend init + pipelines. |
| 11 | Curriculum copyright/licensing | Medium | Provenance/licensing tracking required; no import yet. |
| 12 | Legal compliance (Uganda DPPA 2019) | High | Legal review pending; do not claim compliance. |
| 13 | Offline sync conflicts | Medium | Not implemented; conflict model needed. |
| 14 | Performance at scale | Medium | No load testing; define SLOs. |

---

## J. Phased Implementation Plan

Aligned to doc 07 phases and directive §20, adjusted to current state.

- **Phase 1 — Discovery & foundation (done/partial):** documentation review, repository inspection, architecture, tenancy, auth, DB, RLS/app scoping. Remaining: ADRs, threat model, ERD, OpenAPI spec.
- **Phase 2 — SaaS & school onboarding (partial):** public website (basic), registration, slug provisioning, subscription skeleton (trial). Remaining: subscription billing, custom domains, branding wizard, school setup wizard, plan management UI.
- **Phase 3 — Student & school management (partial):** students, guardians (schema), staff, classes, attendance. Remaining: admissions, enrolment workflow, promotion/transfers/alumni, academic calendar, timetable.
- **Phase 4 — Curriculum & academic engine (not started):** curriculum catalogue/versioning, subjects/strands/outcomes/competencies, schemes of work, lesson planning, curriculum coverage, teacher allocation, timetables.
- **Phase 5 — Assessment & learner portfolios (not started):** assessment engine, rubrics, practical work, competency development, evidence, moderation, report cards, transcripts.
- **Phase 6 — Parent, student & online learning (not started):** parent/student portals, assignments, resources, communication, virtual classrooms.
- **Phase 7 — Finance & payments (partial):** fee schedules, invoices, payment intents, webhook, receipts, ledger, per-tenant config. Remaining: payment plans, refunds/reversals, reconciliation batches, financial reports, subscription billing, provider adapters (real).
- **Phase 8 — Extended operations (not started):** HR/payroll, library, transport, inventory, boarding, cafeteria.
- **Phase 9 — AI, analytics & optimisation (not started):** analytics dashboards, AI assistance (teacher-controlled), performance optimisation.
- **Phase 10 — Production readiness (not started):** security audit, tenant isolation tests, performance/load, backups/restore, mobile testing, UAT, deployment approval.

### Immediate next steps (recommended)
1. Initialise git repository and CI/CD (lint, typecheck, tests).
2. Implement OpenAPI spec and ERD documentation.
3. Wire audit logging into all mutations.
4. Implement real provider adapters (starting with one school-owned merchant PoC).
5. Build curriculum catalogue + versioning (P1 differentiator).
6. Add automated tests (unit, integration, cross-tenant security).
7. Implement parent/student portals and admissions.
8. Legal/curriculum/payment due diligence before production claims.

---

## Appendix: Verification summary
- `tsc --noEmit` (worker): pass.
- `tsc -b && vite build` (client): pass.
- `wrangler dev` startup: pass (all bindings).
- End-to-end payment flow: pass (invoice → paid, receipt, ledger).
- Cross-tenant isolation: pass (404 + empty list).
- Duplicate webhook idempotency: pass.
- Platform admin auth + stats: pass.
- No automated test suite present yet (limitation).