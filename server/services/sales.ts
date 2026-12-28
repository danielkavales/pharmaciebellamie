import { getDb } from '../db/db';
import { PAYMENT_METHODS, PAYMENT_LABELS, type PaymentMethod } from '../config';
import { badRequest, conflict, notFound } from '../utils/errors';
import { nowLocal, todayLocal } from '../utils/time';
import type { SessionUser } from '../security/auth';
import { pushNotification, syncSystemAlerts } from './notifications';
import { getSettingNumber } from './settings';

export interface SaleItemInput {
  product_id: number;
  quantity: number;
  /** 'unit' = unité de stock (par défaut), 'plaquette' = une plaquette, 'box' = une boîte (plaquettes_per_box plaquettes). */
  unit?: 'unit' | 'box' | 'plaquette';
}

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  reference?: string | null;
}

export interface CreateSaleInput {
  customer_name?: string | null;
  customer_phone?: string | null;
  items: SaleItemInput[];
  discount_type?: 'percent' | 'amount';
  discount_value?: number;
  payments: PaymentInput[];
  cash_received?: number | null;
  notes?: string | null;
}

export interface CreateSaleResult {
  id: number;
  reference: string;
  invoice_number: string;
  subtotal: number;
  discount_amount: number;
  total: number;
  amount_received: number;
  change_due: number;
  created_at: string;
}

function isPosInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0;
}

/** Génère une référence quotidienne : PREFIX-AAAAMMJJ-0001. */
export function nextDailyReference(
  db: ReturnType<typeof getDb>,
  table: string,
  column: string,
  prefix: string,
  dateStr: string,
): string {
  const compact = dateStr.replace(/-/g, '');
  const like = `${prefix}-${compact}-%`;
  const row = db.prepare(`SELECT ${column} AS ref FROM ${table} WHERE ${column} LIKE ? ORDER BY ${column} DESC LIMIT 1`).get(like) as
    | { ref: string }
    | undefined;
  let next = 1;
  if (row?.ref) {
    const n = Number(row.ref.split('-').pop());
    if (Number.isFinite(n)) next = n + 1;
  }
  return `${prefix}-${compact}-${String(next).padStart(4, '0')}`;
}

