import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, FileSpreadsheet, FolderTree, Pencil, Plus, Power, Search, Trash2, Upload, AlertTriangle } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtNum, toCDF, Loader, Modal, openApiFile, PageHead, Spinner, useMoney, useAuth, useToast } from '../lib';
import { tr } from '../i18n';
const EMPTY_FORM: any = { name: '', code: '', dci: '', category_id: '', form: '', dosage: '', packaging_unit: '', plaquettes_per_box: '1', manufacturer: '', country: '', purchase_price: '', purchase_currency: 'CDF', sale_price: '', price_currency: 'CDF', min_stock: '10', supplier_id: '', description: '', active: true, initial_batch: { batch_number: '', expiry_date: '', manufacture_date: '', quantity: '' } };
// Lit un fichier CSV (séparateur point-virgule, tabulation ou virgule, détecté sur l'en-tête).
// Retourne { rows } ou { rows: [], error } : 'empty' = aucune ligne de données, 'header' = colonne nom absente.
function parseCSV(text: string): { rows: Record<string, string>[]; error?: 'empty' | 'header' } {
    const clean = text.replace(/^\uFEFF/, '');
    const firstLine = clean.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
    const countOutsideQuotes = (line: string, ch: string) => {
        let n = 0, q = false;
        for (const c of line) {
            if (c === '"')
                q = !q;
            else if (!q && c === ch)
                n++;
        }
        return n;
    };
    const delimiter = [';', '\t', ','].reduce((best, d) => (countOutsideQuotes(firstLine, d) > countOutsideQuotes(firstLine, best) ? d : best), ';');
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQ = false;
    for (let i = 0; i < clean.length; i++) {
        const c = clean[i];
        if (inQ) {
            if (c === '"' && clean[i + 1] === '"') {
                cell += '"';
                i++;
            }
            else if (c === '"')
                inQ = false;
            else
                cell += c;
        }
        else if (c === '"')
            inQ = true;
        else if (c === delimiter) {
            row.push(cell);
            cell = '';
        }
        else if (c === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        }
        else if (c !== '\r')
            cell += c;
    }
    if (cell.length || row.length) {
        row.push(cell);
        rows.push(row);
    }
    const nonEmpty = rows.filter((r) => r.some((x) => x.trim() !== ''));
    if (!nonEmpty.length)
        return { rows: [], error: 'empty' };
    const headers = nonEmpty[0].map((h) => h.trim().toLowerCase());
    if (!headers.includes('nom') && !headers.includes('name'))
        return { rows: [], error: 'header' };
    if (nonEmpty.length < 2)
        return { rows: [], error: 'empty' };
    return { rows: nonEmpty.slice(1).map((r) => { const o: Record<string, string> = {}; headers.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); }); return o; }) };
}
export default function Products() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [meta, setMeta] = useState<any>({ categories: [], suppliers: [], manufacturers: [], forms: [] });
    const [filters, setFilters] = useState({ search: '', category_id: '', manufacturer: '', availability: '', status: 'active' });
    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState<number | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [catsOpen, setCatsOpen] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const loadMeta = useCallback(() => { api.get('/products/meta').then(setMeta).catch(() => { }); }, []);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await api.get('/products', filters);
            setItems(r.items);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [filters, toast]);
    useEffect(() => { loadMeta(); }, [loadMeta]);
    useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
    useEffect(() => { const open = searchParams.get('open'); if (open)
        setOpenId(Number(open)); }, [searchParams]);
    const closeDetail = () => { setOpenId(null); if (searchParams.get('open'))
        setSearchParams({}); };
    const openEdit = (p: any) => {
        setEditing(p);
        setFormOpen(true);
    };
    const deactivate = async (p: any) => {
        try {
            await api.del(`/products/${p.id}`);
            toast(tr("Produit d\u00E9sactiv\u00E9."));
            load();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    };
    return (<div>
      <PageHead title={tr("Produits pharmaceutiques")} sub={tr("Catalogue complet : m\u00E9dicaments, dispositifs et consommables, avec lots, seuils et historique.")}>
        {can('products.manage') && <button className="btn btn-secondary btn-sm" onClick={() => setCatsOpen(true)}><FolderTree size={15}/> {tr("Cat\u00E9gories")}</button>}
        {can('products.manage') && <button className="btn btn-secondary btn-sm" onClick={() => setImportOpen(true)}><Upload size={15}/> {tr("Importer")}</button>}
        <button className="btn btn-secondary btn-sm" onClick={() => openApiFile('/products/export', {}, false)}><Download size={15}/> {tr("Exporter CSV")}</button>
        {can('products.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15}/> {tr("Nouveau produit")}</button>}
      </PageHead>

      <div className="card card-pad mb-4">
        <div className="grid md:grid-cols-2 xl:grid-cols-5 gap-3 items-end">
          <div className="xl:col-span-2 relative"><label className="label">{tr("Recherche")}</label><Search size={15} className="absolute left-3 bottom-[11px] muted"/><input className="input pl-9" placeholder={tr("Nom, DCI, code, fabricant, n\u00B0 de lot\u2026")} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })}/></div>
          <div><label className="label">{tr("Cat\u00E9gorie")}</label><select className="select" value={filters.category_id} onChange={(e) => setFilters({ ...filters, category_id: e.target.value })}><option value="">{tr("Toutes")}</option>{meta.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label className="label">{tr("Laboratoire")}</label><select className="select" value={filters.manufacturer} onChange={(e) => setFilters({ ...filters, manufacturer: e.target.value })}><option value="">{tr("Tous")}</option>{meta.manufacturers.map((m: string) => <option key={m} value={m}>{m}</option>)}</select></div>
          <div><label className="label">{tr("Disponibilit\u00E9")}</label><select className="select" value={filters.availability} onChange={(e) => setFilters({ ...filters, availability: e.target.value })}><option value="">{tr("Toutes")}</option><option value="available">{tr("Disponible")}</option><option value="low">{tr("Stock faible")}</option><option value="out">{tr("Rupture")}</option><option value="expiring">{tr("Expiration proche")}</option><option value="expired">{tr("Lot expir\u00E9")}</option></select></div>
          <div><label className="label">{tr("Statut")}</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="active">{tr("Actifs")}</option><option value="inactive">{tr("Inactifs")}</option><option value="all">{tr("Tous")}</option></select></div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 text-[12px] muted"><span><b style={{ color: 'var(--text)' }}>{items.length}</b> {tr("produit(s) affich\u00E9(s)")}</span><span>{tr("Prix d’achat et de vente dans la devise indiquée ; équivalent CDF affiché")}</span></div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{tr("Produit")}</th><th>{tr("Cat\u00E9gorie")}</th><th>{tr("Forme / Dosage")}</th><th className="right">{tr("Prix achat")}</th><th className="right">{tr("Prix vente")}</th><th className="right">{tr("Stock vendable")}</th><th className="right">{tr("Seuil")}</th><th>{tr("Statut")}</th><th className="right">{tr("Actions")}</th></tr></thead>
            <tbody>
              {!loading && items.map((p) => (<tr key={p.id}>
                  <td><button className="font-bold text-left hover:underline cursor-pointer" style={{ color: 'var(--brand)' }} onClick={() => setOpenId(p.id)}>{p.name}</button><div className="muted text-[11px]">{p.code}{p.dci ? ` · ${p.dci}` : ''}</div></td>
                  <td className="text-[12px]">{p.category_name || <span className="muted">—</span>}</td>
                  <td className="text-[12px]">{[p.form, p.dosage].filter(Boolean).join(' · ') || '—'}<div className="muted text-[11px]">{p.packaging_unit || ''}</div></td>
                  <td className="num">{fmtNum(p.purchase_price)}{p.purchase_currency === 'USD' && p.purchase_price_fx > 0 && <div className="muted text-[10.5px] font-normal">({fmtNum(p.purchase_price_fx)} USD)</div>}</td>
                  <td className="num font-bold">{fmtNum(p.sale_price)} {p.price_currency === 'USD' ? 'USD' : 'CDF'}{p.price_currency === 'USD' && <div className="muted text-[10.5px] font-normal">≈ {fmtCDF(toCDF(p.sale_price, 'USD'))}</div>}</td>
                  <td className="num"><span className={`badge ${p.stock_status === 'out' ? 'badge-red' : p.stock_status === 'low' ? 'badge-amber' : 'badge-green'}`}>{p.sellable} {p.quantity !== p.sellable ? <span className="opacity-70">{tr("(total")} {p.quantity})</span> : ''}</span></td>
                  <td className="num">{p.min_stock}</td>
                  <td>{p.active ? <Badge tone="green">{tr("Actif")}</Badge> : <Badge tone="slate">{tr("Inactif")}</Badge>}</td>
                  <td className="right whitespace-nowrap">
                    <button className="btn btn-ghost btn-sm" title={tr("D\u00E9tails")} onClick={() => setOpenId(p.id)}><Eye size={15}/></button>
                    {can('products.manage') && <button className="btn btn-ghost btn-sm" title={tr("Modifier")} onClick={() => openEdit(p)}><Pencil size={15}/></button>}
                    {can('products.manage') && p.active && <button className="btn btn-ghost btn-sm" title={tr("D\u00E9sactiver")} onClick={() => deactivate(p)}><Power size={15}/></button>}
                  </td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {loading && <Loader />}
        {!loading && items.length === 0 && <Empty icon={Search} title={tr("Aucun produit trouv\u00E9")} text={tr("Modifiez les filtres ou ajoutez un nouveau produit au catalogue.")} action={can('products.manage') ? <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={14}/> {tr("Nouveau produit")}</button> : undefined}/>}
      </div>

      <ProductDetailModal saleId={openId} onClose={closeDetail} onEdit={(p) => { closeDetail(); openEdit(p); }} onChanged={load}/>
      <ProductFormModal open={formOpen} onClose={() => setFormOpen(false)} product={editing} meta={meta} onSaved={() => { setFormOpen(false); load(); loadMeta(); }}/>
      <CategoriesModal open={catsOpen} onClose={() => { setCatsOpen(false); loadMeta(); load(); }}/>
      <ImportModal open={importOpen} onClose={() => { setImportOpen(false); load(); loadMeta(); }} onDone={() => { load(); loadMeta(); }}/>
    </div>);
}
// ============================ DÉTAIL PRODUIT =========================
function ProductDetailModal({ saleId, onClose, onEdit, onChanged }: {
    saleId: number | null;
    onClose: () => void;
    onEdit: (p: any) => void;
    onChanged: () => void;
}) {
    const { can, user } = useAuth();
    const toast = useToast();
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [tab, setTab] = useState<'lots' | 'achats' | 'ventes'>('lots');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        if (!saleId)
            return;
        setLoading(true);
        try {
            setData(await api.get(`/products/${saleId}`));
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
        setData(null);
        setTab('lots');
        load();
    } }, [saleId, load]);
    if (!saleId)
        return null;
    const p = data?.product;
    const act = async (mode: 'deactivate' | 'hard') => {
        if (mode === 'hard' && !window.confirm(tr('Supprimer définitivement ce produit ? Cette action est irréversible et impossible si le produit a un historique.')))
            return;
        setBusy(true);
        try {
            const r = await api.del(`/products/${saleId}`, mode === 'hard' ? { mode: 'hard' } : undefined);
            toast(r.message || tr('Opération effectuée.'));
            onClose();
            onChanged();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={!!saleId} onClose={onClose} width={900} title={p ? p.name : tr("Produit")} subtitle={p ? `${p.code}${p.dci ? tr(" \u00B7 DCI : ") + p.dci : ''}${p.manufacturer ? ' · ' + p.manufacturer : ''}` : undefined} footer={p ? (<>
        {can('products.manage') && p.active && <button className="btn btn-sm btn-secondary" disabled={busy} onClick={() => act('deactivate')}><Power size={14}/> {tr("D\u00E9sactiver")}</button>}
        {can('products.delete') && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} disabled={busy} onClick={() => act('hard')}><Trash2 size={14}/> {tr("Supprimer")}</button>}
        <span className="flex-1"/>
        {can('products.manage') && <button className="btn btn-primary btn-sm" onClick={() => onEdit(p)}><Pencil size={14}/> {tr("Modifier le produit")}</button>}
      </>) : undefined}>
      {loading || !data ? <Loader /> : (<div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Stock vendable")}</div><div className="text-[20px] font-extrabold mt-0.5">{p.sellable} <span className="text-[12px] muted font-semibold">{tr("/ total")} {p.quantity}</span></div><div className="mt-1">{p.stock_status === 'out' ? <Badge tone="red">{tr("Rupture")}</Badge> : p.stock_status === 'low' ? <Badge tone="amber">{tr("Stock faible")}</Badge> : <Badge tone="green">{tr("Disponible")}</Badge>}</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Prix d\u2019achat / vente")}</div><div className="text-[15px] font-extrabold mt-1.5 tabular-nums">{fmtCDF(p.purchase_price)}</div>{p.purchase_currency === 'USD' && p.purchase_price_fx > 0 && <div className="muted text-[11px] tabular-nums">({fmtNum(p.purchase_price_fx)} USD)</div>}<div className="text-[13px] font-bold tabular-nums" style={{ color: 'var(--brand)' }}>{p.price_currency === 'USD' ? `${fmtNum(p.sale_price)} USD ≈ ${fmtCDF(toCDF(p.sale_price, 'USD'))}` : fmtCDF(p.sale_price)}</div><div className="muted text-[11px]">{tr("Marge :")} {fmtCDF(toCDF(p.sale_price, p.price_currency) - p.purchase_price)} ({toCDF(p.sale_price, p.price_currency) > 0 ? Math.round(((toCDF(p.sale_price, p.price_currency) - p.purchase_price) / toCDF(p.sale_price, p.price_currency)) * 100) : 0} %)</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Ventes cumul\u00E9es")}</div><div className="text-[20px] font-extrabold mt-0.5 tabular-nums">{fmtNum(data.stats.sold_qty)}</div><div className="muted text-[11px]">{tr("CA :")} {fmtCDF(data.stats.sold_revenue)}</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Seuil minimal")}</div><div className="text-[20px] font-extrabold mt-0.5 tabular-nums">{p.min_stock}</div><div className="muted text-[11px]">{tr("Fournisseur :")} {p.supplier_name || '—'}</div></div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-2 text-[12.5px] rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <Info label={tr("Cat\u00E9gorie")} value={p.category_name}/><Info label={tr("Forme pharmaceutique")} value={p.form}/><Info label={tr("Dosage / concentration")} value={p.dosage}/>
            <Info label={tr("Unit\u00E9 de conditionnement")} value={p.packaging_unit}/><Info label={tr("Laboratoire fabricant")} value={p.manufacturer}/><Info label={tr("Pays d\u2019origine")} value={p.country}/>
            <Info label={tr("Code produit")} value={p.code}/><Info label={tr("Derni\u00E8re expiration vendable")} value={p.nearest_expiry ? fmtDate(p.nearest_expiry) : '—'}/><Info label={tr("Statut")} value={p.active ? tr("Actif") : tr("Inactif")}/>
            {p.description && <div className="sm:col-span-2 lg:col-span-3"><span className="muted">{tr("Description :")} </span>{p.description}</div>}
          </div>

          <div className="flex gap-1.5 flex-wrap"><button className={`tab ${tab === 'lots' ? 'active' : ''}`} onClick={() => setTab('lots')}>{tr("Lots (")}{data.batches.length})</button><button className={`tab ${tab === 'achats' ? 'active' : ''}`} onClick={() => setTab('achats')}>{tr("Historique d\u2019achats (")}{data.purchases.length})</button><button className={`tab ${tab === 'ventes' ? 'active' : ''}`} onClick={() => setTab('ventes')}>{tr("Historique de ventes (")}{data.sales.length})</button></div>

          {tab === 'lots' && (<div className="table-wrap"><table className="table"><thead><tr><th>{tr("N\u00B0 de lot")}</th><th>{tr("Fabrication")}</th><th>{tr("Expiration")}</th><th className="right">{tr("Re\u00E7u")}</th><th className="right">{tr("Restant")}</th><th className="right">{tr("Prix achat")}</th><th>{tr("Statut")}</th><th>{tr("Fournisseur")}</th></tr></thead><tbody>
              {data.batches.map((b: any) => <tr key={b.id}><td className="font-bold">{b.batch_number}</td><td>{fmtDate(b.manufacture_date)}</td><td>{fmtDate(b.expiry_date)}{b.quantity_remaining > 0 && <span className="muted text-[11px]"> {tr("\u00B7 J")}{b.days_to_expiry >= 0 ? '+' : ''}{b.days_to_expiry}</span>}</td><td className="num">{b.quantity_received}</td><td className="num font-bold">{b.quantity_remaining}</td><td className="num">{fmtNum(b.purchase_price)}</td><td>{b.status === 'expired' ? <Badge tone="red">{tr("Expir\u00E9")}</Badge> : b.status === 'expiring' ? <Badge tone="amber">{tr("Expire bient\u00F4t")}</Badge> : b.status === 'empty' ? <Badge tone="slate">{tr("\u00C9puis\u00E9")}</Badge> : <Badge tone="green">{tr("OK")}</Badge>}</td><td className="text-[12px]">{b.supplier_name || '—'}</td></tr>)}
            </tbody></table>{data.batches.length === 0 && <Empty icon={AlertTriangle} title={tr("Aucun lot")} text={tr("Ce produit n\u2019a encore jamais \u00E9t\u00E9 approvisionn\u00E9.")}/>}</div>)}
          {tab === 'achats' && (<div className="table-wrap"><table className="table"><thead><tr><th>{tr("Commande")}</th><th>{tr("Date")}</th><th>{tr("Fournisseur")}</th><th className="right">{tr("Command\u00E9")}</th><th className="right">{tr("Re\u00E7u")}</th><th className="right">{tr("Prix unit.")}</th><th className="right">{tr("Sous-total")}</th></tr></thead><tbody>
              {data.purchases.map((a: any) => <tr key={a.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{a.reference}</td><td>{fmtDate(a.order_date)}</td><td>{a.supplier_name}</td><td className="num">{a.quantity_ordered}</td><td className="num">{a.quantity_received}</td><td className="num">{fmtNum(a.unit_cost)}</td><td className="num font-bold">{fmtCDF(a.subtotal)}</td></tr>)}
            </tbody></table>{data.purchases.length === 0 && <Empty icon={FileSpreadsheet} title={tr("Aucun achat enregistr\u00E9")}/>}</div>)}
          {tab === 'ventes' && (<div className="table-wrap"><table className="table"><thead><tr><th>{tr("Facture")}</th><th>{tr("Date")}</th><th>{tr("Client / Vendeur")}</th><th className="right">{tr("Qt\u00E9")}</th><th className="right">{tr("Prix unit.")}</th><th className="right">{tr("Montant net")}</th><th>{tr("Statut")}</th></tr></thead><tbody>
              {data.sales.map((v: any) => <tr key={`${v.id}-${v.reference}`}><td className="font-bold" style={{ color: 'var(--brand)' }}>{v.invoice_number}</td><td>{fmtDate(v.created_at)} {v.created_at.slice(11, 16)}</td><td className="text-[12px]">{v.seller_name}</td><td className="num">{v.quantity}</td><td className="num">{fmtNum(v.unit_price)}</td><td className="num font-bold">{fmtNum(v.line_total)}</td><td className="text-[12px]">{v.status === 'cancelled' ? <Badge tone="red">{tr("Annul\u00E9e")}</Badge> : <Badge tone="green">{tr("Valid\u00E9e")}</Badge>}</td></tr>)}
            </tbody></table>{data.sales.length === 0 && <Empty icon={FileSpreadsheet} title={tr("Aucune vente enregistr\u00E9e")}/>}</div>)}
          {tab === 'lots' && user && can('stock.adjust') && <div className="muted text-[11.5px]">{tr("Pour ajouter un lot ou ajuster le stock, utilisez la page \u00AB Stocks & inventaires \u00BB.")}</div>}
        </div>)}
    </Modal>);
}
function Info({ label, value }: {
    label: string;
    value: any;
}) {
    return <div><span className="muted">{label} : </span><span className="font-semibold">{value || '—'}</span></div>;
}
// ============================ FORMULAIRE PRODUIT =====================
function ProductFormModal({ open, onClose, product, meta, onSaved }: {
    open: boolean;
    onClose: () => void;
    product: any;
    meta: any;
    onSaved: () => void;
}) {
    const toast = useToast();
    const { rate } = useMoney();
    const [form, setForm] = useState<any>(EMPTY_FORM);
    const [busy, setBusy] = useState(false);
    const [dups, setDups] = useState<any[]>([]);
    const [dupConfirm, setDupConfirm] = useState<any[] | null>(null);
    const isEdit = !!product?.id;
    useEffect(() => {
        if (!open)
            return;
        setDups([]);
        setDupConfirm(null);
        if (product?.id) {
            setForm({ ...EMPTY_FORM, ...Object.fromEntries(Object.entries(product).filter(([k]) => k in EMPTY_FORM).map(([k, v]) => [k, v ?? ''])), active: !!product.active, purchase_price: String(product.purchase_currency === 'USD' ? (product.purchase_price_fx ?? 0) : (product.purchase_price ?? '')), purchase_currency: product.purchase_currency === 'USD' ? 'USD' : 'CDF', sale_price: String(product.sale_price ?? ''), price_currency: product.price_currency === 'USD' ? 'USD' : 'CDF', min_stock: String(product.min_stock ?? ''), plaquettes_per_box: String(product.plaquettes_per_box ?? 1) });
        }
        else
            setForm({ ...EMPTY_FORM });
    }, [open, product]);
    // Détection de doublons en direct (débouncée)
    useEffect(() => {
        if (!open || !form.name?.trim()) {
            setDups([]);
            return;
        }
        const t = setTimeout(async () => {
            try {
                const r = await api.get('/products/check-duplicate', { name: form.name, dci: form.dci, dosage: form.dosage, form: form.form, exclude_id: product?.id });
                setDups(r.duplicates || []);
            }
            catch { /* ignore */ }
        }, 500);
        return () => clearTimeout(t);
    }, [open, form.name, form.dci, form.dosage, form.form, product?.id]);
    const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
    // Change la devise du prix d'achat en convertissant le montant saisi au taux du jour,
    // pour ne pas enregistrer par erreur un montant USD comme un montant CDF.
    const setPurchaseCurrency = (cur: 'CDF' | 'USD') => setForm((f: any) => {
        if (f.purchase_currency === cur)
            return f;
        const n = Number(f.purchase_price);
        if (f.purchase_price === '' || !Number.isFinite(n))
            return { ...f, purchase_currency: cur };
        const cdf = toCDF(n, f.purchase_currency);
        return { ...f, purchase_currency: cur, purchase_price: String(cur === 'USD' ? Math.round(cdf / rate) : cdf) };
    });
    const setB = (k: string, v: any) => setForm((f: any) => ({ ...f, initial_batch: { ...f.initial_batch, [k]: v } }));
    const packSize = Number(form.plaquettes_per_box) > 1 ? Math.floor(Number(form.plaquettes_per_box)) : 1;
    const save = async (allowDuplicate = false) => {
        if (!form.name.trim()) {
            toast(tr("Le nom commercial est obligatoire."), 'error');
            return;
        }
        if (form.sale_price === '' || Number(form.sale_price) <= 0) {
            toast(tr("Le prix de vente doit \u00EAtre sup\u00E9rieur \u00E0 0."), 'error');
            return;
        }
        if (form.purchase_price !== '' && toCDF(form.sale_price, form.price_currency) < toCDF(form.purchase_price, form.purchase_currency))
            toast(tr("Attention : le prix de vente est inf\u00E9rieur au prix d\u2019achat."), 'info');
        const payload: any = {
            name: form.name, code: form.code, dci: form.dci, category_id: form.category_id || null, form: form.form, dosage: form.dosage,
            packaging_unit: form.packaging_unit, plaquettes_per_box: Number(form.plaquettes_per_box || 1), manufacturer: form.manufacturer, country: form.country,
            purchase_price: Number(form.purchase_price || 0), purchase_currency: form.purchase_currency === 'USD' ? 'USD' : 'CDF', sale_price: Number(form.sale_price), price_currency: form.price_currency === 'USD' ? 'USD' : 'CDF', min_stock: Number(form.min_stock || 0),
            supplier_id: form.supplier_id || null, description: form.description, active: form.active, allow_duplicate: allowDuplicate,
        };
        if (!isEdit)
            payload.initial_batch = { batch_number: form.initial_batch.batch_number, expiry_date: form.initial_batch.expiry_date, manufacture_date: form.initial_batch.manufacture_date || null, quantity: Number(form.initial_batch.quantity || 0) };
        setBusy(true);
        try {
            if (isEdit)
                await api.put(`/products/${product.id}`, payload);
            else
                await api.post('/products', payload);
            toast(isEdit ? tr('Produit mis à jour.') : tr('Produit créé avec succès.'));
            onSaved();
        }
        catch (e: any) {
            if (e.code === 'DUPLICATE_PRODUCT' && !allowDuplicate && e.details?.duplicates?.length)
                setDupConfirm(e.details.duplicates);
            else
                toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<>
      <Modal open={open} onClose={onClose} width={820} title={isEdit ? tr("Modifier le produit") : tr("Nouveau produit pharmaceutique")} subtitle={isEdit ? `${product.code} · ${product.name}` : tr("Renseignez la fiche du m\u00E9dicament. Le code est g\u00E9n\u00E9r\u00E9 automatiquement s\u2019il est laiss\u00E9 vide.")} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={() => save(false)} disabled={busy}>{busy && <Spinner size={15}/>} {isEdit ? tr("Enregistrer les modifications") : tr("Cr\u00E9er le produit")}</button></>}>
        <div className="space-y-4">
          {dups.length > 0 && <div className="rounded-xl px-4 py-3 text-[12.5px] flex gap-2.5" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><AlertTriangle size={16} className="mt-0.5 shrink-0"/><div><b>{tr("Doublon probable d\u00E9tect\u00E9 :")}</b> {dups.map((d) => `${d.name} (${d.code}) — ${d.reason}`).join(' ; ')}{tr(". Vous pourrez confirmer la cr\u00E9ation malgr\u00E9 tout.")}</div></div>}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2"><label className="label">{tr("Nom commercial *")}</label><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder={tr("ex. Parac\u00E9tamol 500 mg")} autoFocus/></div>
            <div><label className="label">{tr("Code produit")}</label><input className="input" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder={tr("Auto (MED-\u2026)")}/></div>
            <div><label className="label">{tr("DCI")}</label><input className="input" value={form.dci} onChange={(e) => set('dci', e.target.value)} placeholder={tr("D\u00E9nomination commune internationale")}/></div>
            <div><label className="label">{tr("Cat\u00E9gorie pharmaceutique")}</label><select className="select" value={form.category_id} onChange={(e) => set('category_id', e.target.value)}><option value="">{tr("\u2014 Non class\u00E9 \u2014")}</option>{meta.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label className="label">{tr("Forme pharmaceutique")}</label><input className="input" list="forms-list" value={form.form} onChange={(e) => set('form', e.target.value)} placeholder={tr("Comprim\u00E9, sirop, g\u00E9lule\u2026")}/><datalist id="forms-list">{meta.forms.map((f: string) => <option key={f} value={f}/>)}</datalist></div>
            <div><label className="label">{tr("Dosage / concentration")}</label><input className="input" value={form.dosage} onChange={(e) => set('dosage', e.target.value)} placeholder={tr("ex. 500 mg")}/></div>
            <div><label className="label">{tr("Unit\u00E9 de conditionnement")}</label><input className="input" value={form.packaging_unit} onChange={(e) => set('packaging_unit', e.target.value)} placeholder={tr("Bo\u00EEte de 16, plaquette de 10\u2026")}/></div>
            <div><label className="label">{tr("Plaquettes par bo\u00EEte (vente \u00E0 la plaquette)")}</label><input type="number" min={1} className="input" value={form.plaquettes_per_box} onChange={(e) => set('plaquettes_per_box', e.target.value)} placeholder="1"/><div className="muted text-[11px] mt-1">{tr("1 = pas de vente \u00E0 la plaquette. Sinon, le stock, le prix d\u2019achat et le prix de vente sont compt\u00E9s par plaquette (ex. 20).")}</div></div>
            <div><label className="label">{tr("Laboratoire fabricant")}</label><input className="input" list="labs-list" value={form.manufacturer} onChange={(e) => set('manufacturer', e.target.value)}/><datalist id="labs-list">{meta.manufacturers.map((m: string) => <option key={m} value={m}/>)}</datalist></div>
            <div><label className="label">{tr("Pays d\u2019origine")}</label><input className="input" value={form.country} onChange={(e) => set('country', e.target.value)} placeholder={tr("ex. RD Congo")}/></div>
            <div><label className="label">{form.purchase_currency === 'USD' ? tr(packSize > 1 ? "Prix d\u2019achat par plaquette (USD) *" : "Prix d\u2019achat (USD) *") : tr(packSize > 1 ? "Prix d\u2019achat par plaquette (CDF) *" : "Prix d\u2019achat (CDF) *")}</label><input type="number" min={0} className="input" value={form.purchase_price} onChange={(e) => set('purchase_price', e.target.value)}/>{form.purchase_currency === 'USD' && form.purchase_price !== '' && <div className="muted text-[11px] mt-1">≈ {fmtCDF(Math.round(Number(form.purchase_price || 0) * rate))} {tr("au taux de")} {fmtNum(rate)} CDF/USD</div>}</div>
            <div><label className="label">{tr("Devise du prix d\u2019achat")}</label><select className="select" value={form.purchase_currency} onChange={(e) => setPurchaseCurrency(e.target.value as 'CDF' | 'USD')}><option value="CDF">CDF (Franc congolais)</option><option value="USD">USD (Dollar américain)</option></select></div>
            <div><label className="label">{tr("Devise du prix de vente")}</label><select className="select" value={form.price_currency} onChange={(e) => set('price_currency', e.target.value)}><option value="CDF">CDF (Franc congolais)</option><option value="USD">USD (Dollar américain)</option></select></div>
            <div><label className="label">{form.price_currency === 'USD' ? tr(packSize > 1 ? "Prix de vente par plaquette (USD) *" : "Prix de vente (USD) *") : tr(packSize > 1 ? "Prix de vente par plaquette (CDF) *" : "Prix de vente (CDF) *")}</label><input type="number" min={1} className="input" value={form.sale_price} onChange={(e) => set('sale_price', e.target.value)}/>{form.price_currency === 'USD' && form.sale_price !== '' && <div className="muted text-[11px] mt-1">≈ {fmtCDF(Math.round(Number(form.sale_price || 0) * rate))} {tr("au taux de")} {fmtNum(rate)} CDF/USD</div>}</div>
            <div><label className="label">{tr("Seuil minimal de stock")}</label><input type="number" min={0} className="input" value={form.min_stock} onChange={(e) => set('min_stock', e.target.value)}/></div>
            <div className="sm:col-span-2"><label className="label">{tr("Fournisseur habituel")}</label><select className="select" value={form.supplier_id} onChange={(e) => set('supplier_id', e.target.value)}><option value="">{tr("\u2014 Aucun \u2014")}</option>{meta.suppliers.filter((s: any) => s.active || String(s.id) === String(form.supplier_id)).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            {isEdit && <div className="flex items-end"><label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer pb-2.5"><input type="checkbox" checked={!!form.active} onChange={(e) => set('active', e.target.checked)} className="w-4 h-4 accent-[var(--brand)]"/> {tr("Produit actif (vendable)")}</label></div>}
            <div className="sm:col-span-3"><label className="label">{tr("Description compl\u00E9mentaire")}</label><textarea className="textarea" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder={tr("Indications, posologie, pr\u00E9cautions de conservation\u2026")}/></div>
          </div>

          {!isEdit && (<div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="font-bold text-[13px] mb-0.5">{tr("Stock initial (facultatif)")}</div>
              <div className="muted text-[11.5px] mb-3">{tr("Pour rendre le produit imm\u00E9diatement vendable, cr\u00E9ez son premier lot. Sinon, le stock sera ajout\u00E9 par un approvisionnement ou une entr\u00E9e de stock.")}</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><label className="label">{tr("N\u00B0 de lot")}</label><input className="input" value={form.initial_batch.batch_number} onChange={(e) => setB('batch_number', e.target.value)} placeholder={tr("ex. L2501")}/></div>
                <div><label className="label">{tr("Date d\u2019expiration")}</label><input type="date" className="input" value={form.initial_batch.expiry_date} onChange={(e) => setB('expiry_date', e.target.value)}/></div>
                <div><label className="label">{tr("Date de fabrication")}</label><input type="date" className="input" value={form.initial_batch.manufacture_date} onChange={(e) => setB('manufacture_date', e.target.value)}/></div>
                <div><label className="label">{tr(packSize > 1 ? "Quantit\u00E9 initiale (plaquettes)" : "Quantit\u00E9 initiale")}</label><input type="number" min={0} className="input" value={form.initial_batch.quantity} onChange={(e) => setB('quantity', e.target.value)} placeholder="0"/></div>
              </div>
            </div>)}
        </div>
      </Modal>

      <Confirm open={!!dupConfirm} title={tr("Doublon probable d\u00E9tect\u00E9")} message={<><p className="m-0 mb-2">{tr("Un produit similaire existe d\u00E9j\u00E0 :")}</p><ul className="m-0 pl-5 space-y-1">{dupConfirm?.map((d: any) => <li key={d.id}><b>{d.name}</b> ({d.code}) — {d.reason}</li>)}</ul><p className="mt-2 mb-0">{tr("Souhaitez-vous vraiment enregistrer ce produit malgr\u00E9 tout ?")}</p></>} confirmLabel={tr("Enregistrer malgr\u00E9 tout")} loading={busy} onClose={() => setDupConfirm(null)} onConfirm={() => { setDupConfirm(null); save(true); }}/>
    </>);
}
// ============================ CATÉGORIES =============================
function CategoriesModal({ open, onClose }: {
    open: boolean;
    onClose: () => void;
}) {
    const toast = useToast();
    const [items, setItems] = useState<any[]>([]);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => { try {
        const r = await api.get('/products/categories');
        setItems(r.items);
    }
    catch (e) {
        toast(errMsg(e), 'error');
    } }, [toast]);
    useEffect(() => { if (open) {
        load();
        setName('');
    } }, [open, load]);
    const add = async () => {
        if (!name.trim()) {
            toast(tr("Saisissez le nom de la cat\u00E9gorie."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post('/products/categories', { name: name.trim() });
            setName('');
            toast(tr("Cat\u00E9gorie ajout\u00E9e."));
            load();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const del = async (c: any) => {
        if (!window.confirm(`${tr('Supprimer la catégorie')} « ${c.name} » ?`))
            return;
        try {
            await api.del(`/products/categories/${c.id}`);
            toast(tr("Cat\u00E9gorie supprim\u00E9e."));
            load();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    };
    return (<Modal open={open} onClose={onClose} title={tr("Cat\u00E9gories pharmaceutiques")} subtitle={tr("Classez vos produits par famille th\u00E9rapeutique.")} width={560} footer={<button className="btn btn-secondary" onClick={onClose}>{tr("Fermer")}</button>}>
      <div className="flex gap-2 mb-4"><input className="input" placeholder={tr("Nouvelle cat\u00E9gorie (ex. Antiviraux)")} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()}/><button className="btn btn-primary" onClick={add} disabled={busy}><Plus size={15}/> {tr("Ajouter")}</button></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{tr("Cat\u00E9gorie")}</th><th className="right">{tr("Produits")}</th><th className="right">{tr("Action")}</th></tr></thead><tbody>
        {items.map((c) => <tr key={c.id}><td className="font-semibold">{c.name}</td><td className="num">{c.product_count}</td><td className="right"><button className="btn btn-ghost btn-sm" onClick={() => del(c)} title={tr("Supprimer")}><Trash2 size={14}/></button></td></tr>)}
      </tbody></table></div>
    </Modal>);
}
// ============================ IMPORT CSV =============================
function ImportModal({ open, onClose, onDone }: {
    open: boolean;
    onClose: () => void;
    onDone: () => void;
}) {
    const toast = useToast();
    const [rows, setRows] = useState<Record<string, string>[]>([]);
    const [fileName, setFileName] = useState('');
    const [updateExisting, setUpdateExisting] = useState(false);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<any>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    useEffect(() => { if (open) {
        setRows([]);
        setFileName('');
        setResult(null);
        setUpdateExisting(false);
    } }, [open]);
    const onFile = async (f: File | null) => {
        if (!f)
            return;
        if (!/\.csv$/i.test(f.name)) {
            toast(tr("Choisissez un fichier CSV (.csv)."), 'error');
            return;
        }
        // Excel enregistre souvent les CSV en Windows-1252 : si le texte UTF-8 contient des caractères invalides, on relit en Windows-1252.
        const buf = await f.arrayBuffer();
        let text = new TextDecoder('utf-8').decode(buf);
        if (text.includes('\uFFFD')) {
            try { text = new TextDecoder('windows-1252').decode(buf); } catch { /* garde le texte UTF-8 */ }
        }
        const parsed = parseCSV(text);
        setFileName(f.name);
        setResult(null);
        if (parsed.rows.length > 5000) {
            setRows([]);
            toast(tr("Le fichier contient plus de 5 000 lignes. D\u00E9coupez-le en plusieurs fichiers."), 'error');
            return;
        }
        setRows(parsed.rows);
        if (!parsed.rows.length)
            toast(tr(parsed.error === 'header' ? "Colonne \u00AB nom \u00BB introuvable. La premi\u00E8re ligne doit contenir les en-t\u00EAtes (code;nom;...)." : "Aucune ligne de donn\u00E9es d\u00E9tect\u00E9e. V\u00E9rifiez la premi\u00E8re ligne (en-t\u00EAte) et le s\u00E9parateur (point-virgule ou virgule)."), 'error');
    };
    const run = async () => {
        if (!rows.length) {
            toast(tr("Aucune donn\u00E9e \u00E0 importer."), 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post('/products/import', { rows, update_existing: updateExisting });
            setResult(r);
            toast(`${tr('Import terminé :')} ${r.created} ${tr('créé(s)')}, ${r.updated} ${tr('mis à jour')}, ${r.skipped} ${tr('ignoré(s)')}.`, r.skipped ? 'info' : 'success');
            // Le rapport reste affiché dans la fenêtre ; la liste des produits est actualisée derrière.
            if (r.created || r.updated)
                onDone();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} title={tr("Importer le catalogue (CSV)")} subtitle={tr("Fichier CSV (point-virgule ou virgule, Excel ou UTF-8), une ligne d\u2019en-t\u00EAte.")} width={640} footer={<><button className="btn btn-secondary" onClick={() => openApiFile('/products/template', {}, false)}><Download size={15}/> {tr("T\u00E9l\u00E9charger le mod\u00E8le")}</button><span className="flex-1"/><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Fermer")}</button><button className="btn btn-primary" onClick={run} disabled={busy || !rows.length}>{busy && <Spinner size={15}/>} {tr("Importer")} {rows.length ? `${rows.length} ${tr('ligne(s)')}` : ''}</button></>}>
      <div className="space-y-4">
        <div className="rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer hover:border-[var(--brand)] transition" style={{ borderColor: 'var(--border-strong)' }} onClick={() => fileRef.current?.click()}>
          <Upload size={24} className="mx-auto muted"/>
          <div className="font-bold text-[13.5px] mt-2">{fileName || tr("Cliquez pour choisir un fichier CSV")}</div>
          <div className="muted text-[11.5px] mt-1">{rows.length ? `${rows.length} ${tr('ligne(s) prête(s) à importer')}` : tr("Colonnes : code;nom;dci;categorie;forme;dosage;unite;laboratoire;pays;prix_achat;prix_vente;seuil_min;fournisseur;description;actif;quantite_initiale;lot;date_expiration;date_fabrication")}</div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; onFile(f); }}/>
        </div>
        <label className="flex items-start gap-2.5 text-[12.5px] cursor-pointer"><input type="checkbox" className="mt-0.5 w-4 h-4 accent-[var(--brand)]" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)}/><span><b>{tr("Mettre \u00E0 jour les produits existants")}</b> {tr("(m\u00EAme code ou doublon probable : nom identique, ou m\u00EAme DCI + dosage + forme). Sinon, les doublons sont ignor\u00E9s et signal\u00E9s.")}</span></label>
        {result && (<div className="rounded-xl p-4 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <div className="flex flex-wrap gap-2 mb-2"><Badge tone="green">{result.created} {tr("cr\u00E9\u00E9(s)")}</Badge><Badge tone="blue">{result.updated} {tr("mis \u00E0 jour")}</Badge><Badge tone={result.skipped ? 'amber' : 'slate'}>{result.skipped} {tr("ignor\u00E9(s)")}</Badge></div>
            {result.errors?.length > 0 && <div className="max-h-[180px] overflow-y-auto space-y-1">{result.errors.map((er: any, i: number) => <div key={i}><b>{tr("Ligne")} {er.row} :</b> {er.message}</div>)}</div>}
          </div>)}
        <div className="muted text-[11.5px]">{tr("Les cat\u00E9gories et fournisseurs inconnus sont cr\u00E9\u00E9s automatiquement. Un lot initial n\u2019est cr\u00E9\u00E9 que si les colonnes quantit\u00E9, lot et date d\u2019expiration (JJ/MM/AAAA) sont remplies.")}</div>
      </div>
    </Modal>);
}
