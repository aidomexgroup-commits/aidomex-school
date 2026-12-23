import type { Env } from "../types";
import { all, first } from "./db";
import { classScope, type Access } from "./access";

/** Learners who still attend. Those who left keep their records but are not on class lists. */
export const ENROLLED = (alias: string) => `${alias}.status NOT IN ('transferred','withdrawn','graduated')`;

export const isDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
/** The day it is for the reader. Clocks around the world differ by less than a day from the server's. */
export function readerDay(value: string | undefined): string {
  const today = new Date().toISOString().slice(0, 10);
  if (!isDay(value)) return today;
  return Math.abs(Date.parse(value) - Date.parse(today)) <= 86_400_000 ? value : today;
}
/** Timetables count from Monday = 0. */
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The classes somebody teaches. For a person with a whole-school role, only those they are assigned to. */
export async function taughtClasses(env: Env, access: Access): Promise<string[]> {
  const scope = classScope(access, "students.read", "attendance.mark");
  if (scope !== "all") return scope;
  return (await all<any>(env.DB, "SELECT DISTINCT class_id FROM class_subjects WHERE tenant_id = ? AND teacher_user_id = ?", [access.tenantId, access.userId])).map((r) => r.class_id);
}

/** Lessons of one teacher: entered with their name, or without a name for a subject they are assigned to. Binds the user twice. */
export const MY_LESSON = `(tt.teacher_user_id = ? OR (tt.teacher_user_id IS NULL AND EXISTS (
  SELECT 1 FROM class_subjects cs WHERE cs.tenant_id = tt.tenant_id AND cs.class_id = tt.class_id AND cs.subject_id = tt.subject_id AND cs.teacher_user_id = ?)))`;

export async function teachesSubject(env: Env, access: Access, classId: string, subjectId: string): Promise<boolean> {
  return !!(await first(env.DB, "SELECT id FROM class_subjects WHERE tenant_id = ? AND class_id = ? AND subject_id = ? AND teacher_user_id = ?", [access.tenantId, classId, subjectId, access.userId]));
}
