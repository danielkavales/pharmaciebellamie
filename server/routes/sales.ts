import { Router } from 'express';
import fs from 'node:fs';
import { getDb } from '../db/db';
import { requirePermission, hasPermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { archiveInvoicePdf, getInvoicePdf, invoiceArchivePath } from '../services/pdf';
import { cancelSale, createReturn, createSale, getSaleDetail } from '../services/sales';
import { getSettingNumber } from '../services/settings';
import { badRequest, notFound } from '../utils/errors';
import { nowLocal, timestampRange, todayLocal } from '../utils/time';

const router = Router();

// ------------------------- Liste des ventes -------------------------
router.get('/', requirePermission('sales.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];

  const range = timestampRange('s.created_at', q.from, q.to);
  where.push(range.sql);
  params.push(...range.params);

  if (q.invoice) {
    where.push('(s.invoice_number LIKE ? OR s.reference LIKE ?)');
    params.push(`%${q.invoice}%`, `%${q.invoice}%`);
  }
  if (q.customer) {
    where.push("(COALESCE(s.customer_name, '') LIKE ? OR COALESCE(s.customer_phone, '') LIKE ?)");
    params.push(`%${q.customer}%`, `%${q.customer}%`);
  }
  if (q.seller_id) {
    where.push('s.seller_id = ?');
    params.push(Number(q.seller_id));
  }
  if (q.status) {
    where.push('s.status = ?');
    params.push(q.status);
  }
  if (q.product) {
    where.push('EXISTS (SELECT 1 FROM sale_items si JOIN products p ON p.id = si.product_id WHERE si.sale_id = s.id AND (p.name LIKE ? OR si.product_name LIKE ?))');
    params.push(`%${q.product}%`, `%${q.product}%`);
  }
  if (q.method) {
    where.push('EXISTS (SELECT 1 FROM payments pay WHERE pay.sale_id = s.id AND pay.method = ?)');
    params.push(q.method);
  }

  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 25));
  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM sales s WHERE ${whereSql}`).get(...params) as { c: number }).c;
  const items = db
    .prepare(
      `SELECT s.id, s.reference, s.invoice_number, s.created_at, s.customer_name, s.customer_phone, s.total,
              s.discount_amount, s.status, s.amount_received, s.change_due, u.full_name AS seller_name, s.seller_id,
              (SELECT COALESCE(SUM(si.quantity), 0) FROM sale_items si WHERE si.sale_id = s.id) AS item_count,
              (SELECT GROUP_CONCAT(DISTINCT pay.method) FROM payments pay WHERE pay.sale_id = s.id) AS methods
       FROM sales s JOIN users u ON u.id = s.seller_id
       WHERE ${whereSql}
       ORDER BY s.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, (page - 1) * limit);

  const summary = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN s.total - (SELECT COALESCE(SUM(r.total_amount), 0) FROM returns r WHERE r.sale_id = s.id) ELSE 0 END), 0) AS revenue,
              COUNT(CASE WHEN s.status <> 'cancelled' THEN 1 END) AS count_valid,
              COUNT(CASE WHEN s.status = 'cancelled' THEN 1 END) AS count_cancelled
       FROM sales s WHERE ${whereSql}`,
    )
    .get(...params);

  res.json({ items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), summary });
});

// ------------------------- Enregistrer une vente --------------------
router.post('/', requirePermission('pos.use'), async (req, res) => {
  const user = req.user!;
  const body = req.body ?? {};
  const discountValue = Number(body.discount_value ?? 0);
  let maxDiscountPercent = 0;
  if (discountValue > 0) {
    if (hasPermission(req, 'sales.discount.unlimited')) maxDiscountPercent = 100;
    else if (hasPermission(req, 'sales.discount')) maxDiscountPercent = getSettingNumber('max_discount_percent', 10);
    else maxDiscountPercent = 0;
  }
  const result = createSale(body, user, maxDiscountPercent);
  let archived = false;
  try {
    await archiveInvoicePdf(result.id);
    archived = true;
  } catch (err) {
    console.error('[facture] échec de l’archivage PDF :', err);
  }
  logFromRequest(req, 'Vente enregistrée', 'Ventes', 'sale', result.id, {
    reference: result.reference,
    invoice_number: result.invoice_number,
    total: result.total,
    items: body.items?.length ?? 0,
  });
  res.status(201).json({ ...result, archived });
});

// ------------------------- Métadonnées (filtres) ---------------------
router.get('/meta', requirePermission('sales.view'), (_req, res) => {
  const db = getDb();
  const sellers = db
    .prepare('SELECT DISTINCT u.id, u.full_name FROM users u JOIN sales s ON s.seller_id = u.id ORDER BY u.full_name')
    .all();
  res.json({ sellers });
});

// ------------------------- Détail d'une vente -----------------------
router.get('/:id', requirePermission('sales.view'), (req, res) => {
  res.json(getSaleDetail(Number(req.params.id)));
});

// ------------------------- Annulation ---------------------------------
router.post('/:id/cancel', requirePermission('sales.cancel'), async (req, res) => {
  const id = Number(req.params.id);
  const result = cancelSale(id, String(req.body?.reason ?? ''), req.user!);
  logFromRequest(req, 'Vente annulée', 'Ventes', 'sale', id, { reference: result.reference, reason: req.body?.reason });
  try {
    await archiveInvoicePdf(id);
  } catch (err) {
    console.error('[facture] échec de la régénération du PDF :', err);
  }
  res.json(result);
});

// ------------------------- Retour / remboursement --------------------
router.post('/:id/returns', requirePermission('sales.return'), async (req, res) => {
  const id = Number(req.params.id);
  const result = createReturn(id, req.body ?? {}, req.user!);
  logFromRequest(req, 'Retour enregistré', 'Ventes', 'return', result.id, {
    reference: result.reference,
    sale_id: id,
    total_amount: result.total_amount,
    reason: req.body?.reason,
  });
  try {
    await archiveInvoicePdf(id);
  } catch (err) {
    console.error('[facture] échec de la régénération du PDF :', err);
  }
  res.status(201).json(result);
});

// ------------------------- Facture PDF --------------------------------
router.get('/:id/invoice.pdf', requirePermission('sales.view'), async (req, res) => {
  const id = Number(req.params.id);
  const format = req.query.format === 'thermal' ? 'thermal' : 'a4';
  const { buffer, filename } = await getInvoicePdf(id, format);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
});

export function listInvoicesHandler(req: import('express').Request, res: import('express').Response) {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  const range = timestampRange('s.created_at', q.from, q.to);
  where.push(range.sql);
  params.push(...range.params);
  if (q.search) {
    where.push("(s.invoice_number LIKE ? OR s.reference LIKE ? OR COALESCE(s.customer_name, '') LIKE ? OR COALESCE(s.customer_phone, '') LIKE ?)");
    const like = `%${q.search}%`;
    params.push(like, like, like, like);
  }
  if (q.status) {
    where.push('s.status = ?');
    params.push(q.status);
  }
  const rows = db
    .prepare(
      `SELECT s.id, s.invoice_number, s.reference, s.created_at, s.customer_name, s.customer_phone, s.total, s.status,
              s.discount_amount, s.amount_received, s.change_due, u.full_name AS seller_name,
              (SELECT GROUP_CONCAT(DISTINCT pay.method) FROM payments pay WHERE pay.sale_id = s.id) AS methods
       FROM sales s JOIN users u ON u.id = s.seller_id
       WHERE ${where.join(' AND ')} ORDER BY s.id DESC LIMIT 500`,
    )
    .all(...params) as { invoice_number: string }[];
  res.json({
    items: rows.map((r) => ({ ...r, archived: fs.existsSync(invoiceArchivePath(r.invoice_number)) })),
    generated_at: nowLocal(),
    today: todayLocal(),
  });
}

export default router;
