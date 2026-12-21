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

## Super admin (dev)
Email: admin@aidomex.com
Password: ChangeMe123!

## Key endpoints
- POST /api/auth/register-school
- POST /api/auth/login
- POST /api/auth/accept-invitation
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
- /api/platform/* (tenants, plans, stats) — platform admin only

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
