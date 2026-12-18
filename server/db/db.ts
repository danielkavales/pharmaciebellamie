import Database from 'better-sqlite3';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ensureDataDirs, paths } from '../config';

export type DB = Database.Database;

let instance: DB | null = null;

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));

function open(): DB {
  ensureDataDirs();
  const file = paths().db;
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
  return db;
}

/** Retourne la connexion SQLite unique (ouverte à la demande). */
export function getDb(): DB {
  if (!instance || !instance.open) instance = open();
  return instance;
}

export function closeDb(): void {
  if (instance && instance.open) {
    try {
      instance.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      /* ignore */
    }
    instance.close();
  }
  instance = null;
}

/** Remplace le fichier de base par une sauvegarde, puis rouvre la connexion. */
export function restoreDbFromFile(sourceFile: string): void {
  const target = paths().db;
  closeDb();
  const wal = `${target}-wal`;
  const shm = `${target}-shm`;
  for (const suffix of [wal, shm]) {
    if (fs.existsSync(suffix)) fs.rmSync(suffix, { force: true });
  }
  fs.copyFileSync(sourceFile, target);
  try {
    instance = open();
    const check = instance.pragma('integrity_check') as { integrity_check: string }[];
    if (!check.length || check[0].integrity_check !== 'ok') {
      throw new Error("La sauvegarde restaurée est corrompue (échec du contrôle d'intégrité).");
    }
  } catch (err) {
    closeDb();
    throw err;
  }
}

/** Pour les tests : force la réouverture sur le dossier de données courant. */
export function reopenDb(): void {
  closeDb();
  instance = open();
}
