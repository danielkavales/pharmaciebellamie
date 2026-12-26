import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { tr } from './i18n';

// ============================ API CLIENT =============================
export class ApiError extends Error {
  status: number;
  code: string;
  details: any;
  constructor(message: string, status: number, code = 'ERROR', details?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Params = Record<string, string | number | boolean | null | undefined>;

function buildUrl(path: string, params?: Params) {
  let url = `/api${path}`;
  if (params) {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
    });
    const qs = sp.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

async function request<T = any>(method: string, path: string, body?: any, params?: Params): Promise<T> {
  let res: Response;
  try {
    res = await fetch(buildUrl(path, params), {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(tr('Impossible de joindre le serveur. Vérifiez qu’il est démarré.'), 0, 'NETWORK');
  }
  let data: any = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
  }
  if (!res.ok) {
    const err = new ApiError(data?.error || `Erreur ${res.status}`, res.status, data?.code || 'ERROR', data?.details);
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('pb:unauthorized'));
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, params?: Params) => request<T>('GET', path, undefined, params),
  post: <T = any>(path: string, body?: any) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: any) => request<T>('PUT', path, body ?? {}),
  del: <T = any>(path: string, params?: Params) => request<T>('DELETE', path, undefined, params),
};

/** Ouvre un fichier servi par l'API (PDF, Excel, CSV) dans un nouvel onglet ou le télécharge. */
export function openApiFile(path: string, params?: Params, newTab = true) {
  const url = buildUrl(path, params);
  if (newTab) window.open(url, '_blank', 'noopener');
  else {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

// ============================ FORMATAGE ==============================
export const fmtNum = (n: any) => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[\u202F\u00A0]/g, ' ');

// ============================ DEVISE =================================
// La base stocke toujours des entiers en CDF. La devise d'affichage (CDF ou USD)
// et le taux de change (CDF pour 1 USD) sont définis dans les paramètres.
export type CurrencyCode = 'CDF' | 'USD';
let moneyCfg: { currency: CurrencyCode; rate: number } = { currency: 'CDF', rate: 2800 };
export function setMoneyConfig(next: { currency?: string; rate?: number | string }): void {
  const currency: CurrencyCode = String(next.currency ?? '').toUpperCase() === 'USD' ? 'USD' : 'CDF';
  const rate = Number(next.rate);
  moneyCfg = { currency, rate: Number.isFinite(rate) && rate > 0 ? rate : 2800 };
}
export const getMoneyConfig = () => moneyCfg;
export const curCode = () => moneyCfg.currency;
export const curRate = () => moneyCfg.rate;
export function fmtMoneyCDF(n: any, currency: CurrencyCode = moneyCfg.currency): string {
  const base = Number(n) || 0;
  if (currency === 'USD') {
    const usd = base / moneyCfg.rate;
    return `${usd.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202F\u00A0]/g, ' ')} USD`;
  }
  return `${fmtNum(base)} CDF`;
}
export const fmtCDF = (n: any) => fmtMoneyCDF(n);
/** Montant équivalent dans l'autre devise (CDF <-> USD). */
export const fmtAlt = (n: any) => fmtMoneyCDF(n, moneyCfg.currency === 'USD' ? 'CDF' : 'USD');
/** Montant dans une devise précise, sans conversion : « 2 USD » ou « 5 600 CDF ». */
export const fmtCur = (n: any, currency?: string | null) => `${fmtNum(n)} ${String(currency ?? '').toUpperCase() === 'USD' ? 'USD' : 'CDF'}`;
/** Convertit un prix produit (CDF ou USD) en CDF au taux de change actuel. */
export const toCDF = (n: any, currency?: string | null) =>
  String(currency ?? '').toUpperCase() === 'USD' ? Math.round((Number(n) || 0) * moneyCfg.rate) : Math.round(Number(n) || 0);
export const fmtQty = (n: any) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('fr-FR').replace(/[\u202F\u00A0]/g, ' ') : '-');
export const fmtDate = (s?: string | null) => {
  if (!s) return '—';
  const d = s.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : s;
};
export const fmtDateTime = (s?: string | null) => (s ? `${fmtDate(s)} ${s.slice(11, 16)}` : '—');
export const fmtBytes = (n: number) => {
  if (!n) return '0 o';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
};

const kinFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kinshasa', year: 'numeric', month: '2-digit', day: '2-digit' });
export const todayISO = () => kinFmt.format(new Date());
export const addDaysISO = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
};
export const monthStartISO = (date = todayISO()) => `${date.slice(0, 7)}-01`;
export const weekStartISO = (date = todayISO()) => {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  return addDaysISO(date, -(dow === 0 ? 6 : dow - 1));
};
export const yearStartISO = (date = todayISO()) => `${date.slice(0, 4)}-01-01`;

