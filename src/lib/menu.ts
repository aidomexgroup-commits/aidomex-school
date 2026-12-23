import { can, classScope, type Access } from "./access";

/** Icon names must exist in client/src/components/home/Icon.tsx. */
export type MenuItem = {
  to: string;
  label: string;
  icon: string;
  section: string;
  /** Any one of these is enough. "signed-in", "member", "teaches" and "mailbox" are facts, not stored permissions. */
  anyOf: string[];
};

/** The one menu list. The browser receives only the entries this person may use. */
export const MENU: MenuItem[] = [
  { to: "/dashboard", label: "Overview", icon: "dashboard", section: "Workspace", anyOf: ["students.read", "fees.read", "staff.read"] },
  { to: "/parent", label: "Overview", icon: "dashboard", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/children", label: "My Children", icon: "users", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/attendance", label: "Attendance", icon: "calendarCheck", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/reports", label: "Report Cards", icon: "assessment", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/homework", label: "Homework", icon: "bookOpen", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/timetable", label: "Timetable", icon: "academics", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/fees", label: "Fees", icon: "wallet", section: "My family", anyOf: ["portal.parent"] },
  { to: "/parent/receipts", label: "Receipts", icon: "file", section: "My family", anyOf: ["portal.parent"] },
  { to: "/teacher", label: "Overview", icon: "dashboard", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/classes", label: "My Classes", icon: "academics", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/students", label: "My Students", icon: "users", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/attendance", label: "Attendance", icon: "calendarCheck", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/assessments", label: "Assessments", icon: "assessment", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/assignments", label: "Assignments", icon: "bookOpen", section: "Teaching", anyOf: ["teaches"] },
  { to: "/teacher/timetable", label: "Timetable", icon: "portal", section: "Teaching", anyOf: ["teaches"] },
  { to: "/student", label: "Student Portal", icon: "file", section: "Workspace", anyOf: ["portal.student"] },
  { to: "/students", label: "Students", icon: "users", section: "Workspace", anyOf: ["students.read"] },
  { to: "/academics", label: "Academics", icon: "bookOpen", section: "Workspace", anyOf: ["academics.read"] },
  { to: "/operations", label: "Operations", icon: "chart", section: "Academics & People", anyOf: ["library.read", "discipline.read", "welfare.read", "studentlife.read"] },
  { to: "/attendance", label: "Attendance", icon: "calendarCheck", section: "Academics & People", anyOf: ["attendance.mark"] },
  { to: "/fees", label: "Fees", icon: "wallet", section: "Academics & People", anyOf: ["fees.read"] },
  { to: "/payments", label: "Payments", icon: "card", section: "Academics & People", anyOf: ["fees.read"] },
  { to: "/finance", label: "Finance & HR", icon: "users", section: "Academics & People", anyOf: ["finance.read", "hr.read", "payroll.read"] },
  { to: "/workforce", label: "Staff & Invitations", icon: "userPlus", section: "Academics & People", anyOf: ["staff.write", "invitations.manage", "approvals.decide"] },
  { to: "/people", label: "Parents & Access", icon: "lock", section: "Academics & People", anyOf: ["guardians.write", "roles.manage"] },
  { to: "/analytics", label: "Analytics", icon: "chart", section: "Engagement", anyOf: ["analytics.read"] },
  { to: "/lms", label: "Learning", icon: "bookOpen", section: "Engagement", anyOf: ["lms.read", "portal.student"] },
  { to: "/grading", label: "Grading", icon: "assessment", section: "Engagement", anyOf: ["grading.read"] },
  { to: "/announcements", label: "Announcements", icon: "bell", section: "Engagement", anyOf: ["member"] },
  { to: "/communications", label: "Communications", icon: "messageSquare", section: "Engagement", anyOf: ["admissions.read", "mailbox"] },
  { to: "/settings", label: "Settings", icon: "settings", section: "System", anyOf: ["tenant.write"] },
  { to: "/profile", label: "My Profile", icon: "userPlus", section: "System", anyOf: ["member"] },
  { to: "/mfa", label: "Two-step Sign-in", icon: "lock", section: "System", anyOf: ["signed-in"] },
  { to: "/support", label: "Help & Support", icon: "help", section: "System", anyOf: ["signed-in"] },
  { to: "/org", label: "Org & Setup", icon: "shield", section: "System", anyOf: ["org.write", "staff.write"] },
  { to: "/institution-setup", label: "Institution Profile", icon: "shield", section: "System", anyOf: ["tenant.write"] },
  { to: "/onboarding", label: "School Onboarding", icon: "graduationCap", section: "System", anyOf: ["onboarding.manage"] },
];

export function menuFor(access: Access | null, facts: { mailbox: boolean }) {
  return MENU.filter((item) => item.anyOf.some((p) =>
    p === "signed-in" ? true : p === "mailbox" ? facts.mailbox : p === "member" ? !!access : p === "teaches" ? access?.membershipRole === "teacher" : can(access, p),
  )).map(({ to, label, icon, section }) => ({ to, label, icon, section }));
}

/** School-wide pages that have a teaching page for assigned classes, and the permission each needs. */
const TEACHING_PAGE: Record<string, string> = { "/dashboard": "students.read", "/students": "students.read", "/attendance": "attendance.mark", "/grading": "grading.read" };

export type View = { role: string; home: string; menu: ReturnType<typeof menuFor> };

/**
 * The working views of one person in one school. Somebody who is both a teacher
 * and a parent has two. A view only sorts the menu: rights are the same in each
 * and every request is checked against the membership.
 */
export function viewsFor(access: Access | null, facts: { mailbox: boolean }): View[] {
  const menu = menuFor(access, facts);
  const make = (role: string, items: typeof menu): View => ({ role, menu: items, home: items[0]?.to || "/mfa" });
  if (!access) return [];
  const family = (i: { to: string }) => /^\/parent(\/|$)/.test(i.to);
  // A teacher works in the teaching pages. The school-wide page stays in the
  // menu only when another role of theirs reaches the whole school.
  const work = menu.filter((i) => !family(i) && !(access.membershipRole === "teacher" && TEACHING_PAGE[i.to] && classScope(access, TEACHING_PAGE[i.to]) !== "all"));
  const start = access.membershipRole === "teacher" ? [...work].sort((a, b) => Number(b.section === "Teaching") - Number(a.section === "Teaching")) : work;
  if (access.membershipRole === "parent") return [make("parent", menu)];
  if (!can(access, "portal.parent")) return [make(access.membershipRole, start)];
  return [make(access.membershipRole, start), make("parent", menu.filter((i) => family(i) || ["/announcements", "/profile", "/mfa", "/support"].includes(i.to)))];
}
