import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // The workerd bundled with the test pool lags the deployed runtime; pin
          // a date it supports so tests run in the same worker runtime locally.
          compatibilityDate: "2026-08-01",
          bindings: { TEST_MIGRATIONS: migrations },
        },
      }),
    ],
    test: {
      include: ["test/integration/**/*.test.ts"],
      // Workerd cold starts and the full migration set can exceed the 5s
      // default on slower CI machines; keep tests strict but realistic.
      testTimeout: 30000,
      // Each file boots its own workerd isolate and applies the full migration
      // history. Running files sequentially avoids cross-isolate contention that
      // produced spurious timeouts on constrained machines.
      fileParallelism: false,
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
