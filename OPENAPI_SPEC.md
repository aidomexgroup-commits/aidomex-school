# BIG SCHOOLS — API Endpoint Summary

Base: `/api`. Auth: `Authorization: Bearer <jwt>`. Tenant: `X-Tenant-Slug` (dev) / host (prod).

## Auth
- POST /auth/register-school (deprecated; the password is ignored, the owner signs in with an email code)
- POST /auth/school/register (409 `similar_school` until `notDuplicate: true`), POST /auth/account/register
- 403 `human_check_required` with `siteKey`: repeat the request with `humanToken`
- POST /institution/publish answers `in_review` until a moderator approved the school
- GET /command/listings, GET and POST /command/listings/:tenantId, GET /command/listings/:tenantId/media/:mediaId, GET /command/signups, POST /command/signups/:id
- POST /auth/login
- POST /auth/invitation/accept (signed in with the invited email; single use). POST /auth/accept-invitation is retired and answers 410.
- GET /access/menu (signed in; menu, role views and branding of the active school)
- GET /access/schools (signed in; own active schools and roles)
- GET /people/summary, /people/requests?status=pending|decided, /people/students?q=, /people/links?q= (guardians.write, whole school)
- POST /people/requests/:id {decision: approve, studentId, reason} or {decision: reject, reason}; POST /people/links/:id {action: approve|remove, reason}
- GET /people/members?q=, POST /people/members/:userId/status {action: suspend|revoke|restore, asParent?, reason} (roles.manage, whole school)
- GET, POST /people/members/:userId/classes {classId, subjectId, replace?, reason}, POST /people/members/:userId/classes/:id/remove {reason}
- GET, POST /access/parent-requests (signed in; the reply never says whether the child exists)
- GET /auth/me

## School
- GET/PUT /school, PUT /school/branding
- GET/POST /school/campuses, /school/classes, /school/subjects, /school/academic-years, /school/staff
- GET/POST /school/streams, /school/calendar-events

## Students & guardians
- GET/POST/PUT/DELETE /students, GET /students/:id
- GET/POST/DELETE /guardians

## Attendance
- GET/POST /attendance, POST /attendance/bulk

## Fees & payments
- GET/POST /fees/schedules, /fees/invoices, GET /fees/invoices/:id
- POST /payments/intents, GET /payments/intents/:id, GET /payments/receipts, GET/PUT /payments/config
- POST /payments/webhook/:provider

## Org (Phase 1)
- GET/POST/PUT/DELETE /org/departments, /org/positions, /org/streams, /org/calendar-events
- GET/POST /org/staff/:id/appointments, PUT /org/appointments/:id
- POST /org/students/:id/status, GET/POST /org/students/:id/medical
- GET /org/permissions

## Academics (Phase 2)
- GET/POST/DELETE /academic/allocations, /academic/timetable, /academic/schemes, /academic/lessons
- POST /academic/lessons/:id/complete, GET/POST /academic/lesson-attendance

