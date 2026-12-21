// Storage driver abstraction for the offline SQLite database.
// - Desktop (Tauri): commands in src-tauri/src/main.rs own the connection.
// - Tests / Node: a driver built on node:sqlite implements the same interface.

export type SqlStatement = { sql: string; params?: any[] };

export interface SqlDriver {
  select<T = any>(sql: string, params?: any[]): Promise<T[]>;
  execute(sql: string, params?: any[]): Promise<void>;
  /** Runs all statements inside one transaction. Rolls back on any error. */
  batch(statements: SqlStatement[]): Promise<void>;
  backupTo?(destination: string): Promise<void>;
  integrityCheck(): Promise<string>;
}

type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<any>;

function tauriInvoke(): TauriInvoke | null {
  const g = globalThis as any;
  const invoke = g.__TAURI__?.core?.invoke || g.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

export function isTauriRuntime(): boolean {
  return tauriInvoke() !== null;
}

/**
 * Driver that talks to the Rust side of the Tauri app. The frontend never gets
 * raw filesystem or database access; every query is an explicit allowlisted IPC
 * command with bound parameters.
 */
export function createTauriSqlDriver(): SqlDriver {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("The desktop database is only available inside the Big Schools desktop app.");
  return {
    async select<T>(sql: string, params: any[] = []): Promise<T[]> {
      return (await invoke("db_select", { sql, params })) as T[];
    },
    async execute(sql: string, params: any[] = []): Promise<void> {
      await invoke("db_execute", { sql, params });
    },
    async batch(statements: SqlStatement[]): Promise<void> {
      await invoke("db_batch", {
        statements: statements.map((s) => ({ sql: s.sql, params: s.params || [] })),
      });
    },
    async backupTo(destination: string): Promise<void> {
      await invoke("db_backup", { destination });
    },
    async integrityCheck(): Promise<string> {
      const result = await invoke("db_integrity_check");
      return String(result || "unknown");
    },
  };
}

/** Secure local credential storage inside the desktop app (OS app-data, 0600). */
export async function secureStoreSet(key: string, value: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Secure storage is only available inside the desktop app.");
  await invoke("secure_store_set", { key, value });
}

export async function secureStoreGet(key: string): Promise<string | null> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Secure storage is only available inside the desktop app.");
  const value = await invoke("secure_store_get", { key });
  return value === null || value === undefined ? null : String(value);
}

export async function secureStoreDelete(key: string): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) throw new Error("Secure storage is only available inside the desktop app.");
  await invoke("secure_store_delete", { key });
}
