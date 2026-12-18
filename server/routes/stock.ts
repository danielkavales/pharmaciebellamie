import { Router } from 'express';
import { getDb } from '../db/db';
import { hasPermission, requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { syncSystemAlerts } from '../services/notifications';
import { nextDailyReference } from '../services/sales';
import { getSettingNumber } from '../services/settings';
import { badRequest, conflict, notFound } from '../utils/errors';
import { addDays, nowLocal, timestampRange, todayLocal } from '../utils/time';

const router = Router();

function batchStatus(expiry: string, today: string, limit: string): 'expired' | 'expiring' | 'ok' {
  if (expiry < today) return 'expired';
  if (expiry <= limit) return 'expiring';
  return 'ok';
}

router.get('/overview', requirePermission('stock.view'), (_req, res) => {
  const db = getDb();
  const today = todayLocal();
  const expiryDays = getSettingNumber('expiry_alert_days', 90);
  const limit = addDays(today, expiryDays);
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN b.quantity_remaining > 0 THEN b.quantity_remaining * b.purchase_price ELSE 0 END), 0) AS purchase_value,
              COALESCE(SUM(CASE WHEN b.quantity_remaining > 0 THEN b.quantity_remaining * p.sale_price ELSE 0 END), 0) AS sale_value,
              COALESCE(SUM(b.quantity_remaining), 0) AS units,
              COUNT(CASE WHEN b.quantity_remaining > 0 THEN 1 END) AS batches,
              COALESCE(SUM(CASE WHEN b.quantity_remaining > 0 AND b.expiry_date < ? THEN b.quantity_remaining * b.purchase_price ELSE 0 END), 0) AS expired_value
       FROM product_batches b JOIN products p ON p.id = b.product_id`,
    )
    .get(today) as Record<string, number>;
  const products = db
    .prepare(
      `SELECT p.id, p.min_stock, COALESCE(st.quantity, 0) AS quantity,
              COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable
       FROM products p LEFT JOIN v_product_stock st ON st.product_id = p.id WHERE p.active = 1`,
    )
    .all(today) as { id: number; min_stock: number; quantity: number; sellable: number }[];
  const counts = db
    .prepare(
      `SELECT COUNT(CASE WHEN b.expiry_date >= ? AND b.expiry_date <= ? THEN 1 END) AS expiring,
              COUNT(CASE WHEN b.expiry_date < ? THEN 1 END) AS expired
       FROM product_batches b JOIN products p ON p.id = b.product_id WHERE b.quantity_remaining > 0 AND p.active = 1`,
    )
    .get(today, limit, today) as { expiring: number; expired: number };
  res.json({
    ...totals,
    low_stock: products.filter((p) => p.sellable > 0 && p.quantity <= p.min_stock).length,
    out_of_stock: products.filter((p) => p.sellable <= 0).length,
    expiring_batches: counts.expiring,
    expired_batches: counts.expired,
    products_active: products.length,
    expiry_alert_days: expiryDays,
  });
});

router.get('/alerts', requirePermission('stock.view'), (_req, res) => {
  const db = getDb();
  const today = todayLocal();
  const low = db
    .prepare(
      `SELECT p.id, p.code, p.name, p.dci, p.min_stock, c.name AS category_name, s.name AS supplier_name,
              COALESCE(st.quantity, 0) AS quantity,
              COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable,
              st.nearest_expiry
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN v_product_stock st ON st.product_id = p.id
       WHERE p.active = 1 AND COALESCE(st.quantity, 0) <= p.min_stock
       ORDER BY sellable ASC, p.name`,
    )
    .all(today) as { sellable: number }[];
  res.json({
    low_stock: low.filter((p) => p.sellable > 0),
    out_of_stock: low.filter((p) => p.sellable <= 0),
  });
});

router.get('/batches', requirePermission('stock.view'), (req, res) => {
  const db = getDb();
  const today = todayLocal();
  const expiryDays = getSettingNumber('expiry_alert_days', 90);
  const limit = addDays(today, expiryDays);
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['b.quantity_remaining > 0'];
  const params: unknown[] = [];
  if (q.product_id) {
    where.push('b.product_id = ?');
    params.push(Number(q.product_id));
  }
  if (q.search) {
    where.push('(p.name LIKE ? OR p.code LIKE ? OR b.batch_number LIKE ? OR p.dci LIKE ?)');
    const like = `%${q.search}%`;
    params.push(like, like, like, like);
  }
  if (q.status === 'expiring') {
    where.push('b.expiry_date >= ? AND b.expiry_date <= ?');
    params.push(today, limit);
  } else if (q.status === 'expired') {
    where.push('b.expiry_date < ?');
    params.push(today);
  } else if (q.status === 'ok') {
    where.push('b.expiry_date > ?');
    params.push(limit);
  } else if (q.status === 'sellable') {
    where.push('b.expiry_date >= ?');
    params.push(today);
  }
  const rows = db
    .prepare(
      `SELECT b.id, b.product_id, b.batch_number, b.manufacture_date, b.expiry_date, b.quantity_received, b.quantity_remaining,
              b.purchase_price, b.created_at, p.name AS product_name, p.code AS product_code, p.sale_price, p.dci, p.form, p.dosage,
              c.name AS category_name, s.name AS supplier_name
       FROM product_batches b JOIN products p ON p.id = b.product_id
       LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = b.supplier_id
       WHERE ${where.join(' AND ')}
       ORDER BY b.expiry_date ASC, p.name ASC LIMIT 1000`,
    )
    .all(...params) as Record<string, unknown>[];
  res.json({
    today,
    expiry_limit: limit,
    expiry_alert_days: expiryDays,
    items: rows.map((r) => ({
      ...r,
      status: batchStatus(String(r.expiry_date), today, limit),
      days_to_expiry: Math.round((new Date(String(r.expiry_date) + 'T00:00:00Z').getTime() - new Date(today + 'T00:00:00Z').getTime()) / 86400000),
      stock_value: Number(r.quantity_remaining) * Number(r.purchase_price),
    })),
  });
});

router.get('/movements', requirePermission('stock.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  const range = timestampRange('m.created_at', q.from, q.to);
  where.push(range.sql);
  params.push(...range.params);
  if (q.type) {
    where.push('m.type = ?');
    params.push(q.type);
  }
  if (q.product_id) {
    where.push('m.product_id = ?');
    params.push(Number(q.product_id));
  }
  if (q.search) {
    where.push('(p.name LIKE ? OR p.code LIKE ? OR COALESCE(b.batch_number, \'\') LIKE ? OR COALESCE(m.reason, \'\') LIKE ?)');
    const like = `%${q.search}%`;
    params.push(like, like, like, like);
  }
  const limit = Math.min(1000, Math.max(1, Number(q.limit) || 250));
  const rows = db
    .prepare(
      `SELECT m.id, m.product_id, m.batch_id, m.type, m.quantity, m.unit_cost, m.reason, m.reference_type, m.reference_id,
              m.created_at, p.name AS product_name, p.code AS product_code, b.batch_number, b.expiry_date, u.full_name AS user_name
       FROM stock_movements m JOIN products p ON p.id = m.product_id
       LEFT JOIN product_batches b ON b.id = m.batch_id LEFT JOIN users u ON u.id = m.user_id
       WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT ?`,
    )
    .all(...params, limit);
  res.json({ items: rows });
});

router.get('/adjustments', requirePermission('stock.view'), (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  const rows = getDb()
    .prepare(
      `SELECT a.*, p.name AS product_name, p.code AS product_code, b.batch_number, u.full_name AS user_name
       FROM stock_adjustments a JOIN products p ON p.id = a.product_id
       LEFT JOIN product_batches b ON b.id = a.batch_id LEFT JOIN users u ON u.id = a.adjusted_by
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(limit);
  res.json({ items: rows });
});

