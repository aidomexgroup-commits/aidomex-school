// Rules for monitoring data, used in the browser before anything is sent and
// again on the server before anything is stored.

/** Every page that may be named. Anything else becomes "other". Tested against client/src/App.tsx. */
export const PAGES = [
  "/", "/schools", "/schools/:slug", "/schools/:slug/login", "/schools/:slug/request-access", "/schools/:slug/apply", "/schools/:slug/lms",
  "/legal/:docId", "/consent/:token", "/login", "/forgot-password", "/reset-password", "/appeal", "/contact", "/contact/ticket",
  "/register", "/register/parent", "/accept-invitation", "/home", "/dashboard", "/students", "/attendance", "/fees", "/payments", "/payments/receipts/:id", "/settings",
  "/org", "/onboarding", "/institution-setup", "/institution", "/workforce", "/people", "/academics", "/operations", "/finance", "/parent", "/student",
  "/analytics", "/lms", "/grading", "/report-card/:id", "/mfa", "/support", "/communications",
  "/parent/children", "/parent/attendance", "/parent/reports", "/parent/homework", "/parent/timetable", "/parent/fees", "/parent/receipts", "/parent/receipts/:id", "/parent/reports/:id", "/teacher", "/teacher/classes", "/teacher/students", "/teacher/attendance", "/teacher/assignments", "/teacher/timetable", "/teacher/assessments", "/announcements", "/profile",
];
export const BROWSERS = ["Chrome", "Edge", "Firefox", "Opera", "Safari", "Samsung Internet", "Other"];
export const DEVICES = ["phone", "tablet", "computer"];
export const REF = /^E-[A-Z2-9]{8}$/;

const matchers = PAGES.map((p) => [p, new RegExp(`^${p.replace(/:[a-zA-Z]+/g, "[^/]+")}$`)]);
/** "/schools/green-hill" becomes "/schools/:slug". Exact pages win over patterns. */
export function pagePattern(path) {
  const clean = String(path).split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (PAGES.includes(clean)) return clean;
  const found = matchers.find(([, re]) => re.test(clean));
  return found ? found[0] : "other";
}

export const BUILT_IN_ERRORS = ["TypeError", "ReferenceError", "RangeError", "SyntaxError", "SecurityError", "QuotaExceededError", "NotFoundError", "AbortError", "Error"];
/**
 * Error texts can quote what is on the page. Only the browser's own wording of
 * programming errors is kept, without anything quoted, numbers or addresses.
 */
export function scrubMessage(name, message) {
  if (!["TypeError", "ReferenceError", "RangeError"].includes(name)) return "";
  return String(message || "")
    .replace(/(["'`\u2018\u201c])[\s\S]*?(["'`\u2019\u201d]|$)/g, "'…'")
    .replace(/\S*(@|:\/\/)\S*/g, "…")
    .replace(/[\w.+-]*\d[\w.+-]*/g, "#")
    .replace(/[^\x20-\x7e…]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}
/** Only the place in our own program: file, line and column. */
export function scrubSource(value) {
  const m = /\/(assets|src)\/([A-Za-z0-9_./-]{1,100}\.(?:js|tsx?|mjs))(?:\?[^:\s)]*)?:(\d{1,7})(?::(\d{1,7}))?/.exec(String(value || ""));
  return m ? `${m[2]}:${m[3]}${m[4] ? `:${m[4]}` : ""}` : "";
}
