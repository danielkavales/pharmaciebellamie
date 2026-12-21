import { getDb } from '../db/db';
import { nowLocal } from '../utils/time';

export const DEFAULT_SETTINGS: Record<string, string> = {
  pharmacy_name: 'PHARMACIE BELLAMIE',
  pharmacy_slogan: 'Votre santé, notre priorité',
  pharmacy_address: 'Avenue du Commerce, Kinshasa, République Démocratique du Congo',
  pharmacy_phone: '+243 970 000 000',
  pharmacy_email: 'contact@pharmaciebellamie.cd',
  pharmacy_rccm: 'CD/KIN/RCCM/00-B-0000',
  pharmacy_id_national: '01-000-N00000',
  invoice_footer: 'Merci de votre confiance et bonne santé !',
  currency: 'CDF',
  exchange_rate_usd: '2800',
  session_timeout_minutes: '30',
  expiry_alert_days: '90',
  max_discount_percent: '10',
  auto_backup_enabled: 'true',
  auto_backup_frequency_hours: '24',
  backup_retention: '20',
};

export const EDITABLE_SETTINGS = Object.keys(DEFAULT_SETTINGS);

/** Insère les paramètres manquants (sans écraser l'existant). */
export function ensureSettings(): void {
  const db = getDb();
  const stmt = db.prepare('INSERT OR IGNORE INTO application_settings (key, value, updated_at) VALUES (?, ?, ?)');
  const now = nowLocal();
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) stmt.run(key, value, now);
  });
  tx();
}

export function getSettings(): Record<string, string> {
  const rows = getDb().prepare('SELECT key, value FROM application_settings').all() as { key: string; value: string }[];
  const result: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of rows) result[row.key] = row.value ?? '';
  return result;
}

export function getSetting(key: string, fallback = ''): string {
  const row = getDb().prepare('SELECT value FROM application_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? DEFAULT_SETTINGS[key] ?? fallback;
}

export function getSettingNumber(key: string, fallback = 0): number {
  const n = Number(getSetting(key, String(fallback)));
  return Number.isFinite(n) ? n : fallback;
}

export function getSettingBool(key: string, fallback = false): boolean {
  const v = getSetting(key, fallback ? 'true' : 'false');
  return v === 'true' || v === '1';
}

export function updateSettings(values: Record<string, unknown>, userId?: number): Record<string, string> {
  const db = getDb();
  const now = nowLocal();
  const stmt = db.prepare(
    'INSERT INTO application_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  );
  const tx = db.transaction(() => {
    for (const key of EDITABLE_SETTINGS) {
      if (values[key] === undefined) continue;
      const raw = values[key];
      const value = typeof raw === 'boolean' ? String(raw) : String(raw ?? '').trim();
      if (key === 'session_timeout_minutes') {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 5 || n > 480) throw new Error('Le délai d’inactivité doit être compris entre 5 et 480 minutes.');
      }
      if (key === 'expiry_alert_days') {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 1 || n > 365) throw new Error("Le seuil d'alerte d'expiration doit être compris entre 1 et 365 jours.");
      }
      if (key === 'max_discount_percent') {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('La remise maximale doit être comprise entre 0 et 100 %.');
      }
      if (key === 'auto_backup_frequency_hours') {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 1 || n > 720) throw new Error('La fréquence de sauvegarde doit être comprise entre 1 et 720 heures.');
      }
      if (key === 'backup_retention') {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 3 || n > 500) throw new Error('La rétention des sauvegardes doit être comprise entre 3 et 500.');
      }
      if (key === 'currency' && value !== 'CDF' && value !== 'USD') throw new Error('La devise doit être CDF ou USD.');
      if (key === 'exchange_rate_usd') {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1 || n > 1000000) throw new Error('Le taux de change doit être un entier entre 1 et 1 000 000 CDF pour 1 USD.');
      }
      if (key === 'pharmacy_name' && !value) throw new Error("Le nom de la pharmacie est obligatoire.");
      stmt.run(key, value, now);
    }
  });
  tx();
  return getSettings();
}
