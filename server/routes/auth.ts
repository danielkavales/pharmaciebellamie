import { Router } from 'express';
import { getDb, enterTenantContext } from '../db/db';
import { sanitizeTenantSlug } from '../config';
import { clientIp, requireAuth } from '../middleware/auth';
import {
  SESSION_COOKIE,
  SESSION_TTL_HOURS,
  createSession,
  destroySession,
  getEffectivePermissions,
  hashPassword,
  hashToken,
  validatePasswordPolicy,
  verifyPassword,
} from '../security/auth';
import { logActivity, logFromRequest } from '../services/activity';
import { ApiError, badRequest, unauthorized } from '../utils/errors';
import { nowLocal } from '../utils/time';

const router = Router();

// Limitation simple des tentatives de connexion (en mémoire)
const attempts = new Map<string, { count: number; first: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;

function secureCookies(): boolean {
  if (process.env.PB_COOKIE_SECURE === '0' || process.env.PB_COOKIE_SECURE === 'false') return false;
  if (process.env.PB_COOKIE_SECURE === '1' || process.env.PB_COOKIE_SECURE === 'true') return true;
  return process.env.NODE_ENV === 'production';
}

function getCookieOptions() {
  return { httpOnly: true, sameSite: 'lax' as const, path: '/', maxAge: SESSION_TTL_HOURS * 3600 * 1000, secure: secureCookies() };
}

router.post('/login', (req, res) => {
  const tenantRaw = String(req.body?.tenant ?? req.body?.pharmacy ?? '').trim();
  const tenantSlug = tenantRaw ? sanitizeTenantSlug(tenantRaw) : undefined;
  enterTenantContext(tenantSlug);
  const db = getDb();
  const { username, password } = req.body ?? {};
  const ip = clientIp(req);
  const uname = String(username ?? '').trim();
  const pwd = String(password ?? '');
  const now = nowLocal();

  if (!uname || !pwd) throw badRequest('Le nom d’utilisateur et le mot de passe sont obligatoires.');

  const key = `${uname.toLowerCase()}|${ip}`;
  const current = attempts.get(key);
  if (current && Date.now() - current.first > WINDOW_MS) attempts.delete(key);
  const active = attempts.get(key);
  if (active && active.count >= MAX_ATTEMPTS) {
    throw new ApiError(429, 'Trop de tentatives échouées. Réessayez dans quelques minutes.', 'TOO_MANY_ATTEMPTS');
  }

  const user = db
    .prepare(
      `SELECT u.*, r.code AS role_code, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = ? COLLATE NOCASE`,
    )
    .get(uname) as
    | {
        id: number;
        username: string;
        full_name: string;
        email: string | null;
        phone: string | null;
        password_hash: string;
        role_id: number;
        role_code: string;
        role_name: string;
        active: number;
        must_change_password: number;
      }
    | undefined;

  const recordLogin = (success: boolean, userId?: number) => {
    db.prepare('INSERT INTO login_history (user_id, username, success, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      userId ?? null,
      uname,
      success ? 1 : 0,
      ip,
      String(req.headers['user-agent'] ?? '').slice(0, 250),
      now,
    );
  };

  const reject = (message: string, code: string): never => {
    recordLogin(false, user?.id);
    const a = attempts.get(key);
    if (a) a.count += 1;
    else attempts.set(key, { count: 1, first: Date.now() });
    logActivity({ userId: user?.id ?? null, username: uname, action: 'Connexion échouée', module: 'Authentification', details: message, ip });
    throw new ApiError(401, message, code);
  };

  if (!user || !verifyPassword(pwd, user.password_hash)) reject('Nom d’utilisateur ou mot de passe incorrect.', 'INVALID_CREDENTIALS');
  if (user && !user.active) reject('Ce compte est désactivé. Contactez l’administrateur.', 'ACCOUNT_DISABLED');

  // Succès
  attempts.delete(key);
  const session = createSession(user!.id);
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, user!.id);
  recordLogin(true, user!.id);
  logActivity({ userId: user!.id, username: user!.username, action: 'Connexion réussie', module: 'Authentification', ip });
  res.cookie(SESSION_COOKIE, session.token, getCookieOptions());
  if (tenantSlug) res.cookie('pb_tenant', tenantSlug, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL_HOURS * 3600 * 1000, secure: secureCookies() });
  res.json({
    user: {
      id: user!.id,
      username: user!.username,
      full_name: user!.full_name,
      email: user!.email,
      phone: user!.phone,
      role_code: user!.role_code,
      role_name: user!.role_name,
      must_change_password: !!user!.must_change_password,
      permissions: getEffectivePermissions(user!.id, user!.role_id),
    },
  });
});

router.post('/logout', requireAuth, (req, res) => {
  logFromRequest(req, 'Déconnexion', 'Authentification');
  destroySession(req);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.clearCookie('pb_tenant', { path: '/' });
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, (req, res) => {
  const db = getDb();
  const { current_password, new_password } = req.body ?? {};
  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user!.id) as { id: number; password_hash: string } | undefined;
  if (!user) throw unauthorized();
  if (!verifyPassword(String(current_password ?? ''), user.password_hash)) throw badRequest('Le mot de passe actuel est incorrect.', 'WRONG_PASSWORD');
  const policyError = validatePasswordPolicy(String(new_password ?? ''));
  if (policyError) throw badRequest(policyError, 'WEAK_PASSWORD');
  if (String(current_password) === String(new_password)) throw badRequest('Le nouveau mot de passe doit être différent de l’ancien.');
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(hashPassword(String(new_password)), nowLocal(), user.id);
  // Révoquer les autres sessions
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(user.id, hashToken(token));
  logFromRequest(req, 'Changement de mot de passe', 'Authentification', 'user', user.id);
  res.json({ ok: true });
});

export default router;
