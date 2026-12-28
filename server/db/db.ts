import Database from 'better-sqlite3';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { ensureDataDirs, paths } from '../config';

export type DB = Database.Database;

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));

/** Stockage du slug de pharmacie (tenant) pour la requête en cours. */
const tenantStore = new AsyncLocalStorage<string | undefined>();

export function runWithTenant<T>(slug: string | undefined, fn: () => T): T {
  return tenantStore.run(slug, fn);
}

export function enterTenantContext(slug: string | undefined): void {
  tenantStore.enterWith(slug);
}

export function currentTenantSlug(): string | undefined {
  return tenantStore.getStore();
}

/** Cache des connexions SQLite par pharmacie. */
const instances = new Map<string, DB>();

function cacheKey(slug?: string): string {
  return slug && slug.trim() ? slug.trim() : '';
}

function openForSlug(slug?: string): DB {
  const key = cacheKey(slug);
  const existing = instances.get(key);
  if (existing && existing.open) return existing;

  ensureDataDirs(slug || undefined);
  const file = paths(slug || undefined).db;
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
  migrateColumns(db);
  instances.set(key, db);
  return db;
}

/** Ajoute les colonnes manquantes sur les bases existantes (mises à jour). */
function migrateColumns(db: DB): void {
  const addIfMissing = (table: string, column: string, ddl: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  };
  addIfMissing('products', 'price_currency', "TEXT NOT NULL DEFAULT 'CDF' CHECK (price_currency IN ('CDF','USD'))");
  addIfMissing('sale_items', 'price_currency', "TEXT NOT NULL DEFAULT 'CDF' CHECK (price_currency IN ('CDF','USD'))");
  addIfMissing('sale_items', 'unit_price_fx', 'INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_fx >= 0)');
  addIfMissing('products', 'purchase_currency', "TEXT NOT NULL DEFAULT 'CDF' CHECK (purchase_currency IN ('CDF','USD'))");
  addIfMissing('products', 'purchase_price_fx', 'INTEGER NOT NULL DEFAULT 0 CHECK (purchase_price_fx >= 0)');
  addIfMissing('products', 'plaquettes_per_box', 'INTEGER NOT NULL DEFAULT 1 CHECK (plaquettes_per_box >= 1)');
}

/** Retourne la connexion SQLite de la pharmacie courante (ou par défaut). */
export function getDb(slug?: string): DB {
  const effective = slug !== undefined ? slug : currentTenantSlug();
  return openForSlug(effective);
}

export function closeDb(slug?: string): void {
  if (slug !== undefined) {
    const key = cacheKey(slug);
    const inst = instances.get(key);
    if (inst && inst.open) {
      try { inst.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
      inst.close();
    }
    instances.delete(key);
    return;
  }
  // Ferme tout
  for (const [key, inst] of instances) {
    if (inst && inst.open) {
      try { inst.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
      inst.close();
    }
    instances.delete(key);
  }
}

export function reopenDb(slug?: string): void {
  closeDb(slug);
  instances.set(cacheKey(slug), openForSlug(slug));
}

/** Remplace le fichier de base par une sauvegarde, puis rouvre la connexion. */
export function restoreDbFromFile(sourceFile: string, slug?: string): void {
  const target = paths(slug || undefined).db;
  closeDb(slug);
  const wal = `${target}-wal`;
  const shm = `${target}-shm`;
  for (const suffix of [wal, shm]) {
    if (fs.existsSync(suffix)) fs.rmSync(suffix, { force: true });
  }
  fs.copyFileSync(sourceFile, target);
  try {
    const inst = openForSlug(slug);
    const check = inst.pragma('integrity_check') as { integrity_check: string }[];
    if (!check.length || check[0].integrity_check !== 'ok') {
      throw new Error("La sauvegarde restaurée est corrompue (échec du contrôle d'intégrité).");
    }
  } catch (err) {
    closeDb(slug);
    throw err;
  }
}
