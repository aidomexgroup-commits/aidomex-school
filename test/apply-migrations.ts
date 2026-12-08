import { applyD1Migrations, env } from "cloudflare:test";

// The test pool gives each run an isolated D1 database, so the real migration
// history is applied here. This keeps tests on the same schema as production.
await applyD1Migrations(env.DB, (env as any).TEST_MIGRATIONS);