export const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Espèces', mobile_money: 'Mobile Money', bank_transfer: 'Virement bancaire', card: 'Carte bancaire', credit: 'Avoir / Crédit',
};
export const payLabel = (m?: string | null) => (m ? m.split(',').map((x) => tr(PAYMENT_LABELS[x] ?? x)).join(' + ') : '—');

export const SALE_STATUS: Record<string, { label: string; tone: Tone }> = {
  completed: { label: 'Validée', tone: 'green' },
  cancelled: { label: 'Annulée', tone: 'red' },
  partially_returned: { label: 'Retour partiel', tone: 'amber' },
  returned: { label: 'Retournée', tone: 'violet' },
};
export const PURCHASE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Brouillon', tone: 'slate' },
  ordered: { label: 'Commandée', tone: 'blue' },
  partially_received: { label: 'Partiellement reçue', tone: 'amber' },
  received: { label: 'Réceptionnée', tone: 'green' },
  cancelled: { label: 'Annulée', tone: 'red' },
};

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : tr('Une erreur est survenue.');
}

// ============================ AUTHENTIFICATION =======================
export interface AuthUser {
  id: number; username: string; full_name: string; email?: string | null; phone?: string | null;
  role_code: string; role_name: string; permissions: string[]; must_change_password?: boolean;
}
interface AuthCtx {
  user: AuthUser | null; loading: boolean;
  login: (username: string, password: string, tenant?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: (perm: string) => boolean;
}
const AuthContext = createContext<AuthCtx>({} as AuthCtx);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const res = await api.get('/auth/me');
      setUser(res.user);
    } catch { setUser(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    refresh();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('pb:unauthorized', onUnauthorized);
    return () => window.removeEventListener('pb:unauthorized', onUnauthorized);
  }, [refresh]);
  const login = useCallback(async (username: string, password: string, tenant?: string) => {
    const res = await api.post('/auth/login', { username, password, tenant });
    setUser(res.user);
  }, []);
  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    setUser(null);
  }, []);
  const can = useCallback((perm: string) => !!user?.permissions.includes(perm), [user]);
  const value = useMemo(() => ({ user, loading, login, logout, refresh, can }), [user, loading, login, logout, refresh, can]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// ============================ LICENCE (CONTEXTE) ======================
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
const LicenseContext = createContext<{ license: LicenseStatus | null; refresh: () => Promise<void> }>({ license: null, refresh: async () => {} });
export const useLicense = () => useContext(LicenseContext);
export function LicenseProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [license, setLicense] = useState<LicenseStatus | null>(null);
  const refresh = useCallback(async () => {
    try {
      const res = await api.get('/license');
      setLicense(res.license);
    } catch { /* garde l'état actuel */ }
  }, []);
  useEffect(() => { if (user) refresh(); else setLicense(null); }, [user?.id, refresh]);
  const value = useMemo(() => ({ license, refresh }), [license, refresh]);
  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

// ============================ DEVISE (CONTEXTE) =======================
export function MoneyProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [cfg, setCfg] = useState(() => getMoneyConfig());
  const refresh = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      setMoneyConfig({ currency: res.settings?.currency, rate: res.settings?.exchange_rate_usd });
      setCfg(getMoneyConfig());
    } catch { /* garde la configuration actuelle */ }
  }, []);
  useEffect(() => { if (user) refresh(); }, [user?.id, refresh]);
  const value = useMemo(() => ({ ...cfg, refresh }), [cfg, refresh]);
  return <MoneyContext.Provider value={value}>{children}</MoneyContext.Provider>;
}
const MoneyContext = createContext<{ currency: CurrencyCode; rate: number; refresh: () => Promise<void> }>({ currency: 'CDF', rate: 2800, refresh: async () => {} });
export const useMoney = () => useContext(MoneyContext);

