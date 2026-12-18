import { Router } from 'express';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from '../config';
import { getDb } from '../db/db';
import { requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { nextDailyReference } from '../services/sales';
import { pushNotification, syncSystemAlerts } from '../services/notifications';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { nowLocal, timestampRange, todayLocal } from '../utils/time';

const router = Router();

function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isPrivileged(roleCode: string): boolean {
  return roleCode === 'admin' || roleCode === 'manager';
}

function openRegisterForUser(userId: number): { id: number; reference: string } | undefined {
  const db = getDb();
  return db.prepare("SELECT id, reference FROM cash_registers WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(userId) as
    | { id: number; reference: string }
    | undefined;
}

function registerTotals(id: number) {
  return getDb()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0) AS total_in,
              COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0) AS total_out
       FROM cash_movements WHERE cash_register_id = ?`,
    )
    .get(id) as { total_in: number; total_out: number };
}

function formatRegister(row: Record<string, unknown>) {
  const totalIn = Number(row.total_in ?? 0);
  const totalOut = Number(row.total_out ?? 0);
  const opening = Number(row.opening_balance ?? 0);
  return { ...row, total_in: totalIn, total_out: totalOut, expected: opening + totalIn - totalOut };
}

// ============================ DÉPENSES ================================
router.get('/expenses', requirePermission('expenses.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (q.from) {
    where.push('date(e.expense_date) >= date(?)');
    params.push(q.from);
  }
  if (q.to) {
    where.push('date(e.expense_date) <= date(?)');
    params.push(q.to);
  }
  if (q.category) {
    where.push('e.category = ?');
    params.push(q.category);
  }
  if (q.search) {
    const like = `%${q.search}%`;
    where.push('(e.description LIKE ? OR e.reference LIKE ? OR e.category LIKE ?)');
    params.push(like, like, like);
  }
  const items = db
    .prepare(
      `SELECT e.*, u.full_name AS created_by_name, c.reference AS register_reference
       FROM expenses e LEFT JOIN users u ON u.id = e.created_by LEFT JOIN cash_registers c ON c.id = e.cash_register_id
       WHERE ${where.join(' AND ')} ORDER BY e.expense_date DESC, e.id DESC LIMIT 500`,
    )
    .all(...params);
  const byCategory = db
    .prepare(`SELECT e.category, COUNT(*) AS count, COALESCE(SUM(e.amount), 0) AS total FROM expenses e WHERE ${where.join(' AND ')} GROUP BY e.category ORDER BY total DESC`)
    .all(...params);
  const total = (byCategory as { total: number }[]).reduce((s, r) => s + r.total, 0);
  res.json({ items, by_category: byCategory, total });
});

router.get('/expenses/categories', requirePermission('expenses.view'), (_req, res) => {
  const used = (getDb().prepare('SELECT DISTINCT category FROM expenses ORDER BY category').all() as { category: string }[]).map((r) => r.category);
  res.json({ items: [...new Set([...EXPENSE_CATEGORIES, ...used])] });
});

router.post('/expenses', requirePermission('expenses.manage'), (req, res) => {
  const db = getDb();
  const b = req.body ?? {};
  const category = String(b.category ?? '').trim();
  const description = String(b.description ?? '').trim();
  const amount = Number(b.amount);
  const method = String(b.payment_method ?? 'cash');
  if (!category) throw badRequest('La catégorie de dépense est obligatoire.');
  if (!description) throw badRequest('La description de la dépense est obligatoire.');
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest('Le montant doit être un entier positif.');
  if (!PAYMENT_METHODS.includes(method as never)) throw badRequest('Mode de paiement invalide.');
  const date = b.expense_date && isDate(String(b.expense_date)) ? String(b.expense_date) : todayLocal();
  const now = nowLocal();

  const run = db.transaction(() => {
    const reference = nextDailyReference(db, 'expenses', 'reference', 'DEP', todayLocal());
    let registerId: number | null = null;
    if (method === 'cash') registerId = openRegisterForUser(req.user!.id)?.id ?? null;
    const info = db
      .prepare(
        `INSERT INTO expenses (reference, category, description, amount, expense_date, payment_method, cash_register_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(reference, category.slice(0, 80), description.slice(0, 500), amount, date, method, registerId, req.user!.id, now);
    const id = Number(info.lastInsertRowid);
    if (registerId) {
      db.prepare(
        `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
         VALUES (?, 'out', 'expense', ?, 'expense', ?, ?, ?, ?)`,
      ).run(registerId, amount, id, `Dépense ${reference} — ${category} : ${description}`.slice(0, 300), req.user!.id, now);
    }
    return { id, reference, cash_register_imputed: !!registerId };
  });
  const result = run();
  logFromRequest(req, 'Dépense enregistrée', 'Trésorerie', 'expense', result.id, { reference: result.reference, amount, category });
  res.status(201).json(result);
});

