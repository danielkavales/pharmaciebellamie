import type { Request } from 'express';
import { getDb } from '../db/db';
import { clientIp } from '../middleware/auth';
import { nowLocal } from '../utils/time';

interface LogInput {
  userId?: number | null;
  username?: string | null;
  action: string;
  module: string;
  entityType?: string | null;
  entityId?: string | number | null;
  details?: unknown;
  ip?: string | null;
}

/** Enregistre une action dans le journal d'activité (jamais bloquant). */
export function logActivity(input: LogInput): void {
  try {
    const details =
      input.details === undefined || input.details === null
        ? null
        : typeof input.details === 'string'
          ? input.details
          : JSON.stringify(input.details);
    getDb()
      .prepare(
        `INSERT INTO activity_logs (user_id, username, action, module, entity_type, entity_id, details, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId ?? null,
        input.username ?? null,
        input.action,
        input.module,
        input.entityType ?? null,
        input.entityId !== undefined && input.entityId !== null ? String(input.entityId) : null,
        details,
        input.ip ?? null,
        nowLocal(),
      );
  } catch (err) {
    console.error('[activity] échec du journal :', err);
  }
}

/** Raccourci depuis une requête authentifiée. */
export function logFromRequest(
  req: Request,
  action: string,
  module: string,
  entityType?: string | null,
  entityId?: string | number | null,
  details?: unknown,
): void {
  logActivity({
    userId: req.user?.id,
    username: req.user?.username,
    action,
    module,
    entityType,
    entityId,
    details,
    ip: clientIp(req),
  });
}
