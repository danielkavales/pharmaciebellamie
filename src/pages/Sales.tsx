import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, Download, Eye, FileDown, FileText, Printer, RotateCcw, Search, X } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, openApiFile, PageHead, Pagination, payLabel, PAYMENT_LABELS, SALE_STATUS, useMoney, useAuth, useToast } from '../lib';
import { tr } from '../i18n';
// ============================ DÉTAIL D'UNE VENTE =====================
export function SaleDetailModal({ saleId, onClose, onChanged }: {
    saleId: number | null;
    onClose: () => void;
    onChanged?: () => void;
}) {
    const { can } = useAuth();
    const toast = useToast();
    const [sale, setSale] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [tab, setTab] = useState<'detail' | 'return'>('detail');
    const [cancelOpen, setCancelOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [retQty, setRetQty] = useState<Record<number, number>>({});
    const [retReason, setRetReason] = useState('');
    const [retMethod, setRetMethod] = useState('cash');
    const [retRestock, setRetRestock] = useState(true);
    const load = useCallback(async () => {
        if (!saleId)
            return;
        setLoading(true);
        try {
            setSale(await api.get(`/sales/${saleId}`));
            setTab('detail');
            setRetQty({});
            setRetReason('');
            setRetMethod('cash');
            setRetRestock(true);
        }
        catch (e) {
            toast(errMsg(e), 'error');
            onClose();
        }
        finally {
            setLoading(false);
        }
    }, [saleId, toast, onClose]);
    useEffect(() => { if (saleId) {
        setSale(null);
        load();
    } }, [saleId, load]);
    if (!saleId)
        return null;
    const st = sale ? SALE_STATUS[sale.status] ?? { label: sale.status, tone: 'slate' as const } : null;
    const doCancel = async () => {
        if (!reason.trim()) {
            toast(tr("Indiquez le motif d\u2019annulation."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post(`/sales/${saleId}/cancel`, { reason });
            toast(tr("Vente annul\u00E9e. Le stock et la caisse ont \u00E9t\u00E9 r\u00E9gularis\u00E9s."));
            setCancelOpen(false);
            setReason('');
            await load();
            onChanged?.();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const doReturn = async () => {
        const items = Object.entries(retQty).filter(([, q]) => q > 0).map(([id, q]) => ({ sale_item_id: Number(id), quantity: Number(q) }));
        if (!items.length) {
            toast(tr("Saisissez au moins une quantit\u00E9 \u00E0 retourner."), 'error');
            return;
        }
        if (!retReason.trim()) {
            toast(tr("Indiquez le motif du retour."), 'error');
            return;
        }
        setBusy(true);
        try {
            const res = await api.post(`/sales/${saleId}/returns`, { reason: retReason, refund_method: retMethod, restock: retRestock, items });
            toast(`${tr('Retour')} ${res.reference} ${tr('enregistré :')} ${fmtCDF(res.total_amount)} ${tr('remboursés.')}`);
            await load();
            onChanged?.();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const retTotal = sale ? sale.items.reduce((s: number, it: any) => {
        const q = Math.min(Number(retQty[it.id] || 0), it.returnable_qty);
        if (q <= 0)
            return s;
        return s + (q === it.returnable_qty ? Math.round(it.line_total * it.returnable_qty / it.quantity) : Math.round((it.line_total * q) / it.quantity));
    }, 0) : 0;
    return (<>
      <Modal open={!!saleId} onClose={onClose} width={820} title={sale ? `${tr('Vente')} ${sale.invoice_number}` : tr("Vente")} subtitle={sale ? `${sale.reference} · ${fmtDateTime(sale.created_at)} · ${tr('Vendeur :')} ${sale.seller_name}` : undefined} footer={sale ? (<>
            <button className="btn btn-secondary btn-sm" onClick={() => openApiFile(`/sales/${saleId}/invoice.pdf`, { format: 'a4' })}><FileDown size={14}/> {tr("Facture A4 (PDF)")}</button>
            <button className="btn btn-secondary btn-sm" onClick={() => openApiFile(`/sales/${saleId}/invoice.pdf`, { format: 'thermal' })}><Printer size={14}/> {tr("Ticket 80 mm (PDF)")}</button>
            <span className="flex-1"/>
            {can('sales.cancel') && sale.status === 'completed' && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} onClick={() => setCancelOpen(true)}><Ban size={14}/> {tr("Annuler la vente")}</button>}
            {can('sales.return') && ['completed', 'partially_returned'].includes(sale.status) && <button className="btn btn-primary btn-sm" onClick={() => setTab('return')}><RotateCcw size={14}/> {tr("Retour / remboursement")}</button>}
          </>) : undefined}>
        {loading || !sale ? <Loader /> : (<div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {st && <Badge tone={st.tone}>{tr(st.label)}</Badge>}
              <span className="muted text-[12px]">{tr("Client :")} <b style={{ color: 'var(--text)' }}>{sale.customer_name || tr("Client de passage")}</b>{sale.customer_phone ? ` · ${sale.customer_phone}` : ''}</span>
              {sale.status === 'cancelled' && <span className="text-[12px]" style={{ color: 'var(--red)' }}>{tr("Annul\u00E9e le")} {fmtDateTime(sale.cancelled_at)} {tr("par")} {sale.cancelled_by_name || '—'} — {sale.cancel_reason}</span>}
            </div>

            {tab === 'detail' && (<>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>{tr("D\u00E9signation")}</th><th>{tr("Lot / Expiration")}</th><th className="right">{tr("Qt\u00E9")}</th><th className="right">{tr("Prix unit.")}</th><th className="right">{tr("Remise")}</th><th className="right">{tr("Montant")}</th></tr></thead>
                    <tbody>
                      {sale.items.map((it: any) => (<tr key={it.id}>
                          <td><div className="font-semibold">{it.product_name}</div>{it.returned_qty > 0 && <span className="badge badge-violet mt-1">{tr("Retourn\u00E9 :")} {it.returned_qty}</span>}</td>
                          <td className="text-[12px]"><span className="font-semibold">{it.batch_number || '—'}</span><div className="muted">{tr("Exp.")} {fmtDate(it.expiry_date)}</div></td>
                          <td className="num">{it.quantity}</td>
                          <td className="num">{fmtNum(it.unit_price)}{it.price_currency === 'USD' && it.unit_price_fx > 0 && <div className="muted text-[10.5px] font-normal">({fmtNum(it.unit_price_fx)} USD)</div>}</td>
                          <td className="num">{it.discount_share > 0 ? `- ${fmtNum(it.discount_share)}` : '—'}</td>
                          <td className="num font-bold">{fmtNum(it.line_total)}</td>
                        </tr>))}
                    </tbody>
                  </table>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">{tr("Paiements")}</div>
                    {sale.payments.map((p: any) => (<div key={p.id} className="flex justify-between text-[12.5px] py-1"><span className="font-semibold">{PAYMENT_LABELS[p.method] ?? p.method}{p.reference ? <span className="muted"> · {p.reference}</span> : ''}</span><span className="tabular-nums">{fmtCDF(p.amount)}</span></div>))}
                    <div className="divider my-2"/>
                    <div className="flex justify-between text-[12px] muted"><span>{tr("Montant re\u00E7u")}</span><span className="tabular-nums">{fmtCDF(sale.amount_received)}</span></div>
                    <div className="flex justify-between text-[12px] muted"><span>{tr("Monnaie rendue")}</span><span className="tabular-nums">{fmtCDF(sale.change_due)}</span></div>
                  </div>
                  <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                    <div className="flex justify-between text-[12.5px] py-1"><span className="muted">{tr("Sous-total")}</span><span className="tabular-nums font-semibold">{fmtCDF(sale.subtotal)}</span></div>
                    {sale.discount_amount > 0 && <div className="flex justify-between text-[12.5px] py-1" style={{ color: 'var(--red)' }}><span>{tr("Remise")} {sale.discount_type === 'percent' ? `(${sale.discount_value} %)` : ''}</span><span className="tabular-nums">- {fmtCDF(sale.discount_amount)}</span></div>}
                    <div className="flex justify-between items-center rounded-lg px-3 py-2.5 mt-2" style={{ background: 'var(--brand)', color: '#fff' }}><span className="font-bold text-[12.5px]">{tr("NET \u00C0 PAYER")}</span><span className="font-extrabold text-[17px] tabular-nums">{fmtCDF(sale.total)}</span></div>
                  </div>
                </div>

                {sale.returns.length > 0 && (<div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">{tr("Historique des retours")}</div>
                    {sale.returns.map((r: any) => (<div key={r.id} className="rounded-xl p-3 mb-2 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                        <div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{r.reference} · {fmtDateTime(r.created_at)} · {r.created_by_name || '—'}</span><span className="font-extrabold" style={{ color: 'var(--red)' }}>- {fmtCDF(r.total_amount)}</span></div>
                        <div className="muted mt-1">{tr("Motif :")} {r.reason} {tr("\u00B7 Remboursement :")} {PAYMENT_LABELS[r.refund_method] ?? r.refund_method} {tr("\u00B7 Remis en stock :")} {r.restock ? 'oui' : 'non'}</div>
                        <div className="muted mt-0.5">{r.items.map((ri: any) => `${ri.product_name} × ${ri.quantity}`).join(' · ')}</div>
                      </div>))}
                  </div>)}
                {sale.notes && <div className="muted text-[12px]">{tr("Note :")} {sale.notes}</div>}
              </>)}

            {tab === 'return' && (<div className="space-y-4">
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>{tr("Produit")}</th><th className="right">{tr("Vendu")}</th><th className="right">{tr("D\u00E9j\u00E0 retourn\u00E9")}</th><th className="right">{tr("Prix unit.")}</th><th style={{ width: 110 }}>{tr("Qt\u00E9 \u00E0 retourner")}</th></tr></thead>
                    <tbody>
                      {sale.items.map((it: any) => (<tr key={it.id}>
                          <td><div className="font-semibold">{it.product_name}</div><div className="muted text-[11px]">{tr("Lot")} {it.batch_number || '—'}</div></td>
                          <td className="num">{it.quantity}</td>
                          <td className="num">{it.returned_qty}</td>
                          <td className="num">{fmtNum(it.unit_price)}{it.price_currency === 'USD' && it.unit_price_fx > 0 && <div className="muted text-[10.5px] font-normal">({fmtNum(it.unit_price_fx)} USD)</div>}</td>
                          <td><input type="number" min={0} max={it.returnable_qty} className="input !py-1.5" disabled={it.returnable_qty <= 0} value={retQty[it.id] ?? ''} placeholder="0" onChange={(e) => setRetQty((p) => ({ ...p, [it.id]: Math.max(0, Math.min(it.returnable_qty, Number(e.target.value) || 0)) }))}/></td>
                        </tr>))}
                    </tbody>
                  </table>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div><label className="label">{tr("Motif du retour *")}</label><input className="input" value={retReason} onChange={(e) => setRetReason(e.target.value)} placeholder={tr("ex. Erreur de ordonnance, produit non utilis\u00E9\u2026")}/></div>
                  <div><label className="label">{tr("Mode de remboursement")}</label><select className="select" value={retMethod} onChange={(e) => setRetMethod(e.target.value)}>{Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</select></div>
                  <div><label className="label">{tr("Remise en stock")}</label><select className="select" value={retRestock ? '1' : '0'} onChange={(e) => setRetRestock(e.target.value === '1')}><option value="1">{tr("Oui \u2014 remettre les articles en stock")}</option><option value="0">{tr("Non \u2014 produit non revendable")}</option></select></div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                  <div className="text-[12.5px] muted">{tr("Montant estim\u00E9 du remboursement :")} <b className="text-[15px] tabular-nums" style={{ color: 'var(--text)' }}>{fmtCDF(retTotal)}</b></div>
                  <div className="flex gap-2"><button className="btn btn-secondary btn-sm" onClick={() => setTab('detail')}>{tr("Annuler")}</button><button className="btn btn-primary btn-sm" onClick={doReturn} disabled={busy}>{busy && <span className="spin"><X size={14}/></span>} {tr("Valider le retour")}</button></div>
                </div>
              </div>)}
          </div>)}
      </Modal>

      <Confirm open={cancelOpen} title={tr("Annuler cette vente ?")} message={<><b>{sale?.invoice_number}</b> {tr("sera marqu\u00E9e annul\u00E9e (elle reste archiv\u00E9e et tra\u00E7able). Les articles seront remis dans leurs lots d\u2019origine et la part pay\u00E9e en esp\u00E8ces sortira de la caisse ouverte.")}</>} confirmLabel={tr("Confirmer l\u2019annulation")} danger loading={busy} onClose={() => setCancelOpen(false)} onConfirm={doCancel}>
        <label className="label">{tr("Motif de l\u2019annulation *")}</label>
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("ex. Erreur de saisie au comptoir, client parti avant paiement\u2026")}/>
      </Confirm>
    </>);
}
// ============================ PAGE VENTES ============================
export default function Sales() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [filters, setFilters] = useState({ from: '', to: '', invoice: '', customer: '', seller_id: '', product: '', method: '', status: '' });
    const [page, setPage] = useState(1);
    const [data, setData] = useState<any>({ items: [], total: 0, pages: 1, summary: {} });
    const [loading, setLoading] = useState(true);
    const [sellers, setSellers] = useState<any[]>([]);
    const [openId, setOpenId] = useState<number | null>(null);
    useEffect(() => {
        const open = searchParams.get('open');
        if (open)
            setOpenId(Number(open));
        api.get('/sales/meta').then((r) => setSellers(r.sellers || [])).catch(() => { });
    }, [searchParams]);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await api.get('/sales', { ...filters, page }));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [filters, page, toast]);
    useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
    const closeDetail = () => { setOpenId(null); if (searchParams.get('open'))
        setSearchParams({}); };
    const setF = (k: string, v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
    return (<div>
      <PageHead title={tr("Ventes & retours")} sub={tr("Consultez l\u2019historique complet, ouvrez une transaction, r\u00E9imprimez sa facture ou effectuez un retour autoris\u00E9.")}/>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Chiffre d\u2019affaires net (filtre)")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5">{fmtCDF(data.summary?.revenue ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Ventes valides")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5">{fmtNum(data.summary?.count_valid ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Ventes annul\u00E9es")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5" style={{ color: 'var(--red)' }}>{fmtNum(data.summary?.count_cancelled ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Transactions affich\u00E9es")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5">{fmtNum(data.total ?? 0)}</div></div>
      </div>

      <div className="card card-pad mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 items-end">
          <div><label className="label">{tr("Du")}</label><input type="date" className="input" value={filters.from} onChange={(e) => setF('from', e.target.value)}/></div>
          <div><label className="label">{tr("Au")}</label><input type="date" className="input" value={filters.to} onChange={(e) => setF('to', e.target.value)}/></div>
          <div><label className="label">{tr("N\u00B0 facture / r\u00E9f\u00E9rence")}</label><input className="input" placeholder={tr("FAC-\u2026")} value={filters.invoice} onChange={(e) => setF('invoice', e.target.value)}/></div>
          <div><label className="label">{tr("Client")}</label><input className="input" placeholder={tr("Nom ou t\u00E9l\u00E9phone")} value={filters.customer} onChange={(e) => setF('customer', e.target.value)}/></div>
          <div><label className="label">{tr("Produit vendu")}</label><input className="input" placeholder={tr("Nom du produit")} value={filters.product} onChange={(e) => setF('product', e.target.value)}/></div>
          <div><label className="label">{tr("Vendeur")}</label><select className="select" value={filters.seller_id} onChange={(e) => setF('seller_id', e.target.value)}><option value="">{tr("Tous")}</option>{sellers.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
          <div><label className="label">{tr("Paiement")}</label><select className="select" value={filters.method} onChange={(e) => setF('method', e.target.value)}><option value="">{tr("Tous")}</option>{Object.entries(PAYMENT_LABELS).filter(([k]) => k !== 'credit').map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</select></div>
          <div><label className="label">{tr("Statut")}</label><select className="select" value={filters.status} onChange={(e) => setF('status', e.target.value)}><option value="">{tr("Tous")}</option>{Object.entries(SALE_STATUS).map(([k, v]) => <option key={k} value={k}>{tr(v.label)}</option>)}</select></div>
        </div>
        <div className="flex justify-end mt-3"><button className="btn btn-ghost btn-sm" onClick={() => { setFilters({ from: '', to: '', invoice: '', customer: '', seller_id: '', product: '', method: '', status: '' }); setPage(1); }}>{tr("R\u00E9initialiser les filtres")}</button></div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{tr("Facture / R\u00E9f\u00E9rence")}</th><th>{tr("Date")}</th><th>{tr("Client")}</th><th>{tr("Vendeur")}</th><th className="right">{tr("Articles")}</th><th className="right">{tr("Montant")}</th><th>{tr("Paiement")}</th><th>{tr("Statut")}</th><th className="right">{tr("Actions")}</th></tr></thead>
            <tbody>
              {!loading && data.items.map((s: any) => {
            const st = SALE_STATUS[s.status] ?? { label: s.status, tone: 'slate' as const };
            return (<tr key={s.id}>
                    <td><div className="font-bold" style={{ color: 'var(--brand)' }}>{s.invoice_number}</div><div className="muted text-[11px]">{s.reference}</div></td>
                    <td className="whitespace-nowrap">{fmtDate(s.created_at)}<div className="muted text-[11px]">{s.created_at.slice(11, 16)}</div></td>
                    <td>{s.customer_name || <span className="muted">{tr("Client de passage")}</span>}{s.customer_phone && <div className="muted text-[11px]">{s.customer_phone}</div>}</td>
                    <td>{s.seller_name}</td>
                    <td className="num">{s.item_count}</td>
                    <td className="num font-bold">{fmtCDF(s.total)}</td>
                    <td className="text-[12px]">{payLabel(s.methods)}</td>
                    <td><Badge tone={st.tone}>{tr(st.label)}</Badge></td>
                    <td className="right"><button className="btn btn-secondary btn-sm" onClick={() => setOpenId(s.id)}><Eye size={13}/> {tr("Ouvrir")}</button></td>
                  </tr>);
        })}
            </tbody>
          </table>
        </div>
        {loading && <Loader />}
        {!loading && data.items.length === 0 && <Empty icon={Search} title={tr("Aucune vente trouv\u00E9e")} text={tr("Modifiez la p\u00E9riode ou les filtres de recherche.")}/>}
      </div>
      <Pagination page={page} pages={data.pages ?? 1} onPage={setPage}/>
      <SaleDetailModal saleId={openId} onClose={closeDetail} onChanged={load}/>
    </div>);
}
// ============================ FACTURES ARCHIVÉES =====================
export function InvoicesPage() {
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [filters, setFilters] = useState({ search: '', from: '', to: '', status: '' });
    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState<number | null>(null);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await api.get('/invoices', filters);
            setItems(r.items);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [filters, toast]);
    useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
    useEffect(() => { const open = searchParams.get('open'); if (open)
        setOpenId(Number(open)); }, [searchParams]);
    return (<div>
      <PageHead title={tr("Factures archiv\u00E9es")} sub={tr("Chaque vente valid\u00E9e g\u00E9n\u00E8re une facture num\u00E9rot\u00E9e et archiv\u00E9e automatiquement. Recherchez, consultez ou r\u00E9imprimez.")}/>
      <div className="card card-pad mb-4">
        <div className="grid md:grid-cols-4 gap-3 items-end">
          <div className="md:col-span-2"><label className="label">{tr("Recherche")}</label><input className="input" placeholder={tr("N\u00B0 de facture, r\u00E9f\u00E9rence, client, t\u00E9l\u00E9phone\u2026")} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })}/></div>
          <div><label className="label">{tr("Date de d\u00E9but")}</label><input type="date" className="input" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })}/></div>
          <div><label className="label">{tr("Date de fin")}</label><input type="date" className="input" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })}/></div>
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{tr("N\u00B0 Facture")}</th><th>{tr("Date & heure")}</th><th>{tr("Client")}</th><th>{tr("Vendeur")}</th><th className="right">{tr("Montant")}</th><th>{tr("Paiement")}</th><th>{tr("Statut")}</th><th>{tr("Archive")}</th><th className="right">{tr("Actions")}</th></tr></thead>
            <tbody>
              {!loading && items.map((s: any) => {
            const st = SALE_STATUS[s.status] ?? { label: s.status, tone: 'slate' as const };
            return (<tr key={s.id}>
                    <td><button className="link font-bold" onClick={() => setOpenId(s.id)}>{s.invoice_number}</button><div className="muted text-[11px]">{s.reference}</div></td>
                    <td className="whitespace-nowrap">{fmtDateTime(s.created_at)}</td>
                    <td>{s.customer_name || <span className="muted">{tr("Client de passage")}</span>}{s.customer_phone && <div className="muted text-[11px]">{s.customer_phone}</div>}</td>
                    <td>{s.seller_name}</td>
                    <td className="num font-bold">{fmtCDF(s.total)}</td>
                    <td className="text-[12px]">{payLabel(s.methods)}</td>
                    <td><Badge tone={st.tone}>{tr(st.label)}</Badge></td>
                    <td>{s.archived ? <Badge tone="green"><FileText size={11}/> {tr("PDF archiv\u00E9")}</Badge> : <Badge tone="slate">{tr("G\u00E9n\u00E9r\u00E9 \u00E0 la demande")}</Badge>}</td>
                    <td className="right whitespace-nowrap">
                      <button className="btn btn-ghost btn-sm" title={tr("Facture A4")} onClick={() => openApiFile(`/sales/${s.id}/invoice.pdf`, { format: 'a4' })}><FileDown size={14}/></button>
                      <button className="btn btn-ghost btn-sm" title={tr("Ticket 80 mm")} onClick={() => openApiFile(`/sales/${s.id}/invoice.pdf`, { format: 'thermal' })}><Printer size={14}/></button>
                      <button className="btn btn-ghost btn-sm" title={tr("D\u00E9tails")} onClick={() => setOpenId(s.id)}><Eye size={14}/></button>
                    </td>
                  </tr>);
        })}
            </tbody>
          </table>
        </div>
        {loading && <Loader />}
        {!loading && items.length === 0 && <Empty icon={Download} title={tr("Aucune facture trouv\u00E9e")} text={tr("Les factures sont cr\u00E9\u00E9es automatiquement \u00E0 chaque vente valid\u00E9e.")}/>}
      </div>
      <SaleDetailModal saleId={openId} onClose={() => { setOpenId(null); if (searchParams.get('open'))
        setSearchParams({}); }} onChanged={load}/>
    </div>);
}
