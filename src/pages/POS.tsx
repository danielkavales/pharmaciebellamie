import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, FileDown, Landmark, Minus, Plus, Printer, Search, ShoppingCart, Smartphone, Trash2, Wallet, X } from 'lucide-react';
import { api, errMsg, fmtAlt, fmtCDF, fmtDate, fmtNum, toCDF, Loader, Modal, openApiFile, PAYMENT_LABELS, Spinner, useAuth, useMoney, useToast } from '../lib';
import { tr } from '../i18n';

interface CartLine { key: string; product_id: number; unit: 'unit' | 'box'; packSize: number; unitLabel: string; name: string; price: number; priceCdf: number; currency: 'CDF' | 'USD'; quantity: number; sellable: number; dosage?: string | null; form?: string | null; }

const METHODS = [
  { key: 'cash', label: 'Espèces', icon: Banknote },
  { key: 'mobile_money', label: 'Mobile Money', icon: Smartphone },
  { key: 'card', label: 'Carte bancaire', icon: CreditCard },
  { key: 'bank_transfer', label: 'Virement', icon: Landmark },
  { key: 'mixed', label: 'Paiement mixte', icon: Wallet },
];

export default function POS() {
  const { can } = useAuth();
  const { rate } = useMoney(); // se met à jour quand la devise ou le taux change
  const toast = useToast();
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [method, setMethod] = useState('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [mixedCash, setMixedCash] = useState('');
  const [mobileRef, setMobileRef] = useState('');
  const [notes, setNotes] = useState('');
  const [register, setRegister] = useState<any>(null);
  const [settings, setSettings] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [openCash, setOpenCash] = useState(false);
  const [opening, setOpening] = useState('50000');
  const [savingCash, setSavingCash] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    try {
      const [p, c, s] = await Promise.all([
        api.get('/products', { availability: 'available', status: 'active' }),
        api.get('/cash/current').catch(() => ({ register: null })),
        api.get('/settings').catch(() => ({ settings: {} })),
      ]);
      setProducts((p.items || []).filter((x: any) => Number(x.sellable) > 0));
      setRegister(c.register);
      setSettings(s.settings || {});
    } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { loadAll(); searchRef.current?.focus(); }, [loadAll]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? products.filter((p) => `${p.name} ${p.code} ${p.dci ?? ''} ${p.manufacturer ?? ''}`.toLowerCase().includes(q))
      : products;
    return list.slice(0, 60);
  }, [products, query]);

  const maxPct = can('sales.discount.unlimited') ? 100 : can('sales.discount') ? Number(settings.max_discount_percent ?? 10) : 0;

  const packOf = (p: any) => {
    const n = Number(p?.plaquettes_per_box);
    return Number.isInteger(n) && n > 1 ? n : 1;
  };
  const stockUsed = (list: CartLine[], productId: number, excludeKey?: string) =>
    list.reduce((s, l) => s + (l.product_id === productId && l.key !== excludeKey ? l.quantity * l.packSize : 0), 0);

  const addToCart = (p: any, unit: 'unit' | 'box' = 'unit') => {
    const pack = packOf(p);
    const packSize = unit === 'box' ? pack : 1;
    setCart((prev) => {
      const key = `${p.id}:${unit}`;
      const existing = prev.find((l) => l.key === key);
      const used = stockUsed(prev, p.id) + packSize;
      if (used > Number(p.sellable)) { toast(`${tr('Stock vendable insuffisant pour')} « ${p.name} » (${p.sellable} max).`, 'error'); return prev; }
      if (existing) return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      const currency: 'CDF' | 'USD' = p.price_currency === 'USD' ? 'USD' : 'CDF';
      const price = Number(p.sale_price) * packSize;
      const priceCdf = currency === 'USD' ? Math.round(price * rate) : price;
      const unitLabel = unit === 'box' ? `${tr('Boîte')} (${pack} ${tr('plaq.')})` : pack > 1 ? tr('Plaquette') : tr('unité');
      return [...prev, { key, product_id: p.id, unit, packSize, unitLabel, name: p.name, price, priceCdf, currency, quantity: 1, sellable: Number(p.sellable), dosage: p.dosage, form: p.form }];
    });
  };
  const changeQty = (key: string, delta: number) => {
    setCart((prev) => {
      const line = prev.find((l) => l.key === key);
      if (!line) return prev;
      const q = line.quantity + delta;
      if (q < 1) return prev;
      const used = stockUsed(prev, line.product_id, key) + q * line.packSize;
      if (used > line.sellable) { toast(`${tr('Maximum')} ${line.sellable} ${tr('unité(s)')} ${tr('dispo.')}.`, 'error'); return prev; }
      return prev.map((l) => (l.key === key ? { ...l, quantity: q } : l));
    });
  };
  const removeLine = (key: string) => setCart((prev) => prev.filter((l) => l.key !== key));

  const subtotal = cart.reduce((s, l) => s + l.priceCdf * l.quantity, 0);
  const dv = Math.max(0, Math.round(Number(discountValue) || 0));
  const discountAmount = dv === 0 ? 0 : discountType === 'percent' ? Math.round((subtotal * Math.min(dv, 100)) / 100) : Math.min(subtotal, dv);
  const total = Math.max(0, subtotal - discountAmount);

  // Paiement
  const mixedCashNum = Math.max(0, Math.min(total, Math.round(Number(mixedCash) || 0)));
  const cashApplied = method === 'cash' ? total : method === 'mixed' ? mixedCashNum : 0;
  const mobilePart = method === 'mixed' ? total - cashApplied : 0;
  const receivedNum = Math.round(Number(cashReceived) || 0);
  const changeDue = method === 'cash' ? Math.max(0, receivedNum - total) : method === 'mixed' ? Math.max(0, receivedNum - cashApplied) : 0;

  const resetSale = () => {
    setCart([]); setCustomerName(''); setCustomerPhone(''); setDiscountValue(''); setCashReceived(''); setMixedCash(''); setMobileRef(''); setNotes('');
  };

  const submit = async () => {
    if (!cart.length) { toast(tr('Le panier est vide.'), 'error'); return; }
    if (dv > 0) {
      if (!can('sales.discount')) { toast(tr('Vous n’êtes pas autorisé à accorder une remise.'), 'error'); return; }
      const pct = discountType === 'percent' ? dv : subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
      if (pct > maxPct + 0.001) { toast(`${tr('Remise non autorisée : maximum')} ${maxPct} % ${tr('pour votre profil.')}`, 'error'); return; }
    }
    if (method === 'cash' && receivedNum < total) { toast(tr('Le montant reçu en espèces est inférieur au total à payer.'), 'error'); return; }
    if (method === 'mixed') {
      if (cashApplied <= 0 || cashApplied >= total) { toast(tr('Pour un paiement mixte, la part en espèces doit être supérieure à 0 et inférieure au total.'), 'error'); return; }
      if (receivedNum < cashApplied) { toast(tr('Le montant reçu en espèces est inférieur à la part payée en espèces.'), 'error'); return; }
    }
    const payments: any[] = [];
    if (total > 0) {
      if (method === 'cash') payments.push({ method: 'cash', amount: total });
      else if (method === 'mixed') {
        payments.push({ method: 'cash', amount: cashApplied });
        payments.push({ method: 'mobile_money', amount: mobilePart, reference: mobileRef.trim() || undefined });
      } else payments.push({ method, amount: total, reference: mobileRef.trim() || undefined });
    }
    setBusy(true);
    try {
      const res = await api.post('/sales', {
        customer_name: customerName.trim() || null, customer_phone: customerPhone.trim() || null,
        items: cart.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit: l.unit })),
        discount_type: discountType, discount_value: dv,
        payments, cash_received: method === 'cash' ? receivedNum : method === 'mixed' ? receivedNum : undefined,
        notes: notes.trim() || null,
      });
      setDone(res);
      resetSale();
      await loadAll();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  const submitOpenCash = async () => {
    const amount = Math.round(Number(opening) || 0);
    if (!Number.isInteger(amount) || amount < 0) { toast(tr('Solde initial invalide.'), 'error'); return; }
    setSavingCash(true);
    try { await api.post('/cash/open', { opening_balance: amount }); toast(tr('Caisse ouverte.')); setOpenCash(false); await loadAll(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setSavingCash(false); }
  };

  if (loading) return <Loader label={tr('Chargement du comptoir…')} />;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-[23px] font-extrabold tracking-tight m-0 leading-tight">{tr('Nouvelle vente')}</h1>
          <p className="muted text-[13px] mt-1 mb-0">{tr('Comptoir de vente rapide — les lots sont proposés automatiquement selon la méthode FEFO (expiration la plus proche d’abord).')}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {register ? (
            <span className="badge badge-green !py-1.5 !px-3"><Wallet size={13} /> {tr('Caisse')} {register.reference} {tr('ouverte · théorique')} {fmtCDF(register.expected)}</span>
          ) : (
            <span className="badge badge-amber !py-1.5 !px-3"><Wallet size={13} /> {tr('Aucune caisse ouverte pour vous')}</span>
          )}
          {register && <button className="btn btn-secondary btn-sm" onClick={() => openApiFile('/sales/0/invoice.pdf', {}, true)} style={{ display: 'none' }}>—</button>}
        </div>
      </div>

      {!register && (
        <div className="rounded-xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3 text-[12.5px]" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>
          <span>{tr('Votre caisse n’est pas ouverte : les ventes restent possibles, mais les encaissements en espèces ne seront pas imputés à une caisse.')}</span>
          {can('cash.manage') && <button className="btn btn-sm btn-primary" onClick={() => setOpenCash(true)}>{tr('Ouvrir ma caisse')}</button>}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_430px] gap-4 items-start">
        {/* Catalogue */}
        <div className="card overflow-hidden">
          <div className="p-4 border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="relative">
              <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 muted" />
              <input ref={searchRef} className="input !py-3 !pl-10 !text-[14px]" placeholder={tr('Rechercher un médicament par nom, DCI ou code… (Entrée pour ajouter le premier résultat)')} value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && filtered.length === 1) { addToCart(filtered[0]); setQuery(''); } }} />
              {query && <button className="absolute right-3 top-1/2 -translate-y-1/2 muted cursor-pointer" onClick={() => setQuery('')}><X size={16} /></button>}
            </div>
            <div className="muted text-[11.5px] mt-2">{filtered.length} {tr('produit(s) disponible(s) à la vente')}{query ? ` ${tr('pour')} « ${query} »` : ''}</div>
          </div>
          <div className="grid sm:grid-cols-2 2xl:grid-cols-3 gap-2.5 p-3.5 max-h-[calc(100vh-280px)] overflow-y-auto">
            {filtered.map((p) => {
              const pack = packOf(p);
              const inCart = stockUsed(cart, p.id);
              const low = Number(p.sellable) <= Number(p.min_stock);
              const unitWord = pack > 1 ? tr('Plaquette') : tr('unité');
              const boxPrice = Number(p.sale_price) * pack;
              return (
                <div key={p.id} role="button" tabIndex={0} onClick={() => addToCart(p)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addToCart(p); } }} className="text-left rounded-2xl p-3.5 border transition cursor-pointer hover:border-[var(--brand)] hover:shadow-md relative" style={{ borderColor: inCart ? 'var(--brand)' : 'var(--border)', background: inCart ? 'color-mix(in srgb, var(--brand-soft) 55%, var(--surface))' : 'var(--surface)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-[13px] leading-snug">{p.name}</div>
                      <div className="muted text-[11px] mt-0.5">{[p.form, p.dosage, p.packaging_unit].filter(Boolean).join(' · ') || p.code}</div>
                    </div>
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--brand)', color: '#fff' }}><Plus size={15} /></span>
                  </div>
                  <div className="flex items-end justify-between mt-3 gap-2">
                    <div>
                      <div className="font-extrabold text-[14.5px] tabular-nums" style={{ color: 'var(--brand-ink)' }}>{p.price_currency === 'USD' ? `${fmtNum(p.sale_price)} USD` : fmtCDF(p.sale_price)}<span className="muted font-semibold text-[10.5px]"> / {unitWord}</span></div>
                      {p.price_currency === 'USD' && <div className="muted text-[10.5px]">≈ {fmtCDF(toCDF(p.sale_price, 'USD'))}</div>}
                      {pack > 1 && <div className="muted text-[10.5px]">{tr('Boîte')} ({pack} {tr('plaq.')}) : {p.price_currency === 'USD' ? `${fmtNum(boxPrice)} USD` : fmtCDF(boxPrice)}</div>}
                      <div className="muted text-[10.5px] mt-0.5">{tr('Exp. proche :')} {fmtDate(p.next_expiry)}</div>
                    </div>
                    <div className="text-right">
                      <span className={`badge ${low ? 'badge-amber' : 'badge-green'}`}>{p.sellable} {tr('en stock')}</span>
                      {inCart > 0 && <div className="text-[10.5px] font-extrabold mt-1" style={{ color: 'var(--brand)' }}>{inCart} {tr('au panier')}</div>}
                    </div>
                  </div>
                  {pack > 1 && (
                    <button type="button" onClick={(e) => { e.stopPropagation(); addToCart(p, 'box'); }} className="btn btn-secondary btn-sm w-full mt-2.5 !text-[11.5px]">
                      + {tr('Ajouter une boîte')} ({pack} {tr('plaq.')})
                    </button>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="col-span-full py-14 text-center">
                <div className="font-bold text-[14px]">{tr('Aucun produit disponible')}</div>
                <div className="muted text-[12.5px] mt-1">{query ? tr('Essayez un autre terme de recherche.') : tr('Aucun produit vendable en stock. Réceptionnez un approvisionnement.')}</div>
              </div>
            )}
          </div>
        </div>

        {/* Panier */}
        <div className="card overflow-hidden xl:sticky xl:top-[80px]">
          <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2"><ShoppingCart size={18} style={{ color: 'var(--brand)' }} /><h3 className="font-extrabold text-[15px] m-0">{tr('Panier')}</h3><span className="badge badge-brand">{cart.reduce((s, l) => s + l.quantity, 0)} {tr('article(s)')}</span></div>
            {cart.length > 0 && <button className="link text-[12px] flex items-center gap-1" onClick={resetSale}><Trash2 size={13} /> {tr('Vider')}</button>}
          </div>

          <div className="max-h-[260px] overflow-y-auto">
            {cart.length === 0 ? (
              <div className="px-5 py-10 text-center"><div className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center mb-3" style={{ background: 'var(--surface-3)', color: 'var(--muted)' }}><ShoppingCart size={22} /></div><div className="font-bold text-[13.5px]">{tr('Le panier est vide')}</div><div className="muted text-[12px] mt-1">{tr('Cliquez sur un produit pour l’ajouter.')}</div></div>
            ) : cart.map((l) => (
              <div key={l.key} className="px-4 py-3 border-b flex items-center gap-2.5" style={{ borderColor: 'var(--border)' }}>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[12.5px] truncate">{l.name}</div>
                  <div className="muted text-[11px]">{l.currency === 'USD' ? `${fmtNum(l.price)} USD (≈ ${fmtCDF(l.priceCdf)})` : fmtCDF(l.price)} / {l.unitLabel}</div>
                </div>
                <div className="flex items-center gap-1 rounded-lg border" style={{ borderColor: 'var(--border-strong)' }}>
                  <button className="w-7 h-7 flex items-center justify-center cursor-pointer hover:bg-[var(--surface-3)] rounded-l-lg" onClick={() => changeQty(l.key, -1)}><Minus size={13} /></button>
                  <span className="w-7 text-center text-[12.5px] font-extrabold tabular-nums">{l.quantity}</span>
                  <button className="w-7 h-7 flex items-center justify-center cursor-pointer hover:bg-[var(--surface-3)] rounded-r-lg" onClick={() => changeQty(l.key, 1)}><Plus size={13} /></button>
                </div>
                <div className="w-[78px] text-right font-extrabold text-[12.5px] tabular-nums">{fmtNum(l.priceCdf * l.quantity)}</div>
                <button className="muted hover:text-[var(--red)] cursor-pointer" onClick={() => removeLine(l.key)} title={tr('Retirer')}><X size={15} /></button>
              </div>
            ))}
          </div>

          <div className="p-4 space-y-3 border-t" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label">{tr('Client (facultatif)')}</label><input className="input !py-2" placeholder={tr('Nom du client')} value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></div>
              <div><label className="label">{tr('Téléphone')}</label><input className="input !py-2" placeholder="+243 …" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} /></div>
            </div>

            <div className="grid grid-cols-[110px_1fr] gap-2.5 items-end">
              <div><label className="label">{tr('Remise')}</label><select className="select !py-2" value={discountType} disabled={maxPct === 0} onChange={(e) => setDiscountType(e.target.value as any)}><option value="percent">{tr('Pourcentage (%)')}</option><option value="amount">{tr('Montant (CDF)')}</option></select></div>
              <div><input className="input !py-2" type="number" min={0} max={discountType === 'percent' ? 100 : subtotal} disabled={maxPct === 0} placeholder={maxPct === 0 ? tr('Non autorisée') : `0 ${discountType === 'percent' ? '%' : 'CDF'}`} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
                {maxPct > 0 && <div className="muted text-[10.5px] mt-1">{tr('Plafond autorisé :')} {maxPct === 100 ? tr('illimité') : `${maxPct} %`}</div>}</div>
            </div>

            <div className="rounded-xl p-3.5 space-y-1.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="flex justify-between text-[12.5px]"><span className="muted">{tr('Sous-total')}</span><span className="tabular-nums font-semibold">{fmtCDF(subtotal)}</span></div>
              {discountAmount > 0 && <div className="flex justify-between text-[12.5px]" style={{ color: 'var(--red)' }}><span>{tr('Remise')}</span><span className="tabular-nums font-semibold">- {fmtCDF(discountAmount)}</span></div>}
              <div className="flex justify-between items-center pt-1.5 border-t" style={{ borderColor: 'var(--border)' }}><span className="font-extrabold text-[13px]">{tr('NET À PAYER')}</span><span className="font-extrabold text-[22px] tabular-nums" style={{ color: 'var(--brand)' }}>{fmtCDF(total)}</span></div>
              <div className="text-right muted text-[11px]">≈ {fmtAlt(total)}</div>
            </div>

            <div>
              <label className="label">{tr('Mode de paiement')}</label>
              <div className="grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-3 gap-1.5">
                {METHODS.map((m) => (
                  <button key={m.key} type="button" onClick={() => { setMethod(m.key); setMobileRef(''); }} className="flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10.5px] font-bold border transition cursor-pointer" style={{ borderColor: method === m.key ? 'var(--brand)' : 'var(--border)', background: method === m.key ? 'var(--brand-soft)' : 'var(--surface)', color: method === m.key ? 'var(--brand-ink)' : 'var(--text-2)' }}>
                    <m.icon size={16} /> {tr(m.label)}
                  </button>
                ))}
              </div>
            </div>

            {method === 'cash' && (
              <div className="grid grid-cols-2 gap-2.5 items-end">
                <div><label className="label">{tr('Montant reçu (CDF) *')}</label><input className="input !py-2" type="number" min={total} placeholder={String(total)} value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} autoFocus /></div>
                <div className="rounded-xl px-3 py-2" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><div className="text-[10.5px] font-bold uppercase tracking-wide">{tr('Monnaie à rendre')}</div><div className="font-extrabold text-[17px] tabular-nums">{fmtCDF(changeDue)}</div></div>
                <div className="col-span-2 flex flex-wrap gap-1.5">
                  {[total, Math.ceil(total / 1000) * 1000, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 20000) * 20000].filter((v, i, a) => v > 0 && a.indexOf(v) === i).map((v) => (
                    <button key={v} type="button" className="btn btn-secondary btn-sm !text-[11px]" onClick={() => setCashReceived(String(v))}>{v === total ? tr('Montant exact') : fmtNum(v)}</button>
                  ))}
                </div>
              </div>
            )}
            {method === 'mixed' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div><label className="label">{tr('Part en espèces (CDF) *')}</label><input className="input !py-2" type="number" min={1} max={Math.max(0, total - 1)} value={mixedCash} onChange={(e) => setMixedCash(e.target.value)} placeholder="ex. 5000" /></div>
                  <div><label className="label">{tr('Part Mobile Money (auto)')}</label><input className="input !py-2" value={fmtNum(mobilePart)} disabled /></div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div><label className="label">{tr('Espèces reçues (CDF)')}</label><input className="input !py-2" type="number" min={cashApplied} value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} placeholder={String(cashApplied)} /></div>
                  <div><label className="label">{tr('Réf. Mobile Money')}</label><input className="input !py-2" value={mobileRef} onChange={(e) => setMobileRef(e.target.value)} placeholder="ex. MOMO-123456" /></div>
                </div>
                <div className="text-[11.5px] muted">{tr('Monnaie à rendre sur la part espèces :')} <b style={{ color: 'var(--green)' }}>{fmtCDF(changeDue)}</b></div>
              </div>
            )}
            {['mobile_money', 'card', 'bank_transfer'].includes(method) && (
              <div><label className="label">{tr('Référence de transaction (facultatif)')}</label><input className="input !py-2" value={mobileRef} onChange={(e) => setMobileRef(e.target.value)} placeholder={method === 'mobile_money' ? 'ex. MOMO-123456' : method === 'card' ? 'ex. CB-456789' : 'ex. VIR-2026-001'} /></div>
            )}

            <div><label className="label">{tr('Note (facultatif)')}</label><input className="input !py-2" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('Observation sur la vente…')} /></div>

            <button className="btn btn-primary w-full !py-3.5 !text-[14.5px] !rounded-2xl" disabled={busy || !cart.length} onClick={submit}>
              {busy ? <Spinner size={18} /> : <CheckCircle2 size={19} />} {tr('Valider la vente ·')} {fmtCDF(total)}
            </button>
            <div className="muted text-[10.5px] text-center">{tr('Après validation : stock diminué, mouvement tracé, facture archivée et statistiques actualisées.')}</div>
          </div>
        </div>
      </div>

      {/* Fenêtre de succès */}
      <Modal open={!!done} onClose={() => setDone(null)} title={tr('Vente enregistrée avec succès')} width={460}
        footer={<>
          <button className="btn btn-secondary" onClick={() => setDone(null)}>{tr('Nouvelle vente')}</button>
          <button className="btn btn-secondary" onClick={() => openApiFile(`/sales/${done?.id}/invoice.pdf`, { format: 'thermal' })}><Printer size={15} /> {tr('Ticket 80 mm')}</button>
          <button className="btn btn-primary" onClick={() => openApiFile(`/sales/${done?.id}/invoice.pdf`, { format: 'a4' })}><FileDown size={15} /> {tr('Facture PDF')}</button>
        </>}>
        {done && (
          <div className="text-center py-2">
            <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center mb-3" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><CheckCircle2 size={34} /></div>
            <div className="font-extrabold text-[17px]">{tr('Facture')} {done.invoice_number}</div>
            <div className="muted text-[12px]">{tr('Référence')} {done.reference}</div>
            <div className="rounded-2xl p-4 mt-4 text-left space-y-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="flex justify-between text-[13px]"><span className="muted">{tr('Total à payer')}</span><span className="font-extrabold tabular-nums">{fmtCDF(done.total)}</span></div>
              <div className="flex justify-between text-[13px]"><span className="muted">{tr('Montant reçu')}</span><span className="font-semibold tabular-nums">{fmtCDF(done.amount_received)}</span></div>
              <div className="flex justify-between text-[15px] pt-2 border-t" style={{ borderColor: 'var(--border)' }}><span className="font-bold">{tr('Monnaie rendue')}</span><span className="font-extrabold tabular-nums" style={{ color: 'var(--brand)' }}>{fmtCDF(done.change_due)}</span></div>
            </div>
            <div className="muted text-[11.5px] mt-3">{done.archived ? tr('Facture PDF archivée automatiquement sur le serveur.') : tr('Facture enregistrée. Le PDF sera généré à la demande.')} {tr('Remettez la monnaie et le ticket au client.')}</div>
          </div>
        )}
      </Modal>

      {/* Ouverture de caisse */}
      <Modal open={openCash} onClose={() => setOpenCash(false)} title={tr('Ouvrir ma caisse')} subtitle={tr('Saisissez le fonds de caisse (espèces en caisse) au démarrage.')} width={420}
        footer={<><button className="btn btn-secondary" onClick={() => setOpenCash(false)} disabled={savingCash}>{tr('Annuler')}</button><button className="btn btn-primary" onClick={submitOpenCash} disabled={savingCash}>{savingCash && <Spinner size={15} />} {tr('Ouvrir la caisse')}</button></>}>
        <label className="label">{tr('Solde initial (CDF)')}</label>
        <input type="number" min={0} className="input" value={opening} onChange={(e) => setOpening(e.target.value)} autoFocus />
      </Modal>
    </div>
  );
}
