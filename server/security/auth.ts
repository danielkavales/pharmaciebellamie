import crypto from 'node:crypto';
import type { Request } from 'express';
import { getDb } from '../db/db';
import { nowLocal } from '../utils/time';

export const SESSION_COOKIE = 'pb_session';
export const SESSION_TTL_HOURS = 12;

/** Hash sécurisé scrypt : scrypt$salt$hash (hex). */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

/** Politique de mot de passe : 8 caractères minimum, au moins une lettre et un chiffre. */
export function validatePasswordPolicy(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (password.length > 128) return 'Le mot de passe est trop long (128 caractères maximum).';
  if (!/[A-Za-zÀ-ÿ]/.test(password)) return 'Le mot de passe doit contenir au moins une lettre.';
  if (!/\d/.test(password)) return 'Le mot de passe doit contenir au moins un chiffre.';
  return null;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role_id: number;
  role_code: string;
  role_name: string;
  permissions: string[];
}

export interface SessionContext {
  tokenHash: string;
  user: SessionUser;
}

/** Permissions effectives : rôle + ajouts/retraits individuels. */
export function getEffectivePermissions(userId: number, roleId: number): string[] {
  const db = getDb();
  const rolePerms = db
    .prepare(
      `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
    )
    .all(roleId) as { code: string }[];
  const overrides = db
    .prepare(
      `SELECT p.code, up.granted FROM user_permissions up JOIN permissions p ON p.id = up.permission_id WHERE up.user_id = ?`,
    )
    .all(userId) as { code: string; granted: number }[];
  const set = new Set(rolePerms.map((r) => r.code));
  for (const o of overrides) {
    if (o.granted) set.add(o.code);
    else set.delete(o.code);
  }
  return [...set];
}

export function createSession(userId: number): { token: string; expiresAt: string } {
  const db = getDb();
  const token = generateToken();
  const now = nowLocal();
  const expires = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
  // expires_at exprimé en heure locale de Kinshasa
  const expiresAt = nowLocal(expires);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    now,
    now,
    expiresAt,
  );
  return { token, expiresAt };
}

/** Résout la session à partir du cookie et applique le délai d'inactivité. */
export function resolveSession(req: Request): SessionUser | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string') return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.last_seen_at, s.expires_at, u.id, u.username, u.full_name, u.role_id, u.active,
              r.code AS role_code, r.name AS role_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as
    | {
        session_id: number;
        last_seen_at: string;
        expires_at: string;
        id: number;
        username: string;
        full_name: string;
        role_id: number;
        active: number;
        role_code: string;
        role_name: string;
      }
    | undefined;
  if (!row) return null;
  const now = nowLocal();
  const idleSetting = getDb().prepare("SELECT value FROM application_settings WHERE key = 'session_timeout_minutes'").get() as { value?: string } | undefined;
  const idleLimit = Number(idleSetting?.value ?? 30) || 30;
  const lastSeen = new Date(row.last_seen_at.replace(' ', 'T') + '+01:00').getTime();
  const idleExpired = Date.now() - lastSeen > idleLimit * 60 * 1000;
  if (!row.active || row.expires_at < now || idleExpired) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, row.session_id);
  return {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role_id: row.role_id,
    role_code: row.role_code,
    role_name: row.role_name,
    permissions: getEffectivePermissions(row.id, row.role_id),
  };
}

export function destroySession(req: Request): void {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}
