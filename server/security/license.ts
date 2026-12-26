import crypto from 'node:crypto';
import { todayLocal } from '../utils/time';

/**
 * Clés de licence hors ligne de PHARMACIE BELLAMIE.
 *
 * Format : PB-XXXX-XXXX-XXXX-XXXX (16 caractères Base32 = 10 octets)
 * Contenu : version (1 octet) + date d'expiration en jours depuis le 01/01/2020 (2 octets, 0xFFFF = perpétuelle)
 *           + signature HMAC-SHA256 tronquée à 7 octets.
 * La clé se vérifie sans serveur : la signature empêche de fabriquer une clé.
 */

// Secret intégré à l'application (surchargeable par la variable d'environnement PB_LICENSE_SECRET).
const SECRET = process.env.PB_LICENSE_SECRET || 'PB-LIC-2026-7f3c9a1e5b8d2f4c6a0e9b7d3f1c5a8e2b4d6f0a9c1e3b5d7f9a2c4e6b8d0f1a3';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const EPOCH_MS = Date.UTC(2020, 0, 1);
const DAY_MS = 86_400_000;
const PERPETUAL_DAY = 0xffff;
const KEY_VERSION = 1;
const PAYLOAD_LEN = 3;
const MAC_LEN = 7;

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str: string): Buffer | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of str) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function toDayNumber(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) throw new Error('Date invalide (format attendu : AAAA-MM-JJ).');
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new Error('Date invalide.');
  }
  const day = Math.round((ms - EPOCH_MS) / DAY_MS);
  if (day < 0 || day >= PERPETUAL_DAY) throw new Error('Date hors limites (entre 2020 et 2099).');
  return day;
}

function fromDayNumber(day: number): string {
  return new Date(EPOCH_MS + day * DAY_MS).toISOString().slice(0, 10);
}

function macFor(payload: Buffer): Buffer {
  return crypto.createHmac('sha256', SECRET).update(payload).digest().subarray(0, MAC_LEN);
}

export function addDaysToDate(dateStr: string, days: number): string {
  const day = toDayNumber(dateStr) + days;
  if (day < 0 || day >= PERPETUAL_DAY) throw new Error('Date hors limites.');
  return fromDayNumber(day);
}

export interface GenerateOptions {
  /** Date de fin de validité (incluse), format AAAA-MM-JJ. */
  until?: string | null;
  /** Durée en jours à partir d'aujourd'hui (utilisée si « until » est absent). */
  days?: number;
}

/** Fabrique une clé de licence signée. Sans date ni durée : clé perpétuelle. */
export function generateLicenseKey(opts: GenerateOptions = {}): string {
  let day: number;
  if (opts.until) {
    day = toDayNumber(opts.until);
  } else if (opts.days !== undefined) {
    if (!Number.isInteger(opts.days) || opts.days < 1) throw new Error('La durée doit être un nombre de jours positif.');
    day = toDayNumber(addDaysToDate(todayLocal(), opts.days));
  } else {
    day = PERPETUAL_DAY;
  }
  const payload = Buffer.alloc(PAYLOAD_LEN);
  payload[0] = KEY_VERSION;
  payload.writeUInt16LE(day, 1);
  const raw = Buffer.concat([payload, macFor(payload)]);
  const code = base32Encode(raw).match(/.{4}/g)!.join('-');
  return `PB-${code}`;
}

export type VerifyResult =
  | { valid: true; expiresAt: string | null; perpetual: boolean }
  | { valid: false; reason: string };

/** Contrôle une clé de licence (signature et date de validité). */
export function verifyLicenseKey(key: string, today: string = todayLocal()): VerifyResult {
  const clean = String(key ?? '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let body = '';
  if (clean.length === 18 && clean.startsWith('PB')) body = clean.slice(2);
  else if (clean.length === 16) body = clean;
  else return { valid: false, reason: 'Format de clé de licence invalide.' };

  const raw = base32Decode(body);
  if (!raw || raw.length !== PAYLOAD_LEN + MAC_LEN) return { valid: false, reason: 'Format de clé de licence invalide.' };

  const payload = raw.subarray(0, PAYLOAD_LEN);
  const mac = raw.subarray(PAYLOAD_LEN);
  const expected = macFor(payload);
  if (!crypto.timingSafeEqual(mac, expected)) return { valid: false, reason: 'Clé de licence invalide.' };
  if (payload[0] !== KEY_VERSION) return { valid: false, reason: 'Version de clé de licence non reconnue.' };

  const day = payload.readUInt16LE(1);
  if (day === PERPETUAL_DAY) return { valid: true, expiresAt: null, perpetual: true };
  const expiresAt = fromDayNumber(day);
  if (expiresAt < today) return { valid: false, reason: `Cette clé de licence a expiré le ${expiresAt.slice(8, 10)}/${expiresAt.slice(5, 7)}/${expiresAt.slice(0, 4)}.` };
  return { valid: true, expiresAt, perpetual: false };
}
