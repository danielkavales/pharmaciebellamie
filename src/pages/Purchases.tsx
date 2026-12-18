import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, Building2, CheckCircle2, Eye, PackageCheck, Pencil, Plus, Receipt, Send, Trash2, Truck, Wallet } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, PageHead, PAYMENT_LABELS, PURCHASE_STATUS, Spinner, todayISO, useAuth, useToast } from '../lib';

// ============================ PAGE APPROVISIONNEMENTS ================
export default function Purchases() {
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
    try { setItems((await api.get('/purchases', filters)).items); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [filters, toast]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { const open = searchParams.get('open'); if (open) setOpenId(Number(open)); }, [searchParams]);
  const closeDetail = () => { setOpenId(null); if (searchParams.get('open')) setSearchParams({}); };

  return (
    <div>
      <PageHead title="Commandes & approvisionnements" sub="Commandes fournisseurs, réceptions avec numéros de lots et dates d’expiration, paiements et dettes.">
        {can('purchases.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditId(null); setOrderOpen(true); }}><Plus size={15} /> Nouvelle commande</button>}
      </PageHead>
      <div className="card card-pad mb-4">
        <div className="grid md:grid-cols-4 gap-3 items-end">
          <div className="md:col-span-2"><label className="label">Recherche</label><input className="input" placeholder="Référence de commande, fournisseur, note…" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} /></div>
          <div><label className="label">Statut</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="">Tous les statuts</option>{Object.entries(PURCHASE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
          <div className="flex gap-2"><button className="btn btn-secondary btn-sm" onClick={() => setFilters({ search: '', status: 'ordered' })}>En attente</button><button className="btn btn-ghost btn-sm" onClick={() => setFilters({ search: '', status: '' })}>Tout</button></div>
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>Référence</th><th>Date commande</th><th>Fournisseur</th><th>Arrivée prévue</th><th className="right">Lignes</th><th className="right">Montant</th><th className="right">Payé</th><th className="right">Solde dû</th><th>Statut</th><th className="right">Actions</th></tr></thead>
          <tbody>{!loading && items.map((p) => {
            const st = PURCHASE_STATUS[p.status] ?? { label: p.status, tone: 'slate' as const };
            return (
              <tr key={p.id}>
                <td><div className="font-bold" style={{ color: 'var(--brand)' }}>{p.reference}</div><div className="muted text-[11px]">Créée par {p.created_by_name || '—'}</div></td>
                <td>{fmtDate(p.order_date)}</td><td className="font-semibold">{p.supplier_name}</td><td>{p.expected_date ? fmtDate(p.expected_date) : '—'}</td>
                <td className="num">{p.item_count}</td><td className="num font-bold">{fmtCDF(p.total_amount)}</td><td className="num">{fmtCDF(p.amount_paid)}</td><td className="num font-bold" style={{ color: p.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(p.balance)}</td>
                <td><Badge tone={st.tone}>{st.label}</Badge></td>
                <td className="right"><button className="btn btn-secondary btn-sm" onClick={() => setOpenId(p.id)}><Eye size={13} /> Ouvrir</button></td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {loading && <Loader />}{!loading && items.length === 0 && <Empty icon={Truck} title="Aucune commande" text="Créez une commande d’achat pour réapprovisionner votre officine." action={can('purchases.manage') ? <button className="btn btn-primary btn-sm" onClick={() => { setEditId(null); setOrderOpen(true); }}><Plus size={14} /> Nouvelle commande</button> : undefined} />}
      </div>
      <PurchaseDetailModal purchaseId={openId} onClose={closeDetail} onChanged={load} onEdit={(id) => { closeDetail(); setEditId(id); setOrderOpen(true); }} />
      <OrderModal open={orderOpen} orderId={editId} onClose={() => setOrderOpen(false)} onSaved={() => { setOrderOpen(false); load(); }} />
    </div>
  );
}

// ============================ FORMULAIRE COMMANDE ====================
function OrderModal({ open, orderId, onClose, onSaved }: { open: boolean; orderId: number | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [f, setF] = useState<any>({ supplier_id: '', order_date: todayISO(), expected_date: '', notes: '', status: 'draft' });
  const [lines, setLines] = useState<any[]>([{ product_id: '', quantity: '', unit_cost: '' }]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    api.get('/suppliers', { status: 'active' }).then((r) => setSuppliers(r.items)).catch(() => {});
    api.get('/products', { status: 'active' }).then((r) => setProducts(r.items)).catch(() => {});
    if (orderId) {
      setLoading(true);
      api.get(`/purchases/${orderId}`).then((d) => {
        setF({ supplier_id: String(d.supplier_id), order_date: d.order_date, expected_date: d.expected_date || '', notes: d.notes || '', status: d.status });
        setLines(d.items.map((i: any) => ({ product_id: String(i.product_id), quantity: String(i.quantity_ordered), unit_cost: String(i.unit_cost) })));
      }).catch((e) => { toast(errMsg(e), 'error'); onClose(); }).finally(() => setLoading(false));
    } else { setF({ supplier_id: '', order_date: todayISO(), expected_date: '', notes: '', status: 'draft' }); setLines([{ product_id: '', quantity: '', unit_cost: '' }]); }
  }, [open, orderId, toast, onClose]);

  const setLine = (idx: number, patch: any) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const pickProduct = (idx: number, pid: string) => {
    const p = products.find((x) => String(x.id) === pid);
    setLine(idx, { product_id: pid, unit_cost: p ? String(p.purchase_price) : '' });
  };
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0), 0);

  const submit = async (sendNow: boolean) => {
    if (!f.supplier_id) { toast('Choisissez un fournisseur.', 'error'); return; }
    const valid = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
    if (!valid.length) { toast('Ajoutez au moins un produit avec une quantité positive.', 'error'); return; }
    if (valid.some((l) => !Number.isInteger(Number(l.quantity)) || !Number.isInteger(Number(l.unit_cost)) || Number(l.unit_cost) < 0)) { toast('Quantités et prix d’achat doivent être des entiers positifs.', 'error'); return; }
    const payload: any = { supplier_id: Number(f.supplier_id), order_date: f.order_date || todayISO(), expected_date: f.expected_date || null, notes: f.notes, status: orderId ? f.status : sendNow ? 'ordered' : 'draft', items: valid.map((l) => ({ product_id: Number(l.product_id), quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) })) };
    setBusy(true);
    try {
      if (orderId) { await api.put(`/purchases/${orderId}`, payload); if (sendNow && f.status === 'draft') await api.post(`/purchases/${orderId}/send`); toast('Commande mise à jour.'); }
      else { await api.post('/purchases', payload); toast(sendNow ? 'Commande créée et envoyée au fournisseur.' : 'Commande enregistrée en brouillon.'); }
      onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} width={900} title={orderId ? 'Modifier la commande' : 'Nouvelle commande d’achat'} subtitle="Saisissez les produits, quantités et prix d’achat. Vous pourrez réceptionner partiellement ou totalement."
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><span className="flex-1" /><button className="btn btn-soft" onClick={() => submit(false)} disabled={busy || loading}>{busy && <Spinner size={15} />} Enregistrer en brouillon</button><button className="btn btn-primary" onClick={() => submit(true)} disabled={busy || loading}><Send size={15} /> {orderId && f.status !== 'draft' ? 'Enregistrer les modifications' : 'Enregistrer et envoyer'}</button></>}>
      {loading ? <Loader /> : (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className="label">Fournisseur *</label><select className="select" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">— Choisir —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label className="label">Date de commande</label><input type="date" className="input" value={f.order_date} onChange={(e) => setF({ ...f, order_date: e.target.value })} /></div>
            <div><label className="label">Arrivée prévue</label><input type="date" className="input" value={f.expected_date} onChange={(e) => setF({ ...f, expected_date: e.target.value })} /></div>
          </div>
          <div className="rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
            <table className="table"><thead><tr><th>Produit</th><th style={{ width: 110 }}>Quantité</th><th style={{ width: 140 }}>Prix d’achat (CDF)</th><th className="right">Sous-total</th><th style={{ width: 46 }} /></tr></thead>
              <tbody>{lines.map((l, idx) => (
                <tr key={idx}>
                  <td><select className="select !py-1.5" value={l.product_id} onChange={(e) => pickProduct(idx, e.target.value)}><option value="">— Choisir un produit —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></td>
                  <td><input type="number" min={1} className="input !py-1.5" value={l.quantity} onChange={(e) => setLine(idx, { quantity: e.target.value })} /></td>
                  <td><input type="number" min={0} className="input !py-1.5" value={l.unit_cost} onChange={(e) => setLine(idx, { unit_cost: e.target.value })} /></td>
                  <td className="num font-bold">{fmtNum((Number(l.quantity) || 0) * (Number(l.unit_cost) || 0))}</td>
                  <td><button className="btn btn-ghost btn-icon !w-7 !h-7" onClick={() => setLines((prev) => prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev)} title="Retirer la ligne"><Trash2 size={14} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button className="btn btn-secondary btn-sm" onClick={() => setLines((prev) => [...prev, { product_id: '', quantity: '', unit_cost: '' }])}><Plus size={14} /> Ajouter un produit</button>
            <div className="text-[14px]">Total commande : <b className="text-[19px] tabular-nums" style={{ color: 'var(--brand)' }}>{fmtCDF(total)}</b></div>
          </div>
          <div><label className="label">Notes / instructions au fournisseur</label><textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        </div>
      )}
    </Modal>
  );
}

// ============================ DÉTAIL COMMANDE ========================
function PurchaseDetailModal({ purchaseId, onClose, onChanged, onEdit }: { purchaseId: number | null; onClose: () => void; onChanged: () => void; onEdit: (id: number) => void }) {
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
    if (!purchaseId) return;
    setLoading(true);
    try { setD(await api.get(`/purchases/${purchaseId}`)); } catch (e) { toast(errMsg(e), 'error'); onClose(); } finally { setLoading(false); }
  }, [purchaseId, toast, onClose]);
  useEffect(() => { if (purchaseId) { setD(null); load(); } }, [purchaseId, load]);
  if (!purchaseId) return null;

  const send = async () => { try { await api.post(`/purchases/${purchaseId}/send`); toast('Commande envoyée au fournisseur.'); await load(); onChanged(); } catch (e) { toast(errMsg(e), 'error'); } };
  const cancel = async () => {
    if (!reason.trim()) { toast('Indiquez le motif d’annulation.', 'error'); return; }
    setBusy(true);
    try { await api.post(`/purchases/${purchaseId}/cancel`, { reason }); toast('Commande annulée.'); setCancelOpen(false); setReason(''); await load(); onChanged(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const st = d ? PURCHASE_STATUS[d.status] ?? { label: d.status, tone: 'slate' as const } : null;
  const canReceive = d && ['ordered', 'partially_received'].includes(d.status) && can('purchases.receive');
  const canPay = d && ['ordered', 'partially_received', 'received'].includes(d.status) && d.balance > 0 && can('purchases.pay');
  const canEdit = d && ['draft', 'ordered'].includes(d.status) && !d.receipts.length && can('purchases.manage');

  return (
    <>
      <Modal open={!!purchaseId} onClose={onClose} width={880} title={d ? `Commande ${d.reference}` : 'Commande'} subtitle={d ? `${d.supplier_name} · commandée le ${fmtDate(d.order_date)}${d.expected_date ? ' · arrivée prévue le ' + fmtDate(d.expected_date) : ''}` : undefined}
        footer={d ? (<>
          {can('purchases.manage') && ['draft', 'ordered'].includes(d.status) && <button className="btn btn-sm" style={{ background: 'var(--red-soft)', color: 'var(--red)' }} onClick={() => setCancelOpen(true)}><Ban size={14} /> Annuler</button>}
          {canEdit && <button className="btn btn-secondary btn-sm" onClick={() => onEdit(d.id)}><Pencil size={14} /> Modifier</button>}
          {d.status === 'draft' && can('purchases.manage') && <button className="btn btn-secondary btn-sm" onClick={send}><Send size={14} /> Envoyer au fournisseur</button>}
          <span className="flex-1" />
          {canPay && <button className="btn btn-secondary btn-sm" onClick={() => setPayOpen(true)}><Wallet size={14} /> Enregistrer un paiement</button>}
          {canReceive && <button className="btn btn-primary btn-sm" onClick={() => setReceiveOpen(true)}><PackageCheck size={14} /> Réceptionner</button>}
        </>) : undefined}>
        {loading || !d ? <Loader /> : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">{st && <Badge tone={st.tone}>{st.label}</Badge>}<span className="muted">Créée par <b style={{ color: 'var(--text)' }}>{d.created_by_name || '—'}</b>{d.received_at ? ` · Réceptionnée le ${fmtDateTime(d.received_at)}` : ''}</span>{d.status === 'cancelled' && <span style={{ color: 'var(--red)' }}>Annulée le {fmtDateTime(d.cancelled_at)} — {d.cancel_reason}</span>}</div>
            <div className="table-wrap"><table className="table"><thead><tr><th>Produit</th><th className="right">Commandé</th><th className="right">Reçu</th><th className="right">Reliquat</th><th className="right">Prix unit.</th><th className="right">Sous-total</th></tr></thead>
              <tbody>{d.items.map((i: any) => <tr key={i.id}><td><div className="font-semibold">{i.product_name}</div><div className="muted text-[11px]">{i.product_code}{i.dosage ? ' · ' + i.dosage : ''}</div></td><td className="num">{i.quantity_ordered}</td><td className="num font-bold" style={{ color: i.quantity_received > 0 ? 'var(--green)' : undefined }}>{i.quantity_received}</td><td className="num">{i.remaining_qty}</td><td className="num">{fmtNum(i.unit_cost)}</td><td className="num font-bold">{fmtNum(i.subtotal)}</td></tr>)}</tbody>
            </table></div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">Paiements fournisseur</div>
                {d.payments.length === 0 && <div className="muted text-[12.5px]">Aucun paiement enregistré.</div>}
                {d.payments.map((p: any) => <div key={p.id} className="flex justify-between gap-2 text-[12.5px] py-1"><span className="font-semibold">{fmtDate(p.payment_date)} · {PAYMENT_LABELS[p.payment_method] ?? p.payment_method}{p.reference ? <span className="muted"> · {p.reference}</span> : ''}</span><span className="tabular-nums font-bold">{fmtCDF(p.amount)}</span></div>)}
              </div>
              <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="flex justify-between text-[12.5px] py-1"><span className="muted">Montant total commandé</span><span className="font-bold tabular-nums">{fmtCDF(d.total_amount)}</span></div>
                <div className="flex justify-between text-[12.5px] py-1"><span className="muted">Montant déjà payé</span><span className="font-bold tabular-nums" style={{ color: 'var(--green)' }}>{fmtCDF(d.amount_paid)}</span></div>
                <div className="divider my-2" />
                <div className="flex justify-between items-center"><span className="font-bold text-[12.5px]">SOLDE RESTANT DÛ</span><span className="font-extrabold text-[18px] tabular-nums" style={{ color: d.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(d.balance)}</span></div>
              </div>
            </div>
            {d.receipts.length > 0 && (
              <div><div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">Bons de réception ({d.receipts.length})</div>
                {d.receipts.map((r: any) => <div key={r.id} className="rounded-xl p-3 mb-2 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{r.receipt_number} · {fmtDateTime(r.received_at)} · {r.received_by_name || '—'}</span><span className="muted">Lot(s) et quantités ajoutés au stock</span></div><div className="muted mt-1">{r.items.map((ri: any) => `${ri.product_name} × ${ri.quantity} (lot ${ri.batch_number}, exp. ${fmtDate(ri.expiry_date)})`).join(' · ')}{r.notes ? ` — ${r.notes}` : ''}</div></div>)}
              </div>
            )}
            {d.notes && <div className="muted text-[12px]">Note : {d.notes}</div>}
          </div>
        )}
      </Modal>

      <ReceiveModal open={receiveOpen} purchase={d} onClose={() => setReceiveOpen(false)} onSaved={async () => { setReceiveOpen(false); await load(); onChanged(); }} />
      <PaymentModal open={payOpen} purchase={d} onClose={() => setPayOpen(false)} onSaved={async () => { setPayOpen(false); await load(); onChanged(); }} />
      <Confirm open={cancelOpen} title="Annuler cette commande ?" message={<>La commande <b>{d?.reference}</b> sera marquée annulée. Cette opération est possible uniquement avant toute réception.</>} confirmLabel="Annuler la commande" danger loading={busy} onClose={() => setCancelOpen(false)} onConfirm={cancel}>
        <label className="label">Motif de l’annulation *</label><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Confirm>
    </>
  );
}

function ReceiveModal({ open, purchase, onClose, onSaved }: { open: boolean; purchase: any; onClose: () => void; onSaved: () => void }) {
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
    if (!items.length) { toast('Saisissez au moins une quantité reçue.', 'error'); return; }
    if (items.some((i) => !i.batch_number || !i.expiry_date)) { toast('Numéro de lot et date d’expiration sont obligatoires pour chaque produit reçu.', 'error'); return; }
    if (items.some((i) => i.expiry_date < today)) { toast('Un produit déjà expiré ne peut pas être réceptionné.', 'error'); return; }
    if (lines.some((l) => Number(l.quantity) > l.remaining)) { toast('Une quantité reçue dépasse le reliquat commandé.', 'error'); return; }
    setBusy(true);
    try { const r = await api.post(`/purchases/${purchase.id}/receive`, { items, notes }); toast(`Réception ${r.receipt_number} enregistrée — commande ${r.status === 'received' ? 'entièrement réceptionnée' : 'partiellement réceptionnée'}. Stock mis à jour.`); onSaved(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} width={860} title="Réception des marchandises" subtitle={purchase ? `Commande ${purchase.reference} — ${purchase.supplier_name}` : ''}
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Valider la réception et mettre à jour le stock</button></>}>
      <div className="space-y-3">
        <div className="rounded-xl px-3.5 py-2.5 text-[12px]" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>Saisissez les quantités réellement reçues, le numéro de lot et la date d’expiration. Les quantités reçues sont ajoutées automatiquement au stock. Une réception partielle laisse la commande ouverte.</div>
        <div className="table-wrap"><table className="table"><thead><tr><th>Produit</th><th className="right">Reliquat</th><th style={{ width: 86 }}>Qté reçue</th><th style={{ width: 130 }}>N° de lot *</th><th style={{ width: 140 }}>Expiration *</th><th style={{ width: 140 }}>Fabrication</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id}><td className="font-semibold">{l.name}</td><td className="num">{l.remaining}</td><td><input type="number" min={0} max={l.remaining} className="input !py-1.5" value={l.quantity} onChange={(e) => setLine(l.id, { quantity: e.target.value })} /></td><td><input className="input !py-1.5" value={l.batch_number} onChange={(e) => setLine(l.id, { batch_number: e.target.value })} placeholder="ex. L2502" /></td><td><input type="date" className="input !py-1.5" value={l.expiry_date} onChange={(e) => setLine(l.id, { expiry_date: e.target.value })} /></td><td><input type="date" className="input !py-1.5" value={l.manufacture_date} onChange={(e) => setLine(l.id, { manufacture_date: e.target.value })} /></td></tr>)}</tbody>
        </table></div>
        <div><label className="label">Note de réception (facultatif)</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ex. Colis conforme, 2 unités manquantes à livrer…" /></div>
      </div>
    </Modal>
  );
}

export function PaymentModal({ open, purchase, onClose, onSaved }: { open: boolean; purchase: any; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [f, setF] = useState<any>({ amount: '', payment_method: 'bank_transfer', reference: '', payment_date: todayISO(), note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && purchase) setF({ amount: String(purchase.balance), payment_method: 'bank_transfer', reference: '', payment_date: todayISO(), note: '' }); }, [open, purchase]);
  const submit = async () => {
    const amount = Number(f.amount);
    if (!Number.isInteger(amount) || amount <= 0) { toast('Montant invalide.', 'error'); return; }
    if (purchase && amount > purchase.balance) { toast(`Le montant dépasse le solde restant dû (${fmtCDF(purchase.balance)}).`, 'error'); return; }
    setBusy(true);
    try {
      const r = await api.post(`/purchases/${purchase.id}/payments`, { amount, payment_method: f.payment_method, reference: f.reference, payment_date: f.payment_date, note: f.note });
      toast(`Paiement de ${fmtCDF(amount)} enregistré.${r.cash_movement ? ' Imputé à votre caisse ouverte.' : f.payment_method === 'cash' ? ' Aucune caisse ouverte : non imputé à une caisse.' : ''}`, f.payment_method === 'cash' && !r.cash_movement ? 'info' : 'success');
      onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} width={480} title="Paiement fournisseur" subtitle={purchase ? `Commande ${purchase.reference} · ${purchase.supplier_name} · solde dû ${fmtCDF(purchase.balance)}` : ''}
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy || !can('purchases.pay')}>{busy && <Spinner size={15} />} Enregistrer le paiement</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Montant (CDF) *</label><input type="number" min={1} max={purchase?.balance} className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div><label className="label">Mode de paiement *</label><select className="select" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>{Object.entries(PAYMENT_LABELS).filter(([k]) => k !== 'credit').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className="label">Date du paiement</label><input type="date" className="input" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} /></div>
        <div><label className="label">Référence (facultatif)</label><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="VIR, chèque, reçu…" /></div>
        <div className="col-span-2"><label className="label">Note</label><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <div className="col-span-2 flex gap-2"><button type="button" className="btn btn-secondary btn-sm" onClick={() => setF({ ...f, amount: String(purchase?.balance ?? '') })}>Solde total</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => setF({ ...f, amount: String(Math.round((purchase?.balance ?? 0) / 2)) })}>Moitié</button>{f.payment_method === 'cash' && <span className="muted text-[11.5px] self-center">Le paiement en espèces est imputé à votre caisse si elle est ouverte.</span>}</div>
      </div>
    </Modal>
  );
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
    try { setData(await api.get('/suppliers', filters)); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [filters, toast]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { const open = searchParams.get('open'); if (open) setOpenId(Number(open)); }, [searchParams]);
  const closeDetail = () => { setOpenId(null); if (searchParams.get('open')) setSearchParams({}); };

  return (
    <div>
      <PageHead title="Fournisseurs" sub="Répertoire, performances, historique des commandes, paiements et dettes fournisseurs.">
        {can('suppliers.manage') && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15} /> Nouveau fournisseur</button>}
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card px-4 py-3"><div className="kpi-label">Fournisseurs actifs</div><div className="text-[19px] font-extrabold mt-0.5">{fmtNum(data.summary?.suppliers ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">Total des achats</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5">{fmtCDF(data.summary?.total_purchases ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">Dette fournisseurs</div><div className="text-[19px] font-extrabold tabular-nums mt-0.5" style={{ color: 'var(--amber)' }}>{fmtCDF(data.summary?.total_debt ?? 0)}</div></div>
        <div className="card px-4 py-3"><div className="kpi-label">Résultat affiché</div><div className="text-[19px] font-extrabold mt-0.5">{data.items.length} fiche(s)</div></div>
      </div>
      <div className="card card-pad mb-4"><div className="grid md:grid-cols-4 gap-3 items-end">
        <div className="md:col-span-2"><label className="label">Recherche</label><input className="input" placeholder="Nom, représentant, téléphone, e-mail, N° fiscal…" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} /></div>
        <div><label className="label">Statut</label><select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="active">Actifs</option><option value="inactive">Inactifs</option><option value="all">Tous</option></select></div>
      </div></div>
      <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Entreprise</th><th>Représentant</th><th>Téléphone / E-mail</th><th className="right">Produits</th><th className="right">Commandes</th><th className="right">Total achats</th><th className="right">Payé</th><th className="right">Solde dû</th><th>Statut</th><th className="right">Actions</th></tr></thead>
        <tbody>{!loading && data.items.map((s: any) => (
          <tr key={s.id}>
            <td><button className="font-bold hover:underline cursor-pointer" style={{ color: 'var(--brand)' }} onClick={() => setOpenId(s.id)}>{s.name}</button><div className="muted text-[11px]">{s.address || '—'}{s.tax_id ? ` · ${s.tax_id}` : ''}</div></td>
            <td>{s.contact_name || '—'}</td><td className="text-[12px]">{s.phone || '—'}<div className="muted">{s.email || ''}</div></td>
            <td className="num">{s.products_count}</td><td className="num">{s.orders_count}</td><td className="num">{fmtNum(s.total_purchases)}</td><td className="num">{fmtNum(s.total_paid)}</td><td className="num font-bold" style={{ color: s.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtNum(s.balance)}</td>
            <td>{s.active ? <Badge tone="green">Actif</Badge> : <Badge tone="slate">Inactif</Badge>}</td>
            <td className="right whitespace-nowrap"><button className="btn btn-ghost btn-sm" title="Fiche" onClick={() => setOpenId(s.id)}><Eye size={15} /></button>{can('suppliers.manage') && <button className="btn btn-ghost btn-sm" title="Modifier" onClick={() => { setEditing(s); setFormOpen(true); }}><Pencil size={15} /></button>}</td>
          </tr>
        ))}</tbody>
      </table></div>{loading && <Loader />}{!loading && data.items.length === 0 && <Empty icon={Building2} title="Aucun fournisseur" text="Ajoutez vos fournisseurs pour enregistrer commandes et paiements." />}</div>
      <SupplierDetailModal supplierId={openId} onClose={closeDetail} onChanged={load} />
      <SupplierFormModal open={formOpen} supplier={editing} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load(); }} />
    </div>
  );
}

function SupplierFormModal({ open, supplier, onClose, onSaved }: { open: boolean; supplier: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({ name: '', contact_name: '', address: '', phone: '', email: '', tax_id: '', notes: '', active: true });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF(supplier?.id ? { name: supplier.name || '', contact_name: supplier.contact_name || '', address: supplier.address || '', phone: supplier.phone || '', email: supplier.email || '', tax_id: supplier.tax_id || '', notes: supplier.notes || '', active: !!supplier.active } : { name: '', contact_name: '', address: '', phone: '', email: '', tax_id: '', notes: '', active: true }); }, [open, supplier]);
  const submit = async () => {
    if (!f.name.trim()) { toast('Le nom de l’entreprise est obligatoire.', 'error'); return; }
    setBusy(true);
    try { if (supplier?.id) await api.put(`/suppliers/${supplier.id}`, f); else await api.post('/suppliers', f); toast(supplier?.id ? 'Fournisseur mis à jour.' : 'Fournisseur créé.'); onSaved(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} width={620} title={supplier?.id ? 'Modifier le fournisseur' : 'Nouveau fournisseur'} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Enregistrer</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className="label">Nom de l’entreprise *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></div>
        <div><label className="label">Nom du représentant</label><input className="input" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></div>
        <div><label className="label">Téléphone</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <div><label className="label">Adresse électronique</label><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div><label className="label">Numéro d’identification fiscale</label><input className="input" value={f.tax_id} onChange={(e) => setF({ ...f, tax_id: e.target.value })} /></div>
        <div className="sm:col-span-2"><label className="label">Adresse</label><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
        <div className="sm:col-span-2"><label className="label">Notes</label><textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Fournisseur actif</label>
      </div>
    </Modal>
  );
}

function SupplierDetailModal({ supplierId, onClose, onChanged }: { supplierId: number | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'commandes' | 'paiements' | 'produits'>('commandes');
  const [payPurchase, setPayPurchase] = useState<any>(null);
  const load = useCallback(async () => { if (!supplierId) return; setLoading(true); try { setD(await api.get(`/suppliers/${supplierId}`)); } catch (e) { toast(errMsg(e), 'error'); onClose(); } finally { setLoading(false); } }, [supplierId, toast, onClose]);
  useEffect(() => { if (supplierId) { setD(null); setTab('commandes'); load(); } }, [supplierId, load]);
  if (!supplierId) return null;
  const s = d?.supplier;
  return (
    <>
      <Modal open={!!supplierId} onClose={onClose} width={900} title={s ? s.name : 'Fournisseur'} subtitle={s ? `${s.contact_name || '—'} · ${s.phone || '—'} · ${s.email || '—'}${s.tax_id ? ' · IDF ' + s.tax_id : ''}` : undefined} footer={<button className="btn btn-secondary" onClick={onClose}>Fermer</button>}>
        {loading || !d ? <Loader /> : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Total des achats</div><div className="text-[17px] font-extrabold tabular-nums mt-1">{fmtCDF(s.total_purchases)}</div><div className="muted text-[11px]">{s.orders_count} commande(s)</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Montant payé</div><div className="text-[17px] font-extrabold tabular-nums mt-1" style={{ color: 'var(--green)' }}>{fmtCDF(s.total_paid)}</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Solde restant dû</div><div className="text-[17px] font-extrabold tabular-nums mt-1" style={{ color: s.balance > 0 ? 'var(--amber)' : 'var(--green)' }}>{fmtCDF(s.balance)}</div></div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">Délai moyen de livraison</div><div className="text-[17px] font-extrabold mt-1">{d.delivery.avg_days != null ? `${Number(d.delivery.avg_days).toFixed(1)} j` : '—'}</div><div className="muted text-[11px]">{d.delivery.received_count} réception(s)</div></div>
            </div>
            {s.address && <div className="muted text-[12.5px]">Adresse : {s.address}{s.notes ? ` · ${s.notes}` : ''}</div>}
            <div className="flex gap-1.5 flex-wrap"><button className={`tab ${tab === 'commandes' ? 'active' : ''}`} onClick={() => setTab('commandes')}>Commandes ({d.purchases.length})</button><button className={`tab ${tab === 'paiements' ? 'active' : ''}`} onClick={() => setTab('paiements')}>Paiements ({d.payments.length})</button><button className={`tab ${tab === 'produits' ? 'active' : ''}`} onClick={() => setTab('produits')}>Produits fournis ({d.products.length})</button></div>
            {tab === 'commandes' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>Référence</th><th>Date</th><th>Statut</th><th className="right">Montant</th><th className="right">Payé</th><th className="right">Solde</th><th className="right">Action</th></tr></thead><tbody>
              {d.purchases.map((p: any) => { const st = PURCHASE_STATUS[p.status] ?? { label: p.status, tone: 'slate' as const }; const bal = p.total_amount - p.amount_paid; return <tr key={p.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{p.reference}</td><td>{fmtDate(p.order_date)}</td><td><Badge tone={st.tone}>{st.label}</Badge></td><td className="num">{fmtNum(p.total_amount)}</td><td className="num">{fmtNum(p.amount_paid)}</td><td className="num font-bold">{fmtNum(bal)}</td><td className="right">{bal > 0 && can('purchases.pay') && ['ordered', 'partially_received', 'received'].includes(p.status) ? <button className="btn btn-secondary btn-sm" onClick={() => setPayPurchase({ id: p.id, reference: p.reference, supplier_name: s.name, balance: bal })}><Wallet size={13} /> Payer</button> : <span className="muted">—</span>}</td></tr>; })}
            </tbody></table>{d.purchases.length === 0 && <Empty icon={Truck} title="Aucune commande" />}</div>}
            {tab === 'paiements' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>Date</th><th>Commande</th><th>Mode</th><th>Référence</th><th className="right">Montant</th><th>Agent</th></tr></thead><tbody>
              {d.payments.map((p: any) => <tr key={p.id}><td>{fmtDate(p.payment_date)}</td><td>{p.purchase_reference || '—'}</td><td>{PAYMENT_LABELS[p.payment_method] ?? p.payment_method}</td><td>{p.reference || '—'}</td><td className="num font-bold">{fmtNum(p.amount)}</td><td>{p.created_by_name || '—'}</td></tr>)}
            </tbody></table>{d.payments.length === 0 && <Empty icon={Wallet} title="Aucun paiement" />}</div>}
            {tab === 'produits' && <div className="table-wrap max-h-[320px] overflow-y-auto"><table className="table"><thead><tr><th>Code</th><th>Produit</th><th>DCI</th><th className="right">Prix achat</th><th className="right">Prix vente</th><th className="right">Stock</th></tr></thead><tbody>
              {d.products.map((p: any) => <tr key={p.id}><td>{p.code}</td><td className="font-semibold">{p.name}</td><td>{p.dci || '—'}</td><td className="num">{fmtNum(p.purchase_price)}</td><td className="num">{fmtNum(p.sale_price)}</td><td className="num font-bold">{p.quantity}</td></tr>)}
            </tbody></table>{d.products.length === 0 && <Empty icon={Building2} title="Aucun produit associé" />}</div>}
          </div>
        )}
      </Modal>
      <PaymentModal open={!!payPurchase} purchase={payPurchase} onClose={() => setPayPurchase(null)} onSaved={async () => { setPayPurchase(null); await load(); onChanged(); }} />
    </>
  );
}
