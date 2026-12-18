import { Router } from 'express';
import { getDb } from '../db/db';
import { requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { badRequest, conflict, notFound } from '../utils/errors';
import { nowLocal } from '../utils/time';

const router = Router();

const SEL = `SELECT s.*,
  (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id AND p.status <> 'cancelled') AS orders_count,
  COALESCE((SELECT SUM(p.total_amount) FROM purchases p WHERE p.supplier_id = s.id AND p.status IN ('ordered','partially_received','received')), 0) AS total_purchases,
  COALESCE((SELECT SUM(p.amount_paid) FROM purchases p WHERE p.supplier_id = s.id AND p.status IN ('ordered','partially_received','received')), 0) AS total_paid,
  COALESCE((SELECT SUM(p.total_amount - p.amount_paid) FROM purchases p WHERE p.supplier_id = s.id AND p.status IN ('ordered','partially_received','received')), 0) AS balance,
  (SELECT COUNT(*) FROM products pr WHERE pr.supplier_id = s.id) AS products_count,
  (SELECT MAX(p.order_date) FROM purchases p WHERE p.supplier_id = s.id) AS last_order_date
  FROM suppliers s`;

router.get('/', requirePermission('suppliers.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = [];
  const params: unknown[] = [];
  const status = q.status ?? 'active';
  if (status !== 'all') {
    where.push('s.active = ?');
    params.push(status === 'inactive' ? 0 : 1);
  }
  if (q.search) {
    const like = `%${q.search}%`;
    where.push("(s.name LIKE ? OR COALESCE(s.contact_name,'') LIKE ? OR COALESCE(s.phone,'') LIKE ? OR COALESCE(s.email,'') LIKE ? OR COALESCE(s.tax_id,'') LIKE ?)");
    params.push(like, like, like, like, like);
  }
  const items = db.prepare(`${SEL} WHERE ${where.length ? where.join(' AND ') : '1=1'} ORDER BY s.name COLLATE NOCASE`).all(...params);
  const all = db.prepare(`${SEL} WHERE s.active = 1`).all() as { balance: number; total_purchases: number }[];
  res.json({
    items,
    summary: { suppliers: all.length, total_debt: all.reduce((s, x) => s + x.balance, 0), total_purchases: all.reduce((s, x) => s + x.total_purchases, 0) },
  });
});

router.get('/:id', requirePermission('suppliers.view'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const supplier = db.prepare(`${SEL} WHERE s.id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!supplier) throw notFound('Fournisseur introuvable.');
  const purchases = db.prepare('SELECT p.* FROM purchases p WHERE p.supplier_id = ? ORDER BY p.id DESC LIMIT 100').all(id);
  const payments = db.prepare(
    `SELECT sp.*, p.reference AS purchase_reference, u.full_name AS created_by_name FROM supplier_payments sp
     LEFT JOIN purchases p ON p.id = sp.purchase_id LEFT JOIN users u ON u.id = sp.created_by WHERE sp.supplier_id = ? ORDER BY sp.id DESC LIMIT 100`,
  ).all(id);
  const products = db.prepare(
    `SELECT pr.id, pr.code, pr.name, pr.dci, pr.purchase_price, pr.sale_price, pr.active, COALESCE(st.quantity, 0) AS quantity
     FROM products pr LEFT JOIN v_product_stock st ON st.product_id = pr.id WHERE pr.supplier_id = ? ORDER BY pr.name LIMIT 200`,
  ).all(id);
  const delivery = db.prepare(
    `SELECT COUNT(*) AS received_count, AVG(julianday(date(received_at)) - julianday(date(order_date))) AS avg_days FROM purchases WHERE supplier_id = ? AND received_at IS NOT NULL`,
  ).get(id);
  res.json({ supplier, purchases, payments, products, delivery });
});

function parseBody(body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim();
  if (!name) throw badRequest("Le nom de l'entreprise est obligatoire.");
  if (name.length > 150) throw badRequest('Le nom est trop long (150 caractères maximum).');
  const email = String(body.email ?? '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Adresse électronique invalide.');
  const rawActive = body.active;
  return {
    name,
    contact_name: String(body.contact_name ?? '').trim().slice(0, 120) || null,
    address: String(body.address ?? '').trim().slice(0, 300) || null,
    phone: String(body.phone ?? '').trim().slice(0, 50) || null,
    email: email.slice(0, 150) || null,
    tax_id: String(body.tax_id ?? '').trim().slice(0, 80) || null,
    notes: String(body.notes ?? '').trim().slice(0, 1000) || null,
    active: rawActive === undefined ? 1 : rawActive === true || rawActive === 1 || rawActive === '1' || rawActive === 'true' ? 1 : 0,
  };
}

router.post('/', requirePermission('suppliers.manage'), (req, res) => {
  const db = getDb();
  const f = parseBody(req.body ?? {});
  if (db.prepare('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE').get(f.name)) throw conflict('Un fournisseur porte déjà ce nom.');
  const now = nowLocal();
  const info = db.prepare(
    `INSERT INTO suppliers (name, contact_name, address, phone, email, tax_id, notes, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(f.name, f.contact_name, f.address, f.phone, f.email, f.tax_id, f.notes, f.active, now, now);
  const id = Number(info.lastInsertRowid);
  logFromRequest(req, 'Fournisseur créé', 'Fournisseurs', 'supplier', id, { name: f.name });
  res.status(201).json({ id, ...f });
});

router.put('/:id', requirePermission('suppliers.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM suppliers WHERE id = ?').get(id)) throw notFound('Fournisseur introuvable.');
  const f = parseBody(req.body ?? {});
  if (db.prepare('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE AND id <> ?').get(f.name, id)) throw conflict('Un autre fournisseur porte déjà ce nom.');
  db.prepare(
    'UPDATE suppliers SET name = ?, contact_name = ?, address = ?, phone = ?, email = ?, tax_id = ?, notes = ?, active = ?, updated_at = ? WHERE id = ?',
  ).run(f.name, f.contact_name, f.address, f.phone, f.email, f.tax_id, f.notes, f.active, nowLocal(), id);
  logFromRequest(req, 'Fournisseur modifié', 'Fournisseurs', 'supplier', id, { name: f.name, active: f.active });
  res.json({ id, ...f });
});

router.delete('/:id', requirePermission('suppliers.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const supplier = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!supplier) throw notFound('Fournisseur introuvable.');
  if (req.query.mode === 'hard') {
    const refs = [
      (db.prepare('SELECT COUNT(*) AS c FROM purchases WHERE supplier_id = ?').get(id) as { c: number }).c,
      (db.prepare('SELECT COUNT(*) AS c FROM supplier_payments WHERE supplier_id = ?').get(id) as { c: number }).c,
      (db.prepare('SELECT COUNT(*) AS c FROM products WHERE supplier_id = ?').get(id) as { c: number }).c,
    ];
    if (refs.some((c) => c > 0)) throw conflict('Ce fournisseur possède un historique : désactivez-le au lieu de le supprimer.', 'HAS_HISTORY');
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
    logFromRequest(req, 'Fournisseur supprimé', 'Fournisseurs', 'supplier', id, { name: supplier.name });
    res.json({ id, mode: 'delete' });
    return;
  }
  db.prepare('UPDATE suppliers SET active = 0, updated_at = ? WHERE id = ?').run(nowLocal(), id);
  logFromRequest(req, 'Fournisseur désactivé', 'Fournisseurs', 'supplier', id, { name: supplier.name });
  res.json({ id, mode: 'deactivate' });
});

export default router;
