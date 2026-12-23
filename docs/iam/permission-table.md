# API permission table

Made by `test/offline/proof.test.ts` from the rules the server uses. The test fails
when the rules and this file differ; `npm run test:offline -- proof -u` writes it again.

- **yes**: the whole school. **classes**: assigned classes only. **own**: the person's
  own records or approved children only. **member**: every active member, limited in the
  route itself (for example, only messages sent to them). Empty: refused.
- Job roles given in **Staff & Invitations** add their own rights to the "staff" and "teacher" columns.
- Some routes allow less than this table says. A bursar cannot create a payroll run, for example.

## School routes

| Route | owner | admin | bursar | staff | teacher | parent | student |
|---|---|---|---|---|---|---|---|
| GET /support/school | yes | yes |  |  |  |  |  |
| GET /support/school/:id | yes | yes |  |  |  |  |  |
| GET /support/school/:id/files/:fileId | yes | yes |  |  |  |  |  |
| GET /legal/acceptances | yes | yes |  |  |  |  |  |
| POST /legal/consents/request | yes | yes |  |  |  |  |  |
| GET /legal/consents | yes | yes |  |  |  |  |  |
| GET /school | member | member | member | member | member | member | member |
| PUT /school/public-listing | yes | yes |  |  |  |  |  |
| PUT /school/branding | yes | yes |  |  |  |  |  |
| GET /school/campuses | yes | yes | yes |  | classes |  |  |
| POST /school/campuses | yes | yes |  |  |  |  |  |
| GET /school/classes | yes | yes | yes |  | classes |  |  |
| POST /school/classes | yes | yes |  |  |  |  |  |
| GET /school/subjects | yes | yes | yes |  | classes |  |  |
| POST /school/subjects | yes | yes |  |  |  |  |  |
| GET /school/academic-years | yes | yes | yes |  | classes |  |  |
| POST /school/academic-years | yes | yes |  |  |  |  |  |
| GET /school/terms | yes | yes | yes |  | classes |  |  |
| POST /school/terms | yes | yes |  |  |  |  |  |
| GET /school/staff | yes | yes |  |  |  |  |  |
| POST /school/staff | yes | yes |  |  |  |  |  |
| GET /institution/profile | yes | yes |  |  |  |  |  |
| PUT /institution/profile | yes | yes |  |  |  |  |  |
| POST /institution/slug | yes | yes |  |  |  |  |  |
| POST /institution/publish | yes | yes |  |  |  |  |  |
| POST /institution/unpublish | yes | yes |  |  |  |  |  |
| GET /institution/media | yes | yes |  |  |  |  |  |
| POST /institution/media | yes | yes |  |  |  |  |  |
| GET /institution/media/:id | member | member | member | member | member | member | member |
| PATCH /institution/media/:id | yes | yes |  |  |  |  |  |
| POST /institution/media/reorder | yes | yes |  |  |  |  |  |
| DELETE /institution/media/:id | yes | yes |  |  |  |  |  |
| GET /onboarding/steps | yes | yes |  |  |  |  |  |
| GET /onboarding/school | yes | yes |  |  |  |  |  |
| PUT /onboarding/school | yes | yes |  |  |  |  |  |
| POST /onboarding/school/submit | yes | yes |  |  |  |  |  |
| POST /onboarding/school/activate | yes | yes |  |  |  |  |  |
| GET /onboarding/session | member | member | member | member | member | member | member |
| PUT /onboarding/session | member | member | member | member | member | member | member |
| GET /onboarding/tasks | yes | yes |  |  |  |  |  |
| POST /onboarding/tasks | yes | yes |  |  |  |  |  |
| PUT /onboarding/tasks/:id | yes | yes |  |  |  |  |  |
| GET /org/departments | yes | yes | yes |  | classes |  |  |
| POST /org/departments | yes | yes |  |  |  |  |  |
| PUT /org/departments/:id | yes | yes |  |  |  |  |  |
| DELETE /org/departments/:id | yes | yes |  |  |  |  |  |
| GET /org/positions | yes | yes |  |  |  |  |  |
| POST /org/positions | yes | yes |  |  |  |  |  |
| DELETE /org/positions/:id | yes | yes |  |  |  |  |  |
| GET /org/staff/:staffId/appointments | yes | yes |  |  |  |  |  |
| POST /org/staff/:staffId/appointments | yes | yes |  |  |  |  |  |
| PUT /org/appointments/:id | yes | yes |  |  |  |  |  |
| GET /org/streams | yes | yes | yes |  | classes |  |  |
| POST /org/streams | yes | yes |  |  |  |  |  |
| DELETE /org/streams/:id | yes | yes |  |  |  |  |  |
| GET /org/calendar-events | yes | yes | yes |  | classes |  |  |
| POST /org/calendar-events | yes | yes |  |  |  |  |  |
| DELETE /org/calendar-events/:id | yes | yes |  |  |  |  |  |
| GET /org/permissions | yes | yes |  |  |  |  |  |
| POST /org/students/:id/status | yes | yes |  |  |  |  |  |
| GET /org/students/:id/medical | yes | yes |  |  |  |  |  |
| POST /org/students/:id/medical | yes | yes |  |  |  |  |  |
| GET /people/summary | yes | yes |  |  |  |  |  |
| GET /people/requests | yes | yes |  |  |  |  |  |
| POST /people/requests/:id | yes | yes |  |  |  |  |  |
| GET /people/students | yes | yes |  |  |  |  |  |
| GET /people/links | yes | yes |  |  |  |  |  |
| GET /people/links/:id/history | yes | yes |  |  |  |  |  |
| POST /people/links/approve | yes | yes |  |  |  |  |  |
| POST /people/links/:id | yes | yes |  |  |  |  |  |
| GET /people/members | yes | yes |  |  |  |  |  |
| POST /people/members/:userId/status | yes | yes |  |  |  |  |  |
| POST /people/members/:userId/reset-two-step | yes | yes |  |  |  |  |  |
| GET /people/members/:userId/classes | yes | yes |  |  |  |  |  |
| POST /people/members/:userId/classes | yes | yes |  |  |  |  |  |
| POST /people/members/:userId/classes/:id/remove | yes | yes |  |  |  |  |  |
| GET /students | yes | yes |  |  | classes |  |  |
| GET /students/:id | yes | yes |  |  | classes |  |  |
| POST /students | yes | yes |  |  | classes |  |  |
| PUT /students/:id | yes | yes |  |  | classes |  |  |
| DELETE /students/:id | yes | yes |  |  |  |  |  |
| GET /guardians | yes | yes |  |  |  |  |  |
| POST /guardians | yes | yes |  |  |  |  |  |
| DELETE /guardians/:id | yes | yes |  |  |  |  |  |
| GET /index-numbers/student/:studentId | yes | yes |  |  | classes |  |  |
| POST /index-numbers | yes | yes |  |  |  |  |  |
| PUT /index-numbers/:id/status | yes | yes |  |  |  |  |  |
| DELETE /index-numbers/:id | yes | yes |  |  |  |  |  |
| GET /admissions | yes | yes |  |  |  |  |  |
| POST /admissions | yes | yes |  |  |  |  |  |
| GET /admissions/:id | yes | yes |  |  |  |  |  |
| PUT /admissions/:id/status | yes | yes |  |  |  |  |  |
| POST /admissions/:id/enrol | yes | yes |  |  |  |  |  |
| GET /academic/allocations | yes | yes | yes |  | classes |  |  |
| POST /academic/allocations | yes | yes |  |  |  |  |  |
| DELETE /academic/allocations/:id | yes | yes |  |  |  |  |  |
| GET /academic/timetable | yes | yes | yes |  | classes |  |  |
| POST /academic/timetable | yes | yes |  |  |  |  |  |
| DELETE /academic/timetable/:id | yes | yes |  |  |  |  |  |
| GET /academic/schemes | yes | yes | yes |  | classes |  |  |
| POST /academic/schemes | yes | yes |  |  | classes |  |  |
| DELETE /academic/schemes/:id | yes | yes |  |  | classes |  |  |
| GET /academic/lessons | yes | yes | yes |  | classes |  |  |
| POST /academic/lessons | yes | yes |  |  | classes |  |  |
| PUT /academic/lessons/:id | yes | yes |  |  | classes |  |  |
| DELETE /academic/lessons/:id | yes | yes |  |  | classes |  |  |
| POST /academic/lessons/:id/complete | yes | yes |  |  | classes |  |  |
| GET /academic/lesson-attendance | yes | yes |  |  | classes |  |  |
| POST /academic/lesson-attendance | yes | yes |  |  | classes |  |  |
| GET /attendance | yes | yes |  |  | classes |  |  |
| POST /attendance | yes | yes |  |  | classes |  |  |
| POST /attendance/bulk | yes | yes |  |  | classes |  |  |
| GET /curriculum/school-mappings | yes | yes | yes |  | classes |  |  |
| POST /curriculum/school-mappings | yes | yes |  |  |  |  |  |
| GET /curriculum/evidence | yes | yes |  |  | classes |  |  |
| POST /curriculum/evidence | yes | yes |  |  | classes |  |  |
| GET /grading/schemes | yes | yes |  |  | classes |  |  |
| GET /grading/schemes/:id | yes | yes |  |  | classes |  |  |
| POST /grading/schemes | yes | yes |  |  |  |  |  |
| GET /grading/schemes/:id/boundaries | yes | yes |  |  | classes |  |  |
| POST /grading/schemes/:id/boundaries | yes | yes |  |  |  |  |  |
| GET /grading/assessments | yes | yes |  |  | classes |  |  |
| POST /grading/assessments | yes | yes |  |  | classes |  |  |
| GET /grading/assessments/:id/sheet | yes | yes |  |  | classes |  |  |
| PUT /grading/assessments/:id/status | yes | yes |  |  | classes |  |  |
| GET /grading/results | yes | yes |  |  | classes |  |  |
| POST /grading/results | yes | yes |  |  | classes |  |  |
| PUT /grading/results/:id/status | yes | yes |  |  | classes |  |  |
| GET /grading/approvals | yes | yes |  |  | classes |  |  |
| POST /grading/approvals | yes | yes |  |  |  |  |  |
| GET /grading/report-cards | yes | yes |  |  | classes |  |  |
| POST /grading/report-cards | yes | yes |  |  |  |  |  |
| POST /grading/report-cards/class | yes | yes |  |  |  |  |  |
| PUT /grading/report-cards/:id/status | yes | yes |  |  |  |  |  |
| GET /grading/progression | yes | yes |  |  | classes |  |  |
| POST /grading/progression | yes | yes |  |  |  |  |  |
| GET /grading/exams | yes | yes |  |  | classes |  |  |
| POST /grading/exams | yes | yes |  |  |  |  |  |
| GET /grading/exams/:id/entries | yes | yes |  |  | classes |  |  |
| POST /grading/exams/:id/entries | yes | yes |  |  |  |  |  |
| GET /grading/report-cards/:id/data | yes | yes |  |  | classes |  |  |
| GET /grading/report-cards/:id/html | yes | yes |  |  | classes |  |  |
| GET /grading/report-cards/:id/pdf | yes | yes |  |  | classes |  |  |
| GET /grading/analytics/class/:classId | yes | yes |  |  | classes |  |  |
| GET /grading/analytics/subject/:subjectId | yes | yes |  |  | classes |  |  |
| POST /grading/remedial | yes | yes |  |  | classes |  |  |
| POST /grading/results/:id/correct | yes | yes |  |  |  |  |  |
| GET /lms/courses | yes | yes |  |  | classes | own | own |
| POST /lms/courses | yes | yes |  |  | classes |  |  |
| PATCH /lms/courses/:id | yes | yes |  |  | classes |  |  |
| GET /lms/resources | yes | yes |  |  | classes | own | own |
| POST /lms/resources | yes | yes |  |  | classes |  |  |
| GET /lms/assignments | yes | yes |  |  | classes | own | own |
| POST /lms/assignments | yes | yes |  |  | classes |  |  |
| GET /lms/submissions | yes | yes |  |  | classes |  |  |
| POST /lms/submissions | yes | yes |  |  | classes | own | own |
| PUT /lms/submissions/:id/grade | yes | yes |  |  | classes |  |  |
| GET /fees/schedules | yes | yes | yes |  |  |  |  |
| POST /fees/schedules | yes | yes | yes |  |  |  |  |
| GET /fees/invoices | yes | yes | yes |  |  |  |  |
| POST /fees/invoices | yes | yes | yes |  |  |  |  |
| GET /fees/invoices/:id | yes | yes | yes |  |  |  |  |
| POST /payments/intents | yes | yes | yes |  |  | own |  |
| GET /payments/intents/:id | yes | yes | yes |  |  | own |  |
| POST /payments/cash | yes | yes | yes |  |  |  |  |
| POST /payments/cash/:id/reverse | yes | yes | yes |  |  |  |  |
| GET /payments/receipts | yes | yes | yes |  |  |  |  |
| GET /payments/receipts/:id | yes | yes | yes |  |  | own |  |
| GET /payments/config | yes | yes |  |  |  |  |  |
| PUT /payments/config | yes | yes |  |  |  |  |  |
| GET /finance/payment-plans | yes | yes | yes |  |  |  |  |
| POST /finance/payment-plans | yes | yes | yes |  |  |  |  |
| GET /finance/refunds | yes | yes | yes |  |  |  |  |
| POST /finance/refunds | yes | yes | yes |  |  |  |  |
| PUT /finance/refunds/:id/status | yes | yes |  |  |  |  |  |
| GET /finance/suppliers | yes | yes | yes |  |  |  |  |
| POST /finance/suppliers | yes | yes | yes |  |  |  |  |
| GET /finance/expenditures | yes | yes | yes |  |  |  |  |
| POST /finance/expenditures | yes | yes | yes |  |  |  |  |
| PUT /finance/expenditures/:id/status | yes | yes |  |  |  |  |  |
| GET /finance/contracts | yes | yes |  |  |  |  |  |
| POST /finance/contracts | yes | yes |  |  |  |  |  |
| GET /finance/leave | yes | yes |  |  |  |  |  |
| POST /finance/leave | yes | yes |  |  |  |  |  |
| PUT /finance/leave/:id/status | yes | yes |  |  |  |  |  |
| GET /finance/payroll | yes | yes | yes |  |  |  |  |
| POST /finance/payroll | yes | yes | yes |  |  |  |  |
| GET /analytics/summary | yes | yes | yes |  |  |  |  |
| GET /ops/library/sections | yes | yes |  |  | classes |  |  |
| POST /ops/library/sections | yes | yes |  |  |  |  |  |
| GET /ops/library/books | yes | yes |  |  | classes |  |  |
| POST /ops/library/books | yes | yes |  |  |  |  |  |
| GET /ops/library/copies | yes | yes |  |  | classes |  |  |
| POST /ops/library/copies | yes | yes |  |  |  |  |  |
| GET /ops/library/loans | yes | yes |  |  |  |  |  |
| POST /ops/library/loans | yes | yes |  |  |  |  |  |
| POST /ops/library/loans/:id/return | yes | yes |  |  |  |  |  |
| GET /ops/discipline | yes | yes |  |  | classes |  |  |
| POST /ops/discipline | yes | yes |  |  | classes |  |  |
| PUT /ops/discipline/:id/status | yes | yes |  |  | classes |  |  |
| GET /ops/welfare | yes | yes |  |  |  |  |  |
| POST /ops/welfare | yes | yes |  |  | classes |  |  |
| GET /ops/prefects | yes | yes |  |  | classes |  |  |
| POST /ops/prefects | yes | yes |  |  | classes |  |  |
| GET /opsx/transport/vehicles | yes | yes |  |  |  |  |  |
| POST /opsx/transport/vehicles | yes | yes |  |  |  |  |  |
| GET /opsx/transport/routes | yes | yes |  |  |  |  |  |
| POST /opsx/transport/routes | yes | yes |  |  |  |  |  |
| POST /opsx/transport/allocate | yes | yes |  |  |  |  |  |
| GET /opsx/boarding/houses | yes | yes |  |  |  |  |  |
| POST /opsx/boarding/houses | yes | yes |  |  |  |  |  |
| GET /opsx/boarding/rooms | yes | yes |  |  |  |  |  |
| POST /opsx/boarding/rooms | yes | yes |  |  |  |  |  |
| POST /opsx/boarding/allocate | yes | yes |  |  |  |  |  |
| GET /opsx/health | yes | yes |  |  |  |  |  |
| POST /opsx/health | yes | yes |  |  |  |  |  |
| GET /opsx/sports/houses | yes | yes |  |  | classes |  |  |
| POST /opsx/sports/houses | yes | yes |  |  | classes |  |  |
| GET /opsx/sports/teams | yes | yes |  |  | classes |  |  |
| POST /opsx/sports/teams | yes | yes |  |  | classes |  |  |
| GET /opsx/clubs | yes | yes |  |  | classes |  |  |
| POST /opsx/clubs | yes | yes |  |  | classes |  |  |
| GET /comm/announcements | member | member | member | member | member | member | member |
| POST /comm/announcements | yes | yes |  |  | classes |  |  |
| DELETE /comm/announcements/:id | yes | yes |  |  |  |  |  |
| GET /comm/messages | member | member | member | member | member | member | member |
| POST /comm/messages | member | member | member | member | member | member | member |
| PUT /comm/messages/:id/read | member | member | member | member | member | member | member |
| GET /comm/inquiries | yes | yes |  |  |  |  |  |
| PUT /comm/inquiries/:id/status | yes | yes |  |  |  |  |  |
| GET /school-email/overview | member | member | member | member | member | member | member |
| POST /school-email/addresses/sync | member | member | member | member | member | member | member |
| PATCH /school-email/addresses/:id | member | member | member | member | member | member | member |
| GET /school-email/departments/:id/members | member | member | member | member | member | member | member |
| POST /school-email/departments/:id/members | member | member | member | member | member | member | member |
| DELETE /school-email/departments/:id/members/:userId | member | member | member | member | member | member | member |
| GET /school-email/messages | member | member | member | member | member | member | member |
| GET /school-email/messages/:id | member | member | member | member | member | member | member |
| POST /school-email/messages/:id/read | member | member | member | member | member | member | member |
| POST /school-email/messages/:id/assign | member | member | member | member | member | member | member |
| POST /school-email/send | member | member | member | member | member | member | member |
| POST /school-email/messages/:id/reply | member | member | member | member | member | member | member |
| POST /school-email/messages/:id/forward | member | member | member | member | member | member | member |
| GET /school-email/attachments/:id | member | member | member | member | member | member | member |
| GET /school-email/forwarding | member | member | member | member | member | member | member |
| POST /school-email/forwarding | member | member | member | member | member | member | member |
| DELETE /school-email/forwarding/:id | member | member | member | member | member | member | member |
| GET /workforce/catalogue | yes | yes |  |  |  |  |  |
| GET /workforce/roles | yes | yes |  |  |  |  |  |
| POST /workforce/roles | yes | yes |  |  |  |  |  |
| PUT /workforce/roles/:code | yes | yes |  |  |  |  |  |
| GET /workforce/org-units | yes | yes |  |  |  |  |  |
| POST /workforce/org-units | yes | yes |  |  |  |  |  |
| PUT /workforce/org-units/:id | yes | yes |  |  |  |  |  |
| DELETE /workforce/org-units/:id | yes | yes |  |  |  |  |  |
| GET /workforce/staff | yes | yes |  |  |  |  |  |
| GET /workforce/staff/:id | yes | yes | own | own | own | own | own |
| POST /workforce/staff | yes | yes |  |  |  |  |  |
| PUT /workforce/staff/:id | yes | yes |  |  |  |  |  |
| POST /workforce/staff/:id/roles | yes | yes |  |  |  |  |  |
| DELETE /workforce/staff/:id/roles/:assignmentId | yes | yes |  |  |  |  |  |
| POST /workforce/staff/:id/qualifications | yes | yes |  |  |  |  |  |
| POST /workforce/staff/:id/documents | yes | yes |  |  |  |  |  |
| GET /workforce/documents/:id | yes | yes | own | own | own | own | own |
| POST /workforce/documents/:id/verify | yes | yes |  |  |  |  |  |
| GET /workforce/approvals | yes | yes |  |  |  |  |  |
| POST /workforce/approvals/:id | yes | yes |  |  |  |  |  |
| GET /workforce/invitations | yes | yes |  |  |  |  |  |
| POST /workforce/invitations | yes | yes |  |  |  |  |  |
| POST /workforce/invitations/:id/resend | yes | yes |  |  |  |  |  |
| POST /workforce/invitations/:id/revoke | yes | yes |  |  |  |  |  |
| POST /workforce/import | yes | yes |  |  |  |  |  |
| POST /workforce/staff/:id/transfer | yes | yes |  |  |  |  |  |
| POST /workforce/transfers/:id/decide | yes | yes |  |  |  |  |  |
| POST /workforce/staff/:id/exit | yes | yes |  |  |  |  |  |
| GET /workforce/dashboard | yes | yes |  |  |  |  |  |
| GET /portal/parent/children |  |  |  |  |  | own |  |
| GET /portal/parent/invoices |  |  |  |  |  | own |  |
| GET /portal/parent/reports |  |  |  |  |  | own |  |
| GET /portal/students/:id/attendance |  |  |  |  |  | own | own |
| GET /portal/student/me |  |  |  |  |  |  | own |
| GET /portal/student/reports |  |  |  |  |  |  | own |
| GET /portal/parent/overview |  |  |  |  |  | own |  |
| GET /portal/parent/homework |  |  |  |  |  | own |  |
| GET /portal/parent/timetable |  |  |  |  |  | own |  |
| GET /portal/parent/receipts |  |  |  |  |  | own |  |
| GET /portal/reports/:id |  |  |  |  |  | own | own |
| GET /portal/reports/:id/pdf |  |  |  |  |  | own | own |
| GET /portal/profile | member | member | member | member | member | member | member |
| GET /teacher/overview | yes | yes |  |  | classes |  |  |
| GET /teacher/classes | yes | yes |  |  | classes |  |  |
| GET /teacher/students | yes | yes |  |  | classes |  |  |
| GET /teacher/timetable | yes | yes | yes |  | classes |  |  |
| GET /teacher/assignments | yes | yes |  |  | classes |  |  |
| POST /teacher/assignments | yes | yes |  |  | classes |  |  |
| GET /teacher/assignments/:id | yes | yes |  |  | classes |  |  |
| PUT /teacher/assignments/:id | yes | yes |  |  | classes |  |  |
| DELETE /teacher/assignments/:id | yes | yes |  |  | classes |  |  |
| POST /teacher/assignments/:id/marks | yes | yes |  |  | classes |  |  |
| PUT /sync/subscription | yes | yes |  |  |  |  |  |
| POST /sync/devices | yes | yes | yes |  | classes |  |  |
| GET /sync/devices | yes | yes |  |  |  |  |  |
| POST /sync/devices/:id/revoke | yes | yes |  |  |  |  |  |
| POST /sync/conflicts/:id/resolve | yes | yes |  |  |  |  |  |
| POST /sync/payments/:id/reconcile | yes | yes | yes |  |  |  |  |

