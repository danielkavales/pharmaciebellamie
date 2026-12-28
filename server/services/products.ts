import { getDb } from '../db/db';
import { badRequest } from '../utils/errors';
import { getSettingNumber } from './settings';

export function normalizeText(input: unknown): string {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function cleanOptional(v: unknown, max = 120): string | null {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
}

export function parseIntStrict(v: unknown, label: string, min = 0): number {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isInteger(n) || n < min) throw badRequest(`${label} doit être un nombre entier supérieur ou égal à ${min}.`);
  return n;
}

export interface ProductFields {
  code?: string | null;
  name?: string;
  dci?: string | null;
  category_id?: number | string | null;
  form?: string | null;
  dosage?: string | null;
  packaging_unit?: string | null;
  plaquettes_per_box?: number | string | null;
  manufacturer?: string | null;
  country?: string | null;
  purchase_price?: number | string;
  purchase_currency?: string | null;
  sale_price?: number | string;
  price_currency?: string | null;
  min_stock?: number | string;
  supplier_id?: number | string | null;
  description?: string | null;
  active?: boolean | number | string;
  allow_duplicate?: boolean;
  initial_batch?: {
    batch_number?: string;
    expiry_date?: string;
    manufacture_date?: string | null;
    quantity?: number | string;
  };
}

/** Convertit un prix d'achat saisi en USD vers son équivalent CDF au taux du jour. */
function usdPurchaseToCdf(amount: number): number {
  if (amount === 0) return 0;
  const rate = getSettingNumber('exchange_rate_usd', 2800);
  if (!Number.isInteger(rate) || rate <= 0) throw badRequest('Taux de change USD invalide dans les paramètres.');
  return Math.round(amount * rate);
}

export function validateProductPayload(body: ProductFields) {
  const name = String(body.name ?? '').trim();
  if (!name) throw badRequest('Le nom commercial du médicament est obligatoire.');
  if (name.length > 180) throw badRequest('Le nom commercial est trop long (180 caractères maximum).');
  const purchaseEntered = parseIntStrict(body.purchase_price ?? 0, "Le prix d'achat", 0);
  const purchaseCurrency = String(body.purchase_currency ?? 'CDF').trim().toUpperCase() === 'USD' ? 'USD' : 'CDF';
  const purchasePrice = purchaseCurrency === 'USD' ? usdPurchaseToCdf(purchaseEntered) : purchaseEntered;
  const purchasePriceFx = purchaseCurrency === 'USD' ? purchaseEntered : 0;
  const salePrice = parseIntStrict(body.sale_price ?? 0, 'Le prix de vente', 0);
  if (salePrice === 0 && purchasePrice > 0) throw badRequest('Le prix de vente doit être supérieur à 0.');
  const priceCurrency = String(body.price_currency ?? 'CDF').trim().toUpperCase() === 'USD' ? 'USD' : 'CDF';
  const minStock = parseIntStrict(body.min_stock ?? 5, 'Le seuil minimal de stock', 0);
  const plaquettesRaw =
    body.plaquettes_per_box === undefined || body.plaquettes_per_box === null || String(body.plaquettes_per_box).trim() === ''
      ? 1
      : Number(body.plaquettes_per_box);
  if (!Number.isInteger(plaquettesRaw) || plaquettesRaw < 1 || plaquettesRaw > 10000) {
    throw badRequest('Le nombre de plaquettes par boîte doit être un entier entre 1 et 10 000.');
  }
  const db = getDb();
  const categoryId =
    body.category_id === null || body.category_id === undefined || String(body.category_id) === '' ? null : Number(body.category_id);
  if (categoryId !== null) {
    if (!Number.isInteger(categoryId) || !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) throw badRequest('Catégorie invalide.');
  }
  const supplierId =
    body.supplier_id === null || body.supplier_id === undefined || String(body.supplier_id) === '' ? null : Number(body.supplier_id);
  if (supplierId !== null) {
    if (!Number.isInteger(supplierId) || !db.prepare('SELECT id FROM suppliers WHERE id = ?').get(supplierId)) throw badRequest('Fournisseur invalide.');
  }
  const active = body.active === undefined ? true : body.active === true || body.active === 1 || body.active === '1' || body.active === 'true';
  return {
    code: cleanOptional(body.code, 40)?.toUpperCase() ?? null,
    name,
    dci: cleanOptional(body.dci, 160),
    category_id: categoryId,
    form: cleanOptional(body.form, 80),
    dosage: cleanOptional(body.dosage, 80),
    packaging_unit: cleanOptional(body.packaging_unit, 60),
    plaquettes_per_box: plaquettesRaw,
    manufacturer: cleanOptional(body.manufacturer, 120),
    country: cleanOptional(body.country, 80),
    purchase_price: purchasePrice,
    purchase_price_fx: purchasePriceFx,
    purchase_currency: purchaseCurrency,
    sale_price: salePrice,
    price_currency: priceCurrency,
    min_stock: minStock,
    supplier_id: supplierId,
    description: cleanOptional(body.description, 1500),
    active: active ? 1 : 0,
  };
}

/** Détecte les doublons probables : nom identique ou même DCI + dosage + forme. */
export function findDuplicates(
  fields: { name?: string | null; dci?: string | null; dosage?: string | null; form?: string | null },
  excludeId?: number,
) {
  const db = getDb();
  const rows = db.prepare('SELECT id, code, name, dci, dosage, form FROM products').all() as {
    id: number;
    code: string;
    name: string;
    dci: string | null;
    dosage: string | null;
    form: string | null;
  }[];
  const nName = normalizeText(fields.name);
  const nDci = normalizeText(fields.dci);
  const nDosage = normalizeText(fields.dosage);
  const nForm = normalizeText(fields.form);
  const matches: { id: number; code: string; name: string; dci: string | null; dosage: string | null; form: string | null; reason: string }[] = [];
  for (const r of rows) {
    if (excludeId && r.id === excludeId) continue;
    let reason = '';
    if (nName && normalizeText(r.name) === nName) reason = 'Nom identique';
    else if (nDci && nDosage && nForm && normalizeText(r.dci) === nDci && normalizeText(r.dosage) === nDosage && normalizeText(r.form) === nForm) {
      reason = 'Même DCI, dosage et forme';
    }
    if (reason) matches.push({ id: r.id, code: r.code, name: r.name, dci: r.dci, dosage: r.dosage, form: r.form, reason });
  }
  return matches;
}

export function autoProductCode(): string {
  const db = getDb();
  const row = db.prepare("SELECT code FROM products WHERE code LIKE 'MED-%' ORDER BY code DESC LIMIT 1").get() as { code: string } | undefined;
  let n = 1;
  if (row) {
    const num = Number(row.code.slice(4));
    if (Number.isFinite(num)) n = num + 1;
  }
  return `MED-${String(n).padStart(4, '0')}`;
}

export function stockStatus(sellable: number, quantity: number, minStock: number): 'out' | 'low' | 'ok' {
  return sellable <= 0 ? 'out' : quantity <= minStock ? 'low' : 'ok';
}
