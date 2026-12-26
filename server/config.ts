import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Racine du projet, indépendante du répertoire courant du processus. */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Dossier de données (base, factures, sauvegardes). Surchargeable pour les tests. */
export function dataDir(tenantSlug?: string): string {
  const base = process.env.PB_DATA_DIR
    ? path.resolve(process.env.PB_DATA_DIR)
    : path.join(PROJECT_ROOT, 'data');
  if (!tenantSlug) return base;
  const safe = String(tenantSlug).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  if (!safe) return base;
  return path.join(base, 'tenants', safe);
}

export function sanitizeTenantSlug(slug: string): string {
  return String(slug).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
}

export function paths(tenantSlug?: string) {
  const root = dataDir(tenantSlug);
  return {
    root,
    db: path.join(root, 'pharmacie.db'),
    invoices: path.join(root, 'invoices'),
    backups: path.join(root, 'backups'),
  };
}

export function ensureDataDirs(tenantSlug?: string) {
  const p = paths(tenantSlug);
  for (const dir of [p.root, p.invoices, p.backups]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Création de nouvelles pharmacies (multi-tenant). Désactivée par défaut dans la version
 * hors ligne : le code reste en place pour la future version à héberger.
 * Activer avec PB_ALLOW_REGISTRATION=1.
 */
export const TENANT_REGISTRATION_ENABLED =
  process.env.PB_ALLOW_REGISTRATION === '1' || process.env.PB_ALLOW_REGISTRATION === 'true';

export const IS_TEST = process.env.NODE_ENV === 'test';
const parsedPort = Number(process.env.PORT);
export const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3001;

export const PAYMENT_METHODS = ['cash', 'mobile_money', 'bank_transfer', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Espèces',
  mobile_money: 'Mobile Money',
  bank_transfer: 'Virement bancaire',
  card: 'Carte bancaire',
  credit: 'Avoir / Crédit',
};

export const EXPENSE_CATEGORIES = [
  'Loyer',
  'Salaires',
  'Électricité',
  'Eau',
  'Transport',
  'Communication',
  'Entretien',
  'Taxes et impôts',
  'Assurance',
  'Divers',
];
