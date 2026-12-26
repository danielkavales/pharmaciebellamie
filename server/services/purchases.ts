import { getDb } from '../db/db';
import { PAYMENT_METHODS, type PaymentMethod } from '../config';
import type { SessionUser } from '../security/auth';
import { badRequest, conflict, notFound } from '../utils/errors';
import { nowLocal, todayLocal } from '../utils/time';
import { syncSystemAlerts } from './notifications';
import { nextDailyReference } from './sales';

export interface PurchaseItemInput {
  product_id: number;
  quantity: number;
  unit_cost: number;
}

export interface PurchaseInput {
  supplier_id: number;
  order_date?: string | null;
  expected_date?: string | null;
  notes?: string | null;
  status?: 'draft' | 'ordered';
  items: PurchaseItemInput[];
}

function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

function validateItems(items: PurchaseItemInput[]): { product_id: number; quantity: number; unit_cost: number; subtotal: number }[] {
  if (!Array.isArray(items) || items.length === 0) throw badRequest('La commande doit contenir au moins un produit.');
  const seen = new Set<number>();
  const db = getDb();
  const check = db.prepare('SELECT id, name FROM products WHERE id = ?');
  return items.map((raw) => {
    const productId = Number(raw.product_id);
    const quantity = Number(raw.quantity);
    const unitCost = Number(raw.unit_cost);
    if (!Number.isInteger(productId) || !db.prepare('SELECT id FROM products WHERE id = ?').get(productId)) {
      throw badRequest('Produit invalide dans la commande.');
    }
    if (seen.has(productId)) throw badRequest(`Le produit « ${(check.get(productId) as { name: string }).name} » apparaît plusieurs fois.`);
    seen.add(productId);
    if (!Number.isInteger(quantity) || quantity <= 0) throw badRequest('Chaque quantité commandée doit être un entier positif.');
    if (!Number.isInteger(unitCost) || unitCost < 0) throw badRequest('Chaque prix d’achat doit être un entier positif ou nul.');
    return { product_id: productId, quantity, unit_cost: unitCost, subtotal: quantity * unitCost };
  });
}

