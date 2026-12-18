import { Router } from 'express';
import fs from 'node:fs';
import { getDb } from '../db/db';
import { hasPermission, requireAuth, requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { backupFilePath, createBackup, getIntegrityStatus, listBackups, restoreBackup } from '../services/backups';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notifications';
import { getSettings, updateSettings } from '../services/settings';
import { badRequest, notFound } from '../utils/errors';
import { nowLocal } from '../utils/time';

// ============================ PARAMÈTRES ==============================
export const settingsRouter = Router();

settingsRouter.get('/', requireAuth, (_req, res) => {
  res.json({ settings: getSettings() });
});

settingsRouter.put('/', requirePermission('settings.manage'), (req, res) => {
  try {
    const settings = updateSettings(req.body ?? {}, req.user!.id);
    logFromRequest(req, 'Paramètres modifiés', 'Administration', 'settings', null, Object.keys(req.body ?? {}));
    res.json({ settings });
  } catch (err) {
    if (err instanceof Error && !(err as { status?: number }).status) throw badRequest(err.message);
    throw err;
  }
});

// ============================ SAUVEGARDES =============================
export const backupsRouter = Router();

backupsRouter.get('/', requirePermission('backup.manage'), (_req, res) => {
  res.json({ items: listBackups() });
});

backupsRouter.post('/', requirePermission('backup.manage'), async (req, res) => {
  const result = await createBackup('manual', req.user!.id, req.body?.note ? String(req.body.note) : null);
  logFromRequest(req, 'Sauvegarde manuelle', 'Administration', 'backup', result.id, { filename: result.filename, size: result.size });
  res.status(201).json(result);
});

backupsRouter.get('/integrity', requirePermission('backup.manage'), (_req, res) => {
  res.json(getIntegrityStatus());
});

backupsRouter.post('/restore', requirePermission('backup.manage'), async (req, res) => {
  const id = Number(req.body?.id);
  const result = await restoreBackup(id, String(req.body?.confirmation ?? ''), req.user!.id);
  res.clearCookie('pb_session', { path: '/' });
  res.json(result);
});

backupsRouter.get('/:id/download', requirePermission('backup.manage'), (req, res) => {
  const row = getDb().prepare('SELECT * FROM backups WHERE id = ?').get(Number(req.params.id)) as
    | { filename: string; status: string }
    | undefined;
  if (!row) throw notFound('Sauvegarde introuvable.');
  if (row.status !== 'success') throw badRequest('Cette sauvegarde a échoué : aucun fichier à télécharger.');
  const file = backupFilePath(row.filename);
  if (!fs.existsSync(file)) throw notFound('Fichier introuvable sur le disque.');
  res.download(file, row.filename);
});

// ============================ NOTIFICATIONS ===========================
export const notificationsRouter = Router();

notificationsRouter.get('/', requirePermission('notifications.view'), (_req, res) => {
  res.json(listNotifications());
});

notificationsRouter.post('/read-all', requirePermission('notifications.view'), (_req, res) => {
  res.json({ updated: markAllNotificationsRead() });
});

notificationsRouter.post('/:id/read', requirePermission('notifications.view'), (req, res) => {
  const ok = markNotificationRead(Number(req.params.id));
  if (!ok) throw notFound('Notification introuvable.');
  res.json({ ok: true });
});

// ============================ RECHERCHE GLOBALE =======================
export const searchRouter = Router();

searchRouter.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const q = String(req.query.q ?? '').trim();
  const empty = { q, products: [], invoices: [], suppliers: [], purchases: [], users: [], batches: [] };
  if (q.length < 2) {
    res.json(empty);
    return;
  }
  const like = `%${q}%`;
  const today = nowLocal().slice(0, 10);
  const result: Record<string, unknown> = { q };

  result.products = hasPermission(req, 'products.view')
    ? (
        db
          .prepare(
            `SELECT p.id, p.code, p.name, p.dci, p.sale_price, p.active, COALESCE(st.quantity, 0) AS quantity,
                    COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable
             FROM products p LEFT JOIN v_product_stock st ON st.product_id = p.id
             WHERE p.name LIKE ? OR p.dci LIKE ? OR p.code LIKE ? ORDER BY p.active DESC, p.name LIMIT 6`,
          )
          .all(today, like, like, like) as Record<string, unknown>[]
      ).map((p) => ({ ...p, available: Number(p.sellable) > 0, route: `/products?open=${p.id}` }))
    : [];
  result.invoices = hasPermission(req, 'sales.view')
    ? (
        db
          .prepare(
            `SELECT id, invoice_number, reference, created_at, customer_name, total, status FROM sales
             WHERE invoice_number LIKE ? OR reference LIKE ? OR COALESCE(customer_name,'') LIKE ? OR COALESCE(customer_phone,'') LIKE ?
             ORDER BY id DESC LIMIT 6`,
          )
          .all(like, like, like, like) as Record<string, unknown>[]
      ).map((s) => ({ ...s, route: `/sales?open=${s.id}` }))
    : [];
  result.suppliers = hasPermission(req, 'suppliers.view')
    ? (
        db
          .prepare(
            `SELECT s.id, s.name, s.phone, s.email, s.active,
                    COALESCE((SELECT SUM(p.total_amount - p.amount_paid) FROM purchases p WHERE p.supplier_id = s.id AND p.status IN ('ordered','partially_received','received')), 0) AS balance
             FROM suppliers s WHERE s.name LIKE ? OR COALESCE(s.contact_name,'') LIKE ? OR COALESCE(s.phone,'') LIKE ? OR COALESCE(s.tax_id,'') LIKE ? ORDER BY s.name LIMIT 5`,
          )
          .all(like, like, like, like) as Record<string, unknown>[]
      ).map((s) => ({ ...s, route: `/suppliers?open=${s.id}` }))
    : [];
  result.purchases = hasPermission(req, 'purchases.view')
    ? (
        db
          .prepare(
            `SELECT p.id, p.reference, p.status, p.order_date, p.total_amount, s.name AS supplier_name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
             WHERE p.reference LIKE ? OR s.name LIKE ? ORDER BY p.id DESC LIMIT 5`,
          )
          .all(like, like) as Record<string, unknown>[]
      ).map((p) => ({ ...p, route: `/purchases?open=${p.id}` }))
    : [];
  result.users = hasPermission(req, 'users.manage')
    ? (
        db
          .prepare(
            `SELECT u.id, u.username, u.full_name, u.active, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id
             WHERE u.username LIKE ? OR u.full_name LIKE ? ORDER BY u.full_name LIMIT 4`,
          )
          .all(like, like) as Record<string, unknown>[]
      ).map((u) => ({ ...u, route: `/users?search=${encodeURIComponent(String(u.username))}` }))
    : [];
  result.batches = hasPermission(req, 'stock.view') || hasPermission(req, 'products.view')
    ? (
        db
          .prepare(
            `SELECT b.id, b.batch_number, b.expiry_date, b.quantity_remaining, b.product_id, p.name AS product_name
             FROM product_batches b JOIN products p ON p.id = b.product_id WHERE b.batch_number LIKE ? ORDER BY b.expiry_date LIMIT 6`,
          )
          .all(like) as Record<string, unknown>[]
      ).map((b) => ({ ...b, route: `/products?open=${b.product_id}` }))
    : [];

  res.json(result);
});
