/** What staff decided, in words for the person or school concerned. */
export function noticeTitle(kind: string, about: string, schoolName?: string | null): string {
  const what = about === "school" ? schoolName || "Your school" : "Your account";
  switch (kind) {
    case "warn": return `${what} received a warning`;
    case "limit": return `${what} is limited: you can read, but not change anything`;
    case "suspend": return `${what} is suspended`;
    case "sign_out": return `${what} was signed out on all devices`;
    case "reinstate": return `${what} works again`;
    case "listing_approved": return `The public page of ${what} is approved`;
    default: return `The public page of ${what} is hidden`;
  }
}
