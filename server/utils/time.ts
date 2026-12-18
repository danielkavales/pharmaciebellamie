/**
 * Utilitaires de date et heure pour Africa/Kinshasa (UTC+1, sans changement d'heure).
 * Format de stockage : 'YYYY-MM-DD HH:mm:ss' en heure locale de Kinshasa.
 */

const KIN_OFFSET_MS = 60 * 60 * 1000;

function pad(n: number, len = 2): string {
  return String(n).padStart(len, '0');
}

/** Date/heure locale de Kinshasa pour un instant donné (par défaut : maintenant). */
export function nowLocal(date: Date = new Date()): string {
  const d = new Date(date.getTime() + KIN_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** Date du jour à Kinshasa : YYYY-MM-DD. */
export function todayLocal(date: Date = new Date()): string {
  return nowLocal(date).slice(0, 10);
}

/** Convertit une date YYYY-MM-DD en objet UTC (pour les calculs de calendrier). */
export function parseDateOnly(dateStr: string): Date {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toDateOnly(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Ajoute un nombre de jours à une date YYYY-MM-DD. */
export function addDays(dateStr: string, days: number): string {
  const d = parseDateOnly(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return toDateOnly(d);
}

/** Nombre de jours entre deux dates YYYY-MM-DD (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((parseDateOnly(b).getTime() - parseDateOnly(a).getTime()) / 86400000);
}

/** Premier jour de la semaine (lundi) contenant la date. */
export function startOfWeek(dateStr: string): string {
  const d = parseDateOnly(dateStr);
  const dow = d.getUTCDay(); // 0 = dimanche
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(dateStr, -back);
}

export function startOfMonth(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

export function startOfYear(dateStr: string): string {
  return `${dateStr.slice(0, 4)}-01-01`;
}

export function endOfMonth(dateStr: string): string {
  const [y, m] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return toDateOnly(d);
}

/** Convertit un horodatage local Kinshasa en objet Date JavaScript. */
export function localToDate(local: string): Date {
  if (!local) return new Date(NaN);
  const normalized = local.includes('T') ? local : local.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(normalized) ? normalized : `${normalized}+01:00`;
  return new Date(withZone);
}

/** Plage de dates pour les filtres SQL : bornes inclusives. */
export function rangeClause(column: string, from?: string | null, to?: string | null): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (from) {
    parts.push(`date(${column}) >= date(?)`);
    params.push(from);
  }
  if (to) {
    parts.push(`date(${column}) <= date(?)`);
    params.push(to);
  }
  return { sql: parts.length ? parts.join(' AND ') : '1=1', params };
}

/** Bornes d'horodatage pour une plage de dates (inclusif). */
export function timestampRange(column: string, from?: string | null, to?: string | null): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (from) {
    parts.push(`${column} >= ?`);
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    parts.push(`${column} <= ?`);
    params.push(`${to} 23:59:59`);
  }
  return { sql: parts.length ? parts.join(' AND ') : '1=1', params };
}
