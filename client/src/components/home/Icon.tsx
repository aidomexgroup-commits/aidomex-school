import type { ReactElement, SVGProps } from "react";

export type IconName =
  | "dashboard"
  | "graduationCap"
  | "userPlus"
  | "wallet"
  | "messageSquare"
  | "bookOpen"
  | "calendarCheck"
  | "chart"
  | "users"
  | "settings"
  | "search"
  | "bell"
  | "help"
  | "admissions"
  | "students"
  | "academics"
  | "attendance"
  | "finance"
  | "curriculum"
  | "assessment"
  | "portal"
  | "shield"
  | "lock"
  | "audit"
  | "key"
  | "mfa"
  | "file"
  | "backup"
  | "privacy"
  | "mobile"
  | "wifi-off"
  | "check"
  | "arrow-right"
  | "chevron-down"
  | "phone"
  | "card"
  | "bank"
  | "spark";

const paths: Record<IconName, ReactElement> = {
  admissions: (
    <>
      <path d="M9 3h6l1 3h3v15H5V6h3l1-3Z" />
      <path d="M9 12h6M9 16h4" />
    </>
  ),
  students: (
    <>
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 20c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2" />
    </>
  ),
  academics: (
    <>
      <path d="M12 4 3 8l9 4 9-4-9-4Z" />
      <path d="M7 10v5c0 1.7 2.2 3 5 3s5-1.3 5-3v-5" />
    </>
  ),
  attendance: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
      <path d="m9 15 2 2 4-4" />
    </>
  ),
  finance: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  curriculum: (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z" />
      <path d="M20 18v3H6.5A2.5 2.5 0 0 1 4 18.5" />
      <path d="M8 7h8M8 11h5" />
    </>
  ),
  assessment: (
    <>
      <path d="M4 20V9M10 20V4M16 20v-7M22 20H2" />
    </>
  ),
  portal: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2.5" />
      <path d="M8 21h8M12 17v4" />
      <path d="M7 8h6" />
    </>
  ),
  shield: <path d="M12 3l7 3v6c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6l7-3Z" />,
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10" rx="2.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  audit: (
    <>
      <path d="M6 3h9l4 4v14H6V3Z" />
      <path d="M14 3v5h5M9 12h6M9 16h4" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="12" r="3.5" />
      <path d="M11.5 12H21l-2 2M18 12v4" />
    </>
  ),
  mfa: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2.5" />
      <path d="M10 18h4" />
      <circle cx="12" cy="9" r="2" />
    </>
  ),
  file: (
    <>
      <path d="M7 3h7l4 4v14H7V3Z" />
      <path d="M14 3v5h4" />
    </>
  ),
  backup: (
    <>
      <path d="M4 12a8 8 0 0 1 13.7-5.7L20 8" />
      <path d="M20 4v4h-4" />
      <path d="M20 12a8 8 0 0 1-13.7 5.7L4 16" />
      <path d="M4 20v-4h4" />
    </>
  ),
  privacy: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5l3 2" />
    </>
  ),
  mobile: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </>
  ),
  "wifi-off": (
    <>
      <path d="M3 3l18 18" />
      <path d="M8.5 15.5a5 5 0 0 1 7 0M5.5 12.5a9 9 0 0 1 3.2-2M12 19h.01M18.5 12.5a9 9 0 0 0-2.2-1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.3-4.3" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9h.01M15 9h.01M12 15v-5" />
    </>
  ),
  check: <path d="m4 12.5 5 5L20 6.5" />,
  "arrow-right": <path d="M4 12h15m0 0-6-6m6 6-6 6" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  phone: (
    <>
      <rect x="6" y="2.5" width="12" height="19" rx="3" />
      <path d="M11 6h2" />
    </>
  ),
  card: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 10h19M6 15h4" />
    </>
  ),
  bank: (
    <>
      <path d="M3 9.5 12 4l9 5.5" />
      <path d="M5 20v-8M10 20v-8M14 20v-8M19 20v-8M3 20h18" />
    </>
  ),
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />,
  dashboard: (<><rect x="3" y="3" width="18" height="7" rx="1.5" /><rect x="3" y="14" width="18" height="7" rx="1.5" /></>),
  graduationCap: (<><path d="M22 10l-10-5L2 10v6c0 5.5 3.5 9.8 10 11 6.5-1.2 10-5.5 10-11V10Z" /></>),
  userPlus: (<><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" /><circle cx="9.5" cy="7.5" r="3.5" /><path d="M20 8v4M22 10h2" /></>),
  wallet: (<><path d="M21 12V7a2 2 0 0 0-2-2h-4l-2-3h-4l-2 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" /></>),
  messageSquare: (<><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" /></>),
  bookOpen: (<><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>),
  calendarCheck: (<><rect x="3.5" y="4" width="17" height="17" rx="2.5" /><path d="M8 2v4M16 2v4M3.5 10h17M8 14l2 2 4-4" /></>),
  chart: (<><path d="M4 20V9M10 20V4M16 20v-7M22 20H2" /></>),
  users: (<><path d="M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" /><circle cx="9.5" cy="7.5" r="3.5" /><path d="M23 8a4 4 0 0 1 0 8" /></>),
  settings: (<><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></>),
};

export default function Icon({
  name,
  className = "",
  ...props
}: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
