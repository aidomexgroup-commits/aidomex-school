import { describe, it, expect } from "vitest";
import {
  PLANS, PLATFORM, canonicalPlanId, planById, modulesForPlan, offlineModulesForPlan, quoteSubscription,
  entitlementState, canWriteWithEntitlement, countryProfile, defaultDepartments, gradeFor,
  validateEntityPayload, decideConflict, makeReceiptNo, DEFAULT_OFFLINE_POLICY,
} from "../../shared/domain.js";

describe("shared Big Schools domain contracts", () => {
  it("defines the three per-student packages with termly and annual pricing", () => {
    expect(PLANS.basic.pricePerStudentTerm).toBe(350);
    expect(PLANS.standard.pricePerStudentTerm).toBe(700);
    expect(PLANS.advanced.pricePerStudentTerm).toBe(1000);
    expect(PLANS.basic.annualPricePerStudent).toBe(1050);
    expect(PLANS.standard.annualPricePerStudent).toBe(2100);
    expect(PLANS.advanced.annualPricePerStudent).toBe(3000);
    expect(PLATFORM.owner).toBe("Aidomex Group Ltd");

    const termly = quoteSubscription("standard", 10)!;
    expect(termly.billing).toBe("termly");
    expect(termly.amount).toBe(7000);
    const annual = quoteSubscription("advanced", 10, { billing: "annual" })!;
    expect(annual.listAmount).toBe(30000);
    expect(annual.discount).toBe(1500); // 5% annual prepay discount
    expect(annual.amount).toBe(28500);
    expect(quoteSubscription("unknown", 10)).toBeNull();
  });

  it("maps legacy plans to the canonical packages without breaking existing tenants", () => {
    expect(canonicalPlanId("plan_starter")).toBe("basic");
    expect(canonicalPlanId("plan_growth")).toBe("standard");
    expect(canonicalPlanId("plan_enterprise")).toBe("advanced");
    expect(planById("plan_enterprise")?.id).toBe("advanced");
    expect(modulesForPlan("basic")).toContain("students");
    expect(modulesForPlan("basic")).not.toContain("grading");
    expect(modulesForPlan("standard")).toContain("grading");
    expect(offlineModulesForPlan("advanced")).toEqual(["students", "staff", "attendance", "assessments", "reports", "fees"]);
    expect(offlineModulesForPlan("basic")).toEqual(["students", "staff", "attendance", "assessments", "reports", "fees"]);
  });

  it("evaluates offline entitlement states with grace and read-only expiry", () => {
    const base = {
      effectiveAt: "2027-01-01T00:00:00.000Z", expiresAt: "2027-04-01T00:00:00.000Z", status: "active",
    } as any;
    expect(entitlementState(base, "2027-02-01T00:00:00.000Z")).toBe("active");
    expect(entitlementState({ ...base, status: "pending" }, "2027-02-01T00:00:00.000Z")).toBe("pending");
    expect(entitlementState({ ...base, status: "suspended" }, "2027-02-01T00:00:00.000Z")).toBe("suspended");
    const grace = entitlementState(base, "2027-04-05T00:00:00.000Z");
    expect(grace).toBe("grace");
    expect(canWriteWithEntitlement(grace)).toBe(true);
    const expired = entitlementState(base, "2027-05-01T00:00:00.000Z");
    expect(expired).toBe("expired");
    expect(canWriteWithEntitlement(expired)).toBe(false);
    expect(DEFAULT_OFFLINE_POLICY.graceDays).toBe(14);
  });

  it("configures countries, institution types and grading centrally (not hardcoded Uganda)", () => {
    expect(countryProfile("UG").currency).toBe("UGX");
    expect(countryProfile("KE").educationSystem).toMatch(/CBC/);
    expect(countryProfile("KE").currency).toBe("KES");
    expect(countryProfile("TZ").termsPerYear).toBe(2);
    expect(countryProfile("NG").gradingSchemes[0].bands.find((b) => b.grade === "A1")?.min).toBe(75);
    expect(defaultDepartments("secondary")).toContain("Sciences");
    expect(defaultDepartments("tertiary")).toContain("Faculty of Business");
    expect(defaultDepartments("nursing" as any)).toContain("Administration"); // unknown type falls back safely
    const ug = countryProfile("UG").gradingSchemes[0];
    expect(gradeFor(ug, 85)).toBe("A");
    expect(gradeFor(ug, 39)).toBe("F");
  });

  it("validates sync payloads and blocks offline subscription changes", () => {
    const ok = validateEntityPayload("student", { firstName: "Amina", lastName: "Nabirye", className: "Senior 1" });
    expect(ok.ok).toBe(true);
    expect(validateEntityPayload("student", { firstName: "Amina", lastName: "Nabirye", isAdmin: true }).ok).toBe(false);
    expect(validateEntityPayload("student", { firstName: "", lastName: "X" }).ok).toBe(false);
    expect(validateEntityPayload("attendance", { studentId: "s1", date: "2026-02-01", status: "holiday" }).ok).toBe(false);
    expect(validateEntityPayload("payment", { studentId: "s1", amount: -5, method: "cash" }).ok).toBe(false);
    const sub = validateEntityPayload("subscription", { plan: "advanced" });
    expect(sub.ok).toBe(false);
    expect(sub.code).toBe("NOT_SYNCABLE");
  });

  it("auto-merges disjoint edits, flags same-field conflicts and never merges records marked never", () => {
    const base = { firstName: "Amina", lastName: "Nabirye", guardian: "Old Guardian", gender: "female" };
    const local = { ...base, guardian: "New Guardian" };
    const server = { ...base, gender: "male" };
    const merged = decideConflict("student", { base, local, server });
    expect(merged.action).toBe("merge");
    expect(merged.payload).toEqual({ ...base, guardian: "New Guardian", gender: "male" });

    const conflicting = decideConflict("student", { base, local: { ...base, firstName: "Other" }, server: { ...base, firstName: "Server" } });
    expect(conflicting.action).toBe("conflict");
    expect(conflicting.fields).toEqual(["firstName"]);

    const sameValue = decideConflict("student", { base, local: { ...base, firstName: "Same" }, server: { ...base, firstName: "Same" } });
    expect(sameValue.action).toBe("merge");

    const attendance = decideConflict("attendance", { base: { status: "present", date: "2026-02-01" }, local: { status: "absent", date: "2026-02-01" }, server: { status: "present", date: "2026-02-01", className: "S1" } });
    expect(attendance.action).toBe("conflict");
    const receipt = makeReceiptNo("device-office-001", 7);
    expect(receipt).toMatch(/^PROV-DEVICE-O-\d{8}-0007$/);
  });
});
