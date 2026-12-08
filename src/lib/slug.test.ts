import { describe, it, expect } from "vitest";
import { normalizeSlug, isReserved, uniqueSuffix } from "./slug";

describe("normalizeSlug", () => {
  it("lowercases and strips non-alphanumeric", () => {
    expect(normalizeSlug("Greenfield Academy")).toBe("greenfieldacademy");
  });
  it("returns school for empty", () => {
    expect(normalizeSlug("!!!")).toBe("school");
  });
  it("truncates to 40", () => {
    expect(normalizeSlug("a".repeat(50)).length).toBe(40);
  });
});

describe("isReserved", () => {
  it("flags reserved words", () => {
    expect(isReserved("admin")).toBe(true);
    expect(isReserved("greenfield")).toBe(false);
  });
});

describe("uniqueSuffix", () => {
  it("appends suffix on collision", () => {
    const exists = (s: string) => s === "school" || s === "school1";
    expect(uniqueSuffix("school", exists)).toBe("school2");
  });
  it("returns base when free", () => {
    expect(uniqueSuffix("free", () => false)).toBe("free");
  });
});
