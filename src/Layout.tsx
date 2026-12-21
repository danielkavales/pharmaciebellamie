import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Bell, Building2, CheckCheck, Check, ChevronDown, FileText, KeyRound, LayoutDashboard, LogOut, Menu,
  Package, Palette, Pill, Receipt, Search, Settings, ShoppingCart, Truck, Users, Wallet, X,
} from 'lucide-react';
import { api, Badge, errMsg, fmtCDF, fmtDate, fmtDateTime, LogoMark, Modal, Spinner, useAuth, useMoney, useTheme, useToast, type ThemeName, type Tone } from './lib';
import { tr, useLang, type Lang } from './i18n';

const NAV: { group: string; items: { to: string; label: string; icon: any; perms: string[]; any?: boolean }[] }[] = [
  { group: 'Pilotage', items: [{ to: '/', label: 'Tableau de bord', icon: LayoutDashboard, perms: ['dashboard.view'] }] },
  {
    group: 'Comptoir & ventes',
    items: [
      { to: '/pos', label: 'Nouvelle vente', icon: ShoppingCart, perms: ['pos.use'] },
      { to: '/sales', label: 'Ventes & retours', icon: Receipt, perms: ['sales.view'] },
      { to: '/invoices', label: 'Factures archivées', icon: FileText, perms: ['sales.view'] },
    ],
  },
  {
    group: 'Catalogue & stock',
    items: [
      { to: '/products', label: 'Produits', icon: Pill, perms: ['products.view'] },
      { to: '/stock', label: 'Stocks & inventaires', icon: Package, perms: ['stock.view'] },
    ],
  },
  {
    group: 'Approvisionnements',
    items: [
      { to: '/purchases', label: 'Commandes & achats', icon: Truck, perms: ['purchases.view'] },
      { to: '/suppliers', label: 'Fournisseurs', icon: Building2, perms: ['suppliers.view'] },
    ],
  },
  {
    group: 'Finance',
    items: [
      { to: '/cash', label: 'Caisse & dépenses', icon: Wallet, perms: ['cash.view', 'expenses.view'], any: true },
      { to: '/reports', label: 'Rapports', icon: BarChart3, perms: ['reports.view'] },
    ],
  },
  {
    group: 'Administration',
    items: [
      { to: '/users', label: 'Utilisateurs & audit', icon: Users, perms: ['users.manage', 'audit.view'], any: true },
      { to: '/settings', label: 'Paramètres & sauvegardes', icon: Settings, perms: ['settings.manage', 'backup.manage'], any: true },
    ],
  },
];

const THEMES: { key: ThemeName; label: string; swatch: string }[] = [
  { key: 'light', label: 'Clair', swatch: '#0e8276' },
  { key: 'dark', label: 'Sombre', swatch: '#16302a' },
  { key: 'blue', label: 'Bleu clair', swatch: '#2563eb' },
];

const TONE: Record<string, Tone> = { danger: 'red', warning: 'amber', success: 'green', info: 'blue' };

