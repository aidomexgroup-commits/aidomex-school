import { describe, expect, it } from "vitest";
import { friendlyError, safeNext, signInPath } from "../../client/src/lib/nextPath";

describe("return address after sign-in", () => {
  it("keeps pages inside BigSchools", () => {
    for (const p of ["/grading", "/report-card/abc?tab=1#top", "/schools/alpha/request-access", "/home?school=alpha"]) expect(safeNext(p)).toBe(p);
  });
  it("refuses every other address", () => {
    for (const p of [null, "", "grading", "https://evil.test", "//evil.test", "///evil.test", "/\\evil.test", "\\\\evil.test", "/\t/evil.test", "/\n/evil.test",
      "/.//evil.test", "/a/..//evil.test", "javascript:alert(1)", " //evil.test", "/" + "a".repeat(600)]) expect(safeNext(p), String(p)).toBeNull();
  });
  it("does not return to a sign-in page", () => {
    for (const p of ["/login", "/login?next=/x", "/schools/alpha/login", "/reset-password?token=x", "/api/auth/me"]) expect(safeNext(p), p).toBeNull();
  });
  it("builds the school's sign-in address", () => {
    expect(signInPath("alpha", "/grading?x=1")).toBe("/schools/alpha/login?next=%2Fgrading%3Fx%3D1");
    expect(signInPath("alpha", "//evil.test")).toBe("/schools/alpha/login");
    expect(signInPath(null)).toBe("/login");
  });
  it("says how long to wait", () => {
    expect(friendlyError({ status: 429, retryAfter: 600 })).toContain("10 minutes");
  });
});
