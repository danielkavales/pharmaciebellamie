import { PAYMENT_LABELS } from '../config';
import { getDb } from '../db/db';
import { addDays, diffDays, startOfMonth, todayLocal } from '../utils/time';
import { discountsTotal, grossSales, returnsTotal } from './dashboard';
import { getSettingNumber } from './settings';

export type ColFormat = 'cdf' | 'number' | 'date' | 'text';
export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  format?: ColFormat;
}
export interface ReportSummaryItem {
  label: string;
  value: number | string;
  format?: ColFormat;
}
export interface ReportResult {
  type: string;
  title: string;
  subtitle: string;
  period: { from: string; to: string } | null;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  summary: ReportSummaryItem[];
  empty_message?: string;
}

export const REPORT_CATALOG: Record<string, { label: string; group: string; financial?: boolean; no_period?: boolean }> = {
  sales: { label: 'Rapport des ventes (par jour)', group: 'Ventes' },
  'sales-by-seller': { label: 'Ventes par vendeur', group: 'Ventes' },
  'sales-by-product': { label: 'Ventes par produit', group: 'Ventes' },
  'sales-by-category': { label: 'Ventes par catégorie', group: 'Ventes' },
  'sales-by-payment': { label: 'Encaissements par mode de paiement', group: 'Ventes' },
  cancellations: { label: 'Annulations de ventes', group: 'Ventes' },
  returns: { label: 'Retours et remboursements', group: 'Ventes' },
  purchases: { label: 'Approvisionnements (par jour)', group: 'Approvisionnements' },
  'purchases-by-supplier': { label: 'Achats par fournisseur', group: 'Approvisionnements' },
  'purchases-by-product': { label: 'Produits achetés et réceptionnés', group: 'Approvisionnements' },
  'purchase-pending': { label: 'Commandes en attente', group: 'Approvisionnements', no_period: true },
  'supplier-debts': { label: 'Dettes fournisseurs', group: 'Approvisionnements', financial: true, no_period: true },
  'stock-current': { label: 'État actuel du stock', group: 'Stocks', no_period: true },
  'stock-out': { label: 'Produits en rupture de stock', group: 'Stocks', no_period: true },
  'stock-low': { label: 'Produits sous le seuil minimum', group: 'Stocks', no_period: true },
  'stock-expiring': { label: 'Produits proches de l’expiration', group: 'Stocks', no_period: true },
  'stock-expired': { label: 'Produits expirés', group: 'Stocks', no_period: true },
  'stock-value': { label: 'Valorisation du stock par catégorie', group: 'Stocks', no_period: true },
  'stock-movements': { label: 'Historique des mouvements de stock', group: 'Stocks' },
  'inventory-report': { label: 'Rapport d’inventaire', group: 'Stocks', no_period: true },
  finance: { label: 'Rapport financier (compte de résultat simplifié)', group: 'Financier', financial: true },
};

export const FINANCIAL_TYPES = Object.entries(REPORT_CATALOG).filter(([, v]) => v.financial).map(([k]) => k);

const fmtDate = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const FR_DATE = "substr(?,9,2) || '/' || substr(?,6,2) || '/' || substr(?,1,4)";

const C = (key: string, label: string, format: ColFormat = 'text', align: 'left' | 'right' | 'center' = format === 'cdf' || format === 'number' ? 'right' : 'left'): ReportColumn => ({ key, label, format, align });

export function defaultPeriod(): { from: string; to: string } {
  const today = todayLocal();
  return { from: startOfMonth(today), to: today };
}