// ------------------------- Entrée manuelle de lot --------------------
router.post('/batches', requirePermission('stock.adjust'), (req, res) => {
  const db = getDb();
  const b = req.body ?? {};
  const today = todayLocal();
  const now = nowLocal();
  const productId = Number(b.product_id);
  const product = db.prepare('SELECT id, name, purchase_price, supplier_id FROM products WHERE id = ?').get(productId) as
    | { id: number; name: string; purchase_price: number; supplier_id: number | null }
    | undefined;
  if (!product) throw badRequest('Produit introuvable.');
  const lot = String(b.batch_number ?? '').trim();
  if (!lot) throw badRequest('Le numéro de lot est obligatoire.');
  const expiry = String(b.expiry_date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) throw badRequest("La date d'expiration est obligatoire.");
  if (expiry < today) throw badRequest("Impossible d'entrer un lot déjà expiré.");
  const mfg = b.manufacture_date ? String(b.manufacture_date).trim() : null;
  if (mfg && mfg > expiry) throw badRequest("La date de fabrication ne peut pas être postérieure à la date d'expiration.");
  const qty = Number(b.quantity);
  if (!Number.isInteger(qty) || qty <= 0) throw badRequest('La quantité doit être un entier positif.');
  const unitCost = b.purchase_price === undefined || b.purchase_price === null || b.purchase_price === '' ? product.purchase_price : Number(b.purchase_price);
  if (!Number.isInteger(unitCost) || unitCost < 0) throw badRequest("Le prix d'achat doit être un entier positif ou nul.");
  const supplierId = b.supplier_id ? Number(b.supplier_id) : product.supplier_id;
  if (supplierId && !db.prepare('SELECT id FROM suppliers WHERE id = ?').get(supplierId)) throw badRequest('Fournisseur invalide.');

  const run = db.transaction(() => {
    const existing = db.prepare('SELECT id FROM product_batches WHERE product_id = ? AND batch_number = ? AND expiry_date = ?').get(productId, lot, expiry) as
      | { id: number }
      | undefined;
    let batchId: number;
    if (existing) {
      batchId = existing.id;
      db.prepare('UPDATE product_batches SET quantity_received = quantity_received + ?, quantity_remaining = quantity_remaining + ?, purchase_price = ? WHERE id = ?').run(qty, qty, unitCost, batchId);
    } else {
      const info = db
        .prepare(
          `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(productId, lot, mfg, expiry, qty, qty, unitCost, supplierId, now);
      batchId = Number(info.lastInsertRowid);
    }
    db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'entry', ?, ?, ?, 'batch', ?, ?, ?)`,
    ).run(productId, batchId, qty, unitCost, String(b.reason ?? '').trim().slice(0, 300) || 'Entrée de stock manuelle', batchId, req.user!.id, now);
    syncSystemAlerts();
    return batchId;
  });
  const batchId = run();
  logFromRequest(req, 'Entrée de stock', 'Stocks', 'batch', batchId, { product_id: productId, product: product.name, lot, quantity: qty, expiry });
  res.status(201).json({ id: batchId, product_id: productId, batch_number: lot, expiry_date: expiry, quantity: qty, unit_cost: unitCost });
});

// ------------------------- Ajustement de stock -----------------------
router.post('/adjustments', requirePermission('stock.adjust'), (req, res) => {
  const db = getDb();
  const b = req.body ?? {};
  const type = String(b.type ?? '');
  if (!['increase', 'decrease', 'loss', 'damage', 'expired'].includes(type)) throw badRequest('Type d’ajustement invalide.');
  const qty = Number(b.quantity);
  if (!Number.isInteger(qty) || qty <= 0) throw badRequest('La quantité doit être un entier positif.');
  const reason = String(b.reason ?? '').trim();
  if (!reason) throw badRequest('Le motif de l’ajustement est obligatoire.');
  const productId = Number(b.product_id);
  const batchId = Number(b.batch_id);
  const today = todayLocal();
  const now = nowLocal();

  const run = db.transaction(() => {
    const batch = db
      .prepare(
        `SELECT b.id, b.batch_number, b.expiry_date, b.quantity_remaining, b.purchase_price, p.name AS product_name, p.id AS product_id
         FROM product_batches b JOIN products p ON p.id = b.product_id WHERE b.id = ? AND b.product_id = ?`,
      )
      .get(batchId, productId) as
      | { id: number; batch_number: string; expiry_date: string; quantity_remaining: number; purchase_price: number; product_name: string; product_id: number }
      | undefined;
    if (!batch) throw badRequest('Lot introuvable pour ce produit.');
    if (type === 'increase') {
      if (batch.expiry_date < today) throw conflict('Impossible d’augmenter le stock d’un lot déjà expiré.');
      db.prepare('UPDATE product_batches SET quantity_remaining = quantity_remaining + ?, quantity_received = quantity_received + ? WHERE id = ?').run(qty, qty, batch.id);
    } else {
      if (qty > batch.quantity_remaining) throw conflict(`Stock insuffisant dans ce lot : ${batch.quantity_remaining} unité(s) disponible(s).`);
      db.prepare('UPDATE product_batches SET quantity_remaining = quantity_remaining - ? WHERE id = ?').run(qty, batch.id);
    }
    const ref = nextDailyReference(db, 'stock_adjustments', 'reference', 'AJT', today);
    db.prepare(
      `INSERT INTO stock_adjustments (reference, product_id, batch_id, type, quantity, reason, unit_cost, adjusted_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(ref, productId, batch.id, type, qty, reason.slice(0, 500), batch.purchase_price, req.user!.id, now);
    const signed = type === 'increase' ? qty : -qty;
    const movementType = type === 'increase' || type === 'decrease' ? 'adjustment' : 'loss';
    db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'adjustment', (SELECT id FROM stock_adjustments WHERE reference = ?), ?, ?)`,
    ).run(productId, batch.id, movementType, signed, batch.purchase_price, `${reason} (${ref})`.slice(0, 300), ref, req.user!.id, now);
    syncSystemAlerts();
    return { reference: ref, product_name: batch.product_name, batch_number: batch.batch_number, type, quantity: qty, value: qty * batch.purchase_price };
  });
  const result = run();
  logFromRequest(req, 'Ajustement de stock', 'Stocks', 'adjustment', result.reference, result);
  res.status(201).json(result);
});

// ------------------------- Inventaires --------------------------------
function getInventoryDetail(id: number) {
  const db = getDb();
  const inventory = db
    .prepare(
      `SELECT i.*, su.full_name AS started_by_name, cu.full_name AS completed_by_name
       FROM inventories i LEFT JOIN users su ON su.id = i.started_by LEFT JOIN users cu ON cu.id = i.completed_by WHERE i.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!inventory) throw notFound('Inventaire introuvable.');
  const items = db
    .prepare(
      `SELECT ii.*, p.name AS product_name, p.code AS product_code, p.dci, b.batch_number, b.expiry_date
       FROM inventory_items ii JOIN products p ON p.id = ii.product_id JOIN product_batches b ON b.id = ii.batch_id
       WHERE ii.inventory_id = ? ORDER BY p.name COLLATE NOCASE, b.expiry_date`,
    )
    .all(id);
  return { ...inventory, items };
}

router.get('/inventories', requirePermission('stock.view'), (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT i.*, su.full_name AS started_by_name, cu.full_name AS completed_by_name,
              (SELECT COUNT(*) FROM inventory_items ii WHERE ii.inventory_id = i.id) AS item_count,
              (SELECT COUNT(*) FROM inventory_items ii WHERE ii.inventory_id = i.id AND ii.difference IS NOT NULL AND ii.difference <> 0) AS gap_count
       FROM inventories i LEFT JOIN users su ON su.id = i.started_by LEFT JOIN users cu ON cu.id = i.completed_by
       ORDER BY i.id DESC LIMIT 50`,
    )
    .all();
  res.json({ items: rows });
});

