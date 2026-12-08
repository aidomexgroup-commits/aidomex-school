import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, signToken, verifyToken } from "./auth";

describe("password hashing", () => {
  it("round-trips", async () => {
    const h = await hashPassword("secret123");
    expect(await verifyPassword("secret123", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });
});

describe("jwt", () => {
  it("signs and verifies", async () => {
    const env = { JWT_SECRET: "test-secret", JWT_ISSUER: "aidomex", DB: {} as any, FILES: {} as any, NOTIFICATIONS: {} as any, ENVIRONMENT: "test" };
    const tok = await signToken(env as any, { sub: "u1", email: "a@b.com", name: "A", platformAdmin: false }, "1h");
    const p = await verifyToken(env as any, tok);
    expect(p?.sub).toBe("u1");
    expect(await verifyToken(env as any, tok + "x")).toBeNull();
  });
});
