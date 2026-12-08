import type { Env } from "../types";
import { run, newId } from "./db";

export async function audit(env: Env, opts: {
  tenantId?: string | null;
  actorUserId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: any;
}) {
  try {
    await run(env.DB, "INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json) VALUES (?,?,?,?,?,?,?)", [
      newId("aud"), opts.tenantId || null, opts.actorUserId || null, opts.action,
      opts.targetType || null, opts.targetId || null, opts.metadata ? JSON.stringify(opts.metadata) : null,
    ]);
  } catch {
    // audit failures must not break primary operations
  }
}
