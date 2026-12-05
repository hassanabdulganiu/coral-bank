import crypto from 'node:crypto';
import type { Role } from '../types.js';

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

export interface AuditLogInput {
  actorUserId: string | null;
  actorRole: Role | 'ANONYMOUS';
  action: string;
  targetType: 'ACCOUNT' | 'TRANSACTION' | 'USER' | 'AUTH';
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export async function recordAuditLog(
  db: Queryable,
  input: AuditLogInput
): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, metadata, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      input.actorUserId,
      input.actorRole,
      input.action,
      input.targetType,
      input.targetId,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? 'unknown',
    ]
  );
}
