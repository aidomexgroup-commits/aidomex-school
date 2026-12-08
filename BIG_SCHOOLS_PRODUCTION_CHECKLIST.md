# BIG SCHOOLS — Production Release Checklist

Status date: 2026-12-08
Scope: institutional onboarding, workforce, role catalogue, permissions, documents, approvals.
Release state: **NOT DEPLOYED**. Migration `0016` is local-only; remote D1 is unchanged.

Legend: ✅ verified · ⚠️ partial / needs operator action · ☐ not done

## 1. Database & migrations

- ✅ `0016_workforce_onboarding.sql` applies cleanly to a local D1 copy (60 statements).
- ✅ All new tenant tables carry `tenant_id NOT NULL` with `ON DELETE CASCADE` where owned by a tenant.
- ✅ Indexes on staff status/campus/email, role assignments, documents, approvals, invitations, org units.
- ✅ Global catalogues are seeded idempotently (`INSERT OR IGNORE`).
- ✅ Additive `ALTER TABLE staff` columns; no destructive changes, no table rebuilds.
- ⚠️ Apply to production D1 only after backup/Time Travel bookmark:
  `npx wrangler d1 migrations apply aidomex-db --remote`
- ☐ Verify remote row counts and indexes after migration.
- ☐ Confirm migration is reversible by restoring the pre-migration bookmark if needed.

## 2. Backend / API

- ✅ `/api/onboarding/school` — GET/PUT save & resume, submit, activate.
- ✅ `/api/workforce/catalogue`, `/roles`, `/roles/:code` — catalogue, custom roles, rename/deactivate.
- ✅ `/api/workforce/org-units` — campus/department/section/unit hierarchy CRUD.
- ✅ `/api/workforce/staff` — scoped directory, full onboarding, update, role assign/revoke,
  qualifications, transfer request/decision, exit.
- ✅ `/api/workforce/documents/:id` — private R2 download with audit; upload via multipart.
- ✅ `/api/workforce/approvals` — pending queue and decisions.
- ✅ `/api/workforce/invitations` — create/revoke/accept (hashed, 7-day, single-use).
- ✅ `/api/workforce/import` — CSV bulk import with duplicate detection.
- ✅ `/api/workforce/dashboard` — personnel, campus/department/category breakdowns, pending work.
- ✅ `npm run typecheck` passes (Worker + client build).

## 3. Authorization & security

- ✅ Effective roles = membership role ∪ active unexpired assignments − tenant-deactivated roles.
- ✅ `requirePermission()` reads legacy, catalogue and custom-role permissions.
- ✅ Tenant-scoped access still requires an active membership (central middleware choke point).
- ✅ Campus/department scoped staff visibility; teachers limited to assigned classes in the students API.
- ✅ Sensitive staff identity fields hidden unless self or `documents.read`.
- ✅ Health records require `health.read` or `students.sensitive` (not plain students.read).
- ✅ R2 documents are private; no public bucket or unsigned URL.
- ✅ Document download/denied access audited.
- ✅ Invitation tokens stored only as SHA-256 hashes.
- ✅ Approval decision permission separate from role assignment permission.
- ☐ Independent penetration test / access-control review against production data.
- ☐ Rate limiting on login, invitations and document downloads.
- ☐ CSP review for the SPA (security headers otherwise present).

## 4. Tests

- ✅ `test/integration/workforce-onboarding.test.ts` — 5 tests covering catalogue, wizard,
  staff onboarding + approvals, cross-tenant isolation, CSV duplicate detection, teacher scope.
- ✅ `test/integration/tenant-isolation.test.ts` — 2 tests.
- ✅ `test/integration/health.test.ts` — 1 test.
- ✅ `test/integration/grading.test.ts` — passes when `wrangler dev --port 8787` is running
  (this test targets a live dev server, not the isolated pool).
- ✅ `npm test` unit suite passes.
- ☐ Mobile/responsive manual pass on the onboarding wizard and workforce tables.
- ☐ Browser visual review of `/onboarding`, `/workforce`, `/accept-invitation` (build only so far).

## 5. Operations & delivery

- ⚠️ Invitations are queued to `NOTIFICATIONS`; no email/SMS provider is connected, so delivery
  is not automatic. Configure provider + consumer before relying on self-service invites.
- ☐ Document malware scanning.
- ☐ Data retention/erasure process for identity documents.
- ☐ Cron for expired qualifications/role reviews and reminder notifications.
- ☐ CSV/XLSX import preview and rollback.
- ☐ Train school administrators on approval and scope assignment.
- ☐ Custom domain/DNS (still only the workers.dev hostname in this account).

## 6. Release gates

A production release is approved only when:

1. Migration applied to a backed-up remote D1 and verified.
2. All integration tests above pass with the dev server running where required.
3. The browser review of the three new screens is signed off on desktop and mobile.
4. Invitation delivery provider is configured, or invitations are issued manually with a clear
   operating procedure.
5. Access-control review confirms no cross-tenant or cross-campus leakage with real roles.

Until then the onboarding/workforce feature remains **staged in code, not released**.