// ============================ CAISSES =================================
router.get('/cash/current', requirePermission('cash.view'), (req, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.*, u.full_name AS user_name,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'in' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_in,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'out' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_out
       FROM cash_registers c JOIN users u ON u.id = c.user_id
       WHERE c.user_id = ? AND c.status = 'open' ORDER BY c.id DESC LIMIT 1`,
    )
    .get(req.user!.id) as Record<string, unknown> | undefined;
  res.json({ register: row ? formatRegister(row) : null });
});

router.get('/cash/registers', requirePermission('cash.view'), (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  const range = timestampRange('c.opened_at', q.from, q.to);
  where.push(range.sql);
  params.push(...range.params);
  if (q.user_id) {
    where.push('c.user_id = ?');
    params.push(Number(q.user_id));
  }
  if (q.status) {
    where.push('c.status = ?');
    params.push(q.status);
  }
  const rows = db
    .prepare(
      `SELECT c.*, u.full_name AS user_name,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'in' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_in,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'out' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_out,
              (SELECT COUNT(*) FROM cash_movements m WHERE m.cash_register_id = c.id) AS movement_count
       FROM cash_registers c JOIN users u ON u.id = c.user_id
       WHERE ${where.join(' AND ')} ORDER BY c.id DESC LIMIT 300`,
    )
    .all(...params) as Record<string, unknown>[];
  res.json({ items: rows.map(formatRegister) });
});

router.get('/cash/registers/:id', requirePermission('cash.view'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT c.*, u.full_name AS user_name,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'in' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_in,
              COALESCE((SELECT SUM(CASE WHEN m.type = 'out' THEN m.amount ELSE 0 END) FROM cash_movements m WHERE m.cash_register_id = c.id), 0) AS total_out
       FROM cash_registers c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) throw notFound('Caisse introuvable.');
  const movements = db
    .prepare(
      `SELECT m.*, u.full_name AS user_name FROM cash_movements m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.cash_register_id = ? ORDER BY m.id DESC`,
    )
    .all(id);
  res.json({ register: formatRegister(row), movements });
});

router.post('/cash/open', requirePermission('cash.manage'), (req, res) => {
  const db = getDb();
  const opening = Number(req.body?.opening_balance ?? 0);
  if (!Number.isInteger(opening) || opening < 0) throw badRequest('Le solde initial doit être un entier positif ou nul.');
  const existing = openRegisterForUser(req.user!.id);
  if (existing) throw conflict(`Vous avez déjà une caisse ouverte (${existing.reference}).`, 'REGISTER_OPEN', existing);
  const now = nowLocal();
  const run = db.transaction(() => {
    const reference = nextDailyReference(db, 'cash_registers', 'reference', 'CAI', todayLocal());
    const info = db
      .prepare("INSERT INTO cash_registers (reference, user_id, opened_at, opening_balance, status, notes) VALUES (?, ?, ?, ?, 'open', ?)")
      .run(reference, req.user!.id, now, opening, String(req.body?.notes ?? '').trim().slice(0, 500) || null);
    return { id: Number(info.lastInsertRowid), reference };
  });
  const result = run();
  logFromRequest(req, 'Ouverture de caisse', 'Trésorerie', 'cash_register', result.id, { reference: result.reference, opening_balance: opening });
  res.status(201).json(result);
});

router.post('/cash/registers/:id/close', requirePermission('cash.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const physical = Number(req.body?.physical_balance);
  if (!Number.isInteger(physical) || physical < 0) throw badRequest('Le solde physique compté doit être un entier positif ou nul.');
  const now = nowLocal();
  const run = db.transaction(() => {
    const row = db.prepare('SELECT * FROM cash_registers WHERE id = ?').get(id) as
      | { id: number; reference: string; user_id: number; status: string; opening_balance: number }
      | undefined;
    if (!row) throw notFound('Caisse introuvable.');
    if (row.status !== 'open') throw conflict('Cette caisse est déjà fermée.');
    if (row.user_id !== req.user!.id && !isPrivileged(req.user!.role_code)) throw forbidden('Seul le caissier titulaire ou un responsable peut fermer cette caisse.');
    const totals = registerTotals(id);
    const expected = row.opening_balance + totals.total_in - totals.total_out;
    const difference = physical - expected;
    db.prepare(
      "UPDATE cash_registers SET status = 'closed', closed_at = ?, expected_balance = ?, physical_balance = ?, difference = ?, closing_notes = ? WHERE id = ?",
    ).run(now, expected, physical, difference, String(req.body?.notes ?? '').trim().slice(0, 500) || null, id);
    if (difference !== 0) {
      pushNotification({
        type: 'cash_gap',
        title: 'Écart de caisse constaté',
        message: `Caisse ${row.reference} clôturée par ${req.user!.full_name} : solde théorique ${expected.toLocaleString('fr-FR')} CDF, solde physique ${physical.toLocaleString('fr-FR')} CDF, écart ${difference > 0 ? '+' : ''}${difference.toLocaleString('fr-FR')} CDF.`,
        severity: 'warning',
        link: '/cash?tab=registers',
      });
    }
    syncSystemAlerts();
    return { id, reference: row.reference, opening_balance: row.opening_balance, total_in: totals.total_in, total_out: totals.total_out, expected_balance: expected, physical_balance: physical, difference };
  });
  const result = run();
  logFromRequest(req, 'Fermeture de caisse', 'Trésorerie', 'cash_register', id, result);
  res.json(result);
});

router.post('/cash/registers/:id/movements', requirePermission('cash.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const b = req.body ?? {};
  const type = String(b.type ?? '');
  if (!['in', 'out'].includes(type)) throw badRequest('Type de mouvement invalide.');
  const amount = Number(b.amount);
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest('Le montant doit être un entier positif.');
  const category = String(b.category ?? 'other');
  if (!['deposit', 'withdrawal', 'other'].includes(category)) throw badRequest('Catégorie de mouvement invalide.');
  const description = String(b.description ?? '').trim();
  if (!description) throw badRequest('La description du mouvement est obligatoire.');
  const row = db.prepare('SELECT * FROM cash_registers WHERE id = ?').get(id) as { id: number; reference: string; user_id: number; status: string } | undefined;
  if (!row) throw notFound('Caisse introuvable.');
  if (row.status !== 'open') throw conflict('Impossible de saisir un mouvement sur une caisse fermée.');
  if (row.user_id !== req.user!.id && !isPrivileged(req.user!.role_code)) throw forbidden('Seul le caissier titulaire ou un responsable peut saisir un mouvement.');
  const info = db
    .prepare(
      `INSERT INTO cash_movements (cash_register_id, type, category, amount, reference_type, reference_id, description, user_id, created_at)
       VALUES (?, ?, ?, ?, 'manual', NULL, ?, ?, ?)`,
    )
    .run(id, type, category, amount, description.slice(0, 300), req.user!.id, nowLocal());
  logFromRequest(req, type === 'in' ? 'Alimentation de caisse' : 'Retrait de caisse', 'Trésorerie', 'cash_register', id, { amount, description });
  res.status(201).json({ id: Number(info.lastInsertRowid), register_id: id, type, amount });
});

export default router;
