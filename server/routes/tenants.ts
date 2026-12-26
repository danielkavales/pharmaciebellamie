import { Router } from 'express';
import fs from 'node:fs';
import { ensureDataDirs, paths, sanitizeTenantSlug, TENANT_REGISTRATION_ENABLED } from '../config';
import { getDb, runWithTenant } from '../db/db';
import { seedRolesAndPermissions } from '../db/seed';
import { ensureSettings } from '../services/settings';
import { hashPassword, validatePasswordPolicy } from '../security/auth';
import { nowLocal } from '../utils/time';
import { ApiError, badRequest } from '../utils/errors';

const router = Router();

// Indique au client si la création de pharmacie est disponible (désactivée hors ligne).
router.get('/config', (_req, res) => {
  res.json({ registration_enabled: TENANT_REGISTRATION_ENABLED });
});

router.get('/check', (req, res) => {
  const slug = sanitizeTenantSlug(String(req.query.slug ?? ''));
  if (!slug) {
    res.status(400).json({ error: 'Code pharmacie invalide.', code: 'BAD_SLUG' });
    return;
  }
  const p = paths(slug);
  const exists = fs.existsSync(p.db);
  res.json({ slug, available: !exists });
});

router.post('/register', (req, res) => {
  // Fonction désactivée dans la version hors ligne ; le code reste en place pour la version hébergée.
  if (!TENANT_REGISTRATION_ENABLED) {
    throw new ApiError(403, 'La création de pharmacie est désactivée dans cette version hors ligne.', 'REGISTRATION_DISABLED');
  }
  const rawSlug = String(req.body?.slug ?? '').trim();
  const name = String(req.body?.name ?? '').trim();
  const adminUsername = String(req.body?.admin_username ?? '').trim();
  const adminPassword = String(req.body?.admin_password ?? '');
  const adminName = String(req.body?.admin_full_name ?? '').trim() || 'Administrateur';

  const slug = sanitizeTenantSlug(rawSlug);
  if (!slug || slug.length < 3) throw badRequest('Le code pharmacie doit contenir au moins 3 caracteres (lettres/chiffres).', 'BAD_SLUG');
  if (!name) throw badRequest('Le nom de la pharmacie est obligatoire.', 'BAD_NAME');
  if (!adminUsername) throw badRequest("Le nom d'utilisateur administrateur est obligatoire.", 'BAD_USER');
  const policyError = validatePasswordPolicy(adminPassword);
  if (policyError) throw badRequest(policyError, 'WEAK_PASSWORD');

  const p = paths(slug);
  if (fs.existsSync(p.db)) throw new ApiError(409, 'Cette pharmacie existe deja.', 'TENANT_EXISTS');

  ensureDataDirs(slug);
  runWithTenant(slug, () => {
    const db = getDb(slug);
    seedRolesAndPermissions();
    ensureSettings();
    const existing = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
    if (existing > 0) throw new ApiError(409, 'Cette pharmacie existe deja.', 'TENANT_EXISTS');
    const roleId = (db.prepare("SELECT id FROM roles WHERE code = 'admin'").get() as { id: number } | undefined)?.id;
    if (!roleId) throw new Error('Role admin introuvable.');
    const now = nowLocal();
    db.prepare(
      'INSERT INTO users (username, full_name, email, phone, password_hash, role_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
    ).run(adminUsername, adminName, null, null, hashPassword(adminPassword), roleId, now, now);
    db.prepare(
      "INSERT INTO application_settings (key, value, updated_at) VALUES ('pharmacy_name', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).run(name, now);
  });

  res.status(201).json({ ok: true, slug, login_url: `/login?tenant=${slug}` });
});

export default router;
