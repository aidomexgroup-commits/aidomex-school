# BIG SCHOOLS — Institutional, Workforce & Role-Based Onboarding

Implementation date: 2026-12-08
Migration: `migrations/0016_workforce_onboarding.sql`
API: `/api/onboarding/*`, `/api/workforce/*`, `POST /api/auth/invitation/accept`
UI: `/onboarding`, `/workforce`, `/accept-invitation`

## 1. Architecture

Onboarding is one connected model, not separate forms:

```
tenants
 ├─ school_onboarding (14-section wizard, JSON per section, readiness, status)
 ├─ org_units (campus → department → section → unit)
 ├─ campuses / departments / classes / academic_years
 ├─ staff (identity, employment, category, campus, department, status)
 │   ├─ staff_role_assignments (multiple roles, scope, expiry, role-specific details)
 │   ├─ staff_qualifications
 │   ├─ staff_emergency_contacts
 │   ├─ staff_documents (private R2 keys)
 │   ├─ staff_transfers
 │   └─ staff_invitations → platform_users + memberships
 ├─ onboarding_approvals (stage-based, independent from role assignment)
 ├─ tenant_role_settings (rename/deactivate system roles per school)
 └─ custom_roles (school-specific job titles and permissions)
```

Global catalogues (`role_categories`, `role_catalog`, `permission_catalog`,
`role_catalog_permissions`) are platform-managed and never mutated per school.

## 2. Role catalogue

26 seeded categories covering ownership through contractors. 53 standard roles seeded
(proprietor, board chair, director, head teacher, HOD, teacher, class teacher, bursar,
accountant, HR, ICT, librarian, lab technician, nurse, boarding, catering, transport,
driver, security, maintenance, sports, student, parent, guardian, alumni, external
officials, contractors).

Each role declares a legacy membership mapping (`membership_role`) and a default scope
(`tenant`, `campus`, `department`, `class`, `self`). Schools can:

- rename or deactivate any catalogue role (`tenant_role_settings`);
- create custom roles/job titles (`custom_roles`) with permissions drawn from the
  permission catalogue — no code change;
- assign several roles to one person, each with its own scope and expiry.

## 3. Permission engine

`src/lib/permissions.ts` resolves the union of:

- the legacy membership role (`owner`, `admin`, `teacher`, `bursar`, `staff`, `parent`, `student`);
- all active, unexpired `staff_role_assignments`;
- minus roles deactivated by the tenant.

Permissions come from `role_permissions`, `role_catalog_permissions` or a custom role's
`permissions_json`. `requirePermission()` in `src/middleware/auth.ts` now evaluates this
resolved set, so a person with multiple positions gets the union of their permissions.

Scopes:

- tenant-wide roles see the tenant;
- campus/department assignments filter staff and directory results;
- teachers without a tenant-wide role are limited to classes they are assigned to
  (`class_subjects`) or explicitly scoped class assignments — enforced in the students API;
- `self` scope restricts a staff record to its linked user.

All authorization is enforced in the Worker API. UI checks are convenience only.

## 4. Staff onboarding

`POST /api/workforce/staff` accepts identity, contact, employment, category, campus,
department, supervisor, multiple roles with scope and role-specific `details`, qualifications
and emergency contacts. It computes profile completion, creates approval rows and writes audit
entries. Duplicate email and employee number are rejected with 409.

`GET /api/workforce/staff` supports search, category, campus, department, status and
onboarding-status filters, and applies the caller's scope envelope. Sensitive identity fields
(national ID, date of birth, address) are removed unless the caller is the staff member or
holds `documents.read`.

Role-specific onboarding uses `details_json` on each assignment (subjects/classes/load for
teachers, limits/accounts for finance, licence/route for drivers, registration for medical,
house/dormitory for boarding, systems for ICT), so new school-specific roles need no schema
change.

## 5. Documents

