import type { SqlDriver, SqlStatement } from "./driver";

// Versioned local schema. Never edit an applied migration; add a new version.
export const LOCAL_MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS tenant_profile (
        tenant_id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, branding_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS users_cache (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, tenant_id TEXT NOT NULL,
        credential_salt TEXT NOT NULL, credential_iterations INTEGER NOT NULL, credential_verifier TEXT NOT NULL, updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS entitlement_snapshot (
        id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, signature TEXT NOT NULL, key_id TEXT NOT NULL,
        algorithm TEXT NOT NULL, public_key TEXT NOT NULL, fetched_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS students (
        id TEXT PRIMARY KEY, admission_no TEXT NOT NULL DEFAULT '', first_name TEXT NOT NULL, last_name TEXT NOT NULL,
        gender TEXT NOT NULL DEFAULT '', date_of_birth TEXT NOT NULL DEFAULT '', class_name TEXT NOT NULL DEFAULT '',
        guardian TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS attendance (
        id TEXT PRIMARY KEY, student_id TEXT NOT NULL, class_name TEXT NOT NULL DEFAULT '', date TEXT NOT NULL,
        status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(student_id, date)
      )`,
      `CREATE TABLE IF NOT EXISTS assessment_results (
        id TEXT PRIMARY KEY, student_id TEXT NOT NULL, subject TEXT NOT NULL, academic_year TEXT NOT NULL DEFAULT '',
        term TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, score REAL, max_score REAL, grade TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY, student_id TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'UGX',
        method TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'provisional',
        receipt_no TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fee_items (
        id TEXT PRIMARY KEY, class_name TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, amount REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'UGX', term TEXT NOT NULL DEFAULT '', academic_year TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1
      )`,
      `CREATE TABLE IF NOT EXISTS staff (id TEXT PRIMARY KEY, full_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '')`,
      `CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, name TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS subjects (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '')`,
      `CREATE TABLE IF NOT EXISTS outbox (
        event_id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, operation TEXT NOT NULL DEFAULT 'upsert',
        base_version INTEGER NOT NULL DEFAULT 0, base_payload TEXT, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        retry_count INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT, code TEXT, conflict_id TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox (status, next_attempt_at)`,
      `CREATE INDEX IF NOT EXISTS idx_outbox_entity ON outbox (entity_type, entity_id, status)`,
      `CREATE TABLE IF NOT EXISTS conflicts (
        id TEXT PRIMARY KEY, event_id TEXT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
        fields TEXT NOT NULL DEFAULT '[]', local_payload TEXT, server_payload TEXT, base_payload TEXT,
        status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, resolved_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS applied_events (event_id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    ],
  },
];

export async function migrateLocalDatabase(driver: SqlDriver): Promise<number> {
  await driver.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const appliedRows = await driver.select<{ version: number }>("SELECT version FROM schema_migrations");
  const applied = new Set(appliedRows.map((r) => r.version));
  let latest = 0;
  for (const migration of LOCAL_MIGRATIONS) {
    latest = Math.max(latest, migration.version);
    if (applied.has(migration.version)) continue;
    const statements: SqlStatement[] = migration.statements.map((sql) => ({ sql }));
    statements.push({ sql: "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", params: [migration.version, new Date().toISOString()] });
    await driver.batch(statements);
  }
  return latest;
}

export const LOCAL_SCHEMA_VERSION = LOCAL_MIGRATIONS[LOCAL_MIGRATIONS.length - 1].version;
