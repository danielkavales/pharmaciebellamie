import { Router } from 'express';
import { getDb } from '../db/db';
import { requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import {
  autoProductCode,
  findDuplicates,
  stockStatus,
  validateProductPayload,
  type ProductFields,
} from '../services/products';
import { badRequest, conflict, notFound } from '../utils/errors';
import { addDays, nowLocal, todayLocal } from '../utils/time';

const router = Router();

router.get('/meta', requirePermission('products.view'), (_req, res) => {
  const db = getDb();
  const categories = db.prepare('SELECT id, name FROM categories ORDER BY name').all();
  const suppliers = db.prepare('SELECT id, name, active FROM suppliers ORDER BY name').all();
  const manufacturers = (db.prepare("SELECT DISTINCT manufacturer FROM products WHERE manufacturer IS NOT NULL AND manufacturer <> '' ORDER BY manufacturer").all() as { manufacturer: string }[]).map((r) => r.manufacturer);
  const forms = (db.prepare("SELECT DISTINCT form FROM products WHERE form IS NOT NULL AND form <> '' ORDER BY form").all() as { form: string }[]).map((r) => r.form);
  res.json({ categories, suppliers, manufacturers, forms });
});

router.get('/check-duplicate', requirePermission('products.view'), (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const excludeId = q.exclude_id ? Number(q.exclude_id) : undefined;
  res.json({ duplicates: findDuplicates({ name: q.name, dci: q.dci, dosage: q.dosage, form: q.form }, excludeId) });
});

// ------------------------- Liste des produits ------------------------
router.get('/', requirePermission('products.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const today = todayLocal();
  const expiryLimit = addDays(today, 90);
  const where: string[] = [];
  const params: unknown[] = [];

  const status = q.status ?? 'active';
  if (status !== 'all') {
    where.push('p.active = ?');
    params.push(status === 'inactive' ? 0 : 1);
  }
  if (q.search) {
    const like = `%${q.search}%`;
    where.push('(p.name LIKE ? OR p.dci LIKE ? OR p.code LIKE ? OR p.manufacturer LIKE ? OR EXISTS (SELECT 1 FROM product_batches b WHERE b.product_id = p.id AND b.batch_number LIKE ?))');
    params.push(like, like, like, like, like);
  }
  if (q.category_id) {
    where.push('p.category_id = ?');
    params.push(Number(q.category_id));
  }
  if (q.supplier_id) {
    where.push('p.supplier_id = ?');
    params.push(Number(q.supplier_id));
  }
  if (q.manufacturer) {
    where.push('p.manufacturer = ?');
    params.push(q.manufacturer);
  }
  if (q.availability === 'available') {
    where.push('COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) > 0');
    params.push(today);
  } else if (q.availability === 'out') {
    where.push('COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) = 0');
    params.push(today);
  } else if (q.availability === 'low') {
    where.push('COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) > 0 AND COALESCE(st.quantity, 0) <= p.min_stock');
    params.push(today);
  } else if (q.availability === 'expired') {
    where.push('EXISTS (SELECT 1 FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date < ?)');
    params.push(today);
  } else if (q.availability === 'expiring') {
    where.push('EXISTS (SELECT 1 FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ? AND b.expiry_date <= ?)');
    params.push(today, expiryLimit);
  }

  const whereSql = where.length ? where.join(' AND ') : '1=1';
  const rows = db
    .prepare(
      `SELECT p.*, c.name AS category_name, s.name AS supplier_name,
              COALESCE(st.quantity, 0) AS quantity,
              COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable,
              st.nearest_expiry, COALESCE(st.active_batches, 0) AS active_batches,
              (SELECT MIN(b.expiry_date) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?) AS next_expiry,
              (SELECT COUNT(*) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date < ?) AS expired_batches
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN v_product_stock st ON st.product_id = p.id
       WHERE ${whereSql}
       ORDER BY p.name COLLATE NOCASE LIMIT 1000`,
    )
    .all(today, today, today, ...params) as Record<string, unknown>[];

  res.json({
    items: rows.map((r) => ({ ...r, stock_status: stockStatus(Number(r.sellable), Number(r.quantity), Number(r.min_stock)) })),
    total: rows.length,
  });
});

// ------------------------- Détail d'un produit -----------------------
router.get('/:id', requirePermission('products.view'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const today = todayLocal();
  const product = db
    .prepare(
      `SELECT p.*, c.name AS category_name, s.name AS supplier_name,
              COALESCE(st.quantity, 0) AS quantity,
              COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable,
              st.nearest_expiry, COALESCE(st.active_batches, 0) AS active_batches
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN v_product_stock st ON st.product_id = p.id WHERE p.id = ?`,
    )
    .get(today, id) as Record<string, unknown> | undefined;
  if (!product) throw notFound('Produit introuvable.');
  const batches = (
    db
      .prepare(
        `SELECT b.*, s.name AS supplier_name,
                CASE WHEN b.quantity_remaining = 0 THEN 'empty' WHEN b.expiry_date < ? THEN 'expired'
                     WHEN b.expiry_date <= ? THEN 'expiring' ELSE 'ok' END AS status
         FROM product_batches b LEFT JOIN suppliers s ON s.id = b.supplier_id
         WHERE b.product_id = ? ORDER BY (b.quantity_remaining = 0), b.expiry_date ASC`,
      )
      .all(today, addDays(today, 90), id) as Record<string, unknown>[]
  ).map((b) => ({
    ...b,
    days_to_expiry: Math.round((new Date(String(b.expiry_date) + 'T00:00:00Z').getTime() - new Date(today + 'T00:00:00Z').getTime()) / 86400000),
  }));
  const purchases = db
    .prepare(
      `SELECT pu.id, pu.reference, pu.order_date, pu.status, pu.received_at, pi.quantity_ordered, pi.quantity_received, pi.unit_cost, pi.subtotal, s.name AS supplier_name
       FROM purchase_items pi JOIN purchases pu ON pu.id = pi.purchase_id JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pi.product_id = ? ORDER BY pu.id DESC LIMIT 25`,
    )
    .all(id);
  const sales = db
    .prepare(
      `SELECT s.id, s.reference, s.invoice_number, s.created_at, si.quantity, si.unit_price, si.line_total, s.status, u.full_name AS seller_name
       FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN users u ON u.id = s.seller_id
       WHERE si.product_id = ? ORDER BY s.id DESC LIMIT 30`,
    )
    .all(id);
  const stats = db
    .prepare(
      `SELECT COALESCE(SUM(si.quantity), 0) AS sold_qty, COALESCE(SUM(si.line_total), 0) AS sold_revenue, COALESCE(SUM(si.quantity * si.cost_unit), 0) AS sold_cost
       FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = ? AND s.status <> 'cancelled'`,
    )
    .get(id);
  res.json({
    product: { ...product, stock_status: stockStatus(Number(product.sellable), Number(product.quantity), Number(product.min_stock)) },
    batches,
    purchases,
    sales,
    stats,
  });
});

// ------------------------- Créer un produit --------------------------
function validateInitialBatch(b: NonNullable<ProductFields['initial_batch']>, today: string) {
  const qty = Number(b.quantity ?? 0);
  if (!Number.isInteger(qty) || qty < 0) throw badRequest('La quantité initiale doit être un entier positif.');
  if (qty === 0) return null;
  const lot = String(b.batch_number ?? '').trim();
  const expiry = String(b.expiry_date ?? '').trim();
  if (!lot) throw badRequest('Le numéro de lot est obligatoire pour le stock initial.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) throw badRequest("La date d'expiration est obligatoire pour le stock initial.");
  if (expiry < today) throw badRequest("Impossible d'ajouter un lot déjà expiré. Corrigez la date d'expiration.");
  const mfg = b.manufacture_date ? String(b.manufacture_date).trim() : null;
  if (mfg && mfg > expiry) throw badRequest("La date de fabrication ne peut pas être postérieure à la date d'expiration.");
  return { lot, expiry, mfg, qty };
}

router.post('/', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const body = (req.body ?? {}) as ProductFields;
  const f = validateProductPayload(body);
  const today = todayLocal();
  const now = nowLocal();
  const initial = validateInitialBatch(body.initial_batch ?? {}, today);
  const dup = findDuplicates(f);
  if (dup.length && body.allow_duplicate !== true) {
    throw conflict(`Doublon probable : « ${dup[0].name} » (${dup[0].code}) — ${dup[0].reason}. Confirmez pour créer malgré tout.`, 'DUPLICATE_PRODUCT', { duplicates: dup });
  }
  let code = f.code;
  if (code) {
    if (db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE').get(code)) throw conflict(`Le code produit « ${code} » existe déjà.`, 'DUPLICATE_CODE');
  } else code = autoProductCode();

  const run = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO products (code, name, dci, category_id, form, dosage, packaging_unit, plaquettes_per_box, manufacturer, country, purchase_price, purchase_currency, purchase_price_fx, sale_price, price_currency, min_stock, supplier_id, description, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(code, f.name, f.dci, f.category_id, f.form, f.dosage, f.packaging_unit, f.plaquettes_per_box, f.manufacturer, f.country, f.purchase_price, f.purchase_currency, f.purchase_price_fx, f.sale_price, f.price_currency, f.min_stock, f.supplier_id, f.description, f.active, now, now);
    const id = Number(info.lastInsertRowid);
    if (initial) {
      const b = db
        .prepare(
          `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, initial.lot, initial.mfg, initial.expiry, initial.qty, initial.qty, f.purchase_price, f.supplier_id, now);
      db.prepare(
        `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
         VALUES (?, ?, 'initial', ?, ?, 'Stock initial à la création du produit', 'product', ?, ?, ?)`,
      ).run(id, Number(b.lastInsertRowid), initial.qty, f.purchase_price, id, req.user!.id, now);
    }
    return id;
  });
  const id = run();
  logFromRequest(req, 'Produit créé', 'Produits', 'product', id, { code, name: f.name });
  res.status(201).json({ ...f, id });
});

// ------------------------- Modifier un produit -----------------------
router.put('/:id', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as { id: number; code: string } | undefined;
  if (!existing) throw notFound('Produit introuvable.');
  const body = (req.body ?? {}) as ProductFields;
  const f = validateProductPayload(body);
  const code = f.code ?? existing.code;
  if (db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE AND id <> ?').get(code, id)) throw conflict(`Le code produit « ${code} » existe déjà.`, 'DUPLICATE_CODE');
  const dup = findDuplicates(f, id);
  if (dup.length && body.allow_duplicate !== true) {
    throw conflict(`Doublon probable : « ${dup[0].name} » (${dup[0].code}) — ${dup[0].reason}. Confirmez pour enregistrer malgré tout.`, 'DUPLICATE_PRODUCT', { duplicates: dup });
  }
  db.prepare(
    `UPDATE products SET code = ?, name = ?, dci = ?, category_id = ?, form = ?, dosage = ?, packaging_unit = ?, plaquettes_per_box = ?, manufacturer = ?, country = ?,
       purchase_price = ?, purchase_currency = ?, purchase_price_fx = ?, sale_price = ?, price_currency = ?, min_stock = ?, supplier_id = ?, description = ?, active = ?, updated_at = ? WHERE id = ?`,
  ).run(code, f.name, f.dci, f.category_id, f.form, f.dosage, f.packaging_unit, f.plaquettes_per_box, f.manufacturer, f.country, f.purchase_price, f.purchase_currency, f.purchase_price_fx, f.sale_price, f.price_currency, f.min_stock, f.supplier_id, f.description, f.active, nowLocal(), id);
  logFromRequest(req, 'Produit modifié', 'Produits', 'product', id, { code, name: f.name, active: f.active });
  res.json({ ...f, id });
});

// ------------------------- Désactiver / supprimer --------------------
router.delete('/:id', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const product = db.prepare('SELECT id, code, name, active FROM products WHERE id = ?').get(id) as
    | { id: number; code: string; name: string; active: number }
    | undefined;
  if (!product) throw notFound('Produit introuvable.');
  if (req.query.mode !== 'hard') {
    db.prepare('UPDATE products SET active = 0, updated_at = ? WHERE id = ?').run(nowLocal(), id);
    logFromRequest(req, 'Produit désactivé', 'Produits', 'product', id, { code: product.code, name: product.name });
    res.json({ id, mode: 'deactivate', message: 'Produit désactivé. Il reste consultable dans l’historique.' });
    return;
  }
  if (!req.user!.permissions.includes('products.delete')) throw conflict("Vous n'avez pas le droit de supprimer définitivement un produit.");
  const refs = [
    (db.prepare('SELECT COUNT(*) AS c FROM sale_items WHERE product_id = ?').get(id) as { c: number }).c,
    (db.prepare('SELECT COUNT(*) AS c FROM purchase_items WHERE product_id = ?').get(id) as { c: number }).c,
    (db.prepare('SELECT COUNT(*) AS c FROM stock_movements WHERE product_id = ?').get(id) as { c: number }).c,
    (db.prepare('SELECT COUNT(*) AS c FROM return_items WHERE product_id = ?').get(id) as { c: number }).c,
    (db.prepare('SELECT COUNT(*) AS c FROM stock_adjustments WHERE product_id = ?').get(id) as { c: number }).c,
  ];
  if (refs.some((c) => c > 0)) throw conflict('Ce produit possède un historique (ventes, achats ou mouvements) : la suppression définitive est interdite. Désactivez-le à la place.', 'HAS_HISTORY');
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  logFromRequest(req, 'Produit supprimé', 'Produits', 'product', id, { code: product.code, name: product.name });
  res.json({ id, mode: 'delete', message: 'Produit supprimé définitivement.' });
});

export default router;