export function buildReport(type: string, rawFrom?: string, rawTo?: string): ReportResult {
  const db = getDb();
  const today = todayLocal();
  const def = REPORT_CATALOG[type];
  if (!def) throw new Error('REPORT_UNKNOWN');
  let { from, to } = defaultPeriod();
  const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (isDate(rawFrom)) from = rawFrom as string;
  if (isDate(rawTo)) to = rawTo as string;
  if (from > to) [from, to] = [to, from];
  const period = def.no_period ? null : { from, to };
  const subtitle = def.no_period ? `Situation au ${fmtDate(today)}` : `Période du ${fmtDate(from)} au ${fmtDate(to)}`;
  const base = { type, subtitle, period };

  const salesSummary = (): ReportSummaryItem[] => {
    // CA brut (sous-totaux) - remises - retours = CA net (montants réellement acquis à la pharmacie).
    const gross = grossSales(from, to);
    const disc = discountsTotal(from, to);
    const ret = returnsTotal(from, to);
    const count = (db.prepare("SELECT COUNT(*) c FROM sales WHERE status <> 'cancelled' AND date(created_at) BETWEEN ? AND ?").get(from, to) as { c: number }).c;
    return [
      { label: 'Chiffre d’affaires brut', value: gross, format: 'cdf' },
      { label: 'Remises accordées', value: disc, format: 'cdf' },
      { label: 'Retours / remboursements', value: ret, format: 'cdf' },
      { label: 'Chiffre d’affaires net', value: gross - disc - ret, format: 'cdf' },
      { label: 'Nombre de ventes', value: count, format: 'number' },
    ];
  };

  switch (type) {
    case 'sales': {
      const sales = db.prepare("SELECT date(created_at) d, COUNT(*) c, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(discount_amount),0) disc, COALESCE(SUM(total),0) net FROM sales WHERE status <> 'cancelled' AND date(created_at) BETWEEN ? AND ? GROUP BY date(created_at)").all(from, to) as { d: string; c: number; gross: number; disc: number; net: number }[];
      const items = db.prepare("SELECT date(s.created_at) d, COALESCE(SUM(si.quantity),0) q FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY date(s.created_at)").all(from, to) as { d: string; q: number }[];
      const rets = db.prepare('SELECT date(created_at) d, COALESCE(SUM(total_amount),0) v FROM returns WHERE date(created_at) BETWEEN ? AND ? GROUP BY date(created_at)').all(from, to) as { d: string; v: number }[];
      const map = new Map<string, Record<string, number>>();
      const ensure = (d: string) => { if (!map.has(d)) map.set(d, { c: 0, gross: 0, disc: 0, net: 0, q: 0, ret: 0 }); return map.get(d)!; };
      sales.forEach((r) => Object.assign(ensure(r.d), { c: r.c, gross: r.gross, disc: r.disc, net: r.net }));
      items.forEach((r) => { ensure(r.d).q = r.q; });
      rets.forEach((r) => { ensure(r.d).ret = r.v; });
      const rows = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]) => ({
        date: fmtDate(d), sales_count: v.c, items_sold: v.q, gross_revenue: v.gross, discounts: v.disc, returns: v.ret, net_revenue: v.net - v.ret,
      }));
      const sum = salesSummary();
      return { ...base, title: 'Rapport des ventes', columns: [C('date', 'Date'), C('sales_count', 'Ventes', 'number'), C('items_sold', 'Articles', 'number'), C('gross_revenue', 'CA brut', 'cdf'), C('discounts', 'Remises', 'cdf'), C('returns', 'Retours', 'cdf'), C('net_revenue', 'CA net', 'cdf')], rows, summary: sum };
    }
    case 'sales-by-seller': {
      const rows = db.prepare(
        `SELECT u.full_name AS seller, COUNT(*) AS sales_count, COALESCE(SUM(s.subtotal),0) AS gross_revenue, COALESCE(SUM(s.discount_amount),0) AS discounts, COALESCE(SUM(s.total),0) AS net_before_returns,
                (SELECT COALESCE(SUM(r.total_amount),0) FROM returns r JOIN sales s3 ON s3.id = r.sale_id WHERE s3.seller_id = s.seller_id AND date(r.created_at) BETWEEN ? AND ?) AS returns,
                (SELECT COALESCE(SUM(si.quantity),0) FROM sale_items si JOIN sales s2 ON s2.id = si.sale_id WHERE s2.seller_id = s.seller_id AND s2.status <> 'cancelled' AND date(s2.created_at) BETWEEN ? AND ?) AS items_sold
         FROM sales s JOIN users u ON u.id = s.seller_id WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY s.seller_id ORDER BY gross_revenue DESC`,
      ).all(from, to, from, to, from, to) as Record<string, unknown>[];
      rows.forEach((r) => {
        r.net_revenue = Number(r.net_before_returns) - Number(r.returns);
        r.average_basket = Number(r.sales_count) > 0 ? Math.round(Number(r.net_revenue) / Number(r.sales_count)) : 0;
      });
      rows.sort((a, b) => Number(b.net_revenue) - Number(a.net_revenue));
      const sum = salesSummary();
      return { ...base, title: 'Ventes par vendeur', columns: [C('seller', 'Vendeur'), C('sales_count', 'Ventes', 'number'), C('items_sold', 'Articles vendus', 'number'), C('gross_revenue', 'CA brut', 'cdf'), C('discounts', 'Remises', 'cdf'), C('returns', 'Retours', 'cdf'), C('net_revenue', 'CA net', 'cdf'), C('average_basket', 'Panier moyen', 'cdf')], rows, summary: sum };
    }
    case 'sales-by-product': {
      const sold = db.prepare(
        `SELECT si.product_id, p.name AS product, COALESCE(c.name,'Sans catégorie') AS category, SUM(si.quantity) AS qty_sold, SUM(si.line_total) AS revenue, SUM(si.cost_unit * si.quantity) AS cogs
         FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY si.product_id ORDER BY revenue DESC`,
      ).all(from, to) as { product_id: number; product: string; category: string; qty_sold: number; revenue: number; cogs: number }[];
      const rets = db.prepare(
        `SELECT ri.product_id, SUM(ri.quantity) AS qty, SUM(ri.amount) AS amount, SUM(si.cost_unit * ri.quantity) AS cost
         FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id
         WHERE date(r.created_at) BETWEEN ? AND ? GROUP BY ri.product_id`,
      ).all(from, to) as { product_id: number; qty: number; amount: number; cost: number }[];
      const rmap = new Map(rets.map((r) => [r.product_id, r]));
      const rows = sold.map((s) => {
        const r = rmap.get(s.product_id);
        const revenue = s.revenue - (r?.amount ?? 0);
        const cogs = s.cogs - (r?.cost ?? 0);
        return { ...s, qty_returned: r?.qty ?? 0, revenue, cogs, margin: revenue - cogs };
      });
      const tot = rows.reduce((a, r) => ({ qty: a.qty + r.qty_sold, rev: a.rev + r.revenue, cogs: a.cogs + r.cogs }), { qty: 0, rev: 0, cogs: 0 });
      return {
        ...base, title: 'Ventes par produit',
        columns: [C('product', 'Produit'), C('category', 'Catégorie'), C('qty_sold', 'Qté vendue', 'number'), C('qty_returned', 'Qté retournée', 'number'), C('revenue', 'CA net', 'cdf'), C('cogs', 'Coût marchandises', 'cdf'), C('margin', 'Marge brute', 'cdf')],
        rows,
        summary: [{ label: 'Quantité vendue', value: tot.qty, format: 'number' }, { label: 'Chiffre d’affaires net', value: tot.rev, format: 'cdf' }, { label: 'Coût des marchandises', value: tot.cogs, format: 'cdf' }, { label: 'Marge brute', value: tot.rev - tot.cogs, format: 'cdf' }],
      };
    }
    case 'sales-by-category': {
      const rows = db.prepare(
        `SELECT COALESCE(c.name,'Sans catégorie') AS category, SUM(si.quantity) AS qty_sold, SUM(si.gross_total) AS gross_revenue, SUM(si.discount_share) AS discounts, SUM(si.cost_unit * si.quantity) AS cogs
         FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products p ON p.id = si.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY c.id ORDER BY gross_revenue DESC`,
      ).all(from, to) as Record<string, unknown>[];
      // Retours par catégorie : déduits du CA net et du coût.
      const rets = db.prepare(
        `SELECT COALESCE(c.name,'Sans catégorie') AS category, COALESCE(SUM(ri.amount),0) AS amount, COALESCE(SUM(si.cost_unit * ri.quantity),0) AS cost
         FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id
         LEFT JOIN products p ON p.id = ri.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE date(r.created_at) BETWEEN ? AND ? GROUP BY COALESCE(c.name,'Sans catégorie')`,
      ).all(from, to) as { category: string; amount: number; cost: number }[];
      const rmap = new Map(rets.map((r) => [r.category, r]));
      rows.forEach((r) => {
        const ret = rmap.get(String(r.category));
        const returnsAmt = ret?.amount ?? 0;
        r.returns = returnsAmt;
        r.revenue = Number(r.gross_revenue) - Number(r.discounts) - returnsAmt;
        r.cogs = Number(r.cogs) - (ret?.cost ?? 0);
        r.margin = Number(r.revenue) - Number(r.cogs);
      });
      rows.sort((a, b) => Number(b.revenue) - Number(a.revenue));
      const sumOf = (key: string) => rows.reduce((s, r) => s + Number(r[key]), 0);
      const gross = sumOf('gross_revenue');
      const disc = sumOf('discounts');
      const retTotal = sumOf('returns');
      const rev = sumOf('revenue');
      const cogs = sumOf('cogs');
      return { ...base, title: 'Ventes par catégorie', columns: [C('category', 'Catégorie'), C('qty_sold', 'Quantité', 'number'), C('gross_revenue', 'CA brut', 'cdf'), C('discounts', 'Remises', 'cdf'), C('returns', 'Retours', 'cdf'), C('revenue', 'CA net', 'cdf'), C('cogs', 'Coût', 'cdf'), C('margin', 'Marge', 'cdf')], rows, summary: [{ label: 'Chiffre d’affaires brut', value: gross, format: 'cdf' }, { label: 'Remises accordées', value: disc, format: 'cdf' }, { label: 'Retours / remboursements', value: retTotal, format: 'cdf' }, { label: 'Chiffre d’affaires net', value: rev, format: 'cdf' }, { label: 'Marge brute', value: rev - cogs, format: 'cdf' }] };
    }
    case 'sales-by-payment': {
      const raw = db.prepare(
        `SELECT pay.method, COUNT(DISTINCT pay.sale_id) AS transactions, SUM(pay.amount) AS amount FROM payments pay JOIN sales s ON s.id = pay.sale_id
         WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY pay.method ORDER BY amount DESC`,
      ).all(from, to) as { method: string; transactions: number; amount: number }[];
      const rows = raw.map((r) => ({ payment_method: PAYMENT_LABELS[r.method] ?? r.method, transactions: r.transactions, amount: r.amount }));
      const total = raw.reduce((s, r) => s + r.amount, 0);
      const refunds = db.prepare('SELECT COALESCE(SUM(total_amount),0) v FROM returns WHERE date(created_at) BETWEEN ? AND ?').get(from, to) as { v: number };
      return { ...base, title: 'Encaissements par mode de paiement', columns: [C('payment_method', 'Mode de paiement'), C('transactions', 'Transactions', 'number'), C('amount', 'Montant encaissé', 'cdf')], rows, summary: [{ label: 'Total encaissé', value: total, format: 'cdf' }, { label: 'Remboursements (tous modes)', value: refunds.v, format: 'cdf' }] };
    }
    case 'cancellations': {
      const rows = db.prepare(
        `SELECT s.cancelled_at AS cancelled_at, s.reference, s.invoice_number, COALESCE(s.customer_name,'Client de passage') AS customer, u.full_name AS seller, s.total, s.cancel_reason AS reason, COALESCE(cu.full_name,'-') AS cancelled_by
         FROM sales s JOIN users u ON u.id = s.seller_id LEFT JOIN users cu ON cu.id = s.cancelled_by
         WHERE s.status = 'cancelled' AND date(s.cancelled_at) BETWEEN ? AND ? ORDER BY s.cancelled_at DESC`,
      ).all(from, to) as Record<string, unknown>[];
      rows.forEach((r) => { r.cancelled_at = String(r.cancelled_at).slice(0, 16); });
      const total = rows.reduce((s, r) => s + Number(r.total), 0);
      return { ...base, title: 'Annulations de ventes', columns: [C('cancelled_at', 'Date annulation'), C('reference', 'Référence'), C('invoice_number', 'Facture'), C('customer', 'Client'), C('seller', 'Vendeur'), C('total', 'Montant', 'cdf'), C('reason', 'Motif'), C('cancelled_by', 'Annulée par')], rows, summary: [{ label: 'Annulations', value: rows.length, format: 'number' }, { label: 'Montant annulé', value: total, format: 'cdf' }], empty_message: 'Aucune annulation sur la période.' };
    }
    case 'returns': {
      const rows = db.prepare(
        `SELECT r.created_at, r.reference, s.invoice_number, COALESCE(s.customer_name,'Client de passage') AS customer, r.refund_method, r.total_amount, r.reason, CASE WHEN r.restock = 1 THEN 'Oui' ELSE 'Non' END AS restocked, COALESCE(u.full_name,'-') AS created_by
         FROM returns r JOIN sales s ON s.id = r.sale_id LEFT JOIN users u ON u.id = r.created_by WHERE date(r.created_at) BETWEEN ? AND ? ORDER BY r.created_at DESC`,
      ).all(from, to) as Record<string, unknown>[];
      rows.forEach((r) => { r.created_at = String(r.created_at).slice(0, 16); r.refund_method = PAYMENT_LABELS[String(r.refund_method)] ?? r.refund_method; });
      const total = rows.reduce((s, r) => s + Number(r.total_amount), 0);
      return { ...base, title: 'Retours et remboursements', columns: [C('created_at', 'Date'), C('reference', 'Référence'), C('invoice_number', 'Facture'), C('customer', 'Client'), C('refund_method', 'Remboursement'), C('total_amount', 'Montant', 'cdf'), C('restocked', 'Remis en stock'), C('reason', 'Motif'), C('created_by', 'Agent')], rows, summary: [{ label: 'Retours', value: rows.length, format: 'number' }, { label: 'Montant remboursé', value: total, format: 'cdf' }], empty_message: 'Aucun retour sur la période.' };
    }
    case 'purchases': {
      const orders = db.prepare("SELECT date(order_date) d, COUNT(*) c, COALESCE(SUM(total_amount),0) amt FROM purchases WHERE status <> 'cancelled' AND date(order_date) BETWEEN ? AND ? GROUP BY date(order_date)").all(from, to) as { d: string; c: number; amt: number }[];
      const pays = db.prepare('SELECT date(payment_date) d, COALESCE(SUM(amount),0) amt FROM supplier_payments WHERE date(payment_date) BETWEEN ? AND ? GROUP BY date(payment_date)').all(from, to) as { d: string; amt: number }[];
      const recs = db.prepare('SELECT date(received_at) d, COUNT(*) c FROM purchase_receipts WHERE date(received_at) BETWEEN ? AND ? GROUP BY date(received_at)').all(from, to) as { d: string; c: number }[];
      const map = new Map<string, { orders: number; ordered: number; paid: number; receipts: number }>();
      const ensure = (d: string) => { if (!map.has(d)) map.set(d, { orders: 0, ordered: 0, paid: 0, receipts: 0 }); return map.get(d)!; };
      orders.forEach((r) => Object.assign(ensure(r.d), { orders: r.c, ordered: r.amt }));
      pays.forEach((r) => { ensure(r.d).paid = r.amt; });
      recs.forEach((r) => { ensure(r.d).receipts = r.c; });
      const rows = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]) => ({ date: fmtDate(d), orders_count: v.orders, ordered_amount: v.ordered, paid_amount: v.paid, receipts_count: v.receipts }));
      const sum = rows.reduce((a, r) => ({ o: a.o + r.orders_count, amt: a.amt + r.ordered_amount, paid: a.paid + r.paid_amount, rec: a.rec + r.receipts_count }), { o: 0, amt: 0, paid: 0, rec: 0 });
      return { ...base, title: 'Approvisionnements', columns: [C('date', 'Date'), C('orders_count', 'Commandes', 'number'), C('ordered_amount', 'Montant commandé', 'cdf'), C('paid_amount', 'Paiements fournisseurs', 'cdf'), C('receipts_count', 'Bons de réception', 'number')], rows, summary: [{ label: 'Commandes', value: sum.o, format: 'number' }, { label: 'Montant commandé', value: sum.amt, format: 'cdf' }, { label: 'Paiements fournisseurs', value: sum.paid, format: 'cdf' }, { label: 'Bons de réception', value: sum.rec, format: 'number' }] };
    }
    case 'purchases-by-supplier': {
      const rows = db.prepare(
        `SELECT s.name AS supplier, COUNT(p.id) AS orders, COALESCE(SUM(p.total_amount),0) AS ordered_amount, COALESCE(SUM(p.amount_paid),0) AS paid, COALESCE(SUM(p.total_amount - p.amount_paid),0) AS balance
         FROM suppliers s JOIN purchases p ON p.supplier_id = s.id AND p.status <> 'cancelled' AND date(p.order_date) BETWEEN ? AND ? GROUP BY s.id ORDER BY ordered_amount DESC`,
      ).all(from, to) as Record<string, unknown>[];
      const sum = rows.reduce<{ o: number; amt: number; paid: number; bal: number }>((a, r) => ({ o: a.o + Number(r.orders), amt: a.amt + Number(r.ordered_amount), paid: a.paid + Number(r.paid), bal: a.bal + Number(r.balance) }), { o: 0, amt: 0, paid: 0, bal: 0 });
      return { ...base, title: 'Achats par fournisseur', columns: [C('supplier', 'Fournisseur'), C('orders', 'Commandes', 'number'), C('ordered_amount', 'Montant commandé', 'cdf'), C('paid', 'Montant payé', 'cdf'), C('balance', 'Solde dû', 'cdf')], rows, summary: [{ label: 'Montant commandé', value: sum.amt, format: 'cdf' }, { label: 'Montant payé', value: sum.paid, format: 'cdf' }, { label: 'Solde dû', value: sum.bal, format: 'cdf' }] };
    }
    case 'purchases-by-product': {
      const rows = db.prepare(
        `SELECT p.name AS product, COALESCE(c.name,'Sans catégorie') AS category, SUM(pi.quantity_ordered) AS qty_ordered, SUM(pi.quantity_received) AS qty_received, SUM(pi.subtotal) AS ordered_value, SUM(pi.quantity_received * pi.unit_cost) AS received_value
         FROM purchase_items pi JOIN purchases pu ON pu.id = pi.purchase_id JOIN products p ON p.id = pi.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE pu.status <> 'cancelled' AND date(pu.order_date) BETWEEN ? AND ? GROUP BY pi.product_id ORDER BY received_value DESC`,
      ).all(from, to) as Record<string, unknown>[];
      const sum = rows.reduce<{ qo: number; qr: number; rv: number }>((a, r) => ({ qo: a.qo + Number(r.qty_ordered), qr: a.qr + Number(r.qty_received), rv: a.rv + Number(r.received_value) }), { qo: 0, qr: 0, rv: 0 });
      return { ...base, title: 'Produits achetés et réceptionnés', columns: [C('product', 'Produit'), C('category', 'Catégorie'), C('qty_ordered', 'Qté commandée', 'number'), C('qty_received', 'Qté reçue', 'number'), C('ordered_value', 'Valeur commandée', 'cdf'), C('received_value', 'Valeur réceptionnée', 'cdf')], rows, summary: [{ label: 'Quantité commandée', value: sum.qo, format: 'number' }, { label: 'Quantité réceptionnée', value: sum.qr, format: 'number' }, { label: 'Valeur réceptionnée', value: sum.rv, format: 'cdf' }] };
    }
    case 'purchase-pending': {
      const rows = db.prepare(
        `SELECT pu.reference, pu.order_date, pu.expected_date, s.name AS supplier, pu.status, pu.total_amount, pu.amount_paid, (pu.total_amount - pu.amount_paid) AS balance
         FROM purchases pu JOIN suppliers s ON s.id = pu.supplier_id WHERE pu.status IN ('ordered','partially_received') ORDER BY pu.order_date ASC`,
      ).all() as Record<string, unknown>[];
      rows.forEach((r) => {
        r.order_date = fmtDate(String(r.order_date));
        r.expected_date = r.expected_date ? fmtDate(String(r.expected_date)) : '-';
        r.status = r.status === 'ordered' ? 'Envoyée' : 'Partiellement réceptionnée';
        r.late_days = r.expected_date !== '-' && String(r.expected_date).split('/').reverse().join('-') < today ? diffDays(`${String(r.expected_date).slice(6)}-${String(r.expected_date).slice(3, 5)}-${String(r.expected_date).slice(0, 2)}`, today) : 0;
      });
      const total = rows.reduce((s, r) => s + Number(r.total_amount), 0);
      const balance = rows.reduce((s, r) => s + Number(r.balance), 0);
      return { ...base, title: 'Commandes en attente', columns: [C('reference', 'Référence'), C('order_date', 'Date commande'), C('expected_date', 'Arrivée prévue'), C('supplier', 'Fournisseur'), C('status', 'Statut'), C('total_amount', 'Montant', 'cdf'), C('balance', 'Solde dû', 'cdf'), C('late_days', 'Jours de retard', 'number')], rows, summary: [{ label: 'Commandes en attente', value: rows.length, format: 'number' }, { label: 'Montant total', value: total, format: 'cdf' }, { label: 'Solde restant dû', value: balance, format: 'cdf' }], empty_message: 'Aucune commande en attente.' };
    }
    case 'supplier-debts': {
      const rows = db.prepare(
        `SELECT s.name AS supplier, COUNT(p.id) AS orders, COALESCE(SUM(p.total_amount),0) AS total_purchases, COALESCE(SUM(p.amount_paid),0) AS paid, COALESCE(SUM(p.total_amount - p.amount_paid),0) AS balance
         FROM suppliers s JOIN purchases p ON p.supplier_id = s.id AND p.status IN ('ordered','partially_received','received')
         GROUP BY s.id HAVING balance > 0 ORDER BY balance DESC`,
      ).all() as Record<string, unknown>[];
      const total = rows.reduce((s, r) => s + Number(r.total_purchases), 0);
      const paid = rows.reduce((s, r) => s + Number(r.paid), 0);
      const bal = rows.reduce((s, r) => s + Number(r.balance), 0);
      return { ...base, title: 'Dettes fournisseurs', columns: [C('supplier', 'Fournisseur'), C('orders', 'Commandes', 'number'), C('total_purchases', 'Total achats', 'cdf'), C('paid', 'Déjà payé', 'cdf'), C('balance', 'Solde restant dû', 'cdf')], rows, summary: [{ label: 'Total achats', value: total, format: 'cdf' }, { label: 'Total payé', value: paid, format: 'cdf' }, { label: 'Dette fournisseurs', value: bal, format: 'cdf' }], empty_message: 'Aucune dette fournisseur.' };
    }
    case 'stock-current':
    case 'stock-out':
    case 'stock-low': {
      const all = db.prepare(
        `SELECT p.code, p.name AS product, COALESCE(c.name,'Sans catégorie') AS category, p.min_stock, p.purchase_price, p.sale_price, COALESCE(st.quantity,0) AS quantity,
                COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable,
                COALESCE(s.name,'-') AS supplier
         FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN v_product_stock st ON st.product_id = p.id
         WHERE p.active = 1 ORDER BY p.name COLLATE NOCASE`,
      ).all(today) as { min_stock: number; quantity: number; sellable: number; purchase_price: number; sale_price: number }[];
      const decorated = all.map((p) => ({
        ...p,
        purchase_value: p.quantity * p.purchase_price,
        sale_value: p.sellable * p.sale_price,
        status: p.sellable <= 0 ? 'Rupture' : p.quantity <= p.min_stock ? 'Stock faible' : 'Disponible',
      }));
      const rows = type === 'stock-out' ? decorated.filter((p) => p.sellable <= 0) : type === 'stock-low' ? decorated.filter((p) => p.sellable > 0 && p.quantity <= p.min_stock) : decorated;
      const qty = rows.reduce((s, r) => s + r.quantity, 0);
      const pv = rows.reduce((s, r) => s + r.purchase_value, 0);
      const sv = rows.reduce((s, r) => s + r.sale_value, 0);
      return {
        ...base,
        title: type === 'stock-out' ? 'Produits en rupture de stock' : type === 'stock-low' ? 'Produits sous le seuil minimum' : 'État actuel du stock',
        columns: [C('code', 'Code'), C('product', 'Produit'), C('category', 'Catégorie'), C('quantity', 'Stock total', 'number'), C('sellable', 'Stock vendable', 'number'), C('min_stock', 'Seuil min.', 'number'), C('purchase_price', 'Prix achat', 'cdf'), C('sale_price', 'Prix vente', 'cdf'), C('purchase_value', 'Valeur achat', 'cdf'), C('sale_value', 'Valeur vente', 'cdf'), C('status', 'Statut')],
        rows,
        summary: [{ label: 'Produits', value: rows.length, format: 'number' }, { label: 'Unités en stock', value: qty, format: 'number' }, { label: 'Valeur d’achat', value: pv, format: 'cdf' }, { label: 'Valeur de vente', value: sv, format: 'cdf' }],
        empty_message: 'Aucun produit concerné.',
      };
    }
    case 'stock-expiring':
    case 'stock-expired': {
      const limit = addDays(today, getSettingNumber('expiry_alert_days', 90));
      const where = type === 'stock-expired' ? 'b.expiry_date < ?' : 'b.expiry_date >= ? AND b.expiry_date <= ?';
      const params = type === 'stock-expired' ? [today] : [today, limit];
      const raw = db.prepare(
        `SELECT p.name AS product, p.code, b.batch_number, b.expiry_date, b.quantity_remaining, b.purchase_price,
                (b.quantity_remaining * b.purchase_price) AS stock_value, COALESCE(s.name,'-') AS supplier, COALESCE(c.name,'Sans catégorie') AS category
         FROM product_batches b JOIN products p ON p.id = b.product_id LEFT JOIN suppliers s ON s.id = b.supplier_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE b.quantity_remaining > 0 AND p.active = 1 AND ${where} ORDER BY b.expiry_date ASC`,
      ).all(...params) as Record<string, unknown>[];
      const rows: Record<string, unknown>[] = raw.map((r) => ({ ...r, expiry_date: fmtDate(String(r.expiry_date)) }));
      // Jours restants calculés depuis la date ISO d'origine
      raw.forEach((r, i) => { rows[i].days_to_expiry = diffDays(today, String(r.expiry_date)); });
      const units = rows.reduce((s, r) => s + Number(r.quantity_remaining), 0);
      const value = rows.reduce((s, r) => s + Number(r.stock_value), 0);
      return {
        ...base, title: type === 'stock-expired' ? 'Produits expirés' : 'Produits proches de l’expiration',
        columns: [C('code', 'Code'), C('product', 'Produit'), C('category', 'Catégorie'), C('batch_number', 'Lot'), C('expiry_date', 'Expiration'), C('days_to_expiry', 'Jours restants', 'number'), C('quantity_remaining', 'Quantité', 'number'), C('purchase_price', 'Prix achat', 'cdf'), C('stock_value', 'Valeur', 'cdf'), C('supplier', 'Fournisseur')],
        rows,
        summary: [{ label: 'Lots concernés', value: rows.length, format: 'number' }, { label: 'Unités', value: units, format: 'number' }, { label: 'Valeur d’achat', value, format: 'cdf' }],
        empty_message: 'Aucun lot concerné.',
      };
    }
    case 'stock-value': {
      const rows = db.prepare(
        `SELECT COALESCE(c.name,'Sans catégorie') AS category, COUNT(DISTINCT p.id) AS products, COALESCE(SUM(b.quantity_remaining),0) AS quantity,
                COALESCE(SUM(b.quantity_remaining * b.purchase_price),0) AS purchase_value, COALESCE(SUM(b.quantity_remaining * p.sale_price),0) AS sale_value,
                COALESCE(SUM(b.quantity_remaining * (p.sale_price - b.purchase_price)),0) AS potential_margin
         FROM product_batches b JOIN products p ON p.id = b.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE b.quantity_remaining > 0 AND p.active = 1 GROUP BY c.id ORDER BY purchase_value DESC`,
      ).all() as Record<string, unknown>[];
      const sum = rows.reduce<{ q: number; pv: number; sv: number }>((a, r) => ({ q: a.q + Number(r.quantity), pv: a.pv + Number(r.purchase_value), sv: a.sv + Number(r.sale_value) }), { q: 0, pv: 0, sv: 0 });
      return { ...base, title: 'Valorisation du stock par catégorie', columns: [C('category', 'Catégorie'), C('products', 'Produits', 'number'), C('quantity', 'Unités', 'number'), C('purchase_value', 'Valeur d’achat', 'cdf'), C('sale_value', 'Valeur de vente', 'cdf'), C('potential_margin', 'Marge potentielle', 'cdf')], rows, summary: [{ label: 'Valeur d’achat du stock', value: sum.pv, format: 'cdf' }, { label: 'Valeur de vente du stock', value: sum.sv, format: 'cdf' }, { label: 'Marge potentielle', value: sum.sv - sum.pv, format: 'cdf' }] };
    }
    case 'stock-movements': {
      const labels: Record<string, string> = { purchase: 'Achat / réception', sale: 'Vente', return: 'Retour', cancellation: 'Annulation vente', adjustment: 'Ajustement', inventory: 'Inventaire', loss: 'Perte / casse / péremption', entry: 'Entrée manuelle', initial: 'Stock initial' };
      const raw = db.prepare(
        `SELECT m.created_at, p.name AS product, COALESCE(b.batch_number,'-') AS batch_number, m.type, m.quantity, m.unit_cost, m.reason, COALESCE(u.full_name,'-') AS user_name
         FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN product_batches b ON b.id = m.batch_id LEFT JOIN users u ON u.id = m.user_id
         WHERE m.created_at >= ? AND m.created_at <= ? ORDER BY m.id ASC`,
      ).all(`${from} 00:00:00`, `${to} 23:59:59`) as Record<string, unknown>[];
      const rows: Record<string, unknown>[] = raw.map((r) => ({ ...r, created_at: String(r.created_at).slice(0, 16), type_label: labels[String(r.type)] ?? r.type, value: Math.abs(Number(r.quantity)) * Number(r.unit_cost) }));
      const inQty = rows.filter((r) => Number(r.quantity) > 0).reduce((s, r) => s + Number(r.quantity), 0);
      const outQty = rows.filter((r) => Number(r.quantity) < 0).reduce((s, r) => s - Number(r.quantity), 0);
      return { ...base, title: 'Historique des mouvements de stock', columns: [C('created_at', 'Date'), C('product', 'Produit'), C('batch_number', 'Lot'), C('type_label', 'Type'), C('quantity', 'Quantité', 'number'), C('value', 'Valeur', 'cdf'), C('user_name', 'Utilisateur'), C('reason', 'Motif / référence')], rows, summary: [{ label: 'Mouvements', value: rows.length, format: 'number' }, { label: 'Quantités entrées', value: inQty, format: 'number' }, { label: 'Quantités sorties', value: outQty, format: 'number' }, { label: 'Solde des quantités', value: inQty - outQty, format: 'number' }] };
    }
    case 'finance': {
      const sales = db.prepare("SELECT date(created_at) d, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(total),0) rev, COALESCE(SUM(discount_amount),0) disc FROM sales WHERE status <> 'cancelled' AND date(created_at) BETWEEN ? AND ? GROUP BY date(created_at)").all(from, to) as { d: string; gross: number; rev: number; disc: number }[];
      const cogs = db.prepare("SELECT date(s.created_at) d, COALESCE(SUM(si.cost_unit * si.quantity),0) v FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.status <> 'cancelled' AND date(s.created_at) BETWEEN ? AND ? GROUP BY date(s.created_at)").all(from, to) as { d: string; v: number }[];
      const rets = db.prepare('SELECT date(created_at) d, COALESCE(SUM(total_amount),0) v FROM returns WHERE date(created_at) BETWEEN ? AND ? GROUP BY date(created_at)').all(from, to) as { d: string; v: number }[];
      const retCost = db.prepare('SELECT date(r.created_at) d, COALESCE(SUM(si.cost_unit * ri.quantity),0) v FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id WHERE date(r.created_at) BETWEEN ? AND ? GROUP BY date(r.created_at)').all(from, to) as { d: string; v: number }[];
      const exp = db.prepare('SELECT date(expense_date) d, COALESCE(SUM(amount),0) v FROM expenses WHERE date(expense_date) BETWEEN ? AND ? GROUP BY date(expense_date)').all(from, to) as { d: string; v: number }[];
      const supPay = db.prepare('SELECT date(payment_date) d, COALESCE(SUM(amount),0) v FROM supplier_payments WHERE date(payment_date) BETWEEN ? AND ? GROUP BY date(payment_date)').all(from, to) as { d: string; v: number }[];
      const map = new Map<string, { gross: number; rev: number; disc: number; cogs: number; ret: number; retCost: number; exp: number; sup: number }>();
      const ensure = (d: string) => { if (!map.has(d)) map.set(d, { gross: 0, rev: 0, disc: 0, cogs: 0, ret: 0, retCost: 0, exp: 0, sup: 0 }); return map.get(d)!; };
      sales.forEach((r) => Object.assign(ensure(r.d), { gross: r.gross, rev: r.rev, disc: r.disc }));
      cogs.forEach((r) => { ensure(r.d).cogs = r.v; });
      rets.forEach((r) => { ensure(r.d).ret = r.v; });
      retCost.forEach((r) => { ensure(r.d).retCost = r.v; });
      exp.forEach((r) => { ensure(r.d).exp = r.v; });
      supPay.forEach((r) => { ensure(r.d).sup = r.v; });
      const rows = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]) => {
        const revenue = v.rev - v.ret;
        const cogsNetDay = v.cogs - v.retCost;
        const grossProfit = revenue - cogsNetDay;
        return { date: fmtDate(d), gross_revenue: v.gross, revenue, cogs: cogsNetDay, gross_profit: grossProfit, discounts: v.disc, returns: v.ret, expenses: v.exp, operating_result: grossProfit - v.exp, supplier_payments: v.sup };
      });
      const t = rows.reduce((a, r) => ({ gross: a.gross + r.gross_revenue, rev: a.rev + r.revenue, cogs: a.cogs + r.cogs, gp: a.gp + r.gross_profit, disc: a.disc + r.discounts, ret: a.ret + r.returns, exp: a.exp + r.expenses, res: a.res + r.operating_result, sup: a.sup + r.supplier_payments }), { gross: 0, rev: 0, cogs: 0, gp: 0, disc: 0, ret: 0, exp: 0, res: 0, sup: 0 });
      return {
        ...base, title: 'Rapport financier',
        columns: [C('date', 'Date'), C('gross_revenue', 'CA brut', 'cdf'), C('discounts', 'Remises', 'cdf'), C('returns', 'Retours', 'cdf'), C('revenue', 'CA net', 'cdf'), C('cogs', 'Coût marchandises', 'cdf'), C('gross_profit', 'Bénéfice brut', 'cdf'), C('expenses', 'Dépenses', 'cdf'), C('operating_result', 'Résultat opérationnel', 'cdf'), C('supplier_payments', 'Paiements fourn.', 'cdf')],
        rows,
        summary: [
          { label: 'Chiffre d’affaires brut', value: t.gross, format: 'cdf' },
          { label: 'Chiffre d’affaires net', value: t.rev, format: 'cdf' },
          { label: 'Coût des marchandises vendues', value: t.cogs, format: 'cdf' },
          { label: 'Bénéfice brut', value: t.gp, format: 'cdf' },
          { label: 'Remises accordées', value: t.disc, format: 'cdf' },
          { label: 'Retours / remboursements', value: t.ret, format: 'cdf' },
          { label: 'Dépenses enregistrées', value: t.exp, format: 'cdf' },
          { label: 'Résultat opérationnel estimé', value: t.res, format: 'cdf' },
          { label: 'Paiements fournisseurs (trésorerie)', value: t.sup, format: 'cdf' },
        ],
      };
    }
    case 'inventory-report': {
      const inv = db.prepare("SELECT i.*, u.full_name AS completed_by_name FROM inventories i LEFT JOIN users u ON u.id = i.completed_by WHERE i.status = 'completed' ORDER BY i.completed_at DESC LIMIT 1").get() as Record<string, unknown> | undefined;
      if (!inv) return { ...base, subtitle: 'Aucun inventaire clôturé', title: 'Rapport d’inventaire', columns: [C('product', 'Produit')], rows: [], summary: [], empty_message: 'Aucun inventaire clôturé pour le moment.' };
      const rows = db.prepare(
        `SELECT p.code, p.name AS product, b.batch_number, ii.theoretical_qty, ii.counted_qty, ii.difference, ii.unit_cost, (COALESCE(ii.difference,0) * ii.unit_cost) AS value_diff
         FROM inventory_items ii JOIN products p ON p.id = ii.product_id JOIN product_batches b ON b.id = ii.batch_id WHERE ii.inventory_id = ? ORDER BY p.name COLLATE NOCASE`,
      ).all(inv.id as number) as Record<string, unknown>[];
      const counted = rows.filter((r) => r.counted_qty !== null);
      const gaps = counted.filter((r) => Number(r.difference) !== 0);
      const surplus = gaps.filter((r) => Number(r.difference) > 0).reduce((s, r) => s + Number(r.value_diff), 0);
      const shortage = gaps.filter((r) => Number(r.difference) < 0).reduce((s, r) => s - Number(r.value_diff), 0);
      return {
        ...base, title: `Inventaire ${inv.reference}`, subtitle: `Clôturé le ${fmtDate(String(inv.completed_at).slice(0, 10))} par ${inv.completed_by_name ?? '-'}`,
        columns: [C('code', 'Code'), C('product', 'Produit'), C('batch_number', 'Lot'), C('theoretical_qty', 'Théorique', 'number'), C('counted_qty', 'Compté', 'number'), C('difference', 'Écart', 'number'), C('unit_cost', 'Coût unitaire', 'cdf'), C('value_diff', 'Valeur écart', 'cdf')],
        rows,
        summary: [{ label: 'Lignes inventoriées', value: rows.length, format: 'number' }, { label: 'Lignes comptées', value: counted.length, format: 'number' }, { label: 'Écarts constatés', value: gaps.length, format: 'number' }, { label: 'Manquant (valeur)', value: shortage, format: 'cdf' }, { label: 'Excédent (valeur)', value: surplus, format: 'cdf' }],
        empty_message: 'Aucune ligne dans cet inventaire.',
      };
    }
    default:
      throw new Error('REPORT_UNKNOWN');
  }
}
