import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownUp, ArrowUpRight, ClipboardList, PackagePlus, Search, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, PageHead, Spinner, useAuth, useToast } from '../lib';

const TABS = [
  { key: 'lots', label: 'Lots en stock' }, { key: 'alerts', label: 'Alertes de stock' }, { key: 'movements', label: 'Mouvements' },
  { key: 'adjustments', label: 'Ajustements & pertes' }, { key: 'inventories', label: 'Inventaires physiques' },
];
const MOVEMENT_LABELS: Record<string, string> = { purchase: 'Réception achat', sale: 'Vente', return: 'Retour client', cancellation: 'Annulation vente', adjustment: 'Ajustement', inventory: 'Inventaire', loss: 'Perte / casse / péremption', entry: 'Entrée manuelle', initial: 'Stock initial' };
const ADJ_LABELS: Record<string, string> = { increase: 'Augmentation', decrease: 'Diminution', loss: 'Perte', damage: 'Produit endommagé', expired: 'Produit expiré', inventory: 'Écart d’inventaire' };

export default function Stock() {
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
    try { setOverview(await api.get('/stock/overview')); } catch (e) { toast(errMsg(e), 'error'); }
  }, [toast]);
  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'lots') setBatches((await api.get('/stock/batches', { search, status: batchStatus })).items);
      else if (tab === 'alerts') setAlerts(await api.get('/stock/alerts'));
      else if (tab === 'movements') setMovements((await api.get('/stock/movements', { search, type: mvType, limit: 400 })).items);
      else if (tab === 'adjustments') setAdjustments((await api.get('/stock/adjustments', { limit: 200 })).items);
      else if (tab === 'inventories') setInventories((await api.get('/stock/inventories')).items);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [tab, search, batchStatus, mvType, toast]);

  const loadAll = useCallback(() => { loadOverview(); loadTab(); }, [loadOverview, loadTab]);
  useEffect(() => { loadOverview(); api.get('/products', { status: 'active' }).then((r) => setProducts(r.items)).catch(() => {}); }, [loadOverview]);
  useEffect(() => { const t = setTimeout(loadTab, 220); return () => clearTimeout(t); }, [loadTab]);
  useEffect(() => { const t = searchParams.get('tab'); if (t && TABS.some((x) => x.key === t)) { setTab(t); setBatchStatus(''); } if (t === 'expiring') { setTab('lots'); setBatchStatus('expiring'); } if (t === 'expired') { setTab('lots'); setBatchStatus('expired'); } }, [searchParams]);

  const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); setSearch(''); };
  const expiringOnly = searchParams.get('tab') === 'expiring' || searchParams.get('tab') === 'expired';

  return (
    <div>
      <PageHead title="Stocks & inventaires" sub="Lots, péremptions, mouvements, pertes et comptages physiques — méthode FEFO appliquée aux ventes.">
        {can('stock.adjust') && <button className="btn btn-secondary btn-sm" onClick={() => setAdjOpen(true)}><SlidersHorizontal size={15} /> Ajustement / perte</button>}
        {can('stock.adjust') && <button className="btn btn-primary btn-sm" onClick={() => setEntryOpen(true)}><PackagePlus size={15} /> Entrée de stock</button>}
      </PageHead>

      {overview && (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-4">
          <Ov label="Valeur d’achat du stock" value={fmtCDF(overview.purchase_value)} />
          <Ov label="Valeur de vente" value={fmtCDF(overview.sale_value)} />
          <Ov label="Unités en stock" value={fmtNum(overview.units)} />
          <Ov label="Lots actifs" value={fmtNum(overview.batches)} />
          <Ov label="Stock faible" value={fmtNum(overview.low_stock)} tone="amber" />
          <Ov label="Ruptures" value={fmtNum(overview.out_of_stock)} tone="red" />
          <Ov label={`Expire < ${overview.expiry_alert_days} j / expirés`} value={`${overview.expiring_batches} / ${overview.expired_batches}`} tone="amber" />
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 mb-4">{TABS.map((t) => <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => changeTab(t.key)}>{t.label}</button>)}</div>

      {tab === 'lots' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap gap-3 items-end border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="relative flex-1 min-w-[220px]"><label className="label">Rechercher un lot / produit</label><Search size={15} className="absolute left-3 bottom-[11px] muted" /><input className="input pl-9" placeholder="Nom, code, DCI ou n° de lot…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div><label className="label">État du lot</label><select className="select" value={batchStatus} onChange={(e) => setBatchStatus(e.target.value)}><option value="">Tous les lots en stock</option><option value="sellable">Vendables (non expirés)</option><option value="ok">OK (expiration lointaine)</option><option value="expiring">Expiration proche</option><option value="expired">Expirés</option></select></div>
          </div>
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Produit</th><th>N° de lot</th><th>Expiration</th><th className="right">Jours restants</th><th className="right">Quantité restante</th><th className="right">Prix achat</th><th className="right">Valeur</th><th>État</th><th>Fournisseur</th></tr></thead>
            <tbody>{!loading && batches.map((b) => (
              <tr key={b.id}>
                <td><div className="font-semibold">{b.product_name}</div><div className="muted text-[11px]">{b.product_code} · {b.category_name || 'Sans catégorie'}</div></td>
                <td className="font-bold">{b.batch_number}</td><td>{fmtDate(b.expiry_date)}</td>
                <td className="num" style={{ color: b.days_to_expiry < 0 ? 'var(--red)' : b.days_to_expiry <= 90 ? 'var(--amber)' : undefined }}>{b.days_to_expiry < 0 ? `Expiré (${Math.abs(b.days_to_expiry)} j)` : `${b.days_to_expiry} j`}</td>
                <td className="num font-bold">{b.quantity_remaining}</td><td className="num">{fmtNum(b.purchase_price)}</td><td className="num font-semibold">{fmtCDF(b.stock_value)}</td>
                <td>{b.status === 'expired' ? <Badge tone="red">Expiré — invendable</Badge> : b.status === 'expiring' ? <Badge tone="amber">Expire bientôt</Badge> : <Badge tone="green">OK</Badge>}</td>
                <td className="text-[12px]">{b.supplier_name || '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {loading && <Loader />}
          {!loading && batches.length === 0 && <Empty icon={Search} title="Aucun lot trouvé" text="Modifiez le filtre ou enregistrez une entrée de stock." />}
        </div>
      )}

      {tab === 'alerts' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="card overflow-hidden"><div className="px-5 py-4 font-extrabold text-[14.5px] flex items-center gap-2"><TriangleAlert size={16} style={{ color: 'var(--red)' }} /> Ruptures de stock <Badge tone="red">{alerts.out_of_stock.length}</Badge></div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Produit</th><th>Catégorie</th><th className="right">Seuil min.</th><th>Fournisseur</th></tr></thead><tbody>{alerts.out_of_stock.map((p: any) => <tr key={p.id}><td><div className="font-semibold">{p.name}</div><div className="muted text-[11px]">{p.code}</div></td><td className="text-[12px]">{p.category_name || '—'}</td><td className="num">{p.min_stock}</td><td className="text-[12px]">{p.supplier_name || '—'}</td></tr>)}</tbody></table></div>
            {alerts.out_of_stock.length === 0 && <Empty icon={TriangleAlert} title="Aucune rupture" text="Tous les produits actifs ont du stock vendable." />}
          </div>
          <div className="card overflow-hidden"><div className="px-5 py-4 font-extrabold text-[14.5px] flex items-center gap-2"><TriangleAlert size={16} style={{ color: 'var(--amber)' }} /> Stock faible (sous le seuil) <Badge tone="amber">{alerts.low_stock.length}</Badge></div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Produit</th><th className="right">Stock total</th><th className="right">Vendable</th><th className="right">Seuil min.</th><th>Fournisseur</th></tr></thead><tbody>{alerts.low_stock.map((p: any) => <tr key={p.id}><td><div className="font-semibold">{p.name}</div><div className="muted text-[11px]">{p.code}</div></td><td className="num">{p.quantity}</td><td className="num font-bold" style={{ color: 'var(--amber)' }}>{p.sellable}</td><td className="num">{p.min_stock}</td><td className="text-[12px]">{p.supplier_name || '—'}</td></tr>)}</tbody></table></div>
            {alerts.low_stock.length === 0 && <Empty icon={TriangleAlert} title="Aucun stock faible" />}
          </div>
          {expiringOnly && <div className="lg:col-span-2"><button className="btn btn-secondary btn-sm" onClick={() => { setSearchParams({ tab: 'lots' }); setTab('lots'); }}>Voir aussi les lots expirés / proches de l’expiration</button></div>}
        </div>
      )}

      {tab === 'movements' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap gap-3 items-end border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="relative flex-1 min-w-[220px]"><label className="label">Recherche</label><Search size={15} className="absolute left-3 bottom-[11px] muted" /><input className="input pl-9" placeholder="Produit, lot, motif…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div><label className="label">Type de mouvement</label><select className="select" value={mvType} onChange={(e) => setMvType(e.target.value)}><option value="">Tous</option>{Object.entries(MOVEMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Produit</th><th>Lot</th><th>Type</th><th className="right">Quantité</th><th className="right">Valeur</th><th>Utilisateur</th><th>Motif / référence</th></tr></thead>
            <tbody>{!loading && movements.map((m) => <tr key={m.id}><td className="whitespace-nowrap text-[12px]">{fmtDateTime(m.created_at)}</td><td><div className="font-semibold">{m.product_name}</div><div className="muted text-[11px]">{m.product_code}</div></td><td className="text-[12px]">{m.batch_number || '—'}</td><td><Badge tone={m.quantity > 0 ? 'green' : m.type === 'sale' ? 'blue' : 'amber'}>{MOVEMENT_LABELS[m.type] ?? m.type}</Badge></td><td className="num font-extrabold" style={{ color: m.quantity > 0 ? 'var(--green)' : 'var(--red)' }}>{m.quantity > 0 ? '+' : ''}{m.quantity}</td><td className="num">{fmtNum(Math.abs(m.quantity) * m.unit_cost)}</td><td className="text-[12px]">{m.user_name || 'Système'}</td><td className="text-[12px] max-w-[320px] truncate" title={m.reason}>{m.reason}</td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && movements.length === 0 && <Empty icon={ArrowDownUp} title="Aucun mouvement" text="Les entrées, ventes, retours et ajustements apparaissent ici automatiquement." />}
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Référence</th><th>Date</th><th>Produit</th><th>Lot</th><th>Type</th><th className="right">Quantité</th><th className="right">Valeur</th><th>Motif</th><th>Agent</th></tr></thead>
            <tbody>{!loading && adjustments.map((a) => <tr key={a.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{a.reference}</td><td className="text-[12px] whitespace-nowrap">{fmtDateTime(a.created_at)}</td><td>{a.product_name}<div className="muted text-[11px]">{a.product_code}</div></td><td className="text-[12px]">{a.batch_number || '—'}</td><td><Badge tone={['increase'].includes(a.type) ? 'green' : a.type === 'inventory' ? 'blue' : 'amber'}>{ADJ_LABELS[a.type] ?? a.type}</Badge></td><td className="num font-bold">{a.quantity}</td><td className="num">{fmtCDF(a.quantity * a.unit_cost)}</td><td className="text-[12px] max-w-[280px]">{a.reason}</td><td className="text-[12px]">{a.user_name || '—'}</td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && adjustments.length === 0 && <Empty icon={SlidersHorizontal} title="Aucun ajustement" text="Les pertes, produits endommagés et écarts d’inventaire sont tracés ici." />}
        </div>
      )}

      {tab === 'inventories' && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
            <div><div className="font-extrabold text-[14.5px]">Inventaires physiques</div><div className="muted text-[12px]">Comptez les quantités réelles ; les écarts sont ajustés et tracés à la clôture.</div></div>
            {can('stock.inventory') && <button className="btn btn-primary btn-sm" onClick={async () => { try { const r = await api.post('/stock/inventories', {}); toast('Inventaire démarré. Saisissez les quantités comptées.'); setInvId(r.id); loadTab(); } catch (e) { const er: any = e; if (er.code === 'INVENTORY_OPEN' && er.details?.id) { setInvId(er.details.id); toast('Un inventaire est déjà en cours : il a été ouvert.', 'info'); } else toast(errMsg(e), 'error'); } }}><ClipboardList size={15} /> Démarrer un inventaire</button>}
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Référence</th><th>Début</th><th>Clôture</th><th>Agent</th><th className="right">Lignes</th><th className="right">Écarts</th><th>Statut</th><th className="right">Action</th></tr></thead>
            <tbody>{!loading && inventories.map((i) => <tr key={i.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{i.reference}</td><td className="text-[12px]">{fmtDateTime(i.started_at)}</td><td className="text-[12px]">{i.completed_at ? fmtDateTime(i.completed_at) : '—'}</td><td className="text-[12px]">{i.started_by_name || '—'}</td><td className="num">{i.item_count}</td><td className="num">{i.gap_count}</td><td>{i.status === 'completed' ? <Badge tone="green">Clôturé</Badge> : i.status === 'cancelled' ? <Badge tone="slate">Annulé</Badge> : <Badge tone="amber">En cours</Badge>}</td><td className="right"><button className="btn btn-secondary btn-sm" onClick={() => setInvId(i.id)}>{i.status === 'in_progress' && can('stock.inventory') ? 'Saisir / clôturer' : 'Consulter'}</button></td></tr>)}</tbody></table></div>
          {loading && <Loader />}{!loading && inventories.length === 0 && <Empty icon={ClipboardList} title="Aucun inventaire" text="Démarrez un inventaire physique pour comparer le stock théorique au stock réel." />}
        </div>
      )}

      <EntryModal open={entryOpen} onClose={() => setEntryOpen(false)} products={products} onSaved={() => { setEntryOpen(false); loadAll(); }} />
      <AdjustModal open={adjOpen} onClose={() => setAdjOpen(false)} products={products} onSaved={() => { setAdjOpen(false); loadAll(); }} />
      <InventoryModal invId={invId} onClose={() => setInvId(null)} onChanged={() => { loadTab(); loadOverview(); }} />
    </div>
  );
}

function Ov({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'red' }) {
  return <div className="card px-4 py-3"><div className="kpi-label">{label}</div><div className="text-[16.5px] font-extrabold tabular-nums mt-1" style={{ color: tone === 'red' ? 'var(--red)' : tone === 'amber' ? 'var(--amber)' : undefined }}>{value}</div></div>;
}

function EntryModal({ open, onClose, products, onSaved }: { open: boolean; onClose: () => void; products: any[]; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({ product_id: '', batch_number: '', expiry_date: '', manufacture_date: '', quantity: '', purchase_price: '', reason: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ product_id: '', batch_number: '', expiry_date: '', manufacture_date: '', quantity: '', purchase_price: '', reason: '' }); }, [open]);
  const selected = products.find((p) => String(p.id) === String(f.product_id));
  const submit = async () => {
    if (!f.product_id || !f.batch_number.trim() || !f.expiry_date || !Number(f.quantity)) { toast('Produit, n° de lot, date d’expiration et quantité sont obligatoires.', 'error'); return; }
    if (f.expiry_date < new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kinshasa' })) { toast('La date d’expiration doit être future.', 'error'); return; }
    setBusy(true);
    try { await api.post('/stock/batches', { product_id: Number(f.product_id), batch_number: f.batch_number.trim(), expiry_date: f.expiry_date, manufacture_date: f.manufacture_date || null, quantity: Number(f.quantity), purchase_price: f.purchase_price === '' ? undefined : Number(f.purchase_price), reason: f.reason }); toast('Entrée de stock enregistrée dans le lot.'); onSaved(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Entrée de stock manuelle" subtitle="Ajoutez un lot (ou complétez un lot existant) sans commande fournisseur." width={600}
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Enregistrer l’entrée</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">Produit *</label><select className="select" value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value, purchase_price: '' })}><option value="">— Choisir un produit —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
        <div><label className="label">N° de lot *</label><input className="input" value={f.batch_number} onChange={(e) => setF({ ...f, batch_number: e.target.value })} placeholder="ex. L2502" /></div>
        <div><label className="label">Quantité reçue *</label><input type="number" min={1} className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></div>
        <div><label className="label">Date d’expiration *</label><input type="date" className="input" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} /></div>
        <div><label className="label">Date de fabrication</label><input type="date" className="input" value={f.manufacture_date} onChange={(e) => setF({ ...f, manufacture_date: e.target.value })} /></div>
        <div><label className="label">Prix d’achat unitaire (CDF)</label><input type="number" min={0} className="input" value={f.purchase_price} onChange={(e) => setF({ ...f, purchase_price: e.target.value })} placeholder={selected ? String(selected.purchase_price) : 'Prix habituel du produit'} /></div>
        <div><label className="label">Motif / origine</label><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="ex. Don, retour fournisseur, reliquat…" /></div>
      </div>
    </Modal>
  );
}

function AdjustModal({ open, onClose, products, onSaved }: { open: boolean; onClose: () => void; products: any[]; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({ product_id: '', batch_id: '', type: 'loss', quantity: '', reason: '' });
  const [batches, setBatches] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF({ product_id: '', batch_id: '', type: 'loss', quantity: '', reason: '' }); setBatches([]); } }, [open]);
  const pickProduct = async (id: string) => {
    setF({ ...f, product_id: id, batch_id: '' });
    if (!id) { setBatches([]); return; }
    try { const d = await api.get(`/products/${id}`); setBatches(d.batches.filter((b: any) => b.quantity_remaining > 0)); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const submit = async () => {
    if (!f.product_id || !f.batch_id || !Number(f.quantity) || !f.reason.trim()) { toast('Produit, lot, quantité et motif sont obligatoires.', 'error'); return; }
    setBusy(true);
    try { const r = await api.post('/stock/adjustments', { product_id: Number(f.product_id), batch_id: Number(f.batch_id), type: f.type, quantity: Number(f.quantity), reason: f.reason }); toast(`Ajustement ${r.reference} enregistré (${fmtCDF(r.value)}).`); onSaved(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Ajustement de stock / perte" subtitle="Augmentation, diminution, perte, produit endommagé ou périmé — chaque opération est tracée." width={580}
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Enregistrer l’ajustement</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">Produit *</label><select className="select" value={f.product_id} onChange={(e) => pickProduct(e.target.value)}><option value="">— Choisir —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
        <div><label className="label">Lot concerné *</label><select className="select" value={f.batch_id} onChange={(e) => setF({ ...f, batch_id: e.target.value })} disabled={!f.product_id}><option value="">{f.product_id ? (batches.length ? '— Choisir un lot —' : 'Aucun lot en stock') : 'Choisissez d’abord un produit'}</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.batch_number} · exp. {fmtDate(b.expiry_date)} · {b.quantity_remaining} restant(s)</option>)}</select></div>
        <div><label className="label">Type d’ajustement *</label><select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="loss">Perte</option><option value="damage">Produit endommagé</option><option value="expired">Produit expiré (retrait)</option><option value="decrease">Diminution manuelle</option><option value="increase">Augmentation manuelle</option></select></div>
        <div><label className="label">Quantité (unités) *</label><input type="number" min={1} className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></div>
        <div className="sm:col-span-2"><label className="label">Motif détaillé *</label><textarea className="textarea" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="ex. 3 plaquettes écrasées lors du rangement, flacon cassé, erreur de comptage…" /></div>
      </div>
    </Modal>
  );
}

function InventoryModal({ invId, onClose, onChanged }: { invId: number | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [inv, setInv] = useState<any>(null);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const editable = inv?.status === 'in_progress' && can('stock.inventory');
  const load = useCallback(async () => {
    if (!invId) return;
    setLoading(true);
    try {
      const d = await api.get(`/stock/inventories/${invId}`);
      setInv(d);
      setCounts(Object.fromEntries(d.items.map((i: any) => [i.id, i.counted_qty === null || i.counted_qty === undefined ? '' : String(i.counted_qty)])));
    } catch (e) { toast(errMsg(e), 'error'); onClose(); } finally { setLoading(false); }
  }, [invId, toast, onClose]);
  useEffect(() => { if (invId) { setInv(null); load(); } }, [invId, load]);
  if (!invId) return null;
  const items = inv?.items ?? [];
  const countGaps = items.filter((i: any) => counts[i.id] !== '' && counts[i.id] !== undefined && Number(counts[i.id]) !== i.theoretical_qty).length;
  const save = async (): Promise<boolean> => {
    const payload = { items: items.map((i: any) => ({ id: i.id, counted_qty: counts[i.id] === '' || counts[i.id] === undefined ? null : Number(counts[i.id]) })) };
    await api.put(`/stock/inventories/${invId}/items`, payload);
    return true;
  };
  const saveOnly = async () => {
    setBusy(true);
    try { await save(); toast('Comptages enregistrés. Vous pouvez poursuivre l’inventaire plus tard.'); await load(); onChanged(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const complete = async () => {
    if (!window.confirm('Clôturer l’inventaire ? Les écarts seront ajustés définitivement dans les stocks.')) return;
    setBusy(true);
    try { await save(); const r = await api.post(`/stock/inventories/${invId}/complete`); toast(`Inventaire ${r.reference} clôturé : ${r.gaps} écart(s), ${r.adjustments} ajustement(s).`); await load(); onChanged(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const cancelInv = async () => {
    if (!window.confirm('Annuler cet inventaire en cours ? Aucun comptage ne sera appliqué.')) return;
    setBusy(true);
    try { await api.post(`/stock/inventories/${invId}/cancel`); toast('Inventaire annulé.'); onChanged(); onClose(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!invId} onClose={onClose} width={960} title={inv ? `Inventaire ${inv.reference}` : 'Inventaire'} subtitle={inv ? `${inv.status === 'in_progress' ? 'En cours — saisissez les quantités réellement comptées' : inv.status === 'completed' ? 'Clôturé' : 'Annulé'} · ${items.length} ligne(s)` : undefined}
      footer={<>
        {editable && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} disabled={busy} onClick={cancelInv}>Annuler l’inventaire</button>}
        <span className="flex-1" />
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Fermer</button>
        {editable && <button className="btn btn-secondary" onClick={saveOnly} disabled={busy}>Enregistrer le brouillon</button>}
        {editable && <button className="btn btn-primary" onClick={complete} disabled={busy}>{busy && <Spinner size={15} />} Clôturer et ajuster ({countGaps} écart{countGaps > 1 ? 's' : ''})</button>}
      </>}>
      {loading || !inv ? <Loader /> : (
        <div className="table-wrap max-h-[58vh] overflow-y-auto">
          <table className="table">
            <thead className="sticky top-0"><tr><th>Produit</th><th>Lot / Expiration</th><th className="right">Théorique</th><th style={{ width: 120 }}>Quantité comptée</th><th className="right">Écart</th><th className="right">Valeur écart</th></tr></thead>
            <tbody>{items.map((i: any) => {
              const raw = counts[i.id]; const val = raw === '' || raw === undefined ? null : Number(raw);
              const diff = val === null ? null : val - i.theoretical_qty;
              return (
                <tr key={i.id}>
                  <td><div className="font-semibold">{i.product_name}</div><div className="muted text-[11px]">{i.product_code}</div></td>
                  <td className="text-[12px]"><span className="font-semibold">{i.batch_number}</span><div className="muted">Exp. {fmtDate(i.expiry_date)}</div></td>
                  <td className="num font-bold">{i.theoretical_qty}</td>
                  <td>{editable ? <input type="number" min={0} className="input !py-1.5" value={raw ?? ''} placeholder="—" onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })} /> : <span className="font-semibold">{i.counted_qty ?? 'Non compté'}</span>}</td>
                  <td className="num font-extrabold" style={{ color: diff === null ? 'var(--muted)' : diff === 0 ? 'var(--green)' : diff > 0 ? 'var(--blue)' : 'var(--red)' }}>{diff === null ? '—' : diff > 0 ? `+${diff}` : diff}</td>
                  <td className="num">{diff === null || diff === 0 ? '—' : fmtCDF(diff * i.unit_cost)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