## Any signed-in person, own data only

- `GET /api/access/menu`
- `GET /api/access/schools`
- `GET /api/access/parent-requests`
- `POST /api/access/parent-requests`
- `POST /api/auth/invitation/accept`
- `POST /api/auth/account/register`
- `POST /api/auth/school/register`
- `GET /api/auth/me`
- `POST /api/mfa/enroll`
- `POST /api/mfa/verify`
- `GET /api/mfa/status`
- `POST /api/mfa/recovery-codes`
- `POST /api/mfa/disable`
- `GET /api/account/notices`
- `POST /api/account/notices/:id/seen`
- `GET /api/support/tickets`
- `POST /api/support/tickets`
- `GET /api/support/tickets/:id`
- `PUT /api/support/tickets/:id`
- `POST /api/support/tickets/:id/messages`
- `POST /api/support/tickets/:id/files`
- `GET /api/support/tickets/:id/files/:fileId`
- `GET /api/legal/status`
- `POST /api/legal/accept`
- `GET /api/curriculum/jurisdictions`
- `GET /api/curriculum/frameworks`
- `GET /api/curriculum/levels`
- `GET /api/curriculum/subjects`
- `GET /api/curriculum/strands`
- `GET /api/curriculum/outcomes`
- `GET /api/curriculum/competencies`
- `GET /api/command/session`
- `POST /api/command/session`
- `DELETE /api/command/session`

