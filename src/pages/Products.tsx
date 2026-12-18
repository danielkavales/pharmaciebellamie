import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, FileSpreadsheet, FolderTree, Pencil, Plus, Power, Search, Trash2, Upload, AlertTriangle } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtNum, Loader, Modal, openApiFile, PageHead, Spinner, useAuth, useToast } from '../lib';

const EMPTY_FORM: any = { name: '', code: '', dci: '', category_id: '', form: '', dosage: '', packaging_unit: '', manufacturer: '', country: '', purchase_price: '', sale_price: '', min_stock: '10', supplier_id: '', description: '', active: true, initial_batch: { batch_number: '', expiry_date: '', manufacture_date: '', quantity: '' } };

function parseCSV(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let inQ = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQ) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ';') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((x) => x.trim() !== ''));
  if (nonEmpty.length < 2) return [];
  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase());
  return nonEmpty.slice(1).map((r) => { const o: Record<string, string> = {}; headers.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); }); return o; });
}

export default function Products() {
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

  const loadMeta = useCallback(() => { api.get('/products/meta').then(setMeta).catch(() => {}); }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.get('/products', filters); setItems(r.items); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [filters, toast]);

  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { const open = searchParams.get('open'); if (open) setOpenId(Number(open)); }, [searchParams]);
  const closeDetail = () => { setOpenId(null); if (searchParams.get('open')) setSearchParams({}); };
  const openEdit = (p: any) => {
    setEditing(p);
    setFormOpen(true);
  };
  const deactivate = async (p: any) => {
    try { await api.del(`/products/${p.id}`); toast('Produit désactivé.'); load(); }
    catch (e) { toast(errMsg(e), 'error'); }
  };

  return (
    <div>
      <PageHead title="Produits pharmaceutiques" sub="Catalogue complet : médicaments, dispositifs et consommables, avec lots, seuils et historique.">
        {can('products.manage') && <button className="btn btn-secondary btn-sm" onClick={() => setCatsOpen(true)}><FolderTree size={15} /> Catégories</button>}
        {can('products.manage') && <button className="btn btn-secondary btn-sm" onClick={() => setImportOpen(true)}><Upload size={15} /> Importer</button>}
        <button className="btn btn-secondary btn-sm" onClick={() => openApiFile('/products/export', {}, false)}><Download size={15} /> Exporter CSV</button>
        {can('products.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15} /> Nouveau produit</button>}
      </PageHead>

      <div className="card card-pad mb-4">
        <div className="grid md:grid-cols-2 xl:grid-cols-5 gap-3 items-end">
          <div className="xl:col-span-2 relative"><label className="label">Recherche</label><Search size={15} className="absolute left-3 bottom-[11px] muted" /><input className="input pl-9" placeholder="Nom, DCI, code, fabricant, n° de lot…" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} /></div>
          <div><label className="label">Catégorie</label><select className="select" value={filters.category_id} onChange={(e) => setFilters({ ...filters, category_id: e.target.value })}><option value="">Toutes</option>{meta.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label className="label">Laboratoire</label><select className="select" value={filters.manufacturer} onChange={(e) => setFilters({ ...filters, manufacturer: e.target.value })}><option value="">Tous</option>{meta.manufacturers.map((m: string) => <option key={m} value={m}>{m}</option>)}</select></div>
          <div><label className="label">Disponibilité</label><select className="select" value={filters.availability} onChange={(e) => setFilters({ ...filters, availability: e.target.value })}><option value="">Toutes</option><option value="available">Disponible</option><option value="low">Stock faible</option><option value="out">Rupture</option><option value="expiring">Expiration proche</option><option value="expired">Lot expiré</option></select></div>
          <div><label className="label">Statut</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="active">Actifs</option><option value="inactive">Inactifs</option><option value="all">Tous</option></select></div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 text-[12px] muted"><span><b style={{ color: 'var(--text)' }}>{items.length}</b> produit(s) affiché(s)</span><span>Les prix sont exprimés en CDF</span></div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Produit</th><th>Catégorie</th><th>Forme / Dosage</th><th className="right">Prix achat</th><th className="right">Prix vente</th><th className="right">Stock vendable</th><th className="right">Seuil</th><th>Statut</th><th className="right">Actions</th></tr></thead>
            <tbody>
              {!loading && items.map((p) => (
                <tr key={p.id}>
                  <td><button className="font-bold text-left hover:underline cursor-pointer" style={{ color: 'var(--brand)' }} onClick={() => setOpenId(p.id)}>{p.name}</button><div className="muted text-[11px]">{p.code}{p.dci ? ` · ${p.dci}` : ''}</div></td>
                  <td className="text-[12px]">{p.category_name || <span className="muted">—</span>}</td>
                  <td className="text-[12px]">{[p.form, p.dosage].filter(Boolean).join(' · ') || '—'}<div className="muted text-[11px]">{p.packaging_unit || ''}</div></td>
                  <td className="num">{fmtNum(p.purchase_price)}</td>
                  <td className="num font-bold">{fmtNum(p.sale_price)}</td>
                  <td className="num"><span className={`badge ${p.stock_status === 'out' ? 'badge-red' : p.stock_status === 'low' ? 'badge-amber' : 'badge-green'}`}>{p.sellable} {p.quantity !== p.sellable ? <span className="opacity-70">(total {p.quantity})</span> : ''}</span></td>
                  <td className="num">{p.min_stock}</td>
                  <td>{p.active ? <Badge tone="green">Actif</Badge> : <Badge tone="slate">Inactif</Badge>}</td>
                  <td className="right whitespace-nowrap">
                    <button className="btn btn-ghost btn-sm" title="Détails" onClick={() => setOpenId(p.id)}><Eye size={15} /></button>
                    {can('products.manage') && <button className="btn btn-ghost btn-sm" title="Modifier" onClick={() => openEdit(p)}><Pencil size={15} /></button>}
                    {can('products.manage') && p.active && <button className="btn btn-ghost btn-sm" title="Désactiver" onClick={() => deactivate(p)}><Power size={15} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && <Loader />}
        {!loading && items.length === 0 && <Empty icon={Search} title="Aucun produit trouvé" text="Modifiez les filtres ou ajoutez un nouveau produit au catalogue." action={can('products.manage') ? <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={14} /> Nouveau produit</button> : undefined} />}
      </div>

      <ProductDetailModal saleId={openId} onClose={closeDetail} onEdit={(p) => { closeDetail(); openEdit(p); }} onChanged={load} />
      <ProductFormModal open={formOpen} onClose={() => setFormOpen(false)} product={editing} meta={meta} onSaved={() => { setFormOpen(false); load(); loadMeta(); }} />
      <CategoriesModal open={catsOpen} onClose={() => { setCatsOpen(false); loadMeta(); load(); }} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); load(); loadMeta(); }} />
    </div>
  );
}

// ============================ DÉTAIL PRODUIT =========================
function ProductDetailModal({ saleId, onClose, onEdit, onChanged }: { saleId: number | null; onClose: () => void; onEdit: (p: any) => void; onChanged: () => void }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'lots' | 'achats' | 'ventes'>('lots');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!saleId) return;
    setLoading(true);
    try { setData(await api.get(`/products/${saleId}`)); } catch (e) { toast(errMsg(e), 'error'); onClose(); } finally { setLoading(false); }
  }, [saleId, toast, onClose]);
  useEffect(() => { if (saleId) { setData(null); setTab('lots'); load(); } }, [saleId, load]);
  if (!saleId) return null;
  const p = data?.product;
  const act = async (mode: 'deactivate' | 'hard') => {
    if (mode === 'hard' && !window.confirm('Supprimer définitivement ce produit ? Cette action est irréversible et impossible si le produit a un historique.')) return;
    setBusy(true);
    try { const r = await api.del(`/products/${saleId}`, mode === 'hard' ? { mode: 'hard' } : undefined); toast(r.message || 'Opération effectuée.'); onClose(); onChanged(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!saleId} onClose={onClose} width={900} title={p ? p.name : 'Produit'} subtitle={p ? `${p.code}${p.dci ? ' · DCI : ' + p.dci : ''}${p.manufacturer ? ' · ' + p.manufacturer : ''}` : undefined}
      footer={p ? (<>
        {can('products.manage') && p.active && <button className="btn btn-sm btn-secondary" disabled={busy} onClick={() => act('deactivate')}><Power size={14} /> Désactiver</button>}
        {can('products.delete') && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} disabled={busy} onClick={() => act('hard')}><Trash2 size={14} /> Supprimer</button>}
        <span className="flex-1" />
        {can('products.manage') && <button className="btn btn-primary btn-sm" onClick={() => onEdit(p)}><Pencil size={14} /> Modifier le produit</button>}
      </>) : undefined}>
      {loading || !data ? <Loader /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Stock vendable</div><div className="text-[20px] font-extrabold mt-0.5">{p.sellable} <span className="text-[12px] muted font-semibold">/ total {p.quantity}</span></div><div className="mt-1">{p.stock_status === 'out' ? <Badge tone="red">Rupture</Badge> : p.stock_status === 'low' ? <Badge tone="amber">Stock faible</Badge> : <Badge tone="green">Disponible</Badge>}</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Prix d’achat / vente</div><div className="text-[15px] font-extrabold mt-1.5 tabular-nums">{fmtCDF(p.purchase_price)}</div><div className="text-[13px] font-bold tabular-nums" style={{ color: 'var(--brand)' }}>{fmtCDF(p.sale_price)}</div><div className="muted text-[11px]">Marge : {fmtCDF(p.sale_price - p.purchase_price)} ({p.sale_price > 0 ? Math.round(((p.sale_price - p.purchase_price) / p.sale_price) * 100) : 0} %)</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Ventes cumulées</div><div className="text-[20px] font-extrabold mt-0.5 tabular-nums">{fmtNum(data.stats.sold_qty)}</div><div className="muted text-[11px]">CA : {fmtCDF(data.stats.sold_revenue)}</div></div>
            <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Seuil minimal</div><div className="text-[20px] font-extrabold mt-0.5 tabular-nums">{p.min_stock}</div><div className="muted text-[11px]">Fournisseur : {p.supplier_name || '—'}</div></div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-2 text-[12.5px] rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <Info label="Catégorie" value={p.category_name} /><Info label="Forme pharmaceutique" value={p.form} /><Info label="Dosage / concentration" value={p.dosage} />
            <Info label="Unité de conditionnement" value={p.packaging_unit} /><Info label="Laboratoire fabricant" value={p.manufacturer} /><Info label="Pays d’origine" value={p.country} />
            <Info label="Code produit" value={p.code} /><Info label="Dernière expiration vendable" value={p.nearest_expiry ? fmtDate(p.nearest_expiry) : '—'} /><Info label="Statut" value={p.active ? 'Actif' : 'Inactif'} />
            {p.description && <div className="sm:col-span-2 lg:col-span-3"><span className="muted">Description : </span>{p.description}</div>}
          </div>

          <div className="flex gap-1.5 flex-wrap"><button className={`tab ${tab === 'lots' ? 'active' : ''}`} onClick={() => setTab('lots')}>Lots ({data.batches.length})</button><button className={`tab ${tab === 'achats' ? 'active' : ''}`} onClick={() => setTab('achats')}>Historique d’achats ({data.purchases.length})</button><button className={`tab ${tab === 'ventes' ? 'active' : ''}`} onClick={() => setTab('ventes')}>Historique de ventes ({data.sales.length})</button></div>

          {tab === 'lots' && (
            <div className="table-wrap"><table className="table"><thead><tr><th>N° de lot</th><th>Fabrication</th><th>Expiration</th><th className="right">Reçu</th><th className="right">Restant</th><th className="right">Prix achat</th><th>Statut</th><th>Fournisseur</th></tr></thead><tbody>
              {data.batches.map((b: any) => <tr key={b.id}><td className="font-bold">{b.batch_number}</td><td>{fmtDate(b.manufacture_date)}</td><td>{fmtDate(b.expiry_date)}{b.quantity_remaining > 0 && <span className="muted text-[11px]"> · J{b.days_to_expiry >= 0 ? '+' : ''}{b.days_to_expiry}</span>}</td><td className="num">{b.quantity_received}</td><td className="num font-bold">{b.quantity_remaining}</td><td className="num">{fmtNum(b.purchase_price)}</td><td>{b.status === 'expired' ? <Badge tone="red">Expiré</Badge> : b.status === 'expiring' ? <Badge tone="amber">Expire bientôt</Badge> : b.status === 'empty' ? <Badge tone="slate">Épuisé</Badge> : <Badge tone="green">OK</Badge>}</td><td className="text-[12px]">{b.supplier_name || '—'}</td></tr>)}
            </tbody></table>{data.batches.length === 0 && <Empty icon={AlertTriangle} title="Aucun lot" text="Ce produit n’a encore jamais été approvisionné." />}</div>
          )}
          {tab === 'achats' && (
            <div className="table-wrap"><table className="table"><thead><tr><th>Commande</th><th>Date</th><th>Fournisseur</th><th className="right">Commandé</th><th className="right">Reçu</th><th className="right">Prix unit.</th><th className="right">Sous-total</th></tr></thead><tbody>
              {data.purchases.map((a: any) => <tr key={a.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{a.reference}</td><td>{fmtDate(a.order_date)}</td><td>{a.supplier_name}</td><td className="num">{a.quantity_ordered}</td><td className="num">{a.quantity_received}</td><td className="num">{fmtNum(a.unit_cost)}</td><td className="num font-bold">{fmtCDF(a.subtotal)}</td></tr>)}
            </tbody></table>{data.purchases.length === 0 && <Empty icon={FileSpreadsheet} title="Aucun achat enregistré" />}</div>
          )}
          {tab === 'ventes' && (
            <div className="table-wrap"><table className="table"><thead><tr><th>Facture</th><th>Date</th><th>Client / Vendeur</th><th className="right">Qté</th><th className="right">Prix unit.</th><th className="right">Montant net</th><th>Statut</th></tr></thead><tbody>
              {data.sales.map((v: any) => <tr key={`${v.id}-${v.reference}`}><td className="font-bold" style={{ color: 'var(--brand)' }}>{v.invoice_number}</td><td>{fmtDate(v.created_at)} {v.created_at.slice(11, 16)}</td><td className="text-[12px]">{v.seller_name}</td><td className="num">{v.quantity}</td><td className="num">{fmtNum(v.unit_price)}</td><td className="num font-bold">{fmtNum(v.line_total)}</td><td className="text-[12px]">{v.status === 'cancelled' ? <Badge tone="red">Annulée</Badge> : <Badge tone="green">Validée</Badge>}</td></tr>)}
            </tbody></table>{data.sales.length === 0 && <Empty icon={FileSpreadsheet} title="Aucune vente enregistrée" />}</div>
          )}
          {tab === 'lots' && user && can('stock.adjust') && <div className="muted text-[11.5px]">Pour ajouter un lot ou ajuster le stock, utilisez la page « Stocks & inventaires ».</div>}
        </div>
      )}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: any }) {
  return <div><span className="muted">{label} : </span><span className="font-semibold">{value || '—'}</span></div>;
}

