import { Router } from 'express';
import { getDb } from '../db/db';
import { requirePermission } from '../middleware/auth';
import { getEffectivePermissions, hashPassword, validatePasswordPolicy } from '../security/auth';
import { ALL_PERMISSION_CODES, PERMISSIONS, ROLES } from '../security/permissions';
import { logFromRequest } from '../services/activity';
import { badRequest, conflict, notFound } from '../utils/errors';
import { nowLocal } from '../utils/time';

const router = Router();

function getRole(roleId: number) {
  return getDb().prepare('SELECT * FROM roles WHERE id = ?').get(roleId) as { id: number; code: string; name: string } | undefined;
}

function rolePermissionCodes(roleId: number): string[] {
  return (getDb().prepare('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?').all(roleId) as { code: string }[]).map((r) => r.code);
}

/** Enregistre les permissions individuelles sous forme d'écarts par rapport au rôle. */
function setOverrides(userId: number, roleId: number, effective: string[]) {
  const db = getDb();
  const roleSet = new Set(rolePermissionCodes(roleId));
  const wanted = new Set(effective.filter((c) => (ALL_PERMISSION_CODES as string[]).includes(c)));
  db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT INTO user_permissions (user_id, permission_id, granted) VALUES (?, (SELECT id FROM permissions WHERE code = ?), ?)');
  for (const code of ALL_PERMISSION_CODES) {
    const eff = wanted.has(code);
    const base = roleSet.has(code);
    if (eff !== base) ins.run(userId, code, eff ? 1 : 0);
  }
}

function activeAdminCount(excludeId?: number): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS c FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'admin' AND u.active = 1 AND u.id <> ?")
    .get(excludeId ?? 0) as { c: number };
  return row.c;
}

function listUser(id: number) {
  const row = getDb()
    .prepare('SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role_id, u.active, u.must_change_password, u.last_login_at, u.created_at, r.code AS role_code, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return { ...row, active: !!row.active, permissions: getEffectivePermissions(Number(row.id), Number(row.role_id)) };
}

router.get('/meta', requirePermission('users.manage'), (_req, res) => {
  const db = getDb();
  const roles = db.prepare('SELECT id, code, name, description FROM roles ORDER BY id').all() as { id: number; code: string; name: string }[];
  res.json({
    roles: roles.map((r) => ({ ...r, permissions: rolePermissionCodes(r.id) })),
    permissions: PERMISSIONS,
  });
});

router.get('/', requirePermission('users.manage'), (_req, res) => {
  const rows = getDb()
    .prepare('SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role_id, u.active, u.must_change_password, u.last_login_at, u.created_at, r.code AS role_code, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.full_name')
    .all() as Record<string, unknown>[];
  res.json({
    items: rows.map((r) => ({
      ...r,
      active: !!r.active,
      permissions: getEffectivePermissions(Number(r.id), Number(r.role_id)),
      has_custom_permissions: (getDb().prepare('SELECT COUNT(*) AS c FROM user_permissions WHERE user_id = ?').get(r.id) as { c: number }).c > 0,
    })),
    role_defaults: ROLES,
  });
});

router.post('/', requirePermission('users.manage'), (req, res) => {
  const db = getDb();
  const b = req.body ?? {};
  const username = String(b.username ?? '').trim();
  const fullName = String(b.full_name ?? '').trim();
  const roleId = Number(b.role_id);
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) throw badRequest('Le nom d’utilisateur doit contenir 3 à 30 caractères (lettres, chiffres, point, tiret, underscore).');
  if (!fullName) throw badRequest('Le nom complet est obligatoire.');
  const role = getRole(roleId);
  if (!role) throw badRequest('Rôle invalide.');
  const policy = validatePasswordPolicy(String(b.password ?? ''));
  if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
  const email = String(b.email ?? '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Adresse électronique invalide.');
  if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) throw conflict('Ce nom d’utilisateur existe déjà.');
  const now = nowLocal();
  const run = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO users (username, full_name, email, phone, password_hash, role_id, active, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
      .run(username, fullName.slice(0, 120), email || null, String(b.phone ?? '').trim().slice(0, 40) || null, hashPassword(String(b.password)), roleId, b.must_change_password ? 1 : 0, now, now);
    const id = Number(info.lastInsertRowid);
    if (Array.isArray(b.permissions)) setOverrides(id, roleId, b.permissions.map(String));
    return id;
  });
  const id = run();
  logFromRequest(req, 'Utilisateur créé', 'Administration', 'user', id, { username, role: role.code });
  res.status(201).json(listUser(id));
});