export default function Layout() {
  const { user, logout, refresh, can } = useAuth();
  const { theme, setTheme } = useTheme();
  const { lang, setLang } = useLang();
  useMoney(); // se met à jour quand la devise ou le taux change
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<any>(null);
  const [searching, setSearching] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<{ items: any[]; unread: number }>({ items: [], unread: 0 });
  const [userOpen, setUserOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [today, setToday] = useState(fmtDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' })));

  const loadNotifs = useCallback(async () => {
    if (!user?.permissions.includes('notifications.view')) return;
    try { setNotifs(await api.get('/notifications')); } catch { /* silencieux */ }
  }, [user]);

  useEffect(() => { setMobileOpen(false); setNotifOpen(false); setUserOpen(false); setPrefsOpen(false); }, [location.pathname]);
  useEffect(() => {
    const t = setTimeout(loadNotifs, 400);
    return () => clearTimeout(t);
  }, [location.pathname, loadNotifs]);
  useEffect(() => {
    const timer = setInterval(loadNotifs, 30000);
    return () => clearInterval(timer);
  }, [loadNotifs]);

  // Recherche globale (débouncée)
  useEffect(() => {
    if (search.trim().length < 2) { setResults(null); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try { setResults(await api.get('/search', { q: search.trim() })); } catch { setResults(null); } finally { setSearching(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        setShowSearch(true);
      }
      if (e.key === 'Escape') setShowSearch(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (route: string) => {
    setShowSearch(false); setSearch('');
    setResults(null);
    navigate(route);
  };

  const openNotif = async (n: any) => {
    if (!n.is_read) {
      try {
        await api.post(`/notifications/${n.id}/read`);
        setNotifs((prev) => ({ items: prev.items.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)), unread: Math.max(0, prev.unread - 1) }));
      } catch { /* ignore */ }
    }
    if (n.link) go(n.link);
  };
  const readAll = async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifs((prev) => ({ items: prev.items.map((x) => ({ ...x, is_read: true })), unread: 0 }));
    } catch (e) { toast(errMsg(e), 'error'); }
  };

  const searchGroups = useMemo(() => {
    if (!results) return [];
    const groups: { title: string; items: any[] }[] = [
      { title: 'Produits', items: results.products ?? [] },
      { title: 'Ventes & factures', items: results.invoices ?? [] },
      { title: 'Fournisseurs', items: results.suppliers ?? [] },
      { title: 'Commandes', items: results.purchases ?? [] },
      { title: 'Lots', items: results.batches ?? [] },
      { title: 'Utilisateurs', items: results.users ?? [] },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [results]);

  const titleFor = (r: any, group: string) => {
    if (group === 'Produits') return `${r.name} · ${r.code}`;
    if (group === 'Ventes & factures') return `${r.invoice_number} · ${r.customer_name || tr('Client de passage')} · ${fmtCDF(r.total)}`;
    if (group === 'Fournisseurs') return `${r.name}${r.phone ? ' · ' + r.phone : ''}`;
    if (group === 'Commandes') return `${r.reference} · ${r.supplier_name}`;
    if (group === 'Lots') return `${tr('Lot')} ${r.batch_number} · ${r.product_name}`;
    return `${r.full_name} (@${r.username})`;
  };

  const nav = (
    <nav className="flex-1 overflow-y-auto px-3 pb-5 space-y-4">
      {NAV.map((group) => {
        const items = group.items.filter((it) => (it.any ? it.perms.some((p) => can(p)) : it.perms.every((p) => can(p))));
        if (!items.length) return null;
        return (
          <div key={group.group}>
            <div className="px-3 mb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em]" style={{ color: 'var(--sidebar-muted)' }}>{tr(group.group)}</div>
            <div className="space-y-1">
              {items.map((it) => (
                <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
                  <it.icon size={17} strokeWidth={2.1} />
                  <span>{tr(it.label)}</span>
                  {it.to === '/pos' && <span className="ml-auto text-[9.5px] font-extrabold px-1.5 py-0.5 rounded" style={{ background: 'rgba(251,191,36,.18)', color: '#fcd34d' }}>F2</span>}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );

  const sidebarInner = (
    <>
      <div className="px-5 pt-6 pb-5 flex items-center gap-3">
        <LogoMark size={40} />
        <div className="leading-tight">
          <div className="text-white font-extrabold text-[15px] tracking-[0.04em]">BELLAMIE</div>
          <div className="text-[9.5px] font-bold tracking-[0.22em] uppercase" style={{ color: '#6fc7ba' }}>{tr('Pharmacie')}</div>
        </div>
      </div>
      {nav}
      <div className="mx-3 mb-4 rounded-2xl p-3.5" style={{ background: 'var(--sidebar-2)' }}>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-extrabold" style={{ background: 'rgba(79,209,197,.18)', color: '#7fe0d5' }}>
            {(user?.full_name || '?').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-[12px] font-bold text-white truncate">{user?.full_name}</div>
            <div className="text-[10.5px] truncate" style={{ color: 'var(--sidebar-muted)' }}>{user?.role_name}</div>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--bg)' }}>
      {/* Barre latérale bureau */}
      <aside className="hidden lg:flex flex-col fixed inset-y-0 left-0 w-[252px] z-40" style={{ background: 'linear-gradient(180deg,var(--sidebar),var(--sidebar-2))' }}>
        {sidebarInner}
      </aside>

      {/* Barre latérale mobile */}
      {mobileOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setMobileOpen(false)} />
          <aside className="fixed inset-y-0 left-0 w-[262px] z-50 flex flex-col lg:hidden" style={{ background: 'linear-gradient(180deg,var(--sidebar),var(--sidebar-2))' }}>
            <button className="absolute top-4 right-3 text-white/70 hover:text-white cursor-pointer" onClick={() => setMobileOpen(false)}><X size={20} /></button>
            {sidebarInner}
          </aside>
        </>
      )}

      <div className="flex-1 min-w-0 lg:ml-[252px] flex flex-col">
        {/* Barre supérieure */}
        <header className="sticky top-0 z-30 flex items-center gap-2 md:gap-3 px-4 md:px-6 h-[64px] border-b" style={{ background: 'color-mix(in srgb, var(--surface) 88%, transparent)', backdropFilter: 'blur(10px)', borderColor: 'var(--border)' }}>
          <button className="btn btn-ghost btn-icon lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Menu"><Menu size={20} /></button>

          <div className="relative flex-1 max-w-[460px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input ref={searchRef} className="input pl-9 pr-14" style={{ background: 'var(--surface-2)' }} placeholder={tr('Rechercher médicament, facture, fournisseur, lot…')}
              value={search} onChange={(e) => { setSearch(e.target.value); setShowSearch(true); }} onFocus={() => setShowSearch(true)} />
            <span className="hidden md:inline absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold px-1.5 py-0.5 rounded border muted" style={{ borderColor: 'var(--border-strong)' }}>Ctrl K</span>
            {showSearch && search.trim().length >= 2 && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShowSearch(false)} />
                <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-40 card p-2 max-h-[65vh] overflow-y-auto">
                  {searching && <div className="px-3 py-3 text-[12.5px] muted">{tr('Recherche…')}</div>}
                  {!searching && searchGroups.length === 0 && <div className="px-3 py-3 text-[12.5px] muted">{tr('Aucun résultat pour')} « {search} ».</div>}
                  {!searching && searchGroups.map((g) => (
                    <div key={g.title} className="mb-1">
                      <div className="px-3 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-wider muted">{tr(g.title)}</div>
                      {g.items.map((r) => (
                        <button key={`${g.title}-${r.id}`} onClick={() => go(r.route)} className="w-full text-left px-3 py-2 rounded-lg text-[13px] hover:bg-[var(--surface-3)] cursor-pointer flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">{titleFor(r, g.title)}</span>
                          {g.title === 'Produits' && <span className={`badge ${r.available ? 'badge-green' : 'badge-red'} shrink-0`}>{r.sellable} {tr('dispo.')}</span>}
                          {g.title === 'Lots' && <span className="text-[11px] muted shrink-0">Exp. {fmtDate(r.expiry_date)}</span>}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <span className="hidden xl:block muted text-[12px] font-semibold mr-1">{today} · Kinshasa</span>

            {/* Apparence : thème + langue */}
            <div className="relative">
              <button className="btn btn-ghost btn-icon" onClick={() => { setPrefsOpen((v) => !v); setNotifOpen(false); setUserOpen(false); }} title={`${tr('Thème')} / ${tr('Langue')}`} aria-label={`${tr('Thème')} / ${tr('Langue')}`}>
                <Palette size={18} />
              </button>
              {prefsOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setPrefsOpen(false)} />
                  <div className="absolute right-0 top-[calc(100%+8px)] z-40 card w-[250px] p-3">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider muted mb-2">{tr('Thème')}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {THEMES.map((t) => (
                        <button key={t.key} onClick={() => { setTheme(t.key); setPrefsOpen(false); }} className="flex flex-col items-center gap-1.5 rounded-xl px-2 py-2.5 text-[11px] font-bold border transition cursor-pointer"
                          style={{ borderColor: theme === t.key ? 'var(--brand)' : 'var(--border)', background: theme === t.key ? 'var(--brand-soft)' : 'var(--surface)', color: theme === t.key ? 'var(--brand-ink)' : 'var(--text-2)' }}>
                          <span className="w-5 h-5 rounded-full border" style={{ background: t.swatch, borderColor: 'var(--border-strong)' }} />
                          <span>{tr(t.label)}</span>
                        </button>
                      ))}
                    </div>
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider muted mt-3.5 mb-2">{tr('Langue')}</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([['fr', 'Français'], ['en', 'English']] as [Lang, string][]).map(([code, label]) => (
                        <button key={code} onClick={() => { setLang(code); setPrefsOpen(false); }} className="flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11.5px] font-bold border transition cursor-pointer"
                          style={{ borderColor: lang === code ? 'var(--brand)' : 'var(--border)', background: lang === code ? 'var(--brand-soft)' : 'var(--surface)', color: lang === code ? 'var(--brand-ink)' : 'var(--text-2)' }}>
                          {lang === code && <Check size={13} />} {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button className="btn btn-ghost btn-icon relative" onClick={() => { setNotifOpen((v) => !v); setUserOpen(false); setPrefsOpen(false); if (!notifOpen) loadNotifs(); }} title={tr('Notifications')}>
                <Bell size={18} />
                {notifs.unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full text-[9.5px] font-extrabold text-white flex items-center justify-center" style={{ background: 'var(--red)' }}>{notifs.unread > 99 ? '99+' : notifs.unread}</span>}
              </button>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 top-[calc(100%+8px)] z-40 card w-[360px] max-w-[92vw] overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
                      <div className="font-extrabold text-[13.5px]">{tr('Notifications')} {notifs.unread > 0 && <span className="badge badge-red ml-1">{notifs.unread} {tr(notifs.unread > 1 ? 'non lues' : 'non lue')}</span>}</div>
                      <button className="link text-[11.5px] flex items-center gap-1" onClick={readAll}><CheckCheck size={13} /> {tr('Tout lire')}</button>
                    </div>
                    <div className="max-h-[420px] overflow-y-auto">
                      {notifs.items.length === 0 && <div className="p-6 text-center muted text-[12.5px]">{tr('Aucune notification.')}</div>}
                      {notifs.items.map((n) => (
                        <button key={n.id} onClick={() => openNotif(n)} className="w-full text-left px-4 py-3 border-b hover:bg-[var(--surface-2)] cursor-pointer flex gap-2.5" style={{ borderColor: 'var(--border)', background: n.is_read ? undefined : 'color-mix(in srgb, var(--brand-soft) 45%, transparent)' }}>
                          <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: n.is_read ? 'var(--border-strong)' : `var(--${n.severity === 'danger' ? 'red' : n.severity === 'warning' ? 'amber' : n.severity === 'success' ? 'green' : 'blue'})` }} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap"><span className="font-bold text-[12.5px]">{n.title}</span><Badge tone={TONE[n.severity] ?? 'slate'}>{tr(n.type === 'out_of_stock' ? 'Rupture' : n.type === 'low_stock' ? 'Stock faible' : n.type === 'expiring' ? 'Expiration' : n.type === 'expired' ? 'Expiré' : n.type === 'supplier_debt' ? 'Dette' : n.type === 'cash_gap' ? 'Caisse' : n.type === 'pending_purchase' ? 'Commande' : 'Info')}</Badge></div>
                            <div className="muted text-[11.5px] mt-0.5 leading-snug">{n.message}</div>
                            <div className="muted text-[10.5px] mt-1">{fmtDateTime(n.created_at)}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button className="flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl hover:bg-[var(--surface-3)] cursor-pointer" onClick={() => { setUserOpen((v) => !v); setNotifOpen(false); setPrefsOpen(false); }}>
                <span className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-extrabold" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>{(user?.full_name || '?').slice(0, 1).toUpperCase()}</span>
                <span className="hidden md:block text-left leading-tight">
                  <span className="block text-[12px] font-bold max-w-[130px] truncate">{user?.full_name}</span>
                  <span className="block text-[10.5px] muted">{user?.role_name}</span>
                </span>
                <ChevronDown size={14} className="muted" />
              </button>
              {userOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setUserOpen(false)} />
                  <div className="absolute right-0 top-[calc(100%+8px)] z-40 card w-[230px] p-1.5">
                    <button className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold hover:bg-[var(--surface-3)] cursor-pointer" onClick={() => { setUserOpen(false); setPwOpen(true); }}><KeyRound size={15} /> {tr('Changer mon mot de passe')}</button>
                    <button className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold hover:bg-[var(--surface-3)] cursor-pointer" style={{ color: 'var(--red)' }} onClick={() => { setUserOpen(false); logout(); }}><LogOut size={15} /> {tr('Se déconnecter')}</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-[1600px] w-full mx-auto fade-in" key={location.pathname}>
          <Outlet />
        </main>
      </div>

      <PasswordModal open={pwOpen || !!user?.must_change_password} forced={!!user?.must_change_password} onClose={() => { setPwOpen(false); if (!user?.must_change_password) return; }} onDone={() => { setPwOpen(false); refresh(); }} />
    </div>
  );
}

export function PasswordModal({ open, forced, onClose, onDone }: { open: boolean; forced?: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [cf, setCf] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCur(''); setNw(''); setCf(''); } }, [open]);
  const submit = async () => {
    if (nw !== cf) { toast(tr('Les deux nouveaux mots de passe ne correspondent pas.'), 'error'); return; }
    setBusy(true);
    try {
      await api.post('/auth/change-password', { current_password: cur, new_password: nw });
      toast(forced ? tr('Mot de passe modifié. Bienvenue !') : tr('Mot de passe modifié avec succès.'));
      onDone();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => { if (!forced) onClose(); }} title={forced ? tr('Nouveau mot de passe requis') : tr('Changer mon mot de passe')} subtitle={forced ? tr('Pour votre sécurité, définissez un nouveau mot de passe avant de continuer.') : tr('Minimum 8 caractères, avec au moins une lettre et un chiffre.')} width={440}
      footer={<>
        {!forced && <button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr('Annuler')}</button>}
        <button className="btn btn-primary" onClick={submit} disabled={busy || !cur || !nw || !cf}>{busy && <Spinner size={15} />} {tr('Enregistrer le mot de passe')}</button>
      </>}>
      <div className="space-y-3">
        <div><label className="label">{tr('Mot de passe actuel')}</label><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoFocus /></div>
        <div><label className="label">{tr('Nouveau mot de passe')}</label><input className="input" type="password" value={nw} onChange={(e) => setNw(e.target.value)} /></div>
        <div><label className="label">{tr('Confirmer le nouveau mot de passe')}</label><input className="input" type="password" value={cf} onChange={(e) => setCf(e.target.value)} /></div>
      </div>
    </Modal>
  );
}