## Operations (Phase 3)
- /ops/library/*, /ops/discipline, /ops/welfare, /ops/prefects
- /opsx/transport/*, /opsx/boarding/*, /opsx/health, /opsx/sports/*, /opsx/clubs

## Finance & HR (Phase 4)
- /finance/payment-plans, /finance/refunds, /finance/suppliers, /finance/expenditures, /finance/contracts, /finance/leave, /finance/payroll

## Communication & portals (Phase 5)
- /comm/announcements, /comm/messages
- GET /portal/parent/overview?date=, /portal/parent/receipts, /portal/parent/reports|homework|timetable?studentId= (approved children only)
- GET /portal/reports/:id and /portal/reports/:id/pdf (published report cards with published marks), GET /portal/profile
- GET /teacher/overview?date=, /teacher/classes, /teacher/students?classId=&q=, /teacher/timetable (assigned classes only)
- GET, POST /teacher/assignments, GET, PUT, DELETE /teacher/assignments/:id, POST /teacher/assignments/:id/marks {records: [{studentId, handedIn, score, feedback}]}
- GET /grading/assessments/:id/sheet, POST /grading/report-cards/class {classId, termId, action: prepare|publish}, GET, POST /school/terms
- /portal/parent/children, /portal/parent/invoices, /portal/students/:id/attendance, /portal/student/me

## LMS (Phase 6)
- /lms/courses, /lms/resources, /lms/assignments, /lms/submissions

## Grading (Assessment & reporting)
- /grading/schemes, /grading/schemes/:id/boundaries
- /grading/assessments, /grading/results, /grading/approvals
- /grading/report-cards, /grading/report-cards/:id/data, /grading/report-cards/:id/status
- /grading/progression, /grading/exams

## Institutional onboarding
- GET/PUT /onboarding/school (`section`, `data` or `sections`, `currentSection`)
- POST /onboarding/school/submit, POST /onboarding/school/activate
- GET /onboarding/steps

## Workforce
- GET /workforce/catalogue, GET/POST /workforce/roles, PUT /workforce/roles/:code
- GET/POST/PUT/DELETE /workforce/org-units
- GET/POST /workforce/staff, GET/PUT /workforce/staff/:id
- POST/DELETE /workforce/staff/:id/roles[/:assignmentId], POST /workforce/staff/:id/qualifications
- POST /workforce/staff/:id/documents, GET /workforce/documents/:id, POST /workforce/documents/:id/verify
- GET /workforce/approvals, POST /workforce/approvals/:id
- GET/POST /workforce/invitations, POST /workforce/invitations/:id/revoke, POST /workforce/invitations/:id/resend (new link, the old one stops)
- POST /workforce/import, POST /workforce/staff/:id/transfer, POST /workforce/staff/:id/exit
- GET /workforce/dashboard

## Analytics
- GET /analytics/summary

## MFA
- POST /mfa/enroll, POST /mfa/verify, GET /mfa/status

## Platform (admin only)
- GET /platform/tenants, /platform/plans, /platform/stats, POST /platform/tenants/:id/status (reason required)
- GET, POST, DELETE /command/session; GET /command/me, /command/staff, /command/activity; POST /command/staff; PUT /command/staff/:userId; POST /command/staff/:userId/reset-two-step
- GET /command/tickets?view=open|mine|overdue|safety|done&q=&offset=, GET and PUT /command/tickets/:id, POST /command/tickets/:id/messages, /merge, /files; GET /command/tickets/:id/files/:fileId (owner, support)
- GET /command/support-settings, PUT /command/support-settings/times, PUT /command/support-settings/readers/:userId (owner)
- GET /command/users?q= (3 letters or more), GET /command/users/:id, GET /command/schools?q=&offset=, GET /command/schools/:id (owner, support, moderator)
- POST /command/users/:id/actions and /command/schools/:id/actions `{action, reason}`: warn, limit, suspend, reinstate, sign_out; schools also listing_hidden (owner, moderator). Suspending a school answers 202 `waiting` until an owner confirms with POST /command/requests/:id; a sole owner decides alone.
- GET /command/appeals, POST /command/appeals/:id `{decision: accept|refuse, answer}` by somebody who was not involved
- GET /command/overview (all platform roles; only the parts the role may see)
- GET /command/monitoring?range=24h|7d|30d, GET /command/monitoring/errors/:ref (owner, support, monitoring); GET, PUT /command/monitoring/settings (owner)
- All of these need a platform role, two-step sign-in and an open command center session.

## Admissions
- GET/POST /admissions, GET /admissions/:id, PUT /admissions/:id/status, POST /admissions/:id/enrol

## Curriculum
- GET/POST /curriculum/* (jurisdictions, frameworks, levels, subjects, strands, outcomes, competencies, school-mappings, evidence)

## Support tickets
- GET, POST /support/tickets; GET, PUT /support/tickets/:id (`shared`, `close`); POST /support/tickets/:id/messages; POST /support/tickets/:id/files (multipart `messageId`, `file`: JPEG, PNG, WebP or PDF, 5 MB); GET /support/tickets/:id/files/:fileId. Only the author's own tickets.
- GET /support/school, /support/school/:id, /support/school/:id/files/:fileId: tickets shared with the active school, read only (`tenant.write`).
- POST /public/support (visitors, same reply for every address), POST /public/support/open and /public/support/reply (`key` from the emailed link).
- `child_safety` tickets are visible only to their author and to staff named in the support settings.

## Decisions about accounts and schools
- GET /account/notices, POST /account/notices/:id/seen: what staff decided about the caller or a school they manage.
- POST /public/appeals/open, POST /public/appeals (`key` from the emailed link, one appeal for each action). Works without signing in.
- A limited account or school gets 403 `account_limited` or `school_limited` for every change except support, appeals, two-step and legal acceptance. A suspended account gets 401, a suspended school 403 `school_unavailable`.

## Monitoring
- GET /public/rum: whether measuring is on and the sample. POST /public/rum: measurements from people who agreed; always 204.
- Every API answer carries `X-Route`, the route pattern without ids.
- POST /support/tickets and /public/support accept `fault`, the technical details of the last error.
