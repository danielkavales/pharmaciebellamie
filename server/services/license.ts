import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config';
import { addDays, diffDays, todayLocal } from '../utils/time';
import { verifyLicenseKey } from '../security/license';

/** Durée de la période d'essai sans licence (en jours). */
export const TRIAL_DAYS = 30;

interface LicenseFile {
  trial_started_at?: string;
  last_seen_at?: string;
  license_key?: string;
}

export interface LicenseStatus {
  status: 'licensed' | 'trial' | 'expired';
  licensed: boolean;
  trial_days: number;
  trial_started_at: string;
  trial_ends_at: string;
  days_left: number;
  perpetual: boolean;
  expires_at: string | null;
}

function licenseFile(): string {
  return path.join(paths().root, 'license.json');
}

function readLicenseFile(): LicenseFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(licenseFile(), 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as LicenseFile) : {};
  } catch {
    return {};
  }
}

function writeLicenseFile(data: LicenseFile): void {
  const file = licenseFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

let cache: { day: string; status: LicenseStatus } | null = null;

/**
 * État de la licence du produit :
 * - « licensed » : clé de licence valide ;
 * - « trial » : période d'essai de 30 jours en cours ;
 * - « expired » : essai terminé sans licence valide.
 * L'état est stocké hors de la base de données (data/license.json) : restaurer une
 * sauvegarde de la base ne remet donc pas l'essai à zéro.
 */
export function getLicenseStatus(now: string = todayLocal()): LicenseStatus {
  if (cache && cache.day === now) return cache.status;

  const data = readLicenseFile();
  let changed = false;
  if (!data.trial_started_at || !/^\d{4}-\d{2}-\d{2}$/.test(data.trial_started_at)) {
    data.trial_started_at = now;
    changed = true;
  }
  // Protection contre le recul de l'horloge : on retient la date la plus récente déjà vue.
  if (!data.last_seen_at || now > data.last_seen_at) {
    data.last_seen_at = now;
    changed = true;
  }
  if (changed) writeLicenseFile(data);

  const effective = data.last_seen_at > now ? data.last_seen_at : now;
  const trialEndsAt = addDays(data.trial_started_at, TRIAL_DAYS);
  const daysLeft = Math.max(0, diffDays(effective, trialEndsAt));

  let status: LicenseStatus;
  const verified = data.license_key ? verifyLicenseKey(data.license_key, effective) : null;
  if (verified && verified.valid) {
    status = {
      status: 'licensed',
      licensed: true,
      trial_days: TRIAL_DAYS,
      trial_started_at: data.trial_started_at,
      trial_ends_at: trialEndsAt,
      days_left: daysLeft,
      perpetual: verified.perpetual,
      expires_at: verified.expiresAt,
    };
  } else {
    status = {
      status: daysLeft > 0 ? 'trial' : 'expired',
      licensed: false,
      trial_days: TRIAL_DAYS,
      trial_started_at: data.trial_started_at,
      trial_ends_at: trialEndsAt,
      days_left: daysLeft,
      perpetual: false,
      expires_at: null,
    };
  }
  cache = { day: now, status };
  return status;
}

/** Enregistre une clé de licence après vérification. Lève une erreur si la clé est refusée. */
export function activateLicense(rawKey: string): LicenseStatus {
  const key = String(rawKey ?? '').trim().toUpperCase();
  if (!key) throw new Error('La clé de licence est obligatoire.');
  const verified = verifyLicenseKey(key);
  if (!verified.valid) throw new Error(verified.reason);
  const data = readLicenseFile();
  data.license_key = key;
  writeLicenseFile(data);
  cache = null;
  return getLicenseStatus();
}