router.post('/inventories', requirePermission('stock.inventory'), (req, res) => {
  const db = getDb();
  const today = todayLocal();
  const now = nowLocal();
  const open = db.prepare("SELECT id, reference FROM inventories WHERE status = 'in_progress' ORDER BY id DESC LIMIT 1").get() as
    | { id: number; reference: string }
    | undefined;
  if (open) throw conflict(`Un inventaire est déjà en cours (${open.reference}). Terminez-le ou annulez-le avant d'en démarrer un nouveau.`, 'INVENTORY_OPEN', { id: open.id });
  const run = db.transaction(() => {
    const ref = nextDailyReference(db, 'inventories', 'reference', 'INV', today);
    const info = db
      .prepare("INSERT INTO inventories (reference, status, notes, started_by, started_at) VALUES (?, 'in_progress', ?, ?, ?)")
      .run(ref, String(req.body?.notes ?? '').trim().slice(0, 500) || null, req.user!.id, now);
    const invId = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO inventory_items (inventory_id, product_id, batch_id, theoretical_qty, counted_qty, difference, unit_cost)
       SELECT ?, b.product_id, b.id, b.quantity_remaining, NULL, NULL, b.purchase_price
       FROM product_batches b JOIN products p ON p.id = b.product_id
       WHERE b.quantity_remaining > 0 AND p.active = 1`,
    ).run(invId);
    return invId;
  });
  const id = run();
  logFromRequest(req, 'Inventaire démarré', 'Stocks', 'inventory', id);
  res.status(201).json(getInventoryDetail(id));
});

router.get('/inventories/:id', requirePermission('stock.view'), (req, res) => {
  res.json(getInventoryDetail(Number(req.params.id)));
});

router.put('/inventories/:id/items', requirePermission('stock.inventory'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const inv = db.prepare('SELECT * FROM inventories WHERE id = ?').get(id) as { id: number; status: string; reference: string } | undefined;
  if (!inv) throw notFound('Inventaire introuvable.');
  if (inv.status !== 'in_progress') throw conflict('Cet inventaire est clôturé : les quantités ne peuvent plus être modifiées.');
  const items = req.body?.items;
  if (!Array.isArray(items)) throw badRequest('Liste des comptages manquante.');
  const upd = db.prepare('UPDATE inventory_items SET counted_qty = ?, difference = ? WHERE id = ? AND inventory_id = ?');
  const get = db.prepare('SELECT theoretical_qty FROM inventory_items WHERE id = ? AND inventory_id = ?');
  const run = db.transaction(() => {
    let saved = 0;
    for (const it of items) {
      const itemId = Number(it.id);
      const row = get.get(itemId, id) as { theoretical_qty: number } | undefined;
      if (!row) throw badRequest('Ligne d’inventaire invalide.');
      const raw = it.counted_qty;
      const counted = raw === '' || raw === null || raw === undefined ? null : Number(raw);
      if (counted !== null && (!Number.isInteger(counted) || counted < 0)) throw badRequest('Les quantités comptées doivent être des entiers positifs ou nuls.');
      upd.run(counted, counted === null ? null : counted - row.theoretical_qty, itemId, id);
      saved++;
    }
    return saved;
  });
  const saved = run();
  res.json({ ok: true, saved, ...getInventoryDetail(id) });
});

router.post('/inventories/:id/complete', requirePermission('stock.inventory'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const now = nowLocal();
  const run = db.transaction(() => {
    const inv = db.prepare('SELECT * FROM inventories WHERE id = ?').get(id) as { id: number; status: string; reference: string } | undefined;
    if (!inv) throw notFound('Inventaire introuvable.');
    if (inv.status !== 'in_progress') throw conflict('Cet inventaire est déjà clôturé ou annulé.');
    const items = db
      .prepare(
        `SELECT ii.*, b.quantity_remaining AS current_remaining, b.batch_number, p.name AS product_name
         FROM inventory_items ii JOIN product_batches b ON b.id = ii.batch_id JOIN products p ON p.id = ii.product_id
         WHERE ii.inventory_id = ?`,
      )
      .all(id) as {
      id: number;
      product_id: number;
      batch_id: number;
      theoretical_qty: number;
      counted_qty: number | null;
      unit_cost: number;
      current_remaining: number;
      batch_number: string;
      product_name: string;
    }[];
    const counted = items.filter((i) => i.counted_qty !== null);
    if (counted.length === 0) throw conflict('Aucune quantité comptée : saisissez au moins un comptage avant de clôturer.', 'NOTHING_COUNTED');

    const updBatch = db.prepare('UPDATE product_batches SET quantity_remaining = ? WHERE id = ?');
    const updItem = db.prepare('UPDATE inventory_items SET difference = ? WHERE id = ?');
    const insAdj = db.prepare(
      `INSERT INTO stock_adjustments (reference, product_id, batch_id, type, quantity, reason, unit_cost, adjusted_by, created_at)
       VALUES (?, ?, ?, 'inventory', ?, ?, ?, ?, ?)`,
    );
    const insMove = db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'inventory', ?, ?, ?, 'inventory', ?, ?, ?)`,
    );
    let gaps = 0;
    let surplusQty = 0;
    let shortageQty = 0;
    let surplusValue = 0;
    let shortageValue = 0;
    let adjCount = 0;
    for (const it of counted) {
      // Écart par rapport au comptage théorique figé
      const snapshotDiff = (it.counted_qty as number) - it.theoretical_qty;
      updItem.run(snapshotDiff, it.id);
      // Ajustement réel du stock : cible = quantité comptée
      const delta = (it.counted_qty as number) - it.current_remaining;
      if (delta !== 0) {
        updBatch.run(it.counted_qty, it.batch_id);
        const ref = nextDailyReference(db, 'stock_adjustments', 'reference', 'AJT', now.slice(0, 10));
        insAdj.run(ref, it.product_id, it.batch_id, Math.abs(delta), `Inventaire ${inv.reference} — écart constaté sur le lot ${it.batch_number}`, it.unit_cost, req.user!.id, now);
        insMove.run(it.product_id, it.batch_id, delta, it.unit_cost, `Inventaire ${inv.reference} : ${delta > 0 ? '+' : ''}${delta} unité(s)`, id, req.user!.id, now);
        adjCount++;
      }
      if (snapshotDiff !== 0) {
        gaps++;
        if (snapshotDiff > 0) {
          surplusQty += snapshotDiff;
          surplusValue += snapshotDiff * it.unit_cost;
        } else {
          shortageQty += -snapshotDiff;
          shortageValue += -snapshotDiff * it.unit_cost;
        }
      }
    }
    db.prepare("UPDATE inventories SET status = 'completed', completed_by = ?, completed_at = ? WHERE id = ?").run(req.user!.id, now, id);
    syncSystemAlerts();
    return {
      id,
      reference: inv.reference,
      items_total: items.length,
      items_counted: counted.length,
      gaps,
      adjustments: adjCount,
      surplus_qty: surplusQty,
      shortage_qty: shortageQty,
      surplus_value: surplusValue,
      shortage_value: shortageValue,
    };
  });
  const summary = run();
  logFromRequest(req, 'Inventaire clôturé', 'Stocks', 'inventory', id, summary);
  res.json({ ...summary, inventory: getInventoryDetail(id) });
});

router.post('/inventories/:id/cancel', requirePermission('stock.inventory'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const inv = db.prepare('SELECT id, status, reference FROM inventories WHERE id = ?').get(id) as { id: number; status: string; reference: string } | undefined;
  if (!inv) throw notFound('Inventaire introuvable.');
  if (inv.status !== 'in_progress') throw conflict('Seul un inventaire en cours peut être annulé.');
  db.prepare("UPDATE inventories SET status = 'cancelled', completed_by = ?, completed_at = ? WHERE id = ?").run(req.user!.id, nowLocal(), id);
  logFromRequest(req, 'Inventaire annulé', 'Stocks', 'inventory', id, { reference: inv.reference });
  res.json({ ok: true, id });
});

export default router;