router.put('/:id', requirePermission('users.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
    | { id: number; username: string; role_id: number; active: number; full_name: string }
    | undefined;
  if (!existing) throw notFound('Utilisateur introuvable.');
  const b = req.body ?? {};
  const fullName = String(b.full_name ?? existing.full_name).trim();
  if (!fullName) throw badRequest('Le nom complet est obligatoire.');
  const roleId = b.role_id !== undefined ? Number(b.role_id) : existing.role_id;
  const role = getRole(roleId);
  if (!role) throw badRequest('Rôle invalide.');
  const active = b.active === undefined ? existing.active : b.active === true || b.active === 1 || b.active === '1' || b.active === 'true' ? 1 : 0;
  if (active === 0 || role.code !== 'admin') {
    // Empêcher de désactiver le dernier administrateur actif ou de le rétrograder
    const currentRole = getRole(existing.role_id);
    if (currentRole?.code === 'admin' && existing.active === 1) {
      const remainsAdmin = active === 1 && role.code === 'admin';
      if (!remainsAdmin && activeAdminCount(id) === 0) throw conflict('Impossible : au moins un administrateur actif doit rester dans l’application.', 'LAST_ADMIN');
    }
  }
  if (id === req.user!.id && active === 0) throw conflict('Vous ne pouvez pas désactiver votre propre compte.', 'SELF_DISABLE');
  const email = String(b.email ?? '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Adresse électronique invalide.');

  const run = db.transaction(() => {
    db.prepare('UPDATE users SET full_name = ?, email = ?, phone = ?, role_id = ?, active = ?, updated_at = ? WHERE id = ?').run(
      fullName.slice(0, 120),
      email || null,
      String(b.phone ?? '').trim().slice(0, 40) || null,
      roleId,
      active,
      nowLocal(),
      id,
    );
    if (Array.isArray(b.permissions)) setOverrides(id, roleId, b.permissions.map(String));
    else if (roleId !== existing.role_id) db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(id);
    if (active === 0) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  });
  run();
  logFromRequest(req, 'Utilisateur modifié', 'Administration', 'user', id, { username: existing.username, role: role.code, active: !!active });
  res.json(listUser(id));
});

router.post('/:id/reset-password', requirePermission('users.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as { id: number; username: string } | undefined;
  if (!user) throw notFound('Utilisateur introuvable.');
  const policy = validatePasswordPolicy(String(req.body?.new_password ?? ''));
  if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(String(req.body.new_password)),
    req.body.require_change === false ? 0 : 1,
    nowLocal(),
    id,
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  logFromRequest(req, 'Réinitialisation de mot de passe', 'Administration', 'user', id, { username: user.username });
  res.json({ ok: true });
});

router.delete('/:id', requirePermission('users.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (id === req.user!.id) throw conflict('Vous ne pouvez pas désactiver votre propre compte.', 'SELF_DISABLE');
  const user = db.prepare('SELECT u.id, u.username, u.role_id, u.active, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?').get(id) as
    | { id: number; username: string; role_id: number; active: number; role_code: string }
    | undefined;
  if (!user) throw notFound('Utilisateur introuvable.');
  if (user.role_code === 'admin' && user.active === 1 && activeAdminCount(id) === 0) throw conflict('Impossible de désactiver le dernier administrateur actif.', 'LAST_ADMIN');
  db.prepare('UPDATE users SET active = 0, updated_at = ? WHERE id = ?').run(nowLocal(), id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  logFromRequest(req, 'Utilisateur désactivé', 'Administration', 'user', id, { username: user.username });
  res.json({ ok: true, id, mode: 'deactivate' });
});

export default router;

// ============================ JOURNAL D'AUDIT =========================
export const auditRouter = Router();

auditRouter.get('/activity', requirePermission('audit.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (q.user_id) { where.push('user_id = ?'); params.push(Number(q.user_id)); }
  if (q.module) { where.push('module = ?'); params.push(q.module); }
  if (q.from) { where.push('date(created_at) >= date(?)'); params.push(q.from); }
  if (q.to) { where.push('date(created_at) <= date(?)'); params.push(q.to); }
  if (q.search) {
    const like = `%${q.search}%`;
    where.push('(action LIKE ? OR COALESCE(username,\'\') LIKE ? OR COALESCE(details,\'\') LIKE ? OR COALESCE(entity_id,\'\') LIKE ?)');
    params.push(like, like, like, like);
  }
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(200, Math.max(10, Number(q.limit) || 50));
  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM activity_logs WHERE ${whereSql}`).get(...params) as { c: number }).c;
  const items = db.prepare(`SELECT * FROM activity_logs WHERE ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
  const modules = (db.prepare('SELECT DISTINCT module FROM activity_logs ORDER BY module').all() as { module: string }[]).map((r) => r.module);
  res.json({ items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), modules });
});

auditRouter.get('/logins', requirePermission('audit.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (q.username) { where.push('username LIKE ?'); params.push(`%${q.username}%`); }
  if (q.success === '1' || q.success === '0') { where.push('success = ?'); params.push(Number(q.success)); }
  if (q.from) { where.push('date(created_at) >= date(?)'); params.push(q.from); }
  if (q.to) { where.push('date(created_at) <= date(?)'); params.push(q.to); }
  const limit = Math.min(500, Math.max(10, Number(q.limit) || 100));
  const items = db.prepare(`SELECT * FROM login_history WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...params, limit);
  res.json({ items });
});