// ============================ THÈME ==================================
export type ThemeName = 'light' | 'dark';
const ThemeContext = createContext<{ theme: ThemeName; dark: boolean; setTheme: (t: ThemeName) => void; toggle: () => void }>({ theme: 'light', dark: false, setTheme: () => {}, toggle: () => {} });
export const useTheme = () => useContext(ThemeContext);
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeName>(() => {
    const saved = localStorage.getItem('pb-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('dark', theme === 'dark');
    el.classList.remove('blue');
    localStorage.setItem('pb-theme', theme);
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return <ThemeContext.Provider value={{ theme, dark: theme === 'dark', setTheme, toggle }}>{children}</ThemeContext.Provider>;
}

// ============================ TOASTS =================================
type ToastKind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: ToastKind; message: string }
const ToastContext = createContext<{ toast: (message: string, kind?: ToastKind) => void }>({ toast: () => {} });
export const useToast = () => useContext(ToastContext).toast;
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(1);
  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id = idRef.current++;
    setItems((prev) => [...prev.slice(-3), { id, kind, message }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), kind === 'error' ? 6500 : 3800);
  }, []);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 max-w-sm">
        {items.map((t) => (
          <div key={t.id} className="fade-in flex items-start gap-2.5 rounded-xl px-4 py-3 text-[13px] font-semibold shadow-xl"
            style={{ background: t.kind === 'error' ? '#7f1d1d' : t.kind === 'info' ? '#0f3d3a' : '#064e3b', color: '#fff' }}>
            {t.kind === 'error' ? <XCircle size={17} className="mt-0.5 shrink-0" /> : t.kind === 'info' ? <Info size={17} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={17} className="mt-0.5 shrink-0" />}
            <span className="leading-snug">{t.message}</span>
            <button onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))} className="ml-2 opacity-70 hover:opacity-100 cursor-pointer"><X size={14} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ============================ COMPOSANTS UI ==========================
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'slate' | 'brand';
export function Badge({ tone = 'slate', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="spin" />;
}
export function Loader({ label }: { label?: string }) {
  return <div className="flex items-center justify-center gap-3 py-16 muted text-[13px]"><Spinner size={20} /> {label ?? tr('Chargement…')}</div>;
}

interface ModalProps {
  open: boolean; onClose: () => void; title: string; subtitle?: string;
  children: React.ReactNode; footer?: React.ReactNode; width?: number;
}
export function Modal({ open, onClose, title, subtitle, children, footer, width = 560 }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: width }} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <h3 className="text-[17px] font-extrabold tracking-tight m-0">{title}</h3>
            {subtitle && <p className="muted text-[12.5px] mt-1 mb-0">{subtitle}</p>}
          </div>
          <button className="btn btn-ghost btn-icon shrink-0" onClick={onClose} aria-label={tr('Fermer')}><X size={17} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

interface ConfirmProps {
  open: boolean; title: string; message: React.ReactNode; onClose: () => void; onConfirm: () => void;
  confirmLabel?: string; danger?: boolean; loading?: boolean; children?: React.ReactNode;
}
export function Confirm({ open, title, message, onClose, onConfirm, confirmLabel, danger, loading, children }: ConfirmProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} width={460}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose} disabled={loading}>{tr('Annuler')}</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={loading}>{loading && <Spinner size={15} />} {confirmLabel ?? tr('Confirmer')}</button>
      </>}>
      <div className="text-[13.5px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{message}</div>
      {children && <div className="mt-4">{children}</div>}
    </Modal>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[23px] font-extrabold tracking-tight m-0 leading-tight">{title}</h1>
        {sub && <p className="muted text-[13px] mt-1 mb-0">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Empty({ icon: Icon = Info, title, text, action }: { icon?: any; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3" style={{ background: 'var(--surface-3)', color: 'var(--muted)' }}><Icon size={22} /></div>
      <div className="font-bold text-[14px]">{title}</div>
      {text && <div className="muted text-[12.5px] mt-1 max-w-sm">{text}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-2 mt-4">
      <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>{tr('Précédent')}</button>
      <span className="muted text-[12px]">{tr('Page')} {page} / {pages}</span>
      <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>{tr('Suivant')}</button>
    </div>
  );
}

export function Alert({ tone = 'amber', children }: { tone?: Tone; children: React.ReactNode }) {
  const map: Record<string, string> = { amber: 'var(--amber-soft)', red: 'var(--red-soft)', blue: 'var(--blue-soft)', green: 'var(--green-soft)', brand: 'var(--brand-soft)', slate: 'var(--surface-3)' };
  const color: Record<string, string> = { amber: 'var(--amber)', red: 'var(--red)', blue: 'var(--blue)', green: 'var(--green)', brand: 'var(--brand-ink)', slate: 'var(--text-2)' };
  return (
    <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[12.5px] leading-relaxed" style={{ background: map[tone], color: color[tone] }}>
      <AlertTriangle size={16} className="mt-0.5 shrink-0" /><div>{children}</div>
    </div>
  );
}

/** Champ de formulaire avec libellé. */
export function F({ label, required, hint, children, className = '' }: { label: string; required?: boolean; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="label">{label}{required && <span style={{ color: 'var(--red)' }}> *</span>}</label>
      {children}
      {hint && <div className="muted text-[11px] mt-1">{hint}</div>}
    </div>
  );
}

/** Logo PHARMACIE BELLAMIE (croix pharmaceutique). */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <div className="relative shrink-0 rounded-[28%] flex items-center justify-center" style={{ width: size, height: size, background: 'linear-gradient(140deg,#12998a,#0a6a5f)', boxShadow: '0 6px 14px -6px rgba(14,130,118,.6)' }}>
      <div style={{ width: size * 0.42, height: size * 0.14, background: '#fff', borderRadius: 2 }} />
      <div style={{ width: size * 0.14, height: size * 0.42, background: '#fff', borderRadius: 2, position: 'absolute' }} />
      <div style={{ width: size * 0.2, height: size * 0.2, background: '#fbbf24', borderRadius: 99, position: 'absolute', top: size * 0.06, right: size * 0.06, border: '2px solid #0b6b61' }} />
    </div>
  );
}