function getOpenRegister(db: ReturnType<typeof getDb>, userId?: number): number | null {
  if (userId !== undefined) {
    const mine = db.prepare("SELECT id FROM cash_registers WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(userId) as
      | { id: number }
      | undefined;
    if (mine) return mine.id;
  }
  const any = db.prepare("SELECT id FROM cash_registers WHERE status = 'open' ORDER BY opened_at DESC, id DESC LIMIT 1").get() as
    | { id: number }
    | undefined;
  return any?.id ?? null;
}

/**
 * Valide et enregistre une vente dans une transaction SQL unique.
 * - Alloue les lots en FEFO (expiration la plus proche d'abord)
 * - Refuse les produits expirés ou au stock insuffisant
 * - Contrôle la remise autorisée et l'équilibre des paiements
 * - Diminue le stock, trace les mouvements et alimente la caisse ouverte
 */
export function createSale(
  input: CreateSaleInput,
  seller: SessionUser,
  maxDiscountPercent: number,
  cashRegisterId?: number | null,
  at?: string,
): CreateSaleResult {
  const db = getDb();
  // `at` (horodatage local Kinshasa) est réservé à la génération de données de démonstration.
  const now = at ?? nowLocal();
  const today = at ? at.slice(0, 10) : todayLocal();

  const run = db.transaction((): CreateSaleResult => {
    // 1. Lire les lignes du panier
    const lines: { product_id: number; quantity: number; unit: 'unit' | 'box' | 'plaquette' }[] = [];
    if (!Array.isArray(input.items) || input.items.length === 0) throw badRequest('Le panier est vide.');
    for (const raw of input.items) {
      const pid = Number(raw.product_id);
      const qty = Number(raw.quantity);
      if (!Number.isInteger(pid) || !isPosInt(qty)) throw badRequest('Chaque article doit avoir un produit valide et une quantité entière positive.');
      if (qty > 100000) throw badRequest('Quantité trop élevée.');
      const unit = raw.unit === 'box' ? 'box' : raw.unit === 'plaquette' ? 'plaquette' : 'unit';
      lines.push({ product_id: pid, quantity: qty, unit });
    }

    // 2. Charger les produits et organiser les besoins par produit
    const productStmt = db.prepare('SELECT id, name, sale_price, price_currency, active, plaquettes_per_box FROM products WHERE id = ?');
    // Regroupement par produit en unité de stock : pour un produit vendu à la plaquette, une boîte = plaquettes_per_box plaquettes.
    const grouped = new Map<number, number>();
    for (const line of lines) {
      const p = productStmt.get(line.product_id) as { id: number; name: string; plaquettes_per_box: number } | undefined;
      if (!p) throw notFound(`Produit #${line.product_id} introuvable.`);
      const pack = Number.isInteger(p.plaquettes_per_box) && p.plaquettes_per_box > 1 ? p.plaquettes_per_box : 1;
      if (line.unit === 'box' && pack <= 1) {
        throw badRequest(`« ${p.name} » n’est pas configuré pour la vente par boîte (renseignez le nombre de plaquettes par boîte).`);
      }
      const stockQty = line.unit === 'box' ? line.quantity * pack : line.quantity;
      if (stockQty > 100000) throw badRequest('Quantité trop élevée.');
      grouped.set(line.product_id, (grouped.get(line.product_id) ?? 0) + stockQty);
    }
    const exchangeRate = getSettingNumber('exchange_rate_usd', 2800);
    if (!Number.isInteger(exchangeRate) || exchangeRate <= 0) throw conflict('Taux de change USD invalide dans les paramètres.');
    const batchStmt = db.prepare(
      `SELECT id, batch_number, expiry_date, quantity_remaining, purchase_price
       FROM product_batches
       WHERE product_id = ? AND quantity_remaining > 0 AND expiry_date >= ?
       ORDER BY expiry_date ASC, id ASC`,
    );

    interface Allocation {
      product_id: number;
      product_name: string;
      batch_id: number;
      batch_number: string;
      expiry_date: string;
      quantity: number;
      unit_price: number;
      price_currency: 'CDF' | 'USD';
      unit_price_fx: number;
      cost_unit: number;
      gross_total: number;
    }
    const allocations: Allocation[] = [];
    let subtotal = 0;

    for (const [productId, qty] of grouped) {
      const product = productStmt.get(productId) as
        | { id: number; name: string; sale_price: number; price_currency: 'CDF' | 'USD'; active: number }
        | undefined;
      if (!product) throw notFound(`Produit #${productId} introuvable.`);
      if (!product.active) throw conflict(`Le produit « ${product.name} » est inactif et ne peut pas être vendu.`);
      if (!Number.isInteger(product.sale_price) || product.sale_price < 0) throw conflict(`Prix de vente invalide pour « ${product.name} ».`);
      const currency: 'CDF' | 'USD' = product.price_currency === 'USD' ? 'USD' : 'CDF';
      // Prix fixé en USD : converti en CDF au taux du jour pour la comptabilité et la caisse.
      const unitPrice = currency === 'USD' ? product.sale_price * exchangeRate : product.sale_price;

      const batches = batchStmt.all(productId, today) as {
        id: number;
        batch_number: string;
        expiry_date: string;
        quantity_remaining: number;
        purchase_price: number;
      }[];
      // Les lots expirés peuvent exister : on calcule le stock total pour un message clair
      const totalSellable = batches.reduce((s, b) => s + b.quantity_remaining, 0);
      if (totalSellable < qty) {
        const all = db
          .prepare('SELECT COALESCE(SUM(quantity_remaining), 0) AS q FROM product_batches WHERE product_id = ?')
          .get(productId) as { q: number };
        const expiredPart = all.q - totalSellable;
        const suffix = expiredPart > 0 ? ` (dont ${expiredPart} unité(s) expirée(s), non vendable(s))` : '';
        throw conflict(
          `Stock insuffisant pour « ${product.name} » : ${totalSellable} unité(s) disponible(s)${suffix}, ${qty} demandée(s).`,
          'INSUFFICIENT_STOCK',
          { product_id: productId, available: totalSellable, requested: qty },
        );
      }
      let remaining = qty;
      for (const b of batches) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, b.quantity_remaining);
        allocations.push({
          product_id: productId,
          product_name: product.name,
          batch_id: b.id,
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          quantity: take,
          unit_price: unitPrice,
          price_currency: currency,
          unit_price_fx: product.sale_price,
          cost_unit: b.purchase_price,
          gross_total: take * unitPrice,
        });
        subtotal += take * unitPrice;
        remaining -= take;
      }
    }

    // 3. Remise autorisée
    const discountType: 'percent' | 'amount' = input.discount_type === 'percent' ? 'percent' : 'amount';
    let discountValue = Number(input.discount_value ?? 0);
    if (!Number.isFinite(discountValue) || !Number.isInteger(discountValue) || discountValue < 0) {
      throw badRequest('La remise doit être un nombre entier positif.');
    }
    if (discountValue === 0) {
      // pas de remise
    }
    let discountAmount = 0;
    if (discountValue > 0) {
      if (discountType === 'percent') {
        if (discountValue > 100) throw badRequest('Le pourcentage de remise ne peut pas dépasser 100 %.');
        if (discountValue > maxDiscountPercent) {
          throw conflict(`Remise non autorisée : maximum ${maxDiscountPercent} % pour votre profil.`, 'DISCOUNT_NOT_ALLOWED');
        }
        discountAmount = Math.round((subtotal * discountValue) / 100);
      } else {
        if (discountValue > subtotal) throw badRequest('Le montant de la remise ne peut pas dépasser le sous-total.');
        if (maxDiscountPercent < 100) {
          const maxAmount = Math.floor((subtotal * maxDiscountPercent) / 100);
          if (discountValue > maxAmount) {
            throw conflict(`Remise non autorisée : maximum ${maxDiscountPercent} % (soit ${maxAmount} CDF) pour votre profil.`, 'DISCOUNT_NOT_ALLOWED');
          }
        }
        discountAmount = discountValue;
      }
    }
    if (discountAmount > subtotal) discountAmount = subtotal;
    const total = subtotal - discountAmount;

    // 4. Paiements
    const payments = Array.isArray(input.payments) ? input.payments : [];
    const cleanPayments: { method: PaymentMethod; amount: number; reference: string | null }[] = [];
    for (const p of payments) {
      if (!PAYMENT_METHODS.includes(p.method)) throw badRequest(`Mode de paiement invalide : ${String(p.method)}.`);
      const amt = Number(p.amount);
      if (!Number.isInteger(amt) || amt <= 0) throw badRequest('Chaque paiement doit être un montant entier positif.');
      cleanPayments.push({ method: p.method, amount: amt, reference: p.reference ? String(p.reference).slice(0, 100) : null });
    }
    const paid = cleanPayments.reduce((s, p) => s + p.amount, 0);
    if (total > 0 && cleanPayments.length === 0) throw badRequest('Au moins un paiement est requis.');
    if (paid !== total) throw badRequest(`Le total des paiements (${paid} CDF) doit être égal au montant à payer (${total} CDF).`);

    const cashApplied = cleanPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
    let changeDue = 0;
    if (input.cash_received !== undefined && input.cash_received !== null) {
      const received = Number(input.cash_received);
      if (!Number.isInteger(received) || received < 0) throw badRequest('Le montant reçu doit être un entier positif.');
      if (cashApplied === 0) {
        if (received !== 0) throw badRequest('Un montant en espèces ne peut être reçu que si un paiement en espèces est prévu.');
      } else {
        if (received < cashApplied) throw badRequest('Le montant reçu en espèces est inférieur à la part payée en espèces.');
        changeDue = received - cashApplied;
      }
    }
    const amountReceived = total + changeDue;

    // 5. Client (facultatif)
    const customerName = (input.customer_name ?? '').trim().slice(0, 120) || null;
    const customerPhone = (input.customer_phone ?? '').trim().slice(0, 40) || null;
    let customerId: number | null = null;
    if (customerName || customerPhone) {
      let existing: { id: number } | undefined;
      if (customerPhone) {
        existing = db.prepare('SELECT id FROM customers WHERE phone = ? ORDER BY id LIMIT 1').get(customerPhone) as { id: number } | undefined;
      }
      if (!existing && customerName) {
        existing = db
          .prepare('SELECT id FROM customers WHERE lower(name) = lower(?) AND (phone IS NULL OR phone = ?) ORDER BY id LIMIT 1')
          .get(customerName, customerPhone ?? '') as { id: number } | undefined;
      }
      if (existing) {
        customerId = existing.id;
        db.prepare('UPDATE customers SET name = COALESCE(?, name), phone = COALESCE(?, phone), updated_at = ? WHERE id = ?').run(
          customerName,
          customerPhone,
          now,
          customerId,
        );
      } else {
        const info = db
          .prepare('INSERT INTO customers (name, phone, created_at, updated_at) VALUES (?, ?, ?, ?)')
          .run(customerName ?? customerPhone ?? 'Client', customerPhone, now, now);
        customerId = Number(info.lastInsertRowid);
      }
    }

    // 6. Numéros uniques
    const reference = nextDailyReference(db, 'sales', 'reference', 'VTE', today);
    const invoiceNumber = nextDailyReference(db, 'sales', 'invoice_number', 'FAC', today);

    // 7. Caisse ouverte de l'utilisateur (facultative)
    let registerId: number | null = cashRegisterId ?? null;
    if (registerId) {
      const reg = db.prepare("SELECT id FROM cash_registers WHERE id = ? AND status = 'open'").get(registerId) as { id: number } | undefined;
      if (!reg) registerId = null;
    }
    if (!registerId) {
      const mine = db.prepare("SELECT id FROM cash_registers WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(seller.id) as
        | { id: number }
        | undefined;
      registerId = mine?.id ?? null;
    }

    // 8. Insérer la vente
    const saleInfo = db
      .prepare(
        `INSERT INTO sales (reference, invoice_number, customer_id, customer_name, customer_phone, seller_id, subtotal,
           discount_type, discount_value, discount_amount, total, amount_received, change_due, status, notes, cash_register_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`,
      )
      .run(
        reference,
        invoiceNumber,
        customerId,
        customerName,
        customerPhone,
        seller.id,
        subtotal,
        discountType,
        discountValue,
        discountAmount,
        total,
        amountReceived,
        changeDue,
        (input.notes ?? '').trim().slice(0, 500) || null,
        registerId,
        now,
      );
    const saleId = Number(saleInfo.lastInsertRowid);

    // 9. Lignes de vente avec quote-part de remise
    const allocateDiscount = (gross: number, remainingDiscount: number, remainingGross: number): number => {
      if (remainingDiscount <= 0) return 0;
      if (gross >= remainingGross) return remainingDiscount;
      return Math.min(gross, Math.max(0, Math.round((remainingDiscount * gross) / remainingGross)));
    };
    let remainingDiscount = discountAmount;
    let remainingGross = subtotal;
    const insertItem = db.prepare(
      `INSERT INTO sale_items (sale_id, product_id, product_name, batch_id, batch_number, expiry_date, quantity,
         unit_price, price_currency, unit_price_fx, cost_unit, gross_total, discount_share, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const decBatch = db.prepare('UPDATE product_batches SET quantity_remaining = quantity_remaining - ? WHERE id = ? AND quantity_remaining >= ?');
    const insertMovement = db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'sale', ?, ?, ?, 'sale', ?, ?, ?)`,
    );

    for (const a of allocations) {
      const share = allocateDiscount(a.gross_total, remainingDiscount, remainingGross);
      remainingDiscount -= share;
      remainingGross -= a.gross_total;
      const lineTotal = a.gross_total - share;
      insertItem.run(
        saleId,
        a.product_id,
        a.product_name,
        a.batch_id,
        a.batch_number,
        a.expiry_date,
        a.quantity,
        a.unit_price,
        a.price_currency,
        a.unit_price_fx,
        a.cost_unit,
        a.gross_total,
        share,
        lineTotal,
      );
      const upd = decBatch.run(a.quantity, a.batch_id, a.quantity);
      if (upd.changes !== 1) {
        throw conflict(`Stock insuffisant pour « ${a.product_name} » (lot ${a.batch_number}).`, 'INSUFFICIENT_STOCK');
      }
      insertMovement.run(a.product_id, a.batch_id, -a.quantity, a.cost_unit, `Vente ${reference}`, saleId, seller.id, now);
    }

    // 10. Paiements et mouvements de caisse
    const insertPayment = db.prepare('INSERT INTO payments (sale_id, method, amount, reference, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const p of cleanPayments) insertPayment.run(saleId, p.method, p.amount, p.reference, now);

    if (registerId && cashApplied > 0) {
      db.prepare(
        `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
         VALUES (?, 'in', 'sale', ?, 'sale', ?, ?, ?, ?)`,
      ).run(registerId, cashApplied, saleId, `Encaissement vente ${reference}`, seller.id, now);
    }

    syncSystemAlerts();

    return {
      id: saleId,
      reference,
      invoice_number: invoiceNumber,
      subtotal,
      discount_amount: discountAmount,
      total,
      amount_received: amountReceived,
      change_due: changeDue,
      created_at: now,
    };
  });

  return run();
}

export function getSaleDetail(id: number) {
  const db = getDb();
  const sale = db
    .prepare(
      `SELECT s.*, u.full_name AS seller_name, u.username AS seller_username,
              cu.full_name AS cancelled_by_name
       FROM sales s
       JOIN users u ON u.id = s.seller_id
       LEFT JOIN users cu ON cu.id = s.cancelled_by
       WHERE s.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!sale) throw notFound('Vente introuvable.');
  const items = db
    .prepare(
      `SELECT si.*, (si.quantity - si.returned_qty) AS returnable_qty
       FROM sale_items si WHERE si.sale_id = ? ORDER BY si.id`,
    )
    .all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE sale_id = ? ORDER BY id').all(id);
  const returns = db
    .prepare(
      `SELECT r.*, u.full_name AS created_by_name
       FROM returns r LEFT JOIN users u ON u.id = r.created_by
       WHERE r.sale_id = ? ORDER BY r.id DESC`,
    )
    .all(id) as Record<string, unknown>[];
  const returnItemsStmt = db.prepare(
    `SELECT ri.*, p.name AS product_name FROM return_items ri JOIN products p ON p.id = ri.product_id WHERE ri.return_id = ?`,
  );
  return {
    ...sale,
    items,
    payments,
    returns: returns.map((r) => ({ ...r, items: returnItemsStmt.all(r.id as number) })),
  };
}

export interface ReturnInput {
  reason: string;
  refund_method: 'cash' | 'mobile_money' | 'bank_transfer' | 'card' | 'credit';
  restock?: boolean;
  items: { sale_item_id: number; quantity: number }[];
}

/** Enregistre un retour partiel ou total avec remboursement tracé. */
export function createReturn(saleId: number, input: ReturnInput, user: SessionUser) {
  const db = getDb();
  const today = todayLocal();
  const now = nowLocal();
  const reason = (input.reason ?? '').trim();
  if (!reason) throw badRequest('Le motif du retour est obligatoire.');
  const refundMethod = input.refund_method;
  if (!['cash', 'mobile_money', 'bank_transfer', 'card', 'credit'].includes(refundMethod)) throw badRequest('Mode de remboursement invalide.');
  const restock = input.restock !== false;
  if (!Array.isArray(input.items) || input.items.length === 0) throw badRequest('Sélectionnez au moins un article à retourner.');

  const run = db.transaction(() => {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as
      | { id: number; reference: string; status: string; total: number; invoice_number: string }
      | undefined;
    if (!sale) throw notFound('Vente introuvable.');
    if (sale.status === 'cancelled') throw conflict('Cette vente est annulée : aucun retour supplémentaire n’est possible.');
    if (sale.status === 'returned') throw conflict('Tous les articles de cette vente ont déjà été retournés.');

    const getItem = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?');
    const refundedStmt = db.prepare('SELECT COALESCE(SUM(amount), 0) AS refunded FROM return_items WHERE sale_item_id = ?');
    const seen = new Set<number>();
    const lines: {
      sale_item_id: number;
      product_id: number;
      batch_id: number | null;
      batch_number: string | null;
      product_name: string;
      quantity: number;
      amount: number;
      unit_price: number;
      cost_unit: number;
    }[] = [];
    let totalRefund = 0;

    for (const raw of input.items) {
      const itemId = Number(raw.sale_item_id);
      const qty = Number(raw.quantity);
      if (!Number.isInteger(itemId) || !isPosInt(qty)) throw badRequest('Ligne de retour invalide.');
      if (seen.has(itemId)) throw badRequest('Un article est présent plusieurs fois dans le retour.');
      seen.add(itemId);
      const item = getItem.get(itemId, saleId) as
        | {
            id: number;
            product_id: number;
            product_name: string;
            batch_id: number | null;
            batch_number: string | null;
            quantity: number;
            returned_qty: number;
            unit_price: number;
            cost_unit: number;
            line_total: number;
          }
        | undefined;
      if (!item) throw badRequest('Un article retourné n’appartient pas à cette vente.');
      const remaining = item.quantity - item.returned_qty;
      if (qty > remaining) throw conflict(`Quantité retournée supérieure à la quantité restante pour « ${item.product_name} » (${remaining} max).`);
      const already = (refundedStmt.get(itemId) as { refunded: number }).refunded;
      // Quantité totale restante retournée en une fois => on solde le montant exact de la ligne
      const amount = qty === remaining ? item.line_total - already : Math.round((item.line_total * qty) / item.quantity);
      totalRefund += Math.max(0, amount);
      lines.push({
        sale_item_id: itemId,
        product_id: item.product_id,
        batch_id: item.batch_id,
        batch_number: item.batch_number,
        product_name: item.product_name,
        quantity: qty,
        amount: Math.max(0, amount),
        unit_price: item.unit_price,
        cost_unit: item.cost_unit,
      });
    }

    // Caisse ouverte pour un remboursement en espèces
    const registerId = refundMethod === 'cash' ? getOpenRegister(db, user.id) : null;

    const ref = nextDailyReference(db, 'returns', 'reference', 'RET', today);
    const retInfo = db
      .prepare(
        `INSERT INTO returns (reference, sale_id, reason, refund_method, total_amount, restock, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(ref, saleId, reason.slice(0, 500), refundMethod, totalRefund, restock ? 1 : 0, user.id, now);
    const returnId = Number(retInfo.lastInsertRowid);

    const insItem = db.prepare(
      'INSERT INTO return_items (return_id, sale_item_id, product_id, batch_id, quantity, amount, restocked) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const updSaleItem = db.prepare('UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?');
    const updBatch = db.prepare('UPDATE product_batches SET quantity_remaining = quantity_remaining + ? WHERE id = ?');
    const insMove = db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'return', ?, ?, ?, 'return', ?, ?, ?)`,
    );

    for (const l of lines) {
      insItem.run(returnId, l.sale_item_id, l.product_id, l.batch_id, l.quantity, l.amount, restock && l.batch_id ? 1 : 0);
      updSaleItem.run(l.quantity, l.sale_item_id);
      if (restock && l.batch_id) {
        const upd = updBatch.run(l.quantity, l.batch_id);
        if (upd.changes === 1) {
          insMove.run(l.product_id, l.batch_id, l.quantity, l.cost_unit, `Retour ${ref} — vente ${sale.reference} : ${reason}`.slice(0, 300), returnId, user.id, now);
        }
      }
    }

    // Statut de la vente
    const totals = db
      .prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN returned_qty >= quantity THEN 1 ELSE 0 END) AS done FROM sale_items WHERE sale_id = ?')
      .get(saleId) as { total: number; done: number };
    const newStatus = totals.done >= totals.total ? 'returned' : 'partially_returned';
    db.prepare('UPDATE sales SET status = ? WHERE id = ?').run(newStatus, saleId);

    if (registerId && refundMethod === 'cash' && totalRefund > 0) {
      db.prepare(
        `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
         VALUES (?, 'out', 'refund', ?, 'return', ?, ?, ?, ?)`,
      ).run(registerId, totalRefund, returnId, `Remboursement retour ${ref} — vente ${sale.reference}`, user.id, now);
    }

    pushNotification({
      type: 'return',
      title: 'Retour de marchandises enregistré',
      message: `Retour ${ref} sur la vente ${sale.reference} : ${totalRefund.toLocaleString('fr-FR')} CDF remboursés (${PAYMENT_LABELS[refundMethod]}).`,
      severity: 'info',
      link: '/sales',
    });
    syncSystemAlerts();

    return { id: returnId, reference: ref, sale_id: saleId, total_amount: totalRefund, refund_method: refundMethod, new_status: newStatus, items: lines };
  });

  return run();
}

/** Annule une vente complète : remise en stock et sortie de caisse tracées. */
export function cancelSale(saleId: number, reasonInput: string, user: SessionUser) {
  const db = getDb();
  const reason = (reasonInput ?? '').trim();
  if (!reason) throw badRequest("Le motif d'annulation est obligatoire.");
  const now = nowLocal();

  const run = db.transaction(() => {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as
      | { id: number; reference: string; invoice_number: string; status: string; total: number }
      | undefined;
    if (!sale) throw notFound('Vente introuvable.');
    if (sale.status === 'cancelled') throw conflict('Cette vente est déjà annulée.');
    if (sale.status === 'partially_returned' || sale.status === 'returned') {
      throw conflict('Cette vente comporte déjà des retours : gérez le reste par un retour, pas par une annulation.');
    }

    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as
      | {
          id: number;
          product_id: number;
          batch_id: number | null;
          quantity: number;
          cost_unit: number;
          batch_number: string | null;
          product_name: string;
        }[];
    const updBatch = db.prepare('UPDATE product_batches SET quantity_remaining = quantity_remaining + ? WHERE id = ?');
    const insMove = db.prepare(
      `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
       VALUES (?, ?, 'cancellation', ?, ?, ?, 'sale', ?, ?, ?)`,
    );
    for (const it of items) {
      if (it.batch_id) {
        const upd = updBatch.run(it.quantity, it.batch_id);
        if (upd.changes !== 1) throw conflict(`Impossible de remettre en stock le lot de « ${it.product_name} » (lot introuvable).`);
        insMove.run(it.product_id, it.batch_id, it.quantity, it.cost_unit, `Annulation vente ${sale.reference} : ${reason}`.slice(0, 300), saleId, user.id, now);
      }
    }

    // Sortie de caisse pour la part payée en espèces
    const cashPaid = (db.prepare("SELECT COALESCE(SUM(amount), 0) AS c FROM payments WHERE sale_id = ? AND method = 'cash'").get(saleId) as { c: number }).c;
    if (cashPaid > 0) {
      const registerId = getOpenRegister(db, user.id);
      if (registerId) {
        db.prepare(
          `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
           VALUES (?, 'out', 'refund', ?, 'sale_cancel', ?, ?, ?, ?)`,
        ).run(registerId, cashPaid, saleId, `Annulation vente ${sale.reference} — remboursement espèces`, user.id, now);
      }
    }

    db.prepare("UPDATE sales SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?").run(now, user.id, reason.slice(0, 500), saleId);

    pushNotification({
      type: 'sale_cancelled',
      title: 'Vente annulée',
      message: `La vente ${sale.reference} (${sale.total.toLocaleString('fr-FR')} CDF) a été annulée par ${user.full_name}. Motif : ${reason}`,
      severity: 'warning',
      link: '/sales',
    });
    syncSystemAlerts();
    return { id: saleId, reference: sale.reference, status: 'cancelled', cash_reversed: cashPaid };
  });

  return run();
}