// ============================ FORMULAIRE PRODUIT =====================
function ProductFormModal({ open, onClose, product, meta, onSaved }: { open: boolean; onClose: () => void; product: any; meta: any; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<any>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<any[]>([]);
  const [dupConfirm, setDupConfirm] = useState<any[] | null>(null);
  const isEdit = !!product?.id;

  useEffect(() => {
    if (!open) return;
    setDups([]); setDupConfirm(null);
    if (product?.id) {
      setForm({ ...EMPTY_FORM, ...Object.fromEntries(Object.entries(product).filter(([k]) => k in EMPTY_FORM).map(([k, v]) => [k, v ?? ''])), active: !!product.active, purchase_price: String(product.purchase_price ?? ''), sale_price: String(product.sale_price ?? ''), min_stock: String(product.min_stock ?? '') });
    } else setForm({ ...EMPTY_FORM });
  }, [open, product]);

  // Détection de doublons en direct (débouncée)
  useEffect(() => {
    if (!open || !form.name?.trim()) { setDups([]); return; }
    const t = setTimeout(async () => {
      try { const r = await api.get('/products/check-duplicate', { name: form.name, dci: form.dci, dosage: form.dosage, form: form.form, exclude_id: product?.id }); setDups(r.duplicates || []); } catch { /* ignore */ }
    }, 500);
    return () => clearTimeout(t);
  }, [open, form.name, form.dci, form.dosage, form.form, product?.id]);

  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const setB = (k: string, v: any) => setForm((f: any) => ({ ...f, initial_batch: { ...f.initial_batch, [k]: v } }));

  const save = async (allowDuplicate = false) => {
    if (!form.name.trim()) { toast('Le nom commercial est obligatoire.', 'error'); return; }
    if (form.sale_price === '' || Number(form.sale_price) <= 0) { toast('Le prix de vente doit être supérieur à 0.', 'error'); return; }
    if (form.purchase_price !== '' && Number(form.purchase_price) > Number(form.sale_price)) toast('Attention : le prix de vente est inférieur au prix d’achat.', 'info');
    const payload: any = {
      name: form.name, code: form.code, dci: form.dci, category_id: form.category_id || null, form: form.form, dosage: form.dosage,
      packaging_unit: form.packaging_unit, manufacturer: form.manufacturer, country: form.country,
      purchase_price: Number(form.purchase_price || 0), sale_price: Number(form.sale_price), min_stock: Number(form.min_stock || 0),
      supplier_id: form.supplier_id || null, description: form.description, active: form.active, allow_duplicate: allowDuplicate,
    };
    if (!isEdit) payload.initial_batch = { batch_number: form.initial_batch.batch_number, expiry_date: form.initial_batch.expiry_date, manufacture_date: form.initial_batch.manufacture_date || null, quantity: Number(form.initial_batch.quantity || 0) };
    setBusy(true);
    try {
      if (isEdit) await api.put(`/products/${product.id}`, payload); else await api.post('/products', payload);
      toast(isEdit ? 'Produit mis à jour.' : 'Produit créé avec succès.');
      onSaved();
    } catch (e: any) {
      if (e.code === 'DUPLICATE_PRODUCT' && !allowDuplicate && e.details?.duplicates?.length) setDupConfirm(e.details.duplicates);
      else toast(errMsg(e), 'error');
    } finally { setBusy(false); }
  };

  return (
    <>
      <Modal open={open} onClose={onClose} width={820} title={isEdit ? 'Modifier le produit' : 'Nouveau produit pharmaceutique'} subtitle={isEdit ? `${product.code} · ${product.name}` : 'Renseignez la fiche du médicament. Le code est généré automatiquement s’il est laissé vide.'}
        footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={() => save(false)} disabled={busy}>{busy && <Spinner size={15} />} {isEdit ? 'Enregistrer les modifications' : 'Créer le produit'}</button></>}>
        <div className="space-y-4">
          {dups.length > 0 && <div className="rounded-xl px-4 py-3 text-[12.5px] flex gap-2.5" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><b>Doublon probable détecté :</b> {dups.map((d) => `${d.name} (${d.code}) — ${d.reason}`).join(' ; ')}. Vous pourrez confirmer la création malgré tout.</div></div>}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2"><label className="label">Nom commercial *</label><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="ex. Paracétamol 500 mg" autoFocus /></div>
            <div><label className="label">Code produit</label><input className="input" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="Auto (MED-…)" /></div>
            <div><label className="label">DCI</label><input className="input" value={form.dci} onChange={(e) => set('dci', e.target.value)} placeholder="Dénomination commune internationale" /></div>
            <div><label className="label">Catégorie pharmaceutique</label><select className="select" value={form.category_id} onChange={(e) => set('category_id', e.target.value)}><option value="">— Non classé —</option>{meta.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label className="label">Forme pharmaceutique</label><input className="input" list="forms-list" value={form.form} onChange={(e) => set('form', e.target.value)} placeholder="Comprimé, sirop, gélule…" /><datalist id="forms-list">{meta.forms.map((f: string) => <option key={f} value={f} />)}</datalist></div>
            <div><label className="label">Dosage / concentration</label><input className="input" value={form.dosage} onChange={(e) => set('dosage', e.target.value)} placeholder="ex. 500 mg" /></div>
            <div><label className="label">Unité de conditionnement</label><input className="input" value={form.packaging_unit} onChange={(e) => set('packaging_unit', e.target.value)} placeholder="Boîte de 16, plaquette de 10…" /></div>
            <div><label className="label">Laboratoire fabricant</label><input className="input" list="labs-list" value={form.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} /><datalist id="labs-list">{meta.manufacturers.map((m: string) => <option key={m} value={m} />)}</datalist></div>
            <div><label className="label">Pays d’origine</label><input className="input" value={form.country} onChange={(e) => set('country', e.target.value)} placeholder="ex. RD Congo" /></div>
            <div><label className="label">Prix d’achat (CDF) *</label><input type="number" min={0} className="input" value={form.purchase_price} onChange={(e) => set('purchase_price', e.target.value)} /></div>
            <div><label className="label">Prix de vente (CDF) *</label><input type="number" min={1} className="input" value={form.sale_price} onChange={(e) => set('sale_price', e.target.value)} /></div>
            <div><label className="label">Seuil minimal de stock</label><input type="number" min={0} className="input" value={form.min_stock} onChange={(e) => set('min_stock', e.target.value)} /></div>
            <div className="sm:col-span-2"><label className="label">Fournisseur habituel</label><select className="select" value={form.supplier_id} onChange={(e) => set('supplier_id', e.target.value)}><option value="">— Aucun —</option>{meta.suppliers.filter((s: any) => s.active || String(s.id) === String(form.supplier_id)).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            {isEdit && <div className="flex items-end"><label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer pb-2.5"><input type="checkbox" checked={!!form.active} onChange={(e) => set('active', e.target.checked)} className="w-4 h-4 accent-[var(--brand)]" /> Produit actif (vendable)</label></div>}
            <div className="sm:col-span-3"><label className="label">Description complémentaire</label><textarea className="textarea" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Indications, posologie, précautions de conservation…" /></div>
          </div>

          {!isEdit && (
            <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="font-bold text-[13px] mb-0.5">Stock initial (facultatif)</div>
              <div className="muted text-[11.5px] mb-3">Pour rendre le produit immédiatement vendable, créez son premier lot. Sinon, le stock sera ajouté par un approvisionnement ou une entrée de stock.</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><label className="label">N° de lot</label><input className="input" value={form.initial_batch.batch_number} onChange={(e) => setB('batch_number', e.target.value)} placeholder="ex. L2501" /></div>
                <div><label className="label">Date d’expiration</label><input type="date" className="input" value={form.initial_batch.expiry_date} onChange={(e) => setB('expiry_date', e.target.value)} /></div>
                <div><label className="label">Date de fabrication</label><input type="date" className="input" value={form.initial_batch.manufacture_date} onChange={(e) => setB('manufacture_date', e.target.value)} /></div>
                <div><label className="label">Quantité initiale</label><input type="number" min={0} className="input" value={form.initial_batch.quantity} onChange={(e) => setB('quantity', e.target.value)} placeholder="0" /></div>
              </div>
            </div>
          )}
        </div>
      </Modal>

      <Confirm open={!!dupConfirm} title="Doublon probable détecté" message={<><p className="m-0 mb-2">Un produit similaire existe déjà :</p><ul className="m-0 pl-5 space-y-1">{dupConfirm?.map((d: any) => <li key={d.id}><b>{d.name}</b> ({d.code}) — {d.reason}</li>)}</ul><p className="mt-2 mb-0">Souhaitez-vous vraiment enregistrer ce produit malgré tout ?</p></>} confirmLabel="Enregistrer malgré tout" loading={busy} onClose={() => setDupConfirm(null)} onConfirm={() => { setDupConfirm(null); save(true); }} />
    </>
  );
}

// ============================ CATÉGORIES =============================
function CategoriesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { const r = await api.get('/products/categories'); setItems(r.items); } catch (e) { toast(errMsg(e), 'error'); } }, [toast]);
  useEffect(() => { if (open) { load(); setName(''); } }, [open, load]);
  const add = async () => {
    if (!name.trim()) { toast('Saisissez le nom de la catégorie.', 'error'); return; }
    setBusy(true);
    try { await api.post('/products/categories', { name: name.trim() }); setName(''); toast('Catégorie ajoutée.'); load(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const del = async (c: any) => {
    if (!window.confirm(`Supprimer la catégorie « ${c.name} » ?`)) return;
    try { await api.del(`/products/categories/${c.id}`); toast('Catégorie supprimée.'); load(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Catégories pharmaceutiques" subtitle="Classez vos produits par famille thérapeutique." width={560} footer={<button className="btn btn-secondary" onClick={onClose}>Fermer</button>}>
      <div className="flex gap-2 mb-4"><input className="input" placeholder="Nouvelle catégorie (ex. Antiviraux)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} /><button className="btn btn-primary" onClick={add} disabled={busy}><Plus size={15} /> Ajouter</button></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>Catégorie</th><th className="right">Produits</th><th className="right">Action</th></tr></thead><tbody>
        {items.map((c) => <tr key={c.id}><td className="font-semibold">{c.name}</td><td className="num">{c.product_count}</td><td className="right"><button className="btn btn-ghost btn-sm" onClick={() => del(c)} title="Supprimer"><Trash2 size={14} /></button></td></tr>)}
      </tbody></table></div>
    </Modal>
  );
}

// ============================ IMPORT CSV =============================
function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState('');
  const [updateExisting, setUpdateExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setRows([]); setFileName(''); setResult(null); setUpdateExisting(false); } }, [open]);
  const onFile = async (f: File | null) => {
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) { toast('Choisissez un fichier CSV (.csv).', 'error'); return; }
    const text = await f.text();
    const parsed = parseCSV(text);
    setRows(parsed); setFileName(f.name); setResult(null);
    if (!parsed.length) toast('Aucune ligne de données détectée. Vérifiez le séparateur (;) et l’en-tête.', 'error');
  };
  const run = async () => {
    if (!rows.length) { toast('Aucune donnée à importer.', 'error'); return; }
    setBusy(true);
    try { const r = await api.post('/products/import', { rows, update_existing: updateExisting }); setResult(r); toast(`Import terminé : ${r.created} créé(s), ${r.updated} mis à jour, ${r.skipped} ignoré(s).`, r.skipped ? 'info' : 'success'); if (r.created || r.updated) onDone(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Importer le catalogue (CSV)" subtitle="Fichier séparé par des points-virgules, encodage UTF-8, une ligne d’en-tête." width={640}
      footer={<><button className="btn btn-secondary" onClick={() => openApiFile('/products/template', {}, false)}><Download size={15} /> Télécharger le modèle</button><span className="flex-1" /><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Fermer</button><button className="btn btn-primary" onClick={run} disabled={busy || !rows.length}>{busy && <Spinner size={15} />} Importer {rows.length ? `${rows.length} ligne(s)` : ''}</button></>}>
      <div className="space-y-4">
        <div className="rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer hover:border-[var(--brand)] transition" style={{ borderColor: 'var(--border-strong)' }} onClick={() => fileRef.current?.click()}>
          <Upload size={24} className="mx-auto muted" />
          <div className="font-bold text-[13.5px] mt-2">{fileName || 'Cliquez pour choisir un fichier CSV'}</div>
          <div className="muted text-[11.5px] mt-1">{rows.length ? `${rows.length} ligne(s) prête(s) à importer` : 'Colonnes : code;nom;dci;categorie;forme;dosage;unite;laboratoire;pays;prix_achat;prix_vente;seuil_min;fournisseur;description;actif;quantite_initiale;lot;date_expiration;date_fabrication'}</div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
        </div>
        <label className="flex items-start gap-2.5 text-[12.5px] cursor-pointer"><input type="checkbox" className="mt-0.5 w-4 h-4 accent-[var(--brand)]" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} /><span><b>Mettre à jour les produits existants</b> (même code ou doublon probable : nom identique, ou même DCI + dosage + forme). Sinon, les doublons sont ignorés et signalés.</span></label>
        {result && (
          <div className="rounded-xl p-4 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <div className="flex flex-wrap gap-2 mb-2"><Badge tone="green">{result.created} créé(s)</Badge><Badge tone="blue">{result.updated} mis à jour</Badge><Badge tone={result.skipped ? 'amber' : 'slate'}>{result.skipped} ignoré(s)</Badge></div>
            {result.errors?.length > 0 && <div className="max-h-[180px] overflow-y-auto space-y-1">{result.errors.map((er: any, i: number) => <div key={i}><b>Ligne {er.row} :</b> {er.message}</div>)}</div>}
          </div>
        )}
        <div className="muted text-[11.5px]">Les catégories et fournisseurs inconnus sont créés automatiquement. Un lot initial n’est créé que si les colonnes quantité, lot et date d’expiration (JJ/MM/AAAA) sont remplies.</div>
      </div>
    </Modal>
  );
}
