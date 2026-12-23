# BIG SCHOOLS — The Complete School Operating System

Multi-tenant school management platform (Cloudflare Workers backend + React frontend).

## Stack
- Backend: Cloudflare Workers (Hono, TypeScript), D1 (SQLite), R2, Queues
- Frontend: React + Vite + Tailwind CSS (served via Workers Static Assets)
- Auth: JWT (jose) + PBKDF2 password hashing
- Multi-tenancy: tenant resolved from subdomain/header; tenant_id on every record; app-level isolation + (planned) D1 row scoping

## Local development
```bash
npm install
cd client && npm install && cd ..
npx wrangler d1 migrations apply aidomex-db --local
npx wrangler dev --port 8787
# in another terminal
cd client && npm run dev
```

## Command center (platform staff)
`/command` is for Aidomex platform staff only. Create the first owner once, from a terminal:
`node scripts/platform-owner.mjs --email you@example.com` (add `--target staging` or `--target production`).
The old seeded administrator has no special access and its published password no longer works.

## Registration
- Monitoring in `/command/monitoring` is off until an owner turns it on. Change the policy texts first: `docs/command/monitoring-policy-texts.md`. A cron job every 10 minutes checks the limits and deletes measurements older than 30 days.
- Staff warn, limit, suspend and reinstate accounts and schools in `/command/users` and `/command/schools`. Suspending a school needs an owner as second person (a sole owner decides alone). Appeals go to somebody who was not involved, so have at least one more owner or moderator.
- `/support` holds the tickets of signed-in people, `/contact` is the form for visitors, and staff answer in `/command/tickets`. After deploying, name the people who may open child-safety reports in `/command/support-settings`; until then nobody can.
- `/register` (school) and `/register/parent` confirm the email with a code and open at once. Staff join by invitation.
- A school's public page stays hidden until a moderator approves it in `/command/listings`. Unusual sign-ups appear in `/command/signups`; they are never blocked automatically.
- Bot check: set the variable `TURNSTILE_SITE_KEY` and the secret `TURNSTILE_SECRET` (Cloudflare Turnstile). Without both it is off and only rate limits apply.

## Access to a school
- Parents ask on the school's page. An owner or administrator decides in `/people`, picks the child and writes how they checked. Removing the last child closes the parent's access.
- Staff join only by invitation (single use, 7 days, one address). Pausing or ending access works at the next request, and one active administrator always stays.
- Parents work in `/parent`, teachers in `/teacher`. Teachers enter marks and send them to the school; an owner or administrator publishes marks and report cards in `/grading`. After that a mark changes only through a correction with a reason.
- Owners, administrators and finance staff need two-step sign-in (`/mfa`). A lost phone: a recovery code, a reset by another administrator in `/people`, or a reset by support in `/command/users`.
- Finance staff record cash in `/payments`. A recorded payment is never edited; a mistake is reversed with a reason. Online payment is not offered to families.
- Reports: `docs/iam/02-report.md` (permissions, proof, staging, undo) and `docs/command/report.md` (command center, production).

## Key endpoints
- POST /api/auth/register-school
- POST /api/auth/login
- POST /api/auth/invitation/accept (signed in with the invited email)
- GET  /api/auth/me
- /api/onboarding/* (14-section school setup, save/resume, submit, activate)
- /api/workforce/* (role catalogue, staff onboarding, documents, approvals, invitations, hierarchy, dashboard)

## Onboarding & workforce
See `ONBOARDING_IMPLEMENTATION.md` for the architecture and `BIG_SCHOOLS_PRODUCTION_CHECKLIST.md` for release gates.
UI: `/onboarding` (school setup wizard), `/workforce` (people, roles, approvals), `/accept-invitation`.
- /api/school/* (classes, subjects, campuses, academic-years, staff, branding)
- /api/students/* (CRUD)
- /api/attendance/* (mark, bulk)
- /api/fees/* (schedules, invoices)
- /api/payments/* (intents, receipts, config, webhook/:provider)
- /api/command/*, /api/platform/* — platform staff with an open command center session

## Payment webhook
POST /api/payments/webhook/:provider?tenant=<slug>
Headers: x-webhook-signature
Body: { eventId, intentId, amount, currency, status }

## Offline-first desktop app (Tauri + SQLite)
The repo also contains an offline-first desktop shell under `src-tauri/` (Tauri v2, local SQLite, outbox and
signed entitlement snapshots) and a shared domain contract in `shared/domain.{js,d.ts}`. The Worker gained
`/api/sync/*` endpoints for device registration, bootstrap, incremental changes, idempotent pushes, conflict
review and provisional offline payment reconciliation.

```bash
npm test                 # unit tests (includes shared domain contracts)
npm run test:offline     # offline release gate (Worker API + offline engine over real SQLite)
npm run test:integration # Worker/D1 integration suite (includes /api/sync)
npm --prefix client run build:desktop   # builds client/dist-desktop
```
See `docs/OFFLINE_DESKTOP.md` for architecture, sync API, conflict rules, entitlements, security, backup and 
known limits.

## Deployment
```bash
npm run build:client   # builds client/dist
npx wrangler deploy
```
