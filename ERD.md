# BIG SCHOOLS — Entity Relationship Summary (Phase 1–6)

## Core multi-tenancy
- `tenants` 1—* `memberships` *—1 `platform_users`
- `tenants` 1—* all tenant-scoped tables via `tenant_id`.

## Organisation & academics
- `campuses` *—1 `tenants`
- `academic_years` 1—* `terms`
- `classes` *—1 `campuses`, *—1 `academic_years`
- `streams` *—1 `classes`
- `subjects`, `class_subjects` (class↔subject↔teacher)
- `departments` (self-parent), `positions`, `staff_appointments` (staff↔position)
- `timetables` (class, day, period, subject, teacher, room)
- `schemes_of_work` *—1 `classes`,`subjects`,`terms`
- `lesson_plans` *—1 `schemes_of_work`
- `lesson_completions`, `lesson_attendance`

## Students
- `students` *—1 `classes`,`streams`
- `guardians` *—1 `students`, optional *—1 `platform_users`
- `student_status_history`, `student_medical_records`
- `student_transport` *—1 `transport_routes`

## Attendance/finance
- `attendance` (student, date, status)
- `fee_schedules`, `invoices`, `payment_intents`, `provider_transactions`, `receipts`, `ledger_entries`
- `payment_plans`, `refunds`, `expenditures`, `suppliers`

## Curriculum & assessment
- `curriculum_jurisdictions` 1—* `curriculum_frameworks` 1—* `curriculum_levels`,`curriculum_subjects`,`curriculum_competencies`
- `curriculum_subjects` 1—* `curriculum_strands` 1—* `curriculum_outcomes`
- `school_curriculum_maps` (tenant↔framework↔class↔subject)
- `learner_competency_evidence` (tenant, student, outcome)
- `grading_schemes` 1—* `grade_boundaries`
- `assessments` 1—* `assessment_results`
- `result_approvals`, `report_cards`, `student_progression`
- `exam_timetables` 1—* `exam_entries`

## Operations
- `library_sections` 1—* `library_books` 1—* `library_copies` 1—* `library_loans`
- `discipline_incidents` *—1 `students`
- `welfare_referrals` *—1 `students`
- `prefect_appointments` *—1 `students`
- `boarding_houses` 1—* `boarding_rooms` 1—* `boarding_allocations`
- `transport_vehicles`, `transport_routes`
- `health_visits` *—1 `students`
- `sports_houses`, `sports_teams`, `club_memberships`

## LMS
- `courses` 1—* `course_resources`, `assignments` 1—* `assignment_submissions`

## Communication
- `announcements`, `messages`

## Workforce & onboarding
- `role_categories` 1—* `role_catalog` 1—* `role_catalog_permissions`
- `permission_catalog`, `tenant_role_settings`, `custom_roles`
- `org_units` (tenant, campus, self-parent hierarchy)
- `staff` 1—* `staff_role_assignments`, `staff_qualifications`, `staff_emergency_contacts`, `staff_documents`, `staff_transfers`, `staff_invitations`
- `onboarding_approvals` (tenant, subject_type/subject_id, stage, status)
- `school_onboarding` (tenant PK, JSON sections, readiness, status)

## Platform
- `platform_plans`, `subscriptions`, `audit_logs`, `role_permissions`