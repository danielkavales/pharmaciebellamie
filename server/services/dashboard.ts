import { getDb } from '../db/db';
import { addDays, startOfMonth, startOfWeek, todayLocal } from '../utils/time';

const VALID_SALE = "s.status <> 'cancelled'";

/**
 * Définitions du chiffre d'affaires (ventes validées, hors ventes annulées) :
 * - CA brut   = somme des sous-totaux, avant remises et avant retours.
 * - CA net    = CA brut - remises accordées - retours/remboursements
 *              = somme des totaux encaissables - retours.
 */
export function grossSales(from: string, to: string): number {
  return (
    getDb()
      .prepare(`SELECT COALESCE(SUM(s.subtotal), 0) AS v FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?`)
      .get(from, to) as { v: number }
  ).v;
}

export function discountsTotal(from: string, to: string): number {
  return (
    getDb()
      .prepare(`SELECT COALESCE(SUM(s.discount_amount), 0) AS v FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?`)
      .get(from, to) as { v: number }
  ).v;
}

export function netRevenue(from: string, to: string): number {
  const db = getDb();
  const sales = db
    .prepare(`SELECT COALESCE(SUM(s.total), 0) AS v FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?`)
    .get(from, to) as { v: number };
  const returns = db
    .prepare('SELECT COALESCE(SUM(r.total_amount), 0) AS v FROM returns r WHERE date(r.created_at) BETWEEN ? AND ?')
    .get(from, to) as { v: number };
  return sales.v - returns.v;
}

export function returnsTotal(from: string, to: string): number {
  return (getDb().prepare('SELECT COALESCE(SUM(total_amount), 0) AS v FROM returns WHERE date(created_at) BETWEEN ? AND ?').get(from, to) as { v: number }).v;
}

/** Coût des marchandises vendues net des retours (le coût des unités retournées est neutralisé). */
export function cogsNet(from: string, to: string): number {
  const db = getDb();
  const sold = db
    .prepare(
      `SELECT COALESCE(SUM(si.cost_unit * si.quantity), 0) AS v
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?`,
    )
    .get(from, to) as { v: number };
  const returned = db
    .prepare(
      `SELECT COALESCE(SUM(si.cost_unit * ri.quantity), 0) AS v
       FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id
       WHERE date(r.created_at) BETWEEN ? AND ?`,
    )
    .get(from, to) as { v: number };
  return sold.v - returned.v;
}

