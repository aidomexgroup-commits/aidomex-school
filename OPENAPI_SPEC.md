# AIDOMEX — API Endpoint Summary

Base: `/api`. Auth: `Authorization: Bearer <jwt>`. Tenant: `X-Tenant-Slug` (dev) / host (prod).

## Auth
- POST /auth/register-school
- POST /auth/login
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
- /portal/parent/children, /portal/parent/invoices, /portal/students/:id/attendance, /portal/student/me

## LMS (Phase 6)
- /lms/courses, /lms/resources, /lms/assignments, /lms/submissions

## Grading (Assessment & reporting)
- /grading/schemes, /grading/schemes/:id/boundaries
- /grading/assessments, /grading/results, /grading/approvals
- /grading/report-cards, /grading/report-cards/:id/data, /grading/report-cards/:id/status
- /grading/progression, /grading/exams

## Analytics
- GET /analytics/summary

## MFA
- POST /mfa/enroll, POST /mfa/verify, GET /mfa/status

## Platform (admin only)
- GET /platform/tenants, /platform/plans, /platform/stats, POST /platform/tenants/:id/status

## Admissions
- GET/POST /admissions, GET /admissions/:id, PUT /admissions/:id/status, POST /admissions/:id/enrol

## Curriculum
- GET/POST /curriculum/* (jurisdictions, frameworks, levels, subjects, strands, outcomes, competencies, school-mappings, evidence)