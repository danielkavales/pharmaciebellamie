import { getDb } from '../db/db';
import { getSettingNumber } from './settings';
import { addDays, nowLocal, todayLocal } from '../utils/time';

interface NotifInput {
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  link?: string | null;
  userId?: number | null;
}

interface Alert extends NotifInput {
  key: string;
}

/** Crée une notification événementielle (annulation, retour, sauvegarde...). */
export function pushNotification(input: NotifInput): void {
  getDb()
    .prepare(
      `INSERT INTO notifications (type, title, message, severity, link, dedupe_key, is_read, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
    )
    .run(input.type, input.title, input.message, input.severity, input.link ?? null, input.userId ?? null, nowLocal());
}

/** Calcule les alertes système actives à partir de l'état réel de la base. */
function computeActiveAlerts(): Alert[] {
  const db = getDb();
  const today = todayLocal();
  const expiryDays = getSettingNumber('expiry_alert_days', 90);
  const alertLimit = addDays(today, expiryDays);
  const alerts: Alert[] = [];

  // Stock faible et rupture
  const stockRows = db
    .prepare(
      `SELECT p.id, p.name, p.min_stock, COALESCE(s.quantity, 0) AS quantity
       FROM products p LEFT JOIN v_product_stock s ON s.product_id = p.id
       WHERE p.active = 1`,
    )
    .all() as { id: number; name: string; min_stock: number; quantity: number }[];
  for (const p of stockRows) {
    if (p.quantity <= 0) {
      alerts.push({
        key: `out_stock:${p.id}`,
        type: 'out_of_stock',
        title: 'Rupture de stock',
        message: `${p.name} est épuisé. Pensez à passer une commande.`,
        severity: 'danger',
        link: `/products?search=${encodeURIComponent(p.name)}`,
      });
    } else if (p.quantity <= p.min_stock) {
      alerts.push({
        key: `low_stock:${p.id}`,
        type: 'low_stock',
        title: 'Stock faible',
        message: `${p.name} : ${p.quantity} unité(s) restante(s) (seuil ${p.min_stock}).`,
        severity: 'warning',
        link: `/stock?search=${encodeURIComponent(p.name)}`,
      });
    }
  }

  // Lots proches de l'expiration / expirés
  const batchRows = db
    .prepare(
      `SELECT b.id, b.batch_number, b.expiry_date, b.quantity_remaining, p.name, p.id AS product_id
       FROM product_batches b JOIN products p ON p.id = b.product_id
       WHERE b.quantity_remaining > 0 AND p.active = 1 AND b.expiry_date <= ?`,
    )
    .all(alertLimit) as {
    id: number;
    batch_number: string;
    expiry_date: string;
    quantity_remaining: number;
    name: string;
    product_id: number;
  }[];
  for (const b of batchRows) {
    if (b.expiry_date < today) {
      alerts.push({
        key: `expired:${b.id}`,
        type: 'expired',
        title: 'Produit expiré',
        message: `Lot ${b.batch_number} de ${b.name} expiré le ${b.expiry_date} (${b.quantity_remaining} unité(s)).`,
        severity: 'danger',
        link: '/stock?tab=expired',
      });
    } else {
      alerts.push({
        key: `expiring:${b.id}`,
        type: 'expiring',
        title: 'Expiration proche',
        message: `Lot ${b.batch_number} de ${b.name} expire le ${b.expiry_date} (${b.quantity_remaining} unité(s)).`,
        severity: 'warning',
        link: '/stock?tab=expiring',
      });
    }
  }

  // Commandes non réceptionnées
  const orders = db
    .prepare(
      `SELECT pu.id, pu.reference, pu.order_date, pu.expected_date, s.name AS supplier
       FROM purchases pu JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pu.status = 'ordered'`,
    )
    .all() as { id: number; reference: string; order_date: string; expected_date: string | null; supplier: string }[];
  for (const o of orders) {
    const late = o.expected_date && o.expected_date < today;
    alerts.push({
      key: `pending_purchase:${o.id}`,
      type: 'pending_purchase',
      title: late ? 'Commande en retard' : 'Commande non réceptionnée',
      message: `Commande ${o.reference} (${o.supplier}) ${late ? 'était attendue le ' + o.expected_date : 'en attente de réception'}.`,
      severity: late ? 'danger' : 'info',
      link: '/purchases',
    });
  }

  // Dettes fournisseurs
  const debts = db
    .prepare(
      `SELECT s.id, s.name, SUM(pu.total_amount - pu.amount_paid) AS balance
       FROM purchases pu JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pu.status IN ('ordered','partially_received','received')
       GROUP BY s.id HAVING balance > 0`,
    )
    .all() as { id: number; name: string; balance: number }[];
  for (const d of debts) {
    alerts.push({
      key: `supplier_debt:${d.id}`,
      type: 'supplier_debt',
      title: 'Dette fournisseur',
      message: `${d.name} : solde restant dû de ${d.balance.toLocaleString('fr-FR')} CDF.`,
      severity: 'warning',
      link: `/suppliers?search=${encodeURIComponent(d.name)}`,
    });
  }

  // Écarts de caisse (20 dernières caisses clôturées avec écart)
  const gaps = db
    .prepare(
      `SELECT c.id, c.reference, c.difference, u.full_name
       FROM cash_registers c JOIN users u ON u.id = c.user_id
       WHERE c.status = 'closed' AND c.difference IS NOT NULL AND c.difference <> 0
       ORDER BY c.closed_at DESC LIMIT 20`,
    )
    .all() as { id: number; reference: string; difference: number; full_name: string }[];
  for (const g of gaps) {
    alerts.push({
      key: `cash_gap:${g.id}`,
      type: 'cash_gap',
      title: 'Écart de caisse',
      message: `Caisse ${g.reference} (${g.full_name}) : écart de ${g.difference > 0 ? '+' : ''}${g.difference.toLocaleString('fr-FR')} CDF.`,
      severity: 'warning',
      link: '/cash?tab=registers',
    });
  }

  return alerts;
}

/**
 * Synchronise les alertes système : supprime celles qui ne sont plus pertinentes
 * et insère les nouvelles. L'état « lu » est conservé tant que l'alerte reste active.
 */
export function syncSystemAlerts(): void {
  const db = getDb();
  const sync = db.transaction(() => {
    const alerts = computeActiveAlerts();
    const activeKeys = new Set(alerts.map((a) => a.key));
    const existing = db.prepare('SELECT id, dedupe_key FROM notifications WHERE dedupe_key IS NOT NULL').all() as {
      id: number;
      dedupe_key: string;
    }[];
    const existingKeys = new Set(existing.map((e) => e.dedupe_key));
    const del = db.prepare('DELETE FROM notifications WHERE id = ?');
    for (const row of existing) {
      if (!activeKeys.has(row.dedupe_key)) del.run(row.id);
    }
    const ins = db.prepare(
      `INSERT INTO notifications (type, title, message, severity, link, dedupe_key, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    );
    const now = nowLocal();
    for (const a of alerts) {
      if (!existingKeys.has(a.key)) {
        ins.run(a.type, a.title, a.message, a.severity, a.link ?? null, a.key, now);
      }
    }
  });
  sync();
}

export function listNotifications(limit = 60) {
  syncSystemAlerts();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, type, title, message, severity, link, dedupe_key, is_read, created_at
       FROM notifications
       ORDER BY is_read ASC, CASE severity WHEN 'danger' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, id DESC
       LIMIT ?`,
    )
    .all(limit) as { is_read: number }[];
  const unread = (db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE is_read = 0').get() as { c: number }).c;
  return {
    items: rows.map((r) => ({ ...r, is_read: !!r.is_read })),
    unread,
    total: (db.prepare('SELECT COUNT(*) AS c FROM notifications').get() as { c: number }).c,
  };
}

export function markNotificationRead(id: number): boolean {
  return getDb().prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id).changes > 0;
}

export function markAllNotificationsRead(): number {
  return getDb().prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run().changes;
}
