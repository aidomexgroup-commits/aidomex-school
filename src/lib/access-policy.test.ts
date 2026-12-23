import { describe, expect, it } from "vitest";
import { app } from "../index";
import { POLICY } from "./access-policy";
import { MENU } from "./menu";
import { readFileSync, readdirSync } from "node:fs";

const routes = app.routes.filter((r) => r.path.startsWith("/api/") || r.path === "/api");
const endpoints = [...new Set(routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`))];

describe("API access policy", () => {
  it("has a rule for every API route, and no rule without a route", () => {
    expect(endpoints.length).toBeGreaterThan(300);
    expect(endpoints.filter((e) => !Object.hasOwn(POLICY, e))).toEqual([]);
    expect(Object.keys(POLICY).filter((k) => !endpoints.includes(k))).toEqual([]);
  });

  it("allows method-independent handlers only as middleware or as the 404", () => {
    // The central check looks for a concrete method, so a route registered with
    // app.all() would be answered with 404 rather than checked.
    const middleware = ["/api/payments/intents", "/api/payments/receipts", "/api/payments/config"];
    const exact = routes.filter((r) => r.method === "ALL" && !r.path.endsWith("*")).map((r) => r.path);
    expect(exact.filter((p) => !middleware.includes(p))).toEqual([]);
  });

  it("names only permissions that exist in the catalogue", () => {
    const sql = readdirSync("migrations").sort().map((f) => readFileSync(`migrations/${f}`, "utf8")).join("\n");
    const facts = ["signed-in", "mailbox", "member", "teaches"];
    const used = new Set([
      ...Object.values(POLICY).flatMap((r) => (r.kind === "permission" ? r.anyOf : [])),
      ...MENU.flatMap((m) => m.anyOf).filter((p) => !facts.includes(p)),
    ]);
    expect([...used].filter((p) => !sql.includes(`('${p}','`))).toEqual([]);
  });

  it("keeps the list of public routes short and deliberate", () => {
    const open = Object.entries(POLICY).filter(([, r]) => r.kind === "public").map(([k]) => k);
    const expected = /^(GET \/api\/health|GET \/api\/legal\/documents|(GET|POST) \/api\/legal\/consents\/:token(\/respond)?|POST \/api\/auth\/(register-school|login|forgot-password|reset-password|otp\/request|otp\/verify|mfa\/verify|logout|accept-invitation)|(GET|POST|PUT) \/api\/public\/.+|POST \/api\/payments\/webhook\/:provider)$/;
    expect(open.filter((k) => !expected.test(k))).toEqual([]);
  });

  it("uses only icons and pages the client has", () => {
    const icons = readFileSync("client/src/components/home/Icon.tsx", "utf8");
    const pages = readFileSync("client/src/App.tsx", "utf8");
    for (const item of MENU) {
      expect(icons, item.icon).toContain(`| "${item.icon}"`);
      expect(pages, item.to).toContain(`path="${item.to}"`);
    }
  });
});