export function listPurchases(filters: { status?: string; supplier_id?: number; from?: string; to?: string; search?: string }) {
  const db = getDb();
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (filters.status) {
    where.push('p.status = ?');
    params.push(filters.status);
  }
  if (filters.supplier_id) {
    where.push('p.supplier_id = ?');
    params.push(filters.supplier_id);
  }
  if (filters.from) {
    where.push('date(p.order_date) >= date(?)');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('date(p.order_date) <= date(?)');
    params.push(filters.to);
  }
  if (filters.search) {
    where.push('(p.reference LIKE ? OR s.name LIKE ? OR p.notes LIKE ?)');
    const q = `%${filters.search}%`;
    params.push(q, q, q);
  }
  const rows = db
    .prepare(
      `SELECT p.*, s.name AS supplier_name, u.full_name AS created_by_name,
              (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY p.id DESC
       LIMIT 500`,
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map((r) => ({ ...r, balance: Math.max(0, Number(r.total_amount) - Number(r.amount_paid)) }));
}

export function getPurchaseDetail(id: number) {
  const db = getDb();
  const purchase = db
    .prepare(
      `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.email AS supplier_email, s.address AS supplier_address,
              u.full_name AS created_by_name
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!purchase) throw notFound('Commande introuvable.');
  const items = db
    .prepare(
      `SELECT pi.*, pr.name AS product_name, pr.code AS product_code, pr.dci, pr.form, pr.dosage,
              (pi.quantity_ordered - pi.quantity_received) AS remaining_qty
       FROM purchase_items pi JOIN products pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = ? ORDER BY pi.id`,
    )
    .all(id) as Record<string, unknown>[];
  const receipts = db
    .prepare(
      `SELECT r.*, u.full_name AS received_by_name FROM purchase_receipts r
       LEFT JOIN users u ON u.id = r.received_by WHERE r.purchase_id = ? ORDER BY r.id DESC`,
    )
    .all(id) as Record<string, unknown>[];
  const receiptItems = db.prepare(
    `SELECT ri.*, pr.name AS product_name FROM purchase_receipt_items ri JOIN products pr ON pr.id = ri.product_id WHERE ri.receipt_id = ?`,
  );
  const payments = db
    .prepare(
      `SELECT sp.*, u.full_name AS created_by_name FROM supplier_payments sp
       LEFT JOIN users u ON u.id = sp.created_by WHERE sp.purchase_id = ? ORDER BY sp.id DESC`,
    )
    .all(id);
  return {
    ...purchase,
    balance: Math.max(0, Number(purchase.total_amount) - Number(purchase.amount_paid)),
    items,
    receipts: receipts.map((r) => ({ ...r, items: receiptItems.all(r.id as number) })),
    payments,
  };
}

export function createPurchase(input: PurchaseInput, user: SessionUser) {
  const db = getDb();
  const now = nowLocal();
  const today = todayLocal();
  const supplier = db.prepare('SELECT id, name, active FROM suppliers WHERE id = ?').get(Number(input.supplier_id)) as
    | { id: number; name: string; active: number }
    | undefined;
  if (!supplier) throw badRequest('Fournisseur introuvable.');
  if (!supplier.active) throw conflict('Ce fournisseur est désactivé.');
  const status = input.status === 'ordered' ? 'ordered' : 'draft';
  const orderDate = input.order_date && isDate(input.order_date) ? input.order_date : today;
  const expectedDate = input.expected_date && isDate(input.expected_date) ? input.expected_date : null;
  if (expectedDate && expectedDate < orderDate) throw badRequest("La date d'arrivée prévue ne peut pas précéder la date de commande.");
  const items = validateItems(input.items);
  const total = items.reduce((s, i) => s + i.subtotal, 0);

  const run = db.transaction(() => {
    const reference = nextDailyReference(db, 'purchases', 'reference', 'CMD', today);
    const info = db
      .prepare(
        `INSERT INTO purchases (reference, supplier_id, status, order_date, expected_date, notes, total_amount, amount_paid, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(reference, supplier.id, status, orderDate, expectedDate, (input.notes ?? '').trim().slice(0, 1000) || null, total, user.id, now, now);
    const purchaseId = Number(info.lastInsertRowid);
    const ins = db.prepare('INSERT INTO purchase_items (purchase_id, product_id, quantity_ordered, quantity_received, unit_cost, subtotal) VALUES (?, ?, ?, 0, ?, ?)');
    for (const it of items) ins.run(purchaseId, it.product_id, it.quantity, it.unit_cost, it.subtotal);
    syncSystemAlerts();
    return { id: purchaseId, reference, status, total_amount: total };
  });
  return run();
}

export function updatePurchase(id: number, input: PurchaseInput, user: SessionUser) {
  const db = getDb();
  const now = nowLocal();
  const run = db.transaction(() => {
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as
      | { id: number; status: string; reference: string }
      | undefined;
    if (!purchase) throw notFound('Commande introuvable.');
    if (!['draft', 'ordered'].includes(purchase.status)) throw conflict('Seule une commande brouillon ou envoyée peut être modifiée.');
    const received = (db.prepare('SELECT COALESCE(SUM(quantity_received), 0) AS q FROM purchase_items WHERE purchase_id = ?').get(id) as { q: number }).q;
    if (received > 0) throw conflict('Cette commande a déjà été partiellement réceptionnée et ne peut plus être modifiée.');
    const supplier = db.prepare('SELECT id, active FROM suppliers WHERE id = ?').get(Number(input.supplier_id)) as { id: number; active: number } | undefined;
    if (!supplier) throw badRequest('Fournisseur introuvable.');
    if (!supplier.active) throw conflict('Ce fournisseur est désactivé.');
    const items = validateItems(input.items);
    const total = items.reduce((s, i) => s + i.subtotal, 0);
    const orderDate = input.order_date && isDate(input.order_date) ? input.order_date : todayLocal();
    const expectedDate = input.expected_date && isDate(input.expected_date) ? input.expected_date : null;
    if (expectedDate && expectedDate < orderDate) throw badRequest("La date d'arrivée prévue ne peut pas précéder la date de commande.");
    db.prepare(
      `UPDATE purchases SET supplier_id = ?, order_date = ?, expected_date = ?, notes = ?, total_amount = ?, updated_at = ? WHERE id = ?`,
    ).run(supplier.id, orderDate, expectedDate, (input.notes ?? '').trim().slice(0, 1000) || null, total, now, id);
    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(id);
    const ins = db.prepare('INSERT INTO purchase_items (purchase_id, product_id, quantity_ordered, quantity_received, unit_cost, subtotal) VALUES (?, ?, ?, 0, ?, ?)');
    for (const it of items) ins.run(id, it.product_id, it.quantity, it.unit_cost, it.subtotal);
    syncSystemAlerts();
    return { id, reference: purchase.reference, total_amount: total };
  });
  void user;
  return run();
}

export function sendPurchase(id: number, user: SessionUser) {
  const db = getDb();
  const now = nowLocal();
  const run = db.transaction(() => {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as { id: number; status: string; reference: string } | undefined;
    if (!p) throw notFound('Commande introuvable.');
    if (p.status !== 'draft') throw conflict('Seule une commande brouillon peut être envoyée.');
    db.prepare("UPDATE purchases SET status = 'ordered', updated_at = ? WHERE id = ?").run(now, id);
    syncSystemAlerts();
    return { id, reference: p.reference, status: 'ordered' };
  });
  void user;
  return run();
}

export function cancelPurchase(id: number, reasonInput: string, user: SessionUser) {
  const db = getDb();
  const reason = (reasonInput ?? '').trim();
  if (!reason) throw badRequest("Le motif d'annulation est obligatoire.");
  const now = nowLocal();
  const run = db.transaction(() => {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as { id: number; status: string; reference: string } | undefined;
    if (!p) throw notFound('Commande introuvable.');
    if (p.status === 'cancelled') throw conflict('Cette commande est déjà annulée.');
    if (!['draft', 'ordered'].includes(p.status)) {
      throw conflict('Une commande partiellement ou totalement réceptionnée ne peut pas être annulée.');
    }
    db.prepare("UPDATE purchases SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?").run(now, reason.slice(0, 500), now, id);
    syncSystemAlerts();
    return { id, reference: p.reference, status: 'cancelled' };
  });
  void user;
  return run();
}

export interface ReceiveInput {
  notes?: string | null;
  items: {
    purchase_item_id: number;
    quantity: number;
    batch_number: string;
    manufacture_date?: string | null;
    expiry_date: string;
    unit_cost?: number | null;
  }[];
}

/** Réceptionne tout ou partie d'une commande : crée les lots, met à jour le stock et le statut. */
export function receivePurchase(id: number, input: ReceiveInput, user: SessionUser) {
  const db = getDb();
  const now = nowLocal();
  const today = todayLocal();
  const run = db.transaction(() => {
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as
      | { id: number; reference: string; status: string; supplier_id: number }
      | undefined;
    if (!purchase) throw notFound('Commande introuvable.');
    if (!['ordered', 'partially_received'].includes(purchase.status)) {
      throw conflict('Seule une commande envoyée ou partiellement réceptionnée peut être réceptionnée.');
    }
    if (!Array.isArray(input.items) || input.items.length === 0) throw badRequest('Saisissez au moins une ligne de réception.');
    const seen = new Set<number>();
    const getItem = db.prepare('SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?');
    const lines: {
      itemId: number;
      productId: number;
      quantity: number;
      unitCost: number;
      batchNumber: string;
      expiryDate: string;
      manufactureDate: string | null;
    }[] = [];

    for (const raw of input.items) {
      const itemId = Number(raw.purchase_item_id);
      const qty = Number(raw.quantity);
      if (!Number.isInteger(itemId) || seen.has(itemId)) throw badRequest('Ligne de réception invalide ou en double.');
      seen.add(itemId);
      const item = getItem.get(itemId, id) as
        | { id: number; product_id: number; quantity_ordered: number; quantity_received: number; unit_cost: number }
        | undefined;
      if (!item) throw badRequest('Une ligne de réception n’appartient pas à cette commande.');
      if (!Number.isInteger(qty) || qty <= 0) throw badRequest('Chaque quantité reçue doit être un entier positif.');
      const remaining = item.quantity_ordered - item.quantity_received;
      if (qty > remaining) throw conflict(`Quantité reçue supérieure au reliquat commandé (${remaining} unité(s) max).`);
      const batchNumber = String(raw.batch_number ?? '').trim();
      if (!batchNumber) throw badRequest('Le numéro de lot est obligatoire pour chaque produit reçu.');
      if (batchNumber.length > 60) throw badRequest('Le numéro de lot est trop long.');
      const expiry = String(raw.expiry_date ?? '').trim();
      if (!isDate(expiry)) throw badRequest("La date d'expiration est obligatoire et doit être valide (AAAA-MM-JJ).");
      if (expiry < today) throw badRequest(`Impossible de réceptionner un produit déjà expiré (lot ${batchNumber}, expiration ${expiry}).`);
      const mfg = raw.manufacture_date ? String(raw.manufacture_date).trim() : null;
      if (mfg && !isDate(mfg)) throw badRequest('La date de fabrication est invalide.');
      if (mfg && mfg > expiry) throw badRequest("La date de fabrication ne peut pas être postérieure à la date d'expiration.");
      lines.push({
        itemId,
        productId: item.product_id,
        quantity: qty,
        unitCost: item.unit_cost,
        batchNumber,
        expiryDate: expiry,
        manufactureDate: mfg,
      });
    }

    // Numéro de bon de réception (séquence séparée)
    const receiptNumber = nextDailyReference(db, 'purchase_receipts', 'receipt_number', 'REC', today);
    const rcInfo = db
      .prepare('INSERT INTO purchase_receipts (purchase_id, receipt_number, received_by, received_at, notes) VALUES (?, ?, ?, ?, ?)')
      .run(id, receiptNumber, user.id, now, (input.notes ?? '').trim().slice(0, 500) || null);
    const receiptId = Number(rcInfo.lastInsertRowid);

    const findBatch = db.prepare('SELECT * FROM product_batches WHERE product_id = ? AND batch_number = ? AND expiry_date = ?');
    const updBatch = db.prepare(
      `UPDATE product_batches SET quantity_received = quantity_received + ?, quantity_remaining = quantity_remaining + ?,
         purchase_price = ?, supplier_id = ?, purchase_id = COALESCE(purchase_id, ?) WHERE id = ?`,
    );
    const insBatch = db.prepare(
      `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, purchase_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insReceiptItem = db.prepare(
      `INSERT INTO purchase_receipt_items (receipt_id, purchase_item_id, product_id, batch_id, batch_number, expiry_date, manufacture_date, quantity, unit_cost)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updPurchaseItem = db.prepare('UPDATE purchase_items SET quantity_received = quantity_received + ? WHERE id = ?');
    // Le coût reçu est en CDF : on remet le prix d'origine USD à zéro pour garder les deux valeurs cohérentes.
    const updProduct = db.prepare("UPDATE products SET purchase_price = ?, purchase_currency = 'CDF', purchase_price_fx = 0, supplier_id = ?, updated_at = ? WHERE id = ?");
    const insMove = db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'purchase', ?, ?, ?, 'purchase_receipt', ?, ?, ?)`,
    );

    for (const l of lines) {
      const existing = findBatch.get(l.productId, l.batchNumber, l.expiryDate) as { id: number } | undefined;
      let batchId: number;
      if (existing) {
        batchId = existing.id;
        updBatch.run(l.quantity, l.quantity, l.unitCost, purchase.supplier_id, id, batchId);
      } else {
        const info = insBatch.run(l.productId, l.batchNumber, l.manufactureDate, l.expiryDate, l.quantity, l.quantity, l.unitCost, purchase.supplier_id, id, now);
        batchId = Number(info.lastInsertRowid);
      }
      insReceiptItem.run(receiptId, l.itemId, l.productId, batchId, l.batchNumber, l.expiryDate, l.manufactureDate, l.quantity, l.unitCost);
      updPurchaseItem.run(l.quantity, l.itemId);
      updProduct.run(l.unitCost, purchase.supplier_id, now, l.productId);
      insMove.run(l.productId, batchId, l.quantity, l.unitCost, `Réception ${receiptNumber} — commande ${purchase.reference}`, receiptId, user.id, now);
    }

    const pending = (db.prepare('SELECT COUNT(*) AS c FROM purchase_items WHERE purchase_id = ? AND quantity_received < quantity_ordered').get(id) as { c: number }).c;
    const newStatus = pending === 0 ? 'received' : 'partially_received';
    db.prepare('UPDATE purchases SET status = ?, updated_at = ?, received_at = CASE WHEN ? = \'received\' THEN ? ELSE received_at END WHERE id = ?').run(
      newStatus,
      now,
      newStatus,
      now,
      id,
    );
    syncSystemAlerts();
    return { receipt_id: receiptId, receipt_number: receiptNumber, status: newStatus, purchase_reference: purchase.reference };
  });
  return run();
}

export interface SupplierPaymentInput {
  amount: number;
  payment_method: PaymentMethod;
  reference?: string | null;
  payment_date?: string | null;
  note?: string | null;
}

/** Enregistre un paiement (total ou partiel) sur une commande et l'impute à la caisse si espèces. */
export function addSupplierPayment(purchaseId: number, input: SupplierPaymentInput, user: SessionUser) {
  const db = getDb();
  const now = nowLocal();
  const today = todayLocal();
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest('Le montant du paiement doit être un entier positif.');
  if (!PAYMENT_METHODS.includes(input.payment_method)) throw badRequest('Mode de paiement invalide.');
  const paymentDate = input.payment_date && isDate(input.payment_date) ? input.payment_date : today;

  const run = db.transaction(() => {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
      | { id: number; reference: string; supplier_id: number; status: string; total_amount: number; amount_paid: number }
      | undefined;
    if (!p) throw notFound('Commande introuvable.');
    if (!['ordered', 'partially_received', 'received'].includes(p.status)) {
      throw conflict('Un paiement ne peut être enregistré que sur une commande envoyée ou réceptionnée.');
    }
    const balance = p.total_amount - p.amount_paid;
    if (balance <= 0) throw conflict('Cette commande est déjà entièrement payée.');
    if (amount > balance) throw conflict(`Le montant dépasse le solde restant dû (${balance.toLocaleString('fr-FR')} CDF).`);

    db.prepare(
      `INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, reference, payment_date, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      p.supplier_id,
      purchaseId,
      amount,
      input.payment_method,
      (input.reference ?? '').trim().slice(0, 100) || null,
      paymentDate,
      (input.note ?? '').trim().slice(0, 500) || null,
      user.id,
      now,
    );
    db.prepare('UPDATE purchases SET amount_paid = amount_paid + ?, updated_at = ? WHERE id = ?').run(amount, now, purchaseId);

    let cashMovement = false;
    if (input.payment_method === 'cash') {
      const reg = db.prepare("SELECT id FROM cash_registers WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(user.id) as
        | { id: number }
        | undefined;
      if (reg) {
        db.prepare(
          `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
           VALUES (?, 'out', 'supplier_payment', ?, 'purchase', ?, ?, ?, ?)`,
        ).run(reg.id, amount, purchaseId, `Paiement fournisseur — commande ${p.reference}${input.reference ? ' (réf. ' + input.reference + ')' : ''}`, user.id, now);
        cashMovement = true;
      }
    }
    syncSystemAlerts();
    return {
      purchase_id: purchaseId,
      amount,
      new_amount_paid: p.amount_paid + amount,
      balance: balance - amount,
      cash_movement: cashMovement,
    };
  });
  return run();
}
