import { describe, it, expect } from "vitest";
import {
  generateOtp,
  hashIdentifier,
  hashOtp,
  isOtpFormat,
  normalizeEmail,
  timingSafeEqualHex,
} from "./otp";

describe("generateOtp", () => {
  it("always returns six digits", () => {
    for (let i = 0; i < 500; i++) {
      expect(generateOtp()).toMatch(/^\d{6}$/);
    }
  });

  it("does not repeat the same code on every call", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(generateOtp());
    expect(seen.size).toBeGreaterThan(40);
  });

  it("uses the full digit range", () => {
    const digits = new Set<string>();
    for (let i = 0; i < 200; i++) for (const d of generateOtp()) digits.add(d);
    expect([...digits].sort().join("")).toBe("0123456789");
  });
});

describe("hashOtp", () => {
  it("is deterministic for the same challenge and code", async () => {
    const a = await hashOtp("secret", "otp_1", "123456");
    const b = await hashOtp("secret", "otp_1", "123456");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("binds the hash to the challenge, the code and the server secret", async () => {
    const base = await hashOtp("secret", "otp_1", "123456");
    expect(await hashOtp("secret", "otp_2", "123456")).not.toBe(base);
    expect(await hashOtp("secret", "otp_1", "654321")).not.toBe(base);
    expect(await hashOtp("other-secret", "otp_1", "123456")).not.toBe(base);
  });

  it("refuses to hash without a server secret", async () => {
    await expect(hashOtp("", "otp_1", "123456")).rejects.toThrow();
  });
});

describe("timingSafeEqualHex", () => {
  it("compares equal-length hex strings", () => {
    expect(timingSafeEqualHex("abc123", "abc123")).toBe(true);
    expect(timingSafeEqualHex("abc123", "abc124")).toBe(false);
    expect(timingSafeEqualHex("abc123", "abc12")).toBe(false);
    expect(timingSafeEqualHex("", "")).toBe(true);
  });
});

describe("validation helpers", () => {
  it("accepts only six digit codes", () => {
    expect(isOtpFormat("012345")).toBe(true);
    expect(isOtpFormat("12345")).toBe(false);
    expect(isOtpFormat("1234567")).toBe(false);
    expect(isOtpFormat("12345a")).toBe(false);
    expect(isOtpFormat(123456)).toBe(false);
  });

  it("normalises email addresses", () => {
    expect(normalizeEmail("  Teacher@School.COM ")).toBe("teacher@school.com");
  });

  it("hashes rate-limit identifiers without storing the raw value", async () => {
    const hash = await hashIdentifier("secret", "email", "Teacher@School.com");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("teacher@school.com");
    expect(await hashIdentifier("secret", "email", "teacher@school.com")).toBe(hash);
    expect(await hashIdentifier("secret", "ip", "teacher@school.com")).not.toBe(hash);
  });
});
