import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { paths } from '../config';
import { currentTenantSlug } from '../db/db';
import { getDb, restoreDbFromFile } from '../db/db';
import { ApiError, badRequest, notFound } from '../utils/errors';
import { nowLocal } from '../utils/time';
import { logActivity } from './activity';
import { pushNotification, syncSystemAlerts } from './notifications';
import { getSettingBool, getSettingNumber } from './settings';

export interface VerifyResult {
  ok: boolean;
  integrity: string[];
  foreign_key_errors: number;
  users: number;
  products: number;
  sales: number;
  size: number;
}

function sha256File(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function backupFilePath(filename: string): string {
  return path.join(paths(currentTenantSlug()).backups, path.basename(filename));
}

/** Vérifie l'intégrité structurelle d'un fichier SQLite (sans le modifier). */
export function verifyDatabaseFile(file: string): VerifyResult {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = (db.pragma('integrity_check') as { integrity_check: string }[]).map((r) => r.integrity_check);
    const fk = db.pragma('foreign_key_check') as unknown[];
    const count = (table: string) => {
      try {
        return (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
      } catch {
        return 0;
      }
    };
    return {
      ok: integrity.length === 1 && integrity[0] === 'ok' && fk.length === 0,
      integrity,
      foreign_key_errors: fk.length,
      users: count('users'),
      products: count('products'),
      sales: count('sales'),
      size: fs.statSync(file).size,
    };
  } finally {
    db.close();
  }
}

export function listBackups() {
  return getDb().prepare(
    `SELECT b.*, u.full_name AS created_by_name FROM backups b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.id DESC LIMIT 200`,
  ).all();
}

/** Crée une sauvegarde cohérente de la base (API backup de SQLite), avec empreinte SHA-256. */
export async function createBackup(type: 'manual' | 'auto', userId: number | null, note?: string | null) {
  const db = getDb();
  fs.mkdirSync(paths(currentTenantSlug()).backups, { recursive: true });
  const stamp = nowLocal().replace(/[-: ]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
  let filename = `bellamie-${stamp}-${type}.db`;
  let n = 1;
  while (fs.existsSync(backupFilePath(filename))) {
    filename = `bellamie-${stamp}-${type}-${n++}.db`;
  }
  const dest = backupFilePath(filename);
  const now = nowLocal();
  try {
    await db.backup(dest);
    const size = fs.statSync(dest).size;
    const checksum = sha256File(dest);
    const info = db
      .prepare('INSERT INTO backups (filename, size, checksum, type, status, note, created_by, created_at) VALUES (?, ?, ?, ?, \'success\', ?, ?, ?)')
      .run(filename, size, checksum, type, note ? String(note).slice(0, 300) : null, userId, now);
    pruneOldAutoBackups();
    return { id: Number(info.lastInsertRowid), filename, size, checksum, type, status: 'success', created_at: now };
  } catch (err) {
    try {
      if (fs.existsSync(dest)) fs.rmSync(dest, { force: true });
    } catch { /* ignore */ }
    const message = err instanceof Error ? err.message : 'Erreur inconnue';
    db.prepare("INSERT INTO backups (filename, size, checksum, type, status, note, created_by, created_at) VALUES (?, 0, NULL, ?, 'failed', ?, ?, ?)").run(filename, type, message.slice(0, 300), userId, now);
    pushNotification({
      type: 'backup_failed',
      title: 'Échec de sauvegarde',
      message: `La sauvegarde ${type === 'auto' ? 'automatique' : 'manuelle'} a échoué : ${message}`,
      severity: 'danger',
      link: '/settings?tab=backups',
    });
    throw new ApiError(500, `La sauvegarde a échoué : ${message}`, 'BACKUP_FAILED');
  }
}

/** Ne conserve que les N sauvegardes automatiques les plus récentes (les manuelles sont gardées). */
function pruneOldAutoBackups(): void {
  const db = getDb();
  const keep = Math.max(3, getSettingNumber('backup_retention', 20));
  const autos = db.prepare("SELECT id, filename FROM backups WHERE type = 'auto' AND status = 'success' ORDER BY id DESC").all() as { id: number; filename: string }[];
  for (const old of autos.slice(keep)) {
    try {
      const f = backupFilePath(old.filename);
      if (fs.existsSync(f)) fs.rmSync(f, { force: true });
    } catch { /* ignore */ }
    db.prepare('DELETE FROM backups WHERE id = ?').run(old.id);
  }
}

export async function restoreBackup(id: number, confirmation: string, userId: number | null) {
  if (confirmation !== 'RESTAURER') throw badRequest('Saisissez exactement RESTAURER pour confirmer la restauration.');
  const db = getDb();
  const backup = db.prepare('SELECT * FROM backups WHERE id = ?').get(id) as
    | { id: number; filename: string; checksum: string | null; status: string; type: string; created_at: string }
    | undefined;
  if (!backup) throw notFound('Sauvegarde introuvable.');
  if (backup.status !== 'success') throw badRequest('Cette sauvegarde a échoué : elle ne peut pas être restaurée.');
  const file = backupFilePath(backup.filename);
  if (!fs.existsSync(file)) throw notFound('Le fichier de sauvegarde est introuvable sur le disque.');
  if (backup.checksum && sha256File(file) !== backup.checksum) {
    throw badRequest("L'empreinte de la sauvegarde ne correspond pas : le fichier est altéré. Restauration refusée.", 'CHECKSUM_MISMATCH');
  }
  let verification: VerifyResult;
  try {
    verification = verifyDatabaseFile(file);
  } catch (err) {
    throw badRequest(`Fichier de sauvegarde illisible : ${err instanceof Error ? err.message : 'erreur inconnue'}`);
  }
  if (!verification.ok) throw badRequest("La sauvegarde est corrompue (échec du contrôle d'intégrité). Restauration refusée.", 'CORRUPT_BACKUP');
  if (verification.users === 0) throw badRequest('La sauvegarde ne contient aucun utilisateur : restauration refusée.');

  restoreDbFromFile(file);
  syncSystemAlerts();
  logActivity({
    userId: null,
    username: 'system',
    action: 'Restauration de sauvegarde',
    module: 'Administration',
    entityType: 'backup',
    entityId: backup.id,
    details: { filename: backup.filename, restored_by: userId, from_backup_at: backup.created_at },
  });
  return { ok: true, restored_backup: backup.filename, verification };
}

/** Déclenche une sauvegarde automatique si la fréquence configurée est dépassée. */
export async function maybeAutoBackup(): Promise<{ ran: boolean; reason?: string; id?: number }> {
  const db = getDb();
  if (!getSettingBool('auto_backup_enabled', true)) return { ran: false, reason: 'disabled' };
  const hours = Math.max(1, getSettingNumber('auto_backup_frequency_hours', 24));
  const last = db.prepare("SELECT created_at FROM backups WHERE type = 'auto' AND status = 'success' ORDER BY id DESC LIMIT 1").get() as { created_at: string } | undefined;
  const cutoff = nowLocal(new Date(Date.now() - hours * 3600 * 1000));
  if (last && last.created_at >= cutoff) return { ran: false, reason: 'not_due' };
  try {
    const res = await createBackup('auto', null, 'Sauvegarde automatique planifiée');
    return { ran: true, id: res.id };
  } catch (err) {
    console.error('[sauvegarde automatique] échec :', err);
    return { ran: true, reason: 'failed' };
  }
}

/** État d'intégrité de la base active. */
export function getIntegrityStatus() {
  const db = getDb();
  const integrity = (db.pragma('integrity_check') as { integrity_check: string }[]).map((r) => r.integrity_check);
  const fk = db.pragma('foreign_key_check') as unknown[];
  const file = paths(currentTenantSlug()).db;
  const counts: Record<string, number> = {};
  for (const table of ['users', 'products', 'product_batches', 'sales', 'purchases', 'suppliers', 'stock_movements', 'activity_logs', 'backups']) {
    counts[table] = (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
  }
  const lastBackup = db.prepare("SELECT id, filename, created_at, size FROM backups WHERE status = 'success' ORDER BY id DESC LIMIT 1").get() as
    | { id: number; filename: string; created_at: string; size: number }
    | undefined;
  return {
    ok: integrity.length === 1 && integrity[0] === 'ok' && fk.length === 0,
    integrity,
    foreign_key_errors: fk.length,
    journal_mode: (db.pragma('journal_mode') as { journal_mode: string }[])[0]?.journal_mode ?? 'unknown',
    db_size: fs.existsSync(file) ? fs.statSync(file).size : 0,
    counts,
    last_backup: lastBackup ?? null,
    checked_at: nowLocal(),
  };
}
