import { can, type Access } from "./access";

/** Icon names must exist in client/src/components/home/Icon.tsx. */
export type MenuItem = {
  to: string;
  label: string;
  icon: string;
  section: string;
  /** Any one of these is enough. "signed-in" and "mailbox" are facts, not stored permissions. */
  anyOf: string[];
};

/** The one menu list. The browser receives only the entries this person may use. */
export const MENU: MenuItem[] = [
  { to: "/dashboard", label: "Overview", icon: "dashboard", section: "Workspace", anyOf: ["students.read", "fees.read", "staff.read"] },
  { to: "/parent", label: "Parent Portal", icon: "portal", section: "Workspace", anyOf: ["portal.parent"] },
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
  { to: "/communications", label: "Communications", icon: "messageSquare", section: "Engagement", anyOf: ["admissions.read", "mailbox"] },
  { to: "/settings", label: "Settings", icon: "settings", section: "System", anyOf: ["tenant.write"] },
  { to: "/mfa", label: "MFA", icon: "lock", section: "System", anyOf: ["signed-in"] },
  { to: "/support", label: "Help & Support", icon: "help", section: "System", anyOf: ["signed-in"] },
  { to: "/org", label: "Org & Setup", icon: "shield", section: "System", anyOf: ["org.write", "staff.write"] },
  { to: "/institution-setup", label: "Institution Profile", icon: "shield", section: "System", anyOf: ["tenant.write"] },
  { to: "/onboarding", label: "School Onboarding", icon: "graduationCap", section: "System", anyOf: ["onboarding.manage"] },
];

export function menuFor(access: Access | null, facts: { mailbox: boolean }) {
  return MENU.filter((item) => item.anyOf.some((p) =>
    p === "signed-in" ? true : p === "mailbox" ? facts.mailbox : can(access, p),
  )).map(({ to, label, icon, section }) => ({ to, label, icon, section }));
}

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
  if (access.membershipRole === "parent" || !can(access, "portal.parent")) return [make(access.membershipRole, menu)];
  return [
    make(access.membershipRole, menu.filter((i) => i.to !== "/parent")),
    make("parent", menu.filter((i) => ["/parent", "/mfa", "/support"].includes(i.to))),
  ];
}