## Desktop app: registered device of an active member

- `POST /api/sync/handshake`
- `GET /api/sync/entitlements`
- `GET /api/sync/bootstrap`
- `GET /api/sync/changes`
- `POST /api/sync/push`
- `GET /api/sync/conflicts`

## Platform staff only

- `POST /api/curriculum/frameworks` (curriculum.manage)
- `POST /api/curriculum/levels` (curriculum.manage)
- `POST /api/curriculum/subjects` (curriculum.manage)
- `POST /api/curriculum/strands` (curriculum.manage)
- `POST /api/curriculum/outcomes` (curriculum.manage)
- `POST /api/curriculum/competencies` (curriculum.manage)
- `GET /api/platform/tenants` (schools.read)
- `POST /api/platform/tenants/:id/email-slug` (schools.manage, recent sign-in)
- `PUT /api/platform/email-plans/:planId` (schools.manage, recent sign-in)
- `GET /api/platform/plans` (schools.read)
- `GET /api/platform/stats` (schools.read)
- `POST /api/platform/tenants/:id/status` (schools.manage, recent sign-in)
- `GET /api/command/me` (command.open)
- `GET /api/command/staff` (staff.manage)
- `POST /api/command/staff` (staff.manage, recent sign-in)
- `PUT /api/command/staff/:userId` (staff.manage, recent sign-in)
- `POST /api/command/staff/:userId/reset-two-step` (staff.manage, recent sign-in)
- `GET /api/command/activity` (activity.read)
- `GET /api/command/listings` (registrations.moderate)
- `GET /api/command/listings/:tenantId` (registrations.moderate)
- `GET /api/command/listings/:tenantId/media/:mediaId` (registrations.moderate)
- `POST /api/command/listings/:tenantId` (registrations.moderate)
- `GET /api/command/tickets` (tickets.manage)
- `GET /api/command/tickets/:id` (tickets.manage)
- `PUT /api/command/tickets/:id` (tickets.manage)
- `POST /api/command/tickets/:id/messages` (tickets.manage)
- `POST /api/command/tickets/:id/merge` (tickets.manage)
- `POST /api/command/tickets/:id/files` (tickets.manage)
- `GET /api/command/tickets/:id/files/:fileId` (tickets.manage)
- `GET /api/command/support-settings` (staff.manage)
- `PUT /api/command/support-settings/times` (staff.manage, recent sign-in)
- `PUT /api/command/support-settings/readers/:userId` (staff.manage, recent sign-in)
- `GET /api/command/users` (accounts.read)
- `GET /api/command/users/:id` (accounts.read)
- `POST /api/command/users/:id/reset-two-step` (accounts.moderate, recent sign-in)
- `POST /api/command/users/:id/actions` (accounts.moderate, recent sign-in)
- `GET /api/command/schools` (accounts.read)
- `GET /api/command/schools/:id` (accounts.read)
- `POST /api/command/schools/:id/actions` (accounts.moderate, recent sign-in)
- `GET /api/command/appeals` (accounts.moderate)
- `POST /api/command/appeals/:id` (accounts.moderate, recent sign-in)
- `POST /api/command/requests/:id` (accounts.moderate, recent sign-in)
- `GET /api/command/overview` (command.open)
- `GET /api/command/monitoring` (monitoring.read)
- `GET /api/command/monitoring/errors/:ref` (monitoring.read)
- `GET /api/command/monitoring/settings` (staff.manage)
- `PUT /api/command/monitoring/settings` (staff.manage, recent sign-in)
- `GET /api/command/signups` (registrations.moderate)
- `POST /api/command/signups/:id` (registrations.moderate)

## Public

- `GET /api/health`
- `POST /api/auth/register-school`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/otp/request`
- `POST /api/auth/otp/verify`
- `POST /api/auth/mfa/verify`
- `POST /api/auth/logout`
- `POST /api/auth/accept-invitation`
- `GET /api/public/schools`
- `GET /api/public/schools/:slug`
- `GET /api/public/media/:id`
- `GET /api/public/schools/:slug/intakes`
- `GET /api/public/schools/:slug/courses`
- `POST /api/public/schools/:slug/inquiries`
- `POST /api/public/admissions`
- `GET /api/public/admissions/:id`
- `POST /api/public/admissions/:id/documents`
- `POST /api/public/admissions/:id/pay`
- `PUT /api/public/admissions/:id/accept-offer`
- `PUT /api/public/admissions/:id/decline-offer`
- `POST /api/public/support`
- `POST /api/public/support/open`
- `POST /api/public/support/reply`
- `GET /api/public/rum`
- `POST /api/public/rum`
- `POST /api/public/appeals`
- `POST /api/public/appeals/open`
- `GET /api/legal/documents`
- `GET /api/legal/consents/:token`
- `POST /api/legal/consents/:token/respond`
- `POST /api/payments/webhook/:provider`
