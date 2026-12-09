import { describe, it, expect } from "vitest";
import { EmailIdentityError, normalizeEmailSlug } from "./school-email";

describe("school email slugs", () => {
  it("normalizes display names into stable locals", () => {
    expect(normalizeEmailSlug("Clever Brains")).toBe("clever-brains");
    expect(normalizeEmailSlug("  St. Mary's  Academy!! ")).toBe("st-mary-s-academy");
    expect(normalizeEmailSlug("École Moderne")).toBe("ecole-moderne");
    expect(() => normalizeEmailSlug("A")).toThrow(EmailIdentityError);
  });

  it("rejects reserved and misleading identities", () => {
    for (const reserved of ["admin", "postmaster", "no-reply", "bigschools", "API", "mail"]) {
      expect(() => normalizeEmailSlug(reserved)).toThrow(EmailIdentityError);
    }
  });

  it("rejects slug fragments that are too short or empty", () => {
    expect(() => normalizeEmailSlug("a")).toThrow(EmailIdentityError);
    expect(() => normalizeEmailSlug("!!!")).toThrow(EmailIdentityError);
  });

  it("caps the length so addresses stay within the local-part limit", () => {
    const long = normalizeEmailSlug("a".repeat(80));
    expect(long.length).toBeLessThanOrEqual(32);
  });
});
