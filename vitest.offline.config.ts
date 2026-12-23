import { defineConfig } from "vitest/config";

// Offline-first engine tests run in Node (node:sqlite + WebCrypto) against the
// real Worker router through an in-process D1 shim. No network or workerd needed.
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/offline/**/*.test.ts"],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