Uploads accept multipart form data (`file`, `docType`), enforce a 10 MB limit, and write to a
private R2 key `tenants/<tenant>/staff/<staff>/...`. Buckets are never exposed publicly.
Downloads stream through `GET /api/workforce/documents/:id`, which checks `documents.read` or
self-ownership and records an audit event for every download and denied attempt. Verification
requires `documents.verify`; rejection reasons are stored.

## 6. Approvals and activation

Staff records start `pending_approval` with `role_approval` and `document_verification`
approval rows. Approval and permission assignment are separate permissions
(`approvals.decide` vs `roles.manage`). Approving `role_approval` activates the staff record
and, if the person has a linked user, activates or creates their membership. The legacy
membership role follows the first active system role mapping.

Invitations are hashed (SHA-256) before storage, expire after 7 days, and are single-use.
`POST /api/auth/invitation/accept` (signed in with the invited email) creates/links the user, membership and staff record, then
issues a normal JWT. Raw tokens are never shown to the inviter; they are queued to
`NOTIFICATIONS` and emailed to the invited address only.

## 7. Institutional wizard

`school_onboarding.sections_json` stores 14 sections: identity, ownership, classification,
levels/curricula, campuses, governance, departments, academic structure, finance, HR,
facilities, policies, system administration, final review. Readiness is weighted and can be
resumed at any time. Submission validates every required field and raises a school-level final
approval. Activation:

- marks the school `active` (`tenants.status`);
- creates missing campuses, departments and hierarchy nodes;
- creates the current academic year and classes from the wizard;
- resolves the pending school approval and audits the applied counts.

## 8. Bulk import

`POST /api/workforce/import` accepts CSV text (RFC-4180 quoting, up to 1,000 rows), creates
staff with categories and one primary role, and reports per-row skips for duplicate emails,
duplicate employee numbers, missing names and unknown roles. It does not silently overwrite
existing records.

## 9. Transfers and exit

Transfers record from/to campus and department, remain `pending` until an approver completes
them, then update the staff record. Exit ends appointments, revokes role assignments, sets
`staff.status = exited`, sets an end date and suspends the linked membership. All changes are
audited.

## 10. Audit and privacy

Audited events include staff onboarded/updated, role assigned/revoked, document
uploaded/downloaded/denied/verified, invitation created/revoked/accepted, approval decisions,
transfers, exit, role configuration, wizard saves/submissions/activation. Audit entries are
tenant-scoped. Sensitive health endpoints now require `health.read` or `students.sensitive`
rather than ordinary student read access.

## 11. Tests

`test/integration/workforce-onboarding.test.ts` (Vitest, isolated D1, full migration history):

1. 26 categories and >40 roles seeded; custom role creation and system-role deactivation.
2. Wizard save/resume, incomplete submission returns 422 with missing sections, full
   submission and activation create campuses, departments and classes.
3. Staff onboarding with two roles, qualification and emergency contact; approval activates
   the record; another tenant receives 403 (cross-tenant slug) and 404 (wrong tenant).
4. CSV import detects duplicate email and creates new rows.
5. Invitation acceptance links the user; a teacher scoped to one class sees only that class's
   learners.

Existing tenant-isolation and health tests continue to pass. `grading.test.ts` is an external
HTTP test that requires `wrangler dev` on port 8787; it passes when that server is running.

## 12. Known limitations / next gates

- Email/SMS delivery: invitations are queued, but no provider is connected; the queue consumer
  only logs. A provider must be configured before production invitations are self-service.
- Document virus scanning and retention policies are not implemented.
- Bulk import handles CSV, not XLSX; no dry-run diff preview yet.
- UI was typechecked and built, but not visually reviewed in a browser.
- Migration 0016 has been applied locally only. Remote D1 is unchanged; no deployment was done.
- Scheduled annual role reviews/expiry reminders are modelled by `expires_on` but no cron job
  currently triggers reminders.
