import type { Env } from "../types";

export async function all<T = any>(db: D1Database, sql: string, params: any[] = []): Promise<T[]> {
  const stmt = db.prepare(sql);
  const res = await stmt.bind(...params).all<T>();
  return (res.results || []) as T[];
}

export async function first<T = any>(db: D1Database, sql: string, params: any[] = []): Promise<T | null> {
  const stmt = db.prepare(sql);
  const res = await stmt.bind(...params).first<T>();
  return (res as T) || null;
}

export async function run(db: D1Database, sql: string, params: any[] = []): Promise<D1Result> {
  const stmt = db.prepare(sql);
  return stmt.bind(...params).run();
}

export function newId(prefix = "id"): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function now(): string {
  return new Date().toISOString();
}
