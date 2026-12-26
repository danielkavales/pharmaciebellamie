import { Router } from 'express';
import { getDb } from '../db/db';
import { requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { autoProductCode, cleanOptional, findDuplicates, normalizeText, parseIntStrict } from '../services/products';
import { badRequest, conflict, notFound } from '../utils/errors';
import { nowLocal, todayLocal } from '../utils/time';

const router = Router();

// ------------------------- Catégories (montées sous /api/products/categories) ----
router.get('/categories', requirePermission('products.view'), (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.name, c.description, c.created_at,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
       FROM categories c ORDER BY c.name COLLATE NOCASE`,
    )
    .all();
  res.json({ items: rows });
});

router.post('/categories', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw badRequest('Le nom de la catégorie est obligatoire.');
  if (name.length > 100) throw badRequest('Nom de catégorie trop long.');
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').get(name)) throw conflict('Cette catégorie existe déjà.');
  const info = db.prepare('INSERT INTO categories (name, description, created_at) VALUES (?, ?, ?)').run(name, String(req.body?.description ?? '').trim() || null, nowLocal());
  logFromRequest(req, 'Catégorie créée', 'Produits', 'category', Number(info.lastInsertRowid), { name });
  res.status(201).json({ id: Number(info.lastInsertRowid), name });
});

router.put('/categories/:id', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(id)) throw notFound('Catégorie introuvable.');
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw badRequest('Le nom de la catégorie est obligatoire.');
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, id)) throw conflict('Une autre catégorie porte déjà ce nom.');
  db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, String(req.body?.description ?? '').trim() || null, id);
  logFromRequest(req, 'Catégorie modifiée', 'Produits', 'category', id, { name });
  res.json({ id, name });
});

router.delete('/categories/:id', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const cat = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!cat) throw notFound('Catégorie introuvable.');
  const count = (db.prepare('SELECT COUNT(*) AS c FROM products WHERE category_id = ?').get(id) as { c: number }).c;
  if (count > 0) throw conflict(`Cette catégorie contient ${count} produit(s). Réaffectez-les avant de la supprimer.`);
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  logFromRequest(req, 'Catégorie supprimée', 'Produits', 'category', id, { name: cat.name });
  res.json({ ok: true });
});

// ------------------------- Export / modèle CSV -----------------------
const CSV_HEADERS = [
  'code', 'nom', 'dci', 'categorie', 'forme', 'dosage', 'unite', 'laboratoire', 'pays', 'prix_achat', 'prix_vente',
  'seuil_min', 'fournisseur', 'description', 'actif', 'quantite_initiale', 'lot', 'date_expiration', 'date_fabrication',
];

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

router.get('/export', requirePermission('products.view'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.*, c.name AS category_name, s.name AS supplier_name FROM products p
       LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id ORDER BY p.name`,
    )
    .all() as Record<string, unknown>[];
  const lines = [CSV_HEADERS.join(';')];
  for (const p of rows) {
    lines.push(
      [p.code, p.name, p.dci, p.category_name, p.form, p.dosage, p.packaging_unit, p.manufacturer, p.country, p.purchase_price, p.sale_price, p.min_stock, p.supplier_name, p.description, p.active ? 'oui' : 'non', '', '', '', '']
        .map(csvEscape)
        .join(';'),
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="catalogue-pharmacie-bellamie.csv"');
  res.send('\uFEFF' + lines.join('\r\n'));
});

router.get('/template', requirePermission('products.view'), (_req, res) => {
  const example = [
    CSV_HEADERS.join(';'),
    'MED-1001;Paracétamol 500 mg;Paracétamol;Antalgiques;Comprimé;500 mg;Plaquette de 10;Exemple Pharma;France;800;1500;20;Fournisseur Exemple;Antalgique et antipyrétique;oui;50;LOT-EX-01;31/12/2027;01/01/2025',
  ].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="modele-import-catalogue.csv"');
  res.send('\uFEFF' + example);
});

/** Nombre entier d'un CSV : accepte les espaces de milliers et les décimales « ,00 » ou « .00 ». */
function parseCsvInt(v: unknown, label: string, min = 0): number {
  let s = typeof v === 'string' ? v.trim().replace(/[\s\u00A0\u202F]/g, '') : v;
  if (typeof s === 'string' && /^[+-]?\d+[.,]0+$/.test(s)) s = s.replace(/[.,]0+$/, '');
  return parseIntStrict(s, label, min);
}

function parseCsvDate(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^(\d{4})-(\d{2})-(\d{2})$/.test(s)) return s;
  return 'INVALID';
}

router.post('/import', requirePermission('products.manage'), (req, res) => {
  const db = getDb();
  const { rows, update_existing } = req.body ?? {};
  if (!Array.isArray(rows) || rows.length === 0) throw badRequest('Aucune ligne à importer.');
  if (rows.length > 5000) throw badRequest('Import limité à 5 000 lignes par fichier.');
  const updateExisting = update_existing === true;
  const today = todayLocal();
  const now = nowLocal();
  const errors: { row: number; message: string }[] = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  const findCategory = db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE');
  const insCategory = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)');
  const findSupplier = db.prepare('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE');
  const insSupplier = db.prepare('INSERT INTO suppliers (name, active, created_at, updated_at) VALUES (?, 1, ?, ?)');
  const findByCode = db.prepare('SELECT id, code FROM products WHERE code = ? COLLATE NOCASE');
  const insProduct = db.prepare(
    `INSERT INTO products (code, name, dci, category_id, form, dosage, packaging_unit, manufacturer, country, purchase_price, sale_price, min_stock, supplier_id, description, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // Le prix d'achat du CSV est en CDF : on remet le prix d'origine USD à zéro pour garder les deux valeurs cohérentes.
  const updProduct = db.prepare(
    `UPDATE products SET name = ?, dci = ?, category_id = ?, form = ?, dosage = ?, packaging_unit = ?, manufacturer = ?, country = ?,
       purchase_price = ?, purchase_currency = 'CDF', purchase_price_fx = 0, sale_price = ?, min_stock = ?, supplier_id = ?, description = ?, active = ?, updated_at = ? WHERE id = ?`,
  );
  const insBatch = db.prepare(
    `INSERT INTO product_batches (product_id, batch_number, manufacture_date, expiry_date, quantity_received, quantity_remaining, purchase_price, supplier_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insMove = db.prepare(
    `INSERT INTO stock_movements (product_id, batch_id, type, quantity, unit_cost, reason, reference_type, reference_id, user_id, created_at)
     VALUES (?, ?, 'initial', ?, ?, 'Import du catalogue', 'product', ?, ?, ?)`,
  );

  // Une ligne = un point de sauvegarde : si une erreur survient en cours de ligne (lot, mouvement…),
  // tout ce que la ligne avait écrit est annulé, pour ne jamais laisser un produit sans stock ni traçabilité.
  const runRow = db.transaction((raw: Record<string, unknown>, idx: number): 'created' | 'updated' => {
    {
      let outcome: 'created' | 'updated' = 'created';
      const name = String(raw['nom'] ?? raw['name'] ?? '').trim();
        if (!name) throw new Error('Le nom (nom) est obligatoire.');
        if (name.length > 180) throw new Error('Le nom commercial est trop long (180 caractères maximum).');
        const dci = cleanOptional(raw['dci'], 160);
        const form = cleanOptional(raw['forme'], 80);
        const dosage = cleanOptional(raw['dosage'], 80);
        const purchasePrice = parseCsvInt(raw['prix_achat'] ?? 0, "prix d'achat", 0);
        const salePrice = parseCsvInt(raw['prix_vente'] ?? 0, 'prix de vente', 0);
        const minStock = parseCsvInt(raw['seuil_min'] === '' || raw['seuil_min'] === undefined ? 5 : raw['seuil_min'], 'seuil minimal', 0);
        const active = !['non', 'no', 'false', '0', 'inactif'].includes(normalizeText(raw['actif'] ?? 'oui'));

        const categoryName = cleanOptional(raw['categorie'], 100);
        let categoryId: number | null = null;
        if (categoryName) {
          const c = findCategory.get(categoryName) as { id: number } | undefined;
          categoryId = c ? c.id : Number(insCategory.run(categoryName, now).lastInsertRowid);
        }
        const supplierName = cleanOptional(raw['fournisseur'], 150);
        let supplierId: number | null = null;
        if (supplierName) {
          const s = findSupplier.get(supplierName) as { id: number } | undefined;
          supplierId = s ? s.id : Number(insSupplier.run(supplierName, now, now).lastInsertRowid);
        }

        const codeIn = cleanOptional(raw['code'], 40)?.toUpperCase() ?? null;
        let existing = codeIn ? (findByCode.get(codeIn) as { id: number; code: string } | undefined) : undefined;
        if (!existing) {
          const dup = findDuplicates({ name, dci, dosage, form });
          if (dup.length) {
            if (updateExisting) existing = { id: dup[0].id, code: dup[0].code };
            else throw new Error(`Doublon probable avec « ${dup[0].name} » (${dup[0].code}) — ${dup[0].reason}.`);
          }
        }

        let productId: number;
        const code = codeIn ?? existing?.code ?? autoProductCode();
        if (existing) {
          if (!updateExisting) throw new Error(`Le produit avec le code ${code} existe déjà.`);
          updProduct.run(name, dci, categoryId, form, dosage, cleanOptional(raw['unite'], 60), cleanOptional(raw['laboratoire'], 120), cleanOptional(raw['pays'], 80), purchasePrice, salePrice, minStock, supplierId, cleanOptional(raw['description'], 1500), active ? 1 : 0, now, existing.id);
          productId = existing.id;
          outcome = 'updated';
        } else {
          const info = insProduct.run(code, name, dci, categoryId, form, dosage, cleanOptional(raw['unite'], 60), cleanOptional(raw['laboratoire'], 120), cleanOptional(raw['pays'], 80), purchasePrice, salePrice, minStock, supplierId, cleanOptional(raw['description'], 1500), active ? 1 : 0, now, now);
          productId = Number(info.lastInsertRowid);
        }

        const qtyRaw = raw['quantite_initiale'];
        const qty = qtyRaw === '' || qtyRaw === undefined || qtyRaw === null ? 0 : parseCsvInt(qtyRaw, 'quantité initiale', 0);
        if (qty > 0) {
          const lot = cleanOptional(raw['lot'], 60);
          const expiry = parseCsvDate(raw['date_expiration']);
          const mfg = parseCsvDate(raw['date_fabrication']);
          if (!lot) throw new Error('Le lot est obligatoire lorsqu’une quantité initiale est fournie.');
          if (!expiry || expiry === 'INVALID') throw new Error("Date d'expiration invalide (format JJ/MM/AAAA).");
          if (expiry < today) throw new Error("La date d'expiration du lot initial est déjà dépassée.");
          if (mfg === 'INVALID') throw new Error('Date de fabrication invalide (format JJ/MM/AAAA).');
          if (mfg && mfg > expiry) throw new Error("La date de fabrication ne peut pas être postérieure à la date d'expiration.");
          const batchInfo = insBatch.run(productId, lot, mfg, expiry, qty, qty, purchasePrice, supplierId, now);
          insMove.run(productId, Number(batchInfo.lastInsertRowid), qty, purchasePrice, productId, req.user?.id ?? null, now);
        }
      return outcome;
    }
  });

  for (let idx = 0; idx < rows.length; idx++) {
    try {
      const outcome = runRow(rows[idx] as Record<string, unknown>, idx);
      if (outcome === 'updated') updated++;
      else created++;
    } catch (err) {
      skipped++;
      errors.push({ row: idx + 2, message: err instanceof Error ? err.message : 'Erreur inconnue' });
    }
  }
  logFromRequest(req, 'Import du catalogue', 'Produits', 'product', null, { created, updated, skipped, errors: errors.length });
  res.json({ created, updated, skipped, errors: errors.slice(0, 100) });
});

export default router;
