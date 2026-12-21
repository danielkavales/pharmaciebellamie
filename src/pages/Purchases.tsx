import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, Building2, CheckCircle2, Eye, PackageCheck, Pencil, Plus, Receipt, Send, Trash2, Truck, Wallet } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, PageHead, PAYMENT_LABELS, PURCHASE_STATUS, Spinner, todayISO, useMoney, useAuth, useToast } from '../lib';
import { tr } from '../i18n';
// ============================ PAGE APPROVISIONNEMENTS ================
export default function Purchases() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [filters, setFilters] = useState({ search: '', status: '' });
    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState<number | null>(null);
    const [orderOpen, setOrderOpen] = useState(false);
    const [editId, setEditId] = useState<number | null>(null);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setItems((await api.get('/purchases', filters)).items);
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
    const closeDetail = () => { setOpenId(null); if (searchParams.get('open'))
        setSearchParams({}); };
    return (<div>
      <PageHead title={tr("Commandes & approvisionnements")} sub={tr("Commandes fournisseurs, r\u00E9ceptions avec num\u00E9ros de lots et dates d\u2019expiration, paiements et dettes.")}>
        {can('purchases.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditId(null); setOrderOpen(true); }}><Plus size={15}/> {tr("Nouvelle commande")}</button>}
      </PageHead>
      <div className="card card-pad mb-4">
        <div className="grid md:grid-cols-4 gap-3 items-end">
          <div className="md:col-span-2"><label className="label">{tr("Recherche")}</label><input className="input" placeholder={tr("R\u00E9f\u00E9rence de commande, fournisseur, note\u2026")} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })}/></div>
          <div><label className="label">{tr("Statut")}</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="">{tr("Tous les statuts")}</option>{Object.entries(PURCHASE_STATUS).map(([k, v]) => <option key={k} value={k}>{tr(v.label)}</option>)}</select></div>
          <div className="flex gap-2"><button className="btn btn-secondary btn-sm" onClick={() => setFilters({ search: '', status: 'ordered' })}>{tr("En attente")}</button><button className="btn btn-ghost btn-sm" onClick={() => setFilters({ search: '', status: '' })}>{tr("Tout")}</button></div>
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("Date commande")}</th><th>{tr("Fournisseur")}</th><th>{tr("Arriv\u00E9e pr\u00E9vue")}</th><th className="right">{tr("Lignes")}</th><th className="right">{tr("Montant")}</th><th className="right">{tr("Pay\u00E9")}</th><th className="right">{tr("Solde d\u00FB")}</th><th>{tr("Statut")}</th><th className="right">{tr("Actions")}</th></tr></thead>
          <tbody>{!loading && items.map((p) => {
            const st = PURCHASE_STATUS[p.status] ?? { label: p.status, tone: 'slate' as const };
            return (<tr key={p.id}>
                <td><div className="font-bold" style={{ color: 'var(--brand)' }}>{p.reference}</div><div className="muted text-[11px]">{tr("Cr\u00E9\u00E9e par")} {p.created_by_name || '—'}</div></td>
                <td>{fmtDate(p.order_date)}</td><td className="font-semibold">{p.supplier_name}</td><td>{p.expected_date ? fmtDate(p.expected_date) : '—'}</td>
                <td className="num">{p.item_count}</td><td className="num font-bold">{fmtCDF(p.total_amount)}</td><td className="num">{fmtCDF(p.amount_paid)}</td><td className="num font-bold" style={{ color: p.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(p.balance)}</td>
                <td><Badge tone={st.tone}>{tr(st.label)}</Badge></td>
                <td className="right"><button className="btn btn-secondary btn-sm" onClick={() => setOpenId(p.id)}><Eye size={13}/> {tr("Ouvrir")}</button></td>
              </tr>);
        })}</tbody>
        </table></div>
        {loading && <Loader />}{!loading && items.length === 0 && <Empty icon={Truck} title={tr("Aucune commande")} text={tr("Cr\u00E9ez une commande d\u2019achat pour r\u00E9approvisionner votre officine.")} action={can('purchases.manage') ? <button className="btn btn-primary btn-sm" onClick={() => { setEditId(null); setOrderOpen(true); }}><Plus size={14}/> {tr("Nouvelle commande")}</button> : undefined}/>}
      </div>
      <PurchaseDetailModal purchaseId={openId} onClose={closeDetail} onChanged={load} onEdit={(id) => { closeDetail(); setEditId(id); setOrderOpen(true); }}/>
      <OrderModal open={orderOpen} orderId={editId} onClose={() => setOrderOpen(false)} onSaved={() => { setOrderOpen(false); load(); }}/>
    </div>);
}
// ============================ FORMULAIRE COMMANDE ====================
function OrderModal({ open, orderId, onClose, onSaved }: {
    open: boolean;
    orderId: number | null;
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    const [suppliers, setSuppliers] = useState<any[]>([]);
    const [products, setProducts] = useState<any[]>([]);
    const [f, setF] = useState<any>({ supplier_id: '', order_date: todayISO(), expected_date: '', notes: '', status: 'draft' });
    const [lines, setLines] = useState<any[]>([{ product_id: '', quantity: '', unit_cost: '' }]);
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(false);
    useEffect(() => {
        if (!open)
            return;
        api.get('/suppliers', { status: 'active' }).then((r) => setSuppliers(r.items)).catch(() => { });
        api.get('/products', { status: 'active' }).then((r) => setProducts(r.items)).catch(() => { });
        if (orderId) {
            setLoading(true);
            api.get(`/purchases/${orderId}`).then((d) => {
                setF({ supplier_id: String(d.supplier_id), order_date: d.order_date, expected_date: d.expected_date || '', notes: d.notes || '', status: d.status });
                setLines(d.items.map((i: any) => ({ product_id: String(i.product_id), quantity: String(i.quantity_ordered), unit_cost: String(i.unit_cost) })));
            }).catch((e) => { toast(errMsg(e), 'error'); onClose(); }).finally(() => setLoading(false));
        }
        else {
            setF({ supplier_id: '', order_date: todayISO(), expected_date: '', notes: '', status: 'draft' });
            setLines([{ product_id: '', quantity: '', unit_cost: '' }]);
        }
    }, [open, orderId, toast, onClose]);
    const setLine = (idx: number, patch: any) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
    const pickProduct = (idx: number, pid: string) => {
        const p = products.find((x) => String(x.id) === pid);
        setLine(idx, { product_id: pid, unit_cost: p ? String(p.purchase_price) : '' });
    };
    const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0), 0);
    const submit = async (sendNow: boolean) => {
        if (!f.supplier_id) {
            toast(tr("Choisissez un fournisseur."), 'error');
            return;
        }
        const valid = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
        if (!valid.length) {
            toast(tr("Ajoutez au moins un produit avec une quantit\u00E9 positive."), 'error');
            return;
        }
        if (valid.some((l) => !Number.isInteger(Number(l.quantity)) || !Number.isInteger(Number(l.unit_cost)) || Number(l.unit_cost) < 0)) {
            toast(tr("Quantit\u00E9s et prix d\u2019achat doivent \u00EAtre des entiers positifs."), 'error');
            return;
        }
        const payload: any = { supplier_id: Number(f.supplier_id), order_date: f.order_date || todayISO(), expected_date: f.expected_date || null, notes: f.notes, status: orderId ? f.status : sendNow ? 'ordered' : 'draft', items: valid.map((l) => ({ product_id: Number(l.product_id), quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) })) };
        setBusy(true);
        try {
            if (orderId) {
                await api.put(`/purchases/${orderId}`, payload);
                if (sendNow && f.status === 'draft')
                    await api.post(`/purchases/${orderId}/send`);
                toast(tr("Commande mise \u00E0 jour."));
            }
            else {
                await api.post('/purchases', payload);
                toast(sendNow ? tr('Commande créée et envoyée au fournisseur.') : tr('Commande enregistrée en brouillon.'));
            }
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={900} title={orderId ? tr("Modifier la commande") : tr("Nouvelle commande d\u2019achat")} subtitle={tr("Saisissez les produits, quantit\u00E9s et prix d\u2019achat. Vous pourrez r\u00E9ceptionner partiellement ou totalement.")} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><span className="flex-1"/><button className="btn btn-soft" onClick={() => submit(false)} disabled={busy || loading}>{busy && <Spinner size={15}/>} {tr("Enregistrer en brouillon")}</button><button className="btn btn-primary" onClick={() => submit(true)} disabled={busy || loading}><Send size={15}/> {orderId && f.status !== 'draft' ? tr("Enregistrer les modifications") : tr("Enregistrer et envoyer")}</button></>}>
      {loading ? <Loader /> : (<div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className="label">{tr("Fournisseur *")}</label><select className="select" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">{tr("\u2014 Choisir \u2014")}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label className="label">{tr("Date de commande")}</label><input type="date" className="input" value={f.order_date} onChange={(e) => setF({ ...f, order_date: e.target.value })}/></div>
            <div><label className="label">{tr("Arriv\u00E9e pr\u00E9vue")}</label><input type="date" className="input" value={f.expected_date} onChange={(e) => setF({ ...f, expected_date: e.target.value })}/></div>
          </div>
          <div className="rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
            <table className="table"><thead><tr><th>{tr("Produit")}</th><th style={{ width: 110 }}>{tr("Quantit\u00E9")}</th><th style={{ width: 140 }}>{tr("Prix d\u2019achat (CDF)")}</th><th className="right">{tr("Sous-total")}</th><th style={{ width: 46 }}/></tr></thead>
              <tbody>{lines.map((l, idx) => (<tr key={idx}>
                  <td><select className="select !py-1.5" value={l.product_id} onChange={(e) => pickProduct(idx, e.target.value)}><option value="">{tr("\u2014 Choisir un produit \u2014")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></td>
                  <td><input type="number" min={1} className="input !py-1.5" value={l.quantity} onChange={(e) => setLine(idx, { quantity: e.target.value })}/></td>
                  <td><input type="number" min={0} className="input !py-1.5" value={l.unit_cost} onChange={(e) => setLine(idx, { unit_cost: e.target.value })}/></td>
                  <td className="num font-bold">{fmtNum((Number(l.quantity) || 0) * (Number(l.unit_cost) || 0))}</td>
                  <td><button className="btn btn-ghost btn-icon !w-7 !h-7" onClick={() => setLines((prev) => prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev)} title={tr("Retirer la ligne")}><Trash2 size={14}/></button></td>
                </tr>))}</tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button className="btn btn-secondary btn-sm" onClick={() => setLines((prev) => [...prev, { product_id: '', quantity: '', unit_cost: '' }])}><Plus size={14}/> {tr("Ajouter un produit")}</button>
            <div className="text-[14px]">{tr("Total commande :")} <b className="text-[19px] tabular-nums" style={{ color: 'var(--brand)' }}>{fmtCDF(total)}</b></div>
          </div>
          <div><label className="label">{tr("Notes / instructions au fournisseur")}</label><textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}/></div>
        </div>)}
    </Modal>);
}
// ============================ DÉTAIL COMMANDE ========================
function PurchaseDetailModal({ purchaseId, onClose, onChanged, onEdit }: {
    purchaseId: number | null;
    onClose: () => void;
    onChanged: () => void;
    onEdit: (id: number) => void;
}) {
    const { can } = useAuth();
    const toast = useToast();
    const [d, setD] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [receiveOpen, setReceiveOpen] = useState(false);
    const [payOpen, setPayOpen] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        if (!purchaseId)
            return;
        setLoading(true);
        try {
            setD(await api.get(`/purchases/${purchaseId}`));
        }
        catch (e) {
            toast(errMsg(e), 'error');
            onClose();
        }
        finally {
            setLoading(false);
        }
    }, [purchaseId, toast, onClose]);
    useEffect(() => { if (purchaseId) {
        setD(null);
        load();
    } }, [purchaseId, load]);
    if (!purchaseId)
        return null;
    const send = async () => { try {
        await api.post(`/purchases/${purchaseId}/send`);
        toast(tr("Commande envoy\u00E9e au fournisseur."));
        await load();
        onChanged();
    }
    catch (e) {
        toast(errMsg(e), 'error');
    } };
    const cancel = async () => {
        if (!reason.trim()) {
            toast(tr("Indiquez le motif d\u2019annulation."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post(`/purchases/${purchaseId}/cancel`, { reason });
            toast(tr("Commande annul\u00E9e."));
            setCancelOpen(false);
            setReason('');
            await load();
            onChanged();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const st = d ? PURCHASE_STATUS[d.status] ?? { label: d.status, tone: 'slate' as const } : null;
    const canReceive = d && ['ordered', 'partially_received'].includes(d.status) && can('purchases.receive');
    const canPay = d && ['ordered', 'partially_received', 'received'].includes(d.status) && d.balance > 0 && can('purchases.pay');
    const canEdit = d && ['draft', 'ordered'].includes(d.status) && !d.receipts.length && can('purchases.manage');
    return (<>
      <Modal open={!!purchaseId} onClose={onClose} width={880} title={d ? `${tr('Commande')} ${d.reference}` : tr("Commande")} subtitle={d ? `${d.supplier_name} · ${tr('commandée le')} ${fmtDate(d.order_date)}${d.expected_date ? tr(" \u00B7 arriv\u00E9e pr\u00E9vue le ") + fmtDate(d.expected_date) : ''}` : undefined} footer={d ? (<>
          {can('purchases.manage') && ['draft', 'ordered'].includes(d.status) && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} onClick={() => setCancelOpen(true)}><Ban size={14}/> {tr("Annuler")}</button>}
          {canEdit && <button className="btn btn-secondary btn-sm" onClick={() => onEdit(d.id)}><Pencil size={14}/> {tr("Modifier")}</button>}
          {d.status === 'draft' && can('purchases.manage') && <button className="btn btn-secondary btn-sm" onClick={send}><Send size={14}/> {tr("Envoyer au fournisseur")}</button>}
          <span className="flex-1"/>
          {canPay && <button className="btn btn-secondary btn-sm" onClick={() => setPayOpen(true)}><Wallet size={14}/> {tr("Enregistrer un paiement")}</button>}
          {canReceive && <button className="btn btn-primary btn-sm" onClick={() => setReceiveOpen(true)}><PackageCheck size={14}/> {tr("R\u00E9ceptionner")}</button>}
        </>) : undefined}>
        {loading || !d ? <Loader /> : (<div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">{st && <Badge tone={st.tone}>{tr(st.label)}</Badge>}<span className="muted">{tr("Cr\u00E9\u00E9e par")} <b style={{ color: 'var(--text)' }}>{d.created_by_name || '—'}</b>{d.received_at ? ` · ${tr('Réceptionnée le')} ${fmtDateTime(d.received_at)}` : ''}</span>{d.status === 'cancelled' && <span style={{ color: 'var(--red)' }}>{tr("Annul\u00E9e le")} {fmtDateTime(d.cancelled_at)} — {d.cancel_reason}</span>}</div>
            <div className="table-wrap"><table className="table"><thead><tr><th>{tr("Produit")}</th><th className="right">{tr("Command\u00E9")}</th><th className="right">{tr("Re\u00E7u")}</th><th className="right">{tr("Reliquat")}</th><th className="right">{tr("Prix unit.")}</th><th className="right">{tr("Sous-total")}</th></tr></thead>
              <tbody>{d.items.map((i: any) => <tr key={i.id}><td><div className="font-semibold">{i.product_name}</div><div className="muted text-[11px]">{i.product_code}{i.dosage ? ' · ' + i.dosage : ''}</div></td><td className="num">{i.quantity_ordered}</td><td className="num font-bold" style={{ color: i.quantity_received > 0 ? 'var(--green)' : undefined }}>{i.quantity_received}</td><td className="num">{i.remaining_qty}</td><td className="num">{fmtNum(i.unit_cost)}</td><td className="num font-bold">{fmtNum(i.subtotal)}</td></tr>)}</tbody>
            </table></div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">{tr("Paiements fournisseur")}</div>
                {d.payments.length === 0 && <div className="muted text-[12.5px]">{tr("Aucun paiement enregistr\u00E9.")}</div>}
                {d.payments.map((p: any) => <div key={p.id} className="flex justify-between gap-2 text-[12.5px] py-1"><span className="font-semibold">{fmtDate(p.payment_date)} · {tr(PAYMENT_LABELS[p.payment_method] ?? p.payment_method)}{p.reference ? <span className="muted"> · {p.reference}</span> : ''}</span><span className="tabular-nums font-bold">{fmtCDF(p.amount)}</span></div>)}
              </div>
              <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="flex justify-between text-[12.5px] py-1"><span className="muted">{tr("Montant total command\u00E9")}</span><span className="font-bold tabular-nums">{fmtCDF(d.total_amount)}</span></div>
                <div className="flex justify-between text-[12.5px] py-1"><span className="muted">{tr("Montant d\u00E9j\u00E0 pay\u00E9")}</span><span className="font-bold tabular-nums" style={{ color: 'var(--green)' }}>{fmtCDF(d.amount_paid)}</span></div>
                <div className="divider my-2"/>
                <div className="flex justify-between items-center"><span className="font-bold text-[12.5px]">{tr("SOLDE RESTANT D\u00DB")}</span><span className="font-extrabold text-[18px] tabular-nums" style={{ color: d.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(d.balance)}</span></div>
              </div>
            </div>
            {d.receipts.length > 0 && (<div><div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">{tr("Bons de r\u00E9ception (")}{d.receipts.length})</div>
                {d.receipts.map((r: any) => <div key={r.id} className="rounded-xl p-3 mb-2 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{r.receipt_number} · {fmtDateTime(r.received_at)} · {r.received_by_name || '—'}</span><span className="muted">{tr("Lot(s) et quantit\u00E9s ajout\u00E9s au stock")}</span></div><div className="muted mt-1">{r.items.map((ri: any) => `${ri.product_name} × ${ri.quantity} (lot ${ri.batch_number}, exp. ${fmtDate(ri.expiry_date)})`).join(' · ')}{r.notes ? ` — ${r.notes}` : ''}</div></div>)}
              </div>)}
            {d.notes && <div className="muted text-[12px]">{tr("Note :")} {d.notes}</div>}
          </div>)}
      </Modal>

      <ReceiveModal open={receiveOpen} purchase={d} onClose={() => setReceiveOpen(false)} onSaved={async () => { setReceiveOpen(false); await load(); onChanged(); }}/>
      <PaymentModal open={payOpen} purchase={d} onClose={() => setPayOpen(false)} onSaved={async () => { setPayOpen(false); await load(); onChanged(); }}/>
      <Confirm open={cancelOpen} title={tr("Annuler cette commande ?")} message={<>{tr("La commande")} <b>{d?.reference}</b> {tr("sera marqu\u00E9e annul\u00E9e. Cette op\u00E9ration est possible uniquement avant toute r\u00E9ception.")}</>} confirmLabel={tr("Annuler la commande")} danger loading={busy} onClose={() => setCancelOpen(false)} onConfirm={cancel}>
        <label className="label">{tr("Motif de l\u2019annulation *")}</label><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)}/>
      </Confirm>
    </>);
}
function ReceiveModal({ open, purchase, onClose, onSaved }: {
    open: boolean;
    purchase: any;
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    const [lines, setLines] = useState<any[]>([]);
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    const today = todayISO();
    useEffect(() => {
        if (open && purchase) {
            setNotes('');
            setLines(purchase.items.filter((i: any) => i.remaining_qty > 0).map((i: any) => ({ id: i.id, name: i.product_name, remaining: i.remaining_qty, quantity: String(i.remaining_qty), batch_number: '', manufacture_date: '', expiry_date: '' })));
        }
    }, [open, purchase]);
    const setLine = (id: number, patch: any) => setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    const submit = async () => {
        const items = lines.filter((l) => Number(l.quantity) > 0).map((l) => ({ purchase_item_id: l.id, quantity: Number(l.quantity), batch_number: l.batch_number.trim(), expiry_date: l.expiry_date, manufacture_date: l.manufacture_date || null }));
        if (!items.length) {
            toast(tr("Saisissez au moins une quantit\u00E9 re\u00E7ue."), 'error');
            return;
        }
        if (items.some((i) => !i.batch_number || !i.expiry_date)) {
            toast(tr("Num\u00E9ro de lot et date d\u2019expiration sont obligatoires pour chaque produit re\u00E7u."), 'error');
            return;
        }
        if (items.some((i) => i.expiry_date < today)) {
            toast(tr("Un produit d\u00E9j\u00E0 expir\u00E9 ne peut pas \u00EAtre r\u00E9ceptionn\u00E9."), 'error');
            return;
        }
        if (lines.some((l) => Number(l.quantity) > l.remaining)) {
            toast(tr("Une quantit\u00E9 re\u00E7ue d\u00E9passe le reliquat command\u00E9."), 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post(`/purchases/${purchase.id}/receive`, { items, notes });
            toast(`${tr('Réception')} ${r.receipt_number} ${tr('enregistrée — commande')} ${r.status === 'received' ? tr('entièrement réceptionnée') : tr('partiellement réceptionnée')}. ${tr('Stock mis à jour.')}`);
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={860} title={tr("R\u00E9ception des marchandises")} subtitle={purchase ? `${tr('Commande')} ${purchase.reference} — ${purchase.supplier_name}` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Valider la r\u00E9ception et mettre \u00E0 jour le stock")}</button></>}>
      <div className="space-y-3">
        <div className="rounded-xl px-3.5 py-2.5 text-[12px]" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>{tr("Saisissez les quantit\u00E9s r\u00E9ellement re\u00E7ues, le num\u00E9ro de lot et la date d\u2019expiration. Les quantit\u00E9s re\u00E7ues sont ajout\u00E9es automatiquement au stock. Une r\u00E9ception partielle laisse la commande ouverte.")}</div>
        <div className="table-wrap"><table className="table"><thead><tr><th>{tr("Produit")}</th><th className="right">{tr("Reliquat")}</th><th style={{ width: 86 }}>{tr("Qt\u00E9 re\u00E7ue")}</th><th style={{ width: 130 }}>{tr("N\u00B0 de lot *")}</th><th style={{ width: 140 }}>{tr("Expiration *")}</th><th style={{ width: 140 }}>{tr("Fabrication")}</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id}><td className="font-semibold">{l.name}</td><td className="num">{l.remaining}</td><td><input type="number" min={0} max={l.remaining} className="input !py-1.5" value={l.quantity} onChange={(e) => setLine(l.id, { quantity: e.target.value })}/></td><td><input className="input !py-1.5" value={l.batch_number} onChange={(e) => setLine(l.id, { batch_number: e.target.value })} placeholder={tr("ex. L2502")}/></td><td><input type="date" className="input !py-1.5" value={l.expiry_date} onChange={(e) => setLine(l.id, { expiry_date: e.target.value })}/></td><td><input type="date" className="input !py-1.5" value={l.manufacture_date} onChange={(e) => setLine(l.id, { manufacture_date: e.target.value })}/></td></tr>)}</tbody>
        </table></div>
        <div><label className="label">{tr("Note de r\u00E9ception (facultatif)")}</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr("ex. Colis conforme, 2 unit\u00E9s manquantes \u00E0 livrer\u2026")}/></div>
      </div>
    </Modal>);
}
export function PaymentModal({ open, purchase, onClose, onSaved }: {
    open: boolean;
    purchase: any;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { can } = useAuth();
    const toast = useToast();
    const [f, setF] = useState<any>({ amount: '', payment_method: 'bank_transfer', reference: '', payment_date: todayISO(), note: '' });
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open && purchase)
        setF({ amount: String(purchase.balance), payment_method: 'bank_transfer', reference: '', payment_date: todayISO(), note: '' }); }, [open, purchase]);
    const submit = async () => {
        const amount = Number(f.amount);
        if (!Number.isInteger(amount) || amount <= 0) {
            toast(tr("Montant invalide."), 'error');
            return;
        }
        if (purchase && amount > purchase.balance) {
            toast(`${tr('Le montant dépasse le solde restant dû')} (${fmtCDF(purchase.balance)}).`, 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post(`/purchases/${purchase.id}/payments`, { amount, payment_method: f.payment_method, reference: f.reference, payment_date: f.payment_date, note: f.note });
            toast(`${tr('Paiement de')} ${fmtCDF(amount)} ${tr('enregistré.')}${r.cash_movement ? ` ${tr('Imputé à votre caisse ouverte.')}` : f.payment_method === 'cash' ? ` ${tr('Aucune caisse ouverte : non imputé à une caisse.')}` : ''}`, f.payment_method === 'cash' && !r.cash_movement ? 'info' : 'success');
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={480} title={tr("Paiement fournisseur")} subtitle={purchase ? `${tr('Commande')} ${purchase.reference} · ${purchase.supplier_name} · ${tr('solde dû')} ${fmtCDF(purchase.balance)}` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy || !can('purchases.pay')}>{busy && <Spinner size={15}/>} {tr("Enregistrer le paiement")}</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">{tr("Montant (CDF) *")}</label><input type="number" min={1} max={purchase?.balance} className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })}/></div>
        <div><label className="label">{tr("Mode de paiement *")}</label><select className="select" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>{Object.entries(PAYMENT_LABELS).filter(([k]) => k !== 'credit').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className="label">{tr("Date du paiement")}</label><input type="date" className="input" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })}/></div>
        <div><label className="label">{tr("R\u00E9f\u00E9rence (facultatif)")}</label><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder={tr("VIR, ch\u00E8que, re\u00E7u\u2026")}/></div>
        <div className="col-span-2"><label className="label">{tr("Note")}</label><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })}/></div>
        <div className="col-span-2 flex gap-2"><button type="button" className="btn btn-secondary btn-sm" onClick={() => setF({ ...f, amount: String(purchase?.balance ?? '') })}>{tr("Solde total")}</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => setF({ ...f, amount: String(Math.round((purchase?.balance ?? 0) / 2)) })}>{tr("Moiti\u00E9")}</button>{f.payment_method === 'cash' && <span className="muted text-[11.5px] self-center">{tr("Le paiement en esp\u00E8ces est imput\u00E9 \u00E0 votre caisse si elle est ouverte.")}</span>}</div>
      </div>
    </Modal>);
}
// ============================ PAGE FOURNISSEURS ======================
export function SuppliersPage() {
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [filters, setFilters] = useState({ search: '', status: 'active' });
    const [data, setData] = useState<any>({ items: [], summary: {} });
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState<number | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await api.get('/suppliers', filters));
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
    const closeDetail = () => { setOpenId(null); if (searchParams.get('open'))
        setSearchParams({}); };
    return (<div>
      <PageHead title={tr("Fournisseurs")} sub={tr("R\u00E9pertoire, performances, historique des commandes, paiements et dettes fournisseurs.")}>
        {can('suppliers.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15}/> {tr("Nouveau fournisseur")}</button>}
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Fournisseurs actifs")}</div><div className="text-[19px] font-extrabold mt-0.5">{fmtNum(data.summary?.suppliers ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Total des achats")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5">{fmtCDF(data.summary?.total_purchases ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("Dette fournisseurs")}</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5" style={{ color: 'var(--amber)' }}>{fmtCDF(data.summary?.total_debt ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">{tr("R\u00E9sultat affich\u00E9")}</div><div className="text-[19px] font-extrabold mt-0.5">{data.items.length} {tr("fiche(s)")}</div></div>
      </div>
      <div className="card card-pad mb-4"><div className="grid md:grid-cols-4 gap-3 items-end">
        <div className="md:col-span-2"><label className="label">{tr("Recherche")}</label><input className="input" placeholder={tr("Nom, repr\u00E9sentant, t\u00E9l\u00E9phone, e-mail, N\u00B0 fiscal\u2026")} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })}/></div>
        <div><label className="label">{tr("Statut")}</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="active">{tr("Actifs")}</option><option value="inactive">{tr("Inactifs")}</option><option value="all">{tr("Tous")}</option></select></div>
      </div></div>
      <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="table">
        <thead><tr><th>{tr("Entreprise")}</th><th>{tr("Repr\u00E9sentant")}</th><th>{tr("T\u00E9l\u00E9phone / E-mail")}</th><th className="right">{tr("Produits")}</th><th className="right">{tr("Commandes")}</th><th className="right">{tr("Total achats")}</th><th className="right">{tr("Pay\u00E9")}</th><th className="right">{tr("Solde d\u00FB")}</th><th>{tr("Statut")}</th><th className="right">{tr("Actions")}</th></tr></thead>
        <tbody>{!loading && data.items.map((s: any) => (<tr key={s.id}>
            <td><button className="font-bold hover:underline cursor-pointer" style={{ color: 'var(--brand)' }} onClick={() => setOpenId(s.id)}>{s.name}</button><div className="muted text-[11px]">{s.address || '—'}{s.tax_id ? ` · ${s.tax_id}` : ''}</div></td>
            <td>{s.contact_name || '—'}</td><td className="text-[12px]">{s.phone || '—'}<div className="muted">{s.email || ''}</div></td>
            <td className="num">{s.products_count}</td><td className="num">{s.orders_count}</td><td className="num">{fmtNum(s.total_purchases)}</td><td className="num">{fmtNum(s.total_paid)}</td><td className="num font-bold" style={{ color: s.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtNum(s.balance)}</td>
            <td>{s.active ? <Badge tone="green">{tr("Actif")}</Badge> : <Badge tone="slate">{tr("Inactif")}</Badge>}</td>
            <td className="right whitespace-nowrap"><button className="btn btn-ghost btn-sm" title={tr("Fiche")} onClick={() => setOpenId(s.id)}><Eye size={15}/></button>{can('suppliers.manage') && <button className="btn btn-ghost btn-sm" title={tr("Modifier")} onClick={() => { setEditing(s); setFormOpen(true); }}><Pencil size={15}/></button>}</td>
          </tr>))}</tbody>
      </table></div>{loading && <Loader />}{!loading && data.items.length === 0 && <Empty icon={Building2} title={tr("Aucun fournisseur")} text={tr("Ajoutez vos fournisseurs pour enregistrer commandes et paiements.")}/>}</div>
      <SupplierDetailModal supplierId={openId} onClose={closeDetail} onChanged={load}/>
      <SupplierFormModal open={formOpen} supplier={editing} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load(); }}/>
    </div>);
}
function SupplierFormModal({ open, supplier, onClose, onSaved }: {
    open: boolean;
    supplier: any;
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ name: '', contact_name: '', address: '', phone: '', email: '', tax_id: '', notes: '', active: true });
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open)
        setF(supplier?.id ? { name: supplier.name || '', contact_name: supplier.contact_name || '', address: supplier.address || '', phone: supplier.phone || '', email: supplier.email || '', tax_id: supplier.tax_id || '', notes: supplier.notes || '', active: !!supplier.active } : { name: '', contact_name: '', address: '', phone: '', email: '', tax_id: '', notes: '', active: true }); }, [open, supplier]);
    const submit = async () => {
        if (!f.name.trim()) {
            toast(tr("Le nom de l\u2019entreprise est obligatoire."), 'error');
            return;
        }
        setBusy(true);
        try {
            if (supplier?.id)
                await api.put(`/suppliers/${supplier.id}`, f);
            else
                await api.post('/suppliers', f);
            toast(supplier?.id ? tr('Fournisseur mis à jour.') : tr('Fournisseur créé.'));
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={620} title={supplier?.id ? tr("Modifier le fournisseur") : tr("Nouveau fournisseur")} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer")}</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">{tr("Nom de l\u2019entreprise *")}</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus/></div>
        <div><label className="label">{tr("Nom du repr\u00E9sentant")}</label><input className="input" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })}/></div>
        <div><label className="label">{tr("T\u00E9l\u00E9phone")}</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })}/></div>
        <div><label className="label">{tr("Adresse \u00E9lectronique")}</label><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })}/></div>
        <div><label className="label">{tr("Num\u00E9ro d\u2019identification fiscale")}</label><input className="input" value={f.tax_id} onChange={(e) => setF({ ...f, tax_id: e.target.value })}/></div>
        <div className="sm:col-span-2"><label className="label">{tr("Adresse")}</label><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })}/></div>
        <div className="sm:col-span-2"><label className="label">{tr("Notes")}</label><textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}/></div>
        <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })}/> {tr("Fournisseur actif")}</label>
      </div>
    </Modal>);
}
function SupplierDetailModal({ supplierId, onClose, onChanged }: {
    supplierId: number | null;
    onClose: () => void;
    onChanged: () => void;
}) {
    const { can } = useAuth();
    const toast = useToast();
    const [d, setD] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [tab, setTab] = useState<'commandes' | 'paiements' | 'produits'>('commandes');
    const [payPurchase, setPayPurchase] = useState<any>(null);
    const load = useCallback(async () => { if (!supplierId)
        return; setLoading(true); try {
        setD(await api.get(`/suppliers/${supplierId}`));
    }
    catch (e) {
        toast(errMsg(e), 'error');
        onClose();
    }
    finally {
        setLoading(false);
    } }, [supplierId, toast, onClose]);
    useEffect(() => { if (supplierId) {
        setD(null);
        setTab('commandes');
        load();
    } }, [supplierId, load]);
    if (!supplierId)
        return null;
    const s = d?.supplier;
    return (<>
      <Modal open={!!supplierId} onClose={onClose} width={900} title={s ? s.name : tr("Fournisseur")} subtitle={s ? `${s.contact_name || '—'} · ${s.phone || '—'} · ${s.email || '—'}${s.tax_id ? tr(" \u00B7 IDF ") + s.tax_id : ''}` : undefined} footer={<button className="btn btn-secondary" onClick={onClose}>{tr("Fermer")}</button>}>
        {loading || !d ? <Loader /> : (<div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Total des achats")}</div><div className="text-[17px] font-extrabold tabular-nums mt-1">{fmtCDF(s.total_purchases)}</div><div className="muted text-[11px]">{s.orders_count} {tr("commande(s)")}</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Montant pay\u00E9")}</div><div className="text-[17px] font-extrabold tabular-nums mt-1" style={{ color: 'var(--green)' }}>{fmtCDF(s.total_paid)}</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Solde restant d\u00FB")}</div><div className="text-[17px] font-extrabold tabular-nums mt-1" style={{ color: s.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(s.balance)}</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("D\u00E9lai moyen de livraison")}</div><div className="text-[17px] font-extrabold mt-1">{d.delivery.avg_days != null ? `${Number(d.delivery.avg_days).toFixed(1)} j` : '—'}</div><div className="muted text-[11px]">{d.delivery.received_count} {tr("r\u00E9ception(s)")}</div></div>
            </div>
            {s.address && <div className="muted text-[12.5px]">{tr("Adresse :")} {s.address}{s.notes ? ` · ${s.notes}` : ''}</div>}
            <div className="flex gap-1.5 flex-wrap"><button className={`tab ${tab === 'commandes' ? 'active' : ''}`} onClick={() => setTab('commandes')}>{tr("Commandes (")}{d.purchases.length})</button><button className={`tab ${tab === 'paiements' ? 'active' : ''}`} onClick={() => setTab('paiements')}>{tr("Paiements (")}{d.payments.length})</button><button className={`tab ${tab === 'produits' ? 'active' : ''}`} onClick={() => setTab('produits')}>{tr("Produits fournis (")}{d.products.length})</button></div>
            {tab === 'commandes' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("Date")}</th><th>{tr("Statut")}</th><th className="right">{tr("Montant")}</th><th className="right">{tr("Pay\u00E9")}</th><th className="right">{tr("Solde")}</th><th className="right">{tr("Action")}</th></tr></thead><tbody>
              {d.purchases.map((p: any) => { const st = PURCHASE_STATUS[p.status] ?? { label: p.status, tone: 'slate' as const }; const bal = p.total_amount - p.amount_paid; return <tr key={p.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{p.reference}</td><td>{fmtDate(p.order_date)}</td><td><Badge tone={st.tone}>{tr(st.label)}</Badge></td><td className="num">{fmtNum(p.total_amount)}</td><td className="num">{fmtNum(p.amount_paid)}</td><td className="num font-bold">{fmtNum(bal)}</td><td className="right">{bal > 0 && can('purchases.pay') && ['ordered', 'partially_received', 'received'].includes(p.status) ? <button className="btn btn-secondary btn-sm" onClick={() => setPayPurchase({ id: p.id, reference: p.reference, supplier_name: s.name, balance: bal })}><Wallet size={13}/> {tr("Payer")}</button> : <span className="muted">—</span>}</td></tr>; })}
            </tbody></table>{d.purchases.length === 0 && <Empty icon={Truck} title={tr("Aucune commande")}/>}</div>}
            {tab === 'paiements' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>{tr("Date")}</th><th>{tr("Commande")}</th><th>{tr("Mode")}</th><th>{tr("R\u00E9f\u00E9rence")}</th><th className="right">{tr("Montant")}</th><th>{tr("Agent")}</th></tr></thead><tbody>
              {d.payments.map((p: any) => <tr key={p.id}><td>{fmtDate(p.payment_date)}</td><td>{p.purchase_reference || '—'}</td><td>{tr(PAYMENT_LABELS[p.payment_method] ?? p.payment_method)}</td><td>{p.reference || '—'}</td><td className="num font-bold">{fmtNum(p.amount)}</td><td>{p.created_by_name || '—'}</td></tr>)}
            </tbody></table>{d.payments.length === 0 && <Empty icon={Wallet} title={tr("Aucun paiement")}/>}</div>}
            {tab === 'produits' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>{tr("Code")}</th><th>{tr("Produit")}</th><th>{tr("DCI")}</th><th className="right">{tr("Prix achat")}</th><th className="right">{tr("Prix vente")}</th><th className="right">{tr("Stock")}</th></tr></thead><tbody>
              {d.products.map((p: any) => <tr key={p.id}><td>{p.code}</td><td className="font-semibold">{p.name}</td><td>{p.dci || '—'}</td><td className="num">{fmtNum(p.purchase_price)}</td><td className="num">{fmtNum(p.sale_price)}</td><td className="num font-bold">{p.quantity}</td></tr>)}
            </tbody></table>{d.products.length === 0 && <Empty icon={Building2} title={tr("Aucun produit associ\u00E9")}/>}</div>}
          </div>)}
      </Modal>
      <PaymentModal open={!!payPurchase} purchase={payPurchase} onClose={() => setPayPurchase(null)} onSaved={async () => { setPayPurchase(null); await load(); onChanged(); }}/>
    </>);
}