export function getDashboard() {
  const db = getDb();
  const today = todayLocal();
  const weekStart = startOfWeek(today);
  const monthStart = startOfMonth(today);

  // --- Chiffre d'affaires
  const revenueToday = netRevenue(today, today);
  const revenueWeek = netRevenue(weekStart, today);
  const revenueMonth = netRevenue(monthStart, today);
  const monthCogs = cogsNet(monthStart, today);
  const monthGrossProfit = revenueMonth - monthCogs;
  const monthMargin = revenueMonth > 0 ? Math.round((monthGrossProfit / revenueMonth) * 1000) / 10 : 0;
  const monthDiscounts = (
    db.prepare(`SELECT COALESCE(SUM(s.discount_amount), 0) AS v FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?`).get(monthStart, today) as { v: number }
  ).v;
  const monthReturns = returnsTotal(monthStart, today);

  const totalSales = (db.prepare(`SELECT COUNT(*) AS c FROM sales s WHERE ${VALID_SALE}`).get() as { c: number }).c;
  const todaySalesCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) = ?`).get(today) as { c: number }
  ).c;

  // --- Produits et stock
  const productRows = db
    .prepare(
      `SELECT p.id, p.name, p.min_stock, p.sale_price, p.purchase_price, p.category_id,
              COALESCE(s.quantity, 0) AS quantity,
              COALESCE((SELECT SUM(b.quantity_remaining) FROM product_batches b WHERE b.product_id = p.id AND b.quantity_remaining > 0 AND b.expiry_date >= ?), 0) AS sellable
       FROM products p LEFT JOIN v_product_stock s ON s.product_id = p.id
       WHERE p.active = 1`,
    )
    .all(today) as {
    id: number;
    name: string;
    min_stock: number;
    sale_price: number;
    purchase_price: number;
    category_id: number | null;
    quantity: number;
    sellable: number;
  }[];
  const productsActive = productRows.length;
  const available = productRows.filter((p) => p.sellable > 0).length;
  const outOfStock = productRows.filter((p) => p.sellable === 0).length;
  const lowStock = productRows.filter((p) => p.sellable > 0 && p.quantity <= p.min_stock).length;
  const reorder = productRows.filter((p) => p.sellable <= p.min_stock).length;

  const stockValue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(b.quantity_remaining * b.purchase_price), 0) AS purchase_value,
                COALESCE(SUM(b.quantity_remaining * p.sale_price), 0) AS sale_value
         FROM product_batches b JOIN products p ON p.id = b.product_id WHERE b.quantity_remaining > 0 AND p.active = 1`,
      )
      .get() as { purchase_value: number; sale_value: number }
  );

  const expiryDays = Number((db.prepare("SELECT value FROM application_settings WHERE key = 'expiry_alert_days'").get() as { value?: string } | undefined)?.value ?? 90);
  const expiringLimit = addDays(today, expiryDays);
  const expiringCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM product_batches b JOIN products p ON p.id = b.product_id
         WHERE b.quantity_remaining > 0 AND p.active = 1 AND b.expiry_date >= ? AND b.expiry_date <= ?`,
      )
      .get(today, expiringLimit) as { c: number }
  ).c;
  const expiredCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM product_batches b JOIN products p ON p.id = b.product_id
         WHERE b.quantity_remaining > 0 AND p.active = 1 AND b.expiry_date < ?`,
      )
      .get(today) as { c: number }
  ).c;

  // --- Approvisionnements
  const purchasesAll = (
    db.prepare("SELECT COALESCE(SUM(total_amount), 0) AS v FROM purchases WHERE status <> 'cancelled'").get() as { v: number }
  ).v;
  const purchasesMonth = (
    db.prepare("SELECT COALESCE(SUM(total_amount), 0) AS v FROM purchases WHERE status <> 'cancelled' AND date(order_date) BETWEEN ? AND ?").get(monthStart, today) as {
      v: number;
    }
  ).v;
  const pendingOrders = (
    db.prepare("SELECT COUNT(*) AS c FROM purchases WHERE status IN ('ordered','partially_received')").get() as { c: number }
  ).c;
  const supplierDebt = (
    db
      .prepare(
        "SELECT COALESCE(SUM(total_amount - amount_paid), 0) AS v FROM purchases WHERE status IN ('ordered','partially_received','received')",
      )
      .get() as { v: number }
  ).v;

  // --- Dernières transactions
  const recentSales = db
    .prepare(
      `SELECT s.id, s.reference, s.invoice_number, s.created_at, s.customer_name, s.total, s.status,
              u.full_name AS seller_name,
              (SELECT GROUP_CONCAT(DISTINCT p.method) FROM payments p WHERE p.sale_id = s.id) AS methods,
              (SELECT COALESCE(SUM(si.quantity), 0) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
       FROM sales s JOIN users u ON u.id = s.seller_id
       ORDER BY s.id DESC LIMIT 7`,
    )
    .all();

  // --- Produits les plus / moins vendus (30 derniers jours)
  const from30 = addDays(today, -29);
  const salesByProduct = db
    .prepare(
      `SELECT si.product_id, p.name, COALESCE(SUM(si.quantity), 0) AS qty, COALESCE(SUM(si.line_total), 0) AS revenue
       FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
       WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?
       GROUP BY si.product_id`,
    )
    .all(from30, today) as { product_id: number; name: string; qty: number; revenue: number }[];
  const salesMap = new Map(salesByProduct.map((r) => [r.product_id, r]));
  const topProducts = [...salesByProduct].sort((a, b) => b.qty - a.qty).slice(0, 5);
  const leastProducts = productRows
    .map((p) => ({ product_id: p.id, name: p.name, qty: salesMap.get(p.id)?.qty ?? 0, revenue: salesMap.get(p.id)?.revenue ?? 0 }))
    .sort((a, b) => a.qty - b.qty || a.name.localeCompare(b.name))
    .slice(0, 5);

  // --- Évolution du chiffre d'affaires (30 derniers jours)
  const dailyRows = db
    .prepare(
      `SELECT date(s.created_at) AS day, COALESCE(SUM(s.total), 0) AS revenue, COUNT(*) AS sales_count
       FROM sales s WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ? GROUP BY date(s.created_at)`,
    )
    .all(from30, today) as { day: string; revenue: number; sales_count: number }[];
  const dailyReturns = db
    .prepare('SELECT date(created_at) AS day, COALESCE(SUM(total_amount), 0) AS v FROM returns WHERE date(created_at) BETWEEN ? AND ? GROUP BY date(created_at)')
    .all(from30, today) as { day: string; v: number }[];
  const dayMap = new Map(dailyRows.map((r) => [r.day, r]));
  const returnMap = new Map(dailyReturns.map((r) => [r.day, r.v]));
  const revenueEvolution: { date: string; revenue: number; sales_count: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today, -i);
    const row = dayMap.get(d);
    revenueEvolution.push({
      date: d,
      revenue: (row?.revenue ?? 0) - (returnMap.get(d) ?? 0),
      sales_count: row?.sales_count ?? 0,
    });
  }

  // --- Répartition des ventes par catégorie (30 derniers jours)
  const categorySales = db
    .prepare(
      `SELECT COALESCE(c.name, 'Sans catégorie') AS name, COALESCE(SUM(si.line_total), 0) AS revenue, COALESCE(SUM(si.quantity), 0) AS quantity
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${VALID_SALE} AND date(s.created_at) BETWEEN ? AND ?
       GROUP BY c.id ORDER BY revenue DESC`,
    )
    .all(from30, today) as { name: string; revenue: number; quantity: number }[];

  // --- Alertes stock (liste pour le tableau de bord)
  const stockAlerts = productRows
    .filter((p) => p.sellable <= p.min_stock)
    .sort((a, b) => a.sellable - b.sellable)
    .slice(0, 7)
    .map((p) => ({ id: p.id, name: p.name, sellable: p.sellable, min_stock: p.min_stock, out: p.sellable === 0 }));

  return {
    generated_at: today,
    currency: 'CDF',
    kpis: {
      revenue_today: revenueToday,
      revenue_week: revenueWeek,
      revenue_month: revenueMonth,
      gross_profit_month: monthGrossProfit,
      margin_month: monthMargin,
      discounts_month: monthDiscounts,
      returns_month: monthReturns,
      total_sales: totalSales,
      today_sales_count: todaySalesCount,
      products_active: productsActive,
      products_available: available,
      products_out_of_stock: outOfStock,
      products_low_stock: lowStock,
      products_reorder: reorder,
      stock_value_purchase: stockValue.purchase_value,
      stock_value_sale: stockValue.sale_value,
      purchases_total: purchasesAll,
      purchases_month: purchasesMonth,
      pending_orders: pendingOrders,
      supplier_debt: supplierDebt,
      expiring_count: expiringCount,
      expired_count: expiredCount,
    },
    recent_sales: recentSales,
    top_products: topProducts,
    least_products: leastProducts,
    revenue_evolution: revenueEvolution,
    category_sales: categorySales,
    stock_alerts: stockAlerts,
  };
}
