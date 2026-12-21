import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownUp, ArrowUpRight, ClipboardList, PackagePlus, Search, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, PageHead, Spinner, useMoney, useAuth, useToast } from '../lib';
import { tr } from '../i18n';
const TABS = [
    { key: 'lots', label: 'Lots en stock' }, { key: 'alerts', label: 'Alertes de stock' }, { key: 'movements', label: 'Mouvements' },
    { key: 'adjustments', label: 'Ajustements & pertes' }, { key: 'inventories', label: 'Inventaires physiques' },
];
const MOVEMENT_LABELS: Record<string, string> = { purchase: 'Réception achat', sale: 'Vente', return: 'Retour client', cancellation: 'Annulation vente', adjustment: 'Ajustement', inventory: 'Inventaire', loss: 'Perte / casse / péremption', entry: 'Entrée manuelle', initial: 'Stock initial' };
const ADJ_LABELS: Record<string, string> = { increase: 'Augmentation', decrease: 'Diminution', loss: 'Perte', damage: 'Produit endommagé', expired: 'Produit expiré', inventory: 'Écart d’inventaire' };
export default function Stock() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const initialTab = searchParams.get('tab');
    const [tab, setTab] = useState(['lots', 'alerts', 'movements', 'adjustments', 'inventories'].includes(initialTab || '') ? (initialTab as string) : 'lots');
    const [batchStatus, setBatchStatus] = useState(initialTab === 'expiring' ? 'expiring' : initialTab === 'expired' ? 'expired' : '');
    const [overview, setOverview] = useState<any>(null);
    const [batches, setBatches] = useState<any[]>([]);
    const [alerts, setAlerts] = useState<any>({ low_stock: [], out_of_stock: [] });
    const [movements, setMovements] = useState<any[]>([]);
    const [adjustments, setAdjustments] = useState<any[]>([]);
    const [inventories, setInventories] = useState<any[]>([]);
    const [products, setProducts] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [mvType, setMvType] = useState('');
    const [entryOpen, setEntryOpen] = useState(false);
    const [adjOpen, setAdjOpen] = useState(false);
    const [invId, setInvId] = useState<number | null>(null);
    const loadOverview = useCallback(async () => {
        try {
            setOverview(await api.get('/stock/overview'));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    }, [toast]);
    const loadTab = useCallback(async () => {
        setLoading(true);
        try {
            if (tab === 'lots')
                setBatches((await api.get('/stock/batches', { search, status: batchStatus })).items);
            else if (tab === 'alerts')
                setAlerts(await api.get('/stock/alerts'));
            else if (tab === 'movements')
                setMovements((await api.get('/stock/movements', { search, type: mvType, limit: 400 })).items);
            else if (tab === 'adjustments')
                setAdjustments((await api.get('/stock/adjustments', { limit: 200 })).items);
            else if (tab === 'inventories')
                setInventories((await api.get('/stock/inventories')).items);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [tab, search, batchStatus, mvType, toast]);
    const loadAll = useCallback(() => { loadOverview(); loadTab(); }, [loadOverview, loadTab]);
    useEffect(() => { loadOverview(); api.get('/products', { status: 'active' }).then((r) => setProducts(r.items)).catch(() => { }); }, [loadOverview]);
    useEffect(() => { const t = setTimeout(loadTab, 220); return () => clearTimeout(t); }, [loadTab]);
    useEffect(() => { const t = searchParams.get('tab'); if (t && TABS.some((x) => x.key === t)) {
        setTab(t);
        setBatchStatus('');
    } if (t === 'expiring') {
        setTab('lots');
        setBatchStatus('expiring');
    } if (t === 'expired') {
        setTab('lots');
        setBatchStatus('expired');
    } }, [searchParams]);
    const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); setSearch(''); };
    const expiringOnly = searchParams.get('tab') === 'expiring' || searchParams.get('tab') === 'expired';
    return (<div>
      <PageHead title={tr("Stocks & inventaires")} sub={tr("Lots, p\u00E9remptions, mouvements, pertes et comptages physiques \u2014 m\u00E9thode FEFO appliqu\u00E9e aux ventes.")}>
        {can('stock.adjust') && <button className="btn btn-secondary btn-sm" onClick={() => setAdjOpen(true)}><SlidersHorizontal size={15}/> {tr("Ajustement / perte")}</button>}
        {can('stock.adjust') && <button className="btn btn-primary btn-sm" onClick={() => setEntryOpen(true)}><PackagePlus size={15}/> {tr("Entr\u00E9e de stock")}</button>}
      </PageHead>

      {overview && (<div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-4">
          <Ov label={tr("Valeur d\u2019achat du stock")} value={fmtCDF(overview.purchase_value)}/>
          <Ov label={tr("Valeur de vente")} value={fmtCDF(overview.sale_value)}/>
          <Ov label={tr("Unit\u00E9s en stock")} value={fmtNum(overview.units)}/>
          <Ov label={tr("Lots actifs")} value={fmtNum(overview.batches)}/>
          <Ov label={tr("Stock faible")} value={fmtNum(overview.low_stock)} tone="amber"/>
          <Ov label={tr("Ruptures")} value={fmtNum(overview.out_of_stock)} tone="red"/>
          <Ov label={`${tr('Expire <')} ${overview.expiry_alert_days} ${tr('j / expirés')}`} value={`${overview.expiring_batches} / ${overview.expired_batches}`} tone="amber"/>
        </div>)}

      <div className="flex flex-wrap gap-1.5 mb-4">{TABS.map((t) => <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => changeTab(t.key)}>{tr(t.label)}</button>)}</div>

      {tab === 'lots' && (<div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap gap-3 items-end border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="relative flex-1 min-w-[220px]"><label className="label">{tr("Rechercher un lot / produit")}</label><Search size={15} className="absolute left-3 bottom-[11px] muted"/><input className="input pl-9" placeholder={tr("Nom, code, DCI ou n\u00B0 de lot\u2026")} value={search} onChange={(e) => setSearch(e.target.value)}/></div>
            <div><label className="label">{tr("\u00C9tat du lot")}</label><select className="select" value={batchStatus} onChange={(e) => setBatchStatus(e.target.value)}><option value="">{tr("Tous les lots en stock")}</option><option value="sellable">{tr("Vendables (non expir\u00E9s)")}</option><option value="ok">{tr("OK (expiration lointaine)")}</option><option value="expiring">{tr("Expiration proche")}</option><option value="expired">{tr("Expir\u00E9s")}</option></select></div>
          </div>
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>{tr("Produit")}</th><th>{tr("N\u00B0 de lot")}</th><th>{tr("Expiration")}</th><th className="right">{tr("Jours restants")}</th><th className="right">{tr("Quantit\u00E9 restante")}</th><th className="right">{tr("Prix achat")}</th><th className="right">{tr("Valeur")}</th><th>{tr("\u00C9tat")}</th><th>{tr("Fournisseur")}</th></tr></thead>
            <tbody>{!loading && batches.map((b) => (<tr key={b.id}>
                <td><div className="font-semibold">{b.product_name}</div><div className="muted text-[11px]">{b.product_code} · {b.category_name || tr("Sans cat\u00E9gorie")}</div></td>
                <td className="font-bold">{b.batch_number}</td><td>{fmtDate(b.expiry_date)}</td>
                <td className="num" style={{ color: b.days_to_expiry < 0 ? 'var(--red)' : b.days_to_expiry <= 90 ? 'var(--amber)' : undefined }}>{b.days_to_expiry < 0 ? `${tr('Expiré')} (${Math.abs(b.days_to_expiry)} ${tr('j')})` : `${b.days_to_expiry} ${tr('j')}`}</td>
                <td className="num font-bold">{b.quantity_remaining}</td><td className="num">{fmtNum(b.purchase_price)}</td><td className="num font-semibold">{fmtCDF(b.stock_value)}</td>
                <td>{b.status === 'expired' ? <Badge tone="red">{tr("Expir\u00E9 \u2014 invendable")}</Badge> : b.status === 'expiring' ? <Badge tone="amber">{tr("Expire bient\u00F4t")}</Badge> : <Badge tone="green">{tr("OK")}</Badge>}</td>
                <td className="text-[12px]">{b.supplier_name || '—'}</td>
              </tr>))}</tbody>
          </table></div>
          {loading && <Loader />}
          {!loading && batches.length === 0 && <Empty icon={Search} title={tr("Aucun lot trouv\u00E9")} text={tr("Modifiez le filtre ou enregistrez une entr\u00E9e de stock.")}/>}
        </div>)}

      {tab === 'alerts' && (<div className="grid lg:grid-cols-2 gap-4">
          <div className="card overflow-hidden"><div className="px-5 py-4 font-extrabold text-[14.5px] flex items-center gap-2"><TriangleAlert size={16} style={{ color: 'var(--red)' }}/> {tr("Ruptures de stock")} <Badge tone="red">{alerts.out_of_stock.length}</Badge></div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Produit")}</th><th>{tr("Cat\u00E9gorie")}</th><th className="right">{tr("Seuil min.")}</th><th>{tr("Fournisseur")}</th></tr></thead><tbody>{alerts.out_of_stock.map((p: any) => <tr key={p.id}><td><div className="font-semibold">{p.name}</div><div className="muted text-[11px]">{p.code}</div></td><td className="text-[12px]">{p.category_name || '—'}</td><td className="num">{p.min_stock}</td><td className="text-[12px]">{p.supplier_name || '—'}</td></tr>)}</tbody></table></div>
            {alerts.out_of_stock.length === 0 && <Empty icon={TriangleAlert} title={tr("Aucune rupture")} text={tr("Tous les produits actifs ont du stock vendable.")}/>}
          </div>
          <div className="card overflow-hidden"><div className="px-5 py-4 font-extrabold text-[14.5px] flex items-center gap-2"><TriangleAlert size={16} style={{ color: 'var(--amber)' }}/> {tr("Stock faible (sous le seuil)")} <Badge tone="amber">{alerts.low_stock.length}</Badge></div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Produit")}</th><th className="right">{tr("Stock total")}</th><th className="right">{tr("Vendable")}</th><th className="right">{tr("Seuil min.")}</th><th>{tr("Fournisseur")}</th></tr></thead><tbody>{alerts.low_stock.map((p: any) => <tr key={p.id}><td><div className="font-semibold">{p.name}</div><div className="muted text-[11px]">{p.code}</div></td><td className="num">{p.quantity}</td><td className="num font-bold" style={{ color: 'var(--amber)' }}>{p.sellable}</td><td className="num">{p.min_stock}</td><td className="text-[12px]">{p.supplier_name || '—'}</td></tr>)}</tbody></table></div>
            {alerts.low_stock.length === 0 && <Empty icon={TriangleAlert} title={tr("Aucun stock faible")}/>}
          </div>
          {expiringOnly && <div className="lg:col-span-2"><button className="btn btn-secondary btn-sm" onClick={() => { setSearchParams({ tab: 'lots' }); setTab('lots'); }}>{tr("Voir aussi les lots expir\u00E9s / proches de l\u2019expiration")}</button></div>}
        </div>)}

      {tab === 'movements' && (<div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap gap-3 items-end border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="relative flex-1 min-w-[220px]"><label className="label">{tr("Recherche")}</label><Search size={15} className="absolute left-3 bottom-[11px] muted"/><input className="input pl-9" placeholder={tr("Produit, lot, motif\u2026")} value={search} onChange={(e) => setSearch(e.target.value)}/></div>
            <div><label className="label">{tr("Type de mouvement")}</label><select className="select" value={mvType} onChange={(e) => setMvType(e.target.value)}><option value="">{tr("Tous")}</option>{Object.entries(MOVEMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</select></div>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Date")}</th><th>{tr("Produit")}</th><th>{tr("Lot")}</th><th>{tr("Type")}</th><th className="right">{tr("Quantit\u00E9")}</th><th className="right">{tr("Valeur")}</th><th>{tr("Utilisateur")}</th><th>{tr("Motif / r\u00E9f\u00E9rence")}</th></tr></thead>
            <tbody>{!loading && movements.map((m) => <tr key={m.id}><td className="whitespace-nowrap text-[12px]">{fmtDateTime(m.created_at)}</td><td><div className="font-semibold">{m.product_name}</div><div className="muted text-[11px]">{m.product_code}</div></td><td className="text-[12px]">{m.batch_number || '—'}</td><td><Badge tone={m.quantity > 0 ? 'green' : m.type === 'sale' ? 'blue' : 'amber'}>{tr(MOVEMENT_LABELS[m.type] ?? m.type)}</Badge></td><td className="num font-extrabold" style={{ color: m.quantity > 0 ? 'var(--green)' : 'var(--red)' }}>{m.quantity > 0 ? '+' : ''}{m.quantity}</td><td className="num">{fmtNum(Math.abs(m.quantity) * m.unit_cost)}</td><td className="text-[12px]">{m.user_name || tr("Syst\u00E8me")}</td><td className="text-[12px] max-w-[320px] truncate" title={m.reason}>{m.reason}</td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && movements.length === 0 && <Empty icon={ArrowDownUp} title={tr("Aucun mouvement")} text={tr("Les entr\u00E9es, ventes, retours et ajustements apparaissent ici automatiquement.")}/>}
        </div>)}

      {tab === 'adjustments' && (<div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("Date")}</th><th>{tr("Produit")}</th><th>{tr("Lot")}</th><th>{tr("Type")}</th><th className="right">{tr("Quantit\u00E9")}</th><th className="right">{tr("Valeur")}</th><th>{tr("Motif")}</th><th>{tr("Agent")}</th></tr></thead>
            <tbody>{!loading && adjustments.map((a) => <tr key={a.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{a.reference}</td><td className="text-[12px] whitespace-nowrap">{fmtDateTime(a.created_at)}</td><td>{a.product_name}<div className="muted text-[11px]">{a.product_code}</div></td><td className="text-[12px]">{a.batch_number || '—'}</td><td><Badge tone={['increase'].includes(a.type) ? 'green' : a.type === 'inventory' ? 'blue' : 'amber'}>{tr(ADJ_LABELS[a.type] ?? a.type)}</Badge></td><td className="num font-bold">{a.quantity}</td><td className="num">{fmtCDF(a.quantity * a.unit_cost)}</td><td className="text-[12px] max-w-[280px]">{a.reason}</td><td className="text-[12px]">{a.user_name || '—'}</td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && adjustments.length === 0 && <Empty icon={SlidersHorizontal} title={tr("Aucun ajustement")} text={tr("Les pertes, produits endommag\u00E9s et \u00E9carts d\u2019inventaire sont trac\u00E9s ici.")}/>}
        </div>)}

      {tab === 'inventories' && (<div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
            <div><div className="font-extrabold text-[14.5px]">{tr("Inventaires physiques")}</div><div className="muted text-[12px]">{tr("Comptez les quantit\u00E9s r\u00E9elles ; les \u00E9carts sont ajust\u00E9s et trac\u00E9s \u00E0 la cl\u00F4ture.")}</div></div>
            {can('stock.inventory') && <button className="btn btn-primary btn-sm" onClick={async () => { try {
            const r = await api.post('/stock/inventories', {});
            toast(tr("Inventaire d\u00E9marr\u00E9. Saisissez les quantit\u00E9s compt\u00E9es."));
            setInvId(r.id);
            loadTab();
        }
        catch (e) {
            const er: any = e;
            if (er.code === 'INVENTORY_OPEN' && er.details?.id) {
                setInvId(er.details.id);
                toast(tr("Un inventaire est d\u00E9j\u00E0 en cours : il a \u00E9t\u00E9 ouvert."), 'info');
            }
            else
                toast(errMsg(e), 'error');
        } }}><ClipboardList size={15}/> {tr("D\u00E9marrer un inventaire")}</button>}
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("D\u00E9but")}</th><th>{tr("Cl\u00F4ture")}</th><th>{tr("Agent")}</th><th className="right">{tr("Lignes")}</th><th className="right">{tr("\u00C9carts")}</th><th>{tr("Statut")}</th><th className="right">{tr("Action")}</th></tr></thead>
            <tbody>{!loading && inventories.map((i) => <tr key={i.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{i.reference}</td><td className="text-[12px]">{fmtDateTime(i.started_at)}</td><td className="text-[12px]">{i.completed_at ? fmtDateTime(i.completed_at) : '—'}</td><td className="text-[12px]">{i.started_by_name || '—'}</td><td className="num">{i.item_count}</td><td className="num">{i.gap_count}</td><td>{i.status === 'completed' ? <Badge tone="green">{tr("Cl\u00F4tur\u00E9")}</Badge> : i.status === 'cancelled' ? <Badge tone="slate">{tr("Annul\u00E9")}</Badge> : <Badge tone="amber">{tr("En cours")}</Badge>}</td><td className="right"><button className="btn btn-secondary btn-sm" onClick={() => setInvId(i.id)}>{i.status === 'in_progress' && can('stock.inventory') ? tr("Saisir / cl\u00F4turer") : tr("Consulter")}</button></td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && inventories.length === 0 && <Empty icon={ClipboardList} title={tr("Aucun inventaire")} text={tr("D\u00E9marrez un inventaire physique pour comparer le stock th\u00E9orique au stock r\u00E9el.")}/>}
        </div>)}

      <EntryModal open={entryOpen} onClose={() => setEntryOpen(false)} products={products} onSaved={() => { setEntryOpen(false); loadAll(); }}/>
      <AdjustModal open={adjOpen} onClose={() => setAdjOpen(false)} products={products} onSaved={() => { setAdjOpen(false); loadAll(); }}/>
      <InventoryModal invId={invId} onClose={() => setInvId(null)} onChanged={() => { loadTab(); loadOverview(); }}/>
    </div>);
}
function Ov({ label, value, tone }: {
    label: string;
    value: string;
    tone?: 'amber' | 'red';
}) {
    return <div className="card px-4 py-3"><div className="kpi-label">{label}</div><div className="text-[16.5px] font-extrabold tabular-nums mt-1" style={{ color: tone === 'red' ? 'var(--red)' : tone === 'amber' ? 'var(--amber)' : undefined }}>{value}</div></div>;
}
function EntryModal({ open, onClose, products, onSaved }: {
    open: boolean;
    onClose: () => void;
    products: any[];
    onSaved: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ product_id: '', batch_number: '', expiry_date: '', manufacture_date: '', quantity: '', purchase_price: '', reason: '' });
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open)
        setF({ product_id: '', batch_number: '', expiry_date: '', manufacture_date: '', quantity: '', purchase_price: '', reason: '' }); }, [open]);
    const selected = products.find((p) => String(p.id) === String(f.product_id));
    const submit = async () => {
        if (!f.product_id || !f.batch_number.trim() || !f.expiry_date || !Number(f.quantity)) {
            toast(tr("Produit, n\u00B0 de lot, date d\u2019expiration et quantit\u00E9 sont obligatoires."), 'error');
            return;
        }
        if (f.expiry_date < new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' })) {
            toast(tr("La date d\u2019expiration doit \u00EAtre future."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post('/stock/batches', { product_id: Number(f.product_id), batch_number: f.batch_number.trim(), expiry_date: f.expiry_date, manufacture_date: f.manufacture_date || null, quantity: Number(f.quantity), purchase_price: f.purchase_price === '' ? undefined : Number(f.purchase_price), reason: f.reason });
            toast(tr("Entr\u00E9e de stock enregistr\u00E9e dans le lot."));
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} title={tr("Entr\u00E9e de stock manuelle")} subtitle={tr("Ajoutez un lot (ou compl\u00E9tez un lot existant) sans commande fournisseur.")} width={600} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer l\u2019entr\u00E9e")}</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">{tr("Produit *")}</label><select className="select" value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value, purchase_price: '' })}><option value="">{tr("\u2014 Choisir un produit \u2014")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
        <div><label className="label">{tr("N\u00B0 de lot *")}</label><input className="input" value={f.batch_number} onChange={(e) => setF({ ...f, batch_number: e.target.value })} placeholder={tr("ex. L2502")}/></div>
        <div><label className="label">{tr("Quantit\u00E9 re\u00E7ue *")}</label><input type="number" min={1} className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })}/></div>
        <div><label className="label">{tr("Date d\u2019expiration *")}</label><input type="date" className="input" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })}/></div>
        <div><label className="label">{tr("Date de fabrication")}</label><input type="date" className="input" value={f.manufacture_date} onChange={(e) => setF({ ...f, manufacture_date: e.target.value })}/></div>
        <div><label className="label">{tr("Prix d\u2019achat unitaire (CDF)")}</label><input type="number" min={0} className="input" value={f.purchase_price} onChange={(e) => setF({ ...f, purchase_price: e.target.value })} placeholder={selected ? String(selected.purchase_price) : tr("Prix habituel du produit")}/></div>
        <div><label className="label">{tr("Motif / origine")}</label><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr("ex. Don, retour fournisseur, reliquat\u2026")}/></div>
      </div>
    </Modal>);
}
function AdjustModal({ open, onClose, products, onSaved }: {
    open: boolean;
    onClose: () => void;
    products: any[];
    onSaved: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ product_id: '', batch_id: '', type: 'loss', quantity: '', reason: '' });
    const [batches, setBatches] = useState<any[]>([]);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open) {
        setF({ product_id: '', batch_id: '', type: 'loss', quantity: '', reason: '' });
        setBatches([]);
    } }, [open]);
    const pickProduct = async (id: string) => {
        setF({ ...f, product_id: id, batch_id: '' });
        if (!id) {
            setBatches([]);
            return;
        }
        try {
            const d = await api.get(`/products/${id}`);
            setBatches(d.batches.filter((b: any) => b.quantity_remaining > 0));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    };
    const submit = async () => {
        if (!f.product_id || !f.batch_id || !Number(f.quantity) || !f.reason.trim()) {
            toast(tr("Produit, lot, quantit\u00E9 et motif sont obligatoires."), 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post('/stock/adjustments', { product_id: Number(f.product_id), batch_id: Number(f.batch_id), type: f.type, quantity: Number(f.quantity), reason: f.reason });
            toast(`${tr('Ajustement')} ${r.reference} ${tr('enregistré')} (${fmtCDF(r.value)}).`);
            onSaved();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} title={tr("Ajustement de stock / perte")} subtitle={tr("Augmentation, diminution, perte, produit endommag\u00E9 ou p\u00E9rim\u00E9 \u2014 chaque op\u00E9ration est trac\u00E9e.")} width={580} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer l\u2019ajustement")}</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">{tr("Produit *")}</label><select className="select" value={f.product_id} onChange={(e) => pickProduct(e.target.value)}><option value="">{tr("\u2014 Choisir \u2014")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
        <div><label className="label">{tr("Lot concern\u00E9 *")}</label><select className="select" value={f.batch_id} onChange={(e) => setF({ ...f, batch_id: e.target.value })} disabled={!f.product_id}><option value="">{f.product_id ? (batches.length ? tr("\u2014 Choisir un lot \u2014") : tr("Aucun lot en stock")) : tr("Choisissez d\u2019abord un produit")}</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.batch_number} {tr("\u00B7 exp.")} {fmtDate(b.expiry_date)} · {b.quantity_remaining} {tr("restant(s)")}</option>)}</select></div>
        <div><label className="label">{tr("Type d\u2019ajustement *")}</label><select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="loss">{tr("Perte")}</option><option value="damage">{tr("Produit endommag\u00E9")}</option><option value="expired">{tr("Produit expir\u00E9 (retrait)")}</option><option value="decrease">{tr("Diminution manuelle")}</option><option value="increase">{tr("Augmentation manuelle")}</option></select></div>
        <div><label className="label">{tr("Quantit\u00E9 (unit\u00E9s) *")}</label><input type="number" min={1} className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })}/></div>
        <div className="sm:col-span-2"><label className="label">{tr("Motif d\u00E9taill\u00E9 *")}</label><textarea className="textarea" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={tr("ex. 3 plaquettes \u00E9cras\u00E9es lors du rangement, flacon cass\u00E9, erreur de comptage\u2026")}/></div>
      </div>
    </Modal>);
}
function InventoryModal({ invId, onClose, onChanged }: {
    invId: number | null;
    onClose: () => void;
    onChanged: () => void;
}) {
    const { can } = useAuth();
    const toast = useToast();
    const [inv, setInv] = useState<any>(null);
    const [counts, setCounts] = useState<Record<number, string>>({});
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const editable = inv?.status === 'in_progress' && can('stock.inventory');
    const load = useCallback(async () => {
        if (!invId)
            return;
        setLoading(true);
        try {
            const d = await api.get(`/stock/inventories/${invId}`);
            setInv(d);
            setCounts(Object.fromEntries(d.items.map((i: any) => [i.id, i.counted_qty === null || i.counted_qty === undefined ? '' : String(i.counted_qty)])));
        }
        catch (e) {
            toast(errMsg(e), 'error');
            onClose();
        }
        finally {
            setLoading(false);
        }
    }, [invId, toast, onClose]);
    useEffect(() => { if (invId) {
        setInv(null);
        load();
    } }, [invId, load]);
    if (!invId)
        return null;
    const items = inv?.items ?? [];
    const countGaps = items.filter((i: any) => counts[i.id] !== '' && counts[i.id] !== undefined && Number(counts[i.id]) !== i.theoretical_qty).length;
    const save = async (): Promise<boolean> => {
        const payload = { items: items.map((i: any) => ({ id: i.id, counted_qty: counts[i.id] === '' || counts[i.id] === undefined ? null : Number(counts[i.id]) })) };
        await api.put(`/stock/inventories/${invId}/items`, payload);
        return true;
    };
    const saveOnly = async () => {
        setBusy(true);
        try {
            await save();
            toast(tr("Comptages enregistr\u00E9s. Vous pouvez poursuivre l\u2019inventaire plus tard."));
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
    const complete = async () => {
        if (!window.confirm(tr('Clôturer l’inventaire ? Les écarts seront ajustés définitivement dans les stocks.')))
            return;
        setBusy(true);
        try {
            await save();
            const r = await api.post(`/stock/inventories/${invId}/complete`);
            toast(`${tr('Inventaire')} ${r.reference} ${tr('clôturé :')} ${r.gaps} ${tr('écart(s),')} ${r.adjustments} ${tr('ajustement(s).')}`);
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
    const cancelInv = async () => {
        if (!window.confirm(tr('Annuler cet inventaire en cours ? Aucun comptage ne sera appliqué.')))
            return;
        setBusy(true);
        try {
            await api.post(`/stock/inventories/${invId}/cancel`);
            toast(tr("Inventaire annul\u00E9."));
            onChanged();
            onClose();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={!!invId} onClose={onClose} width={960} title={inv ? `${tr('Inventaire')} ${inv.reference}` : tr("Inventaire")} subtitle={inv ? `${inv.status === 'in_progress' ? tr("En cours \u2014 saisissez les quantit\u00E9s r\u00E9ellement compt\u00E9es") : inv.status === 'completed' ? tr("Cl\u00F4tur\u00E9") : tr("Annul\u00E9")} · ${items.length} ${tr('ligne(s)')}` : undefined} footer={<>
        {editable && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} disabled={busy} onClick={cancelInv}>{tr("Annuler l\u2019inventaire")}</button>}
        <span className="flex-1"/>
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Fermer")}</button>
        {editable && <button className="btn btn-secondary" onClick={saveOnly} disabled={busy}>{tr("Enregistrer le brouillon")}</button>}
        {editable && <button className="btn btn-primary" onClick={complete} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Cl\u00F4turer et ajuster (")}{countGaps} {tr("\u00E9cart")}{countGaps > 1 ? 's' : ''})</button>}
      </>}>
      {loading || !inv ? <Loader /> : (<div className="table-wrap max-h-[58vh] overflow-y-auto">
          <table className="table">
            <thead className="sticky top-0"><tr><th>{tr("Produit")}</th><th>{tr("Lot / Expiration")}</th><th className="right">{tr("Th\u00E9orique")}</th><th style={{ width: 120 }}>{tr("Quantit\u00E9 compt\u00E9e")}</th><th className="right">{tr("\u00C9cart")}</th><th className="right">{tr("Valeur \u00E9cart")}</th></tr></thead>
            <tbody>{items.map((i: any) => {
                const raw = counts[i.id];
                const val = raw === '' || raw === undefined ? null : Number(raw);
                const diff = val === null ? null : val - i.theoretical_qty;
                return (<tr key={i.id}>
                  <td><div className="font-semibold">{i.product_name}</div><div className="muted text-[11px]">{i.product_code}</div></td>
                  <td className="text-[12px]"><span className="font-semibold">{i.batch_number}</span><div className="muted">{tr("Exp.")} {fmtDate(i.expiry_date)}</div></td>
                  <td className="num font-bold">{i.theoretical_qty}</td>
                  <td>{editable ? <input type="number" min={0} className="input !py-1.5" value={raw ?? ''} placeholder="—" onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })}/> : <span className="font-semibold">{i.counted_qty ?? tr("Non compt\u00E9")}</span>}</td>
                  <td className="num font-extrabold" style={{ color: diff === null ? 'var(--muted)' : diff === 0 ? 'var(--green)' : diff > 0 ? 'var(--blue)' : 'var(--red)' }}>{diff === null ? '—' : diff > 0 ? `+${diff}` : diff}</td>
                  <td className="num">{diff === null || diff === 0 ? '—' : fmtCDF(diff * i.unit_cost)}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>)}
    </Modal>);
}
