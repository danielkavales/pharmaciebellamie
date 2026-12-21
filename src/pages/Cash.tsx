import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, Eye, LockKeyhole, Plus, Unlock, Wallet } from 'lucide-react';
import { api, Badge, Empty, errMsg, curCode, fmtCDF, fmtDate, fmtDateTime, fmtNum, Loader, Modal, PageHead, PAYMENT_LABELS, Spinner, todayISO, useMoney, useAuth, useToast } from '../lib';
import { tr } from '../i18n';
const CAT_LABELS: Record<string, string> = { sale: 'Vente', refund: 'Remboursement / annulation', expense: 'Dépense', supplier_payment: 'Paiement fournisseur', deposit: 'Alimentation', withdrawal: 'Retrait', other: 'Autre' };
const METHOD_KEYS = ['cash', 'mobile_money', 'bank_transfer', 'card'];
export default function Cash() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const canCash = can('cash.view');
    const canExp = can('expenses.view');
    const canManageCash = can('cash.manage');
    const canManageExp = can('expenses.manage');
    const urlTab = searchParams.get('tab');
    const initial = urlTab === 'expenses' && canExp ? 'expenses' : urlTab === 'registers' && canCash ? 'registers' : canCash ? 'caisse' : 'expenses';
    const [tab, setTab] = useState(initial);
    const [register, setRegister] = useState<any>(null);
    const [movements, setMovements] = useState<any[]>([]);
    const [expenses, setExpenses] = useState<any>({ items: [], by_category: [], total: 0 });
    const [registers, setRegisters] = useState<any[]>([]);
    const [expCats, setExpCats] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [expFilters, setExpFilters] = useState({ from: '', to: '', category: '', search: '' });
    const [openBal, setOpenBal] = useState('50000');
    const [closeOpen, setCloseOpen] = useState(false);
    const [mvOpen, setMvOpen] = useState<'in' | 'out' | null>(null);
    const [expOpen, setExpOpen] = useState(false);
    const [viewReg, setViewReg] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const loadCurrent = useCallback(async () => {
        if (!canCash)
            return;
        try {
            const c = await api.get('/cash/current');
            setRegister(c.register);
            if (c.register) {
                const d = await api.get(`/cash/registers/${c.register.id}`);
                setMovements(d.movements);
            }
            else
                setMovements([]);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    }, [canCash, toast]);
    const loadExpenses = useCallback(async () => {
        if (!canExp)
            return;
        try {
            setExpenses(await api.get('/expenses', expFilters));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    }, [canExp, expFilters, toast]);
    const loadRegisters = useCallback(async () => {
        if (!canCash)
            return;
        try {
            setRegisters((await api.get('/cash/registers')).items);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    }, [canCash, toast]);
    const loadAll = useCallback(async () => {
        setLoading(true);
        await Promise.all([loadCurrent(), loadExpenses(), loadRegisters()]);
        setLoading(false);
    }, [loadCurrent, loadExpenses, loadRegisters]);
    useEffect(() => { loadAll(); }, [loadAll]);
    useEffect(() => { const t = setTimeout(loadExpenses, 220); return () => clearTimeout(t); }, [loadExpenses]);
    useEffect(() => { if (canExp)
        api.get('/expenses/categories').then((r) => setExpCats(r.items)).catch(() => { }); }, [canExp]);
    useEffect(() => { const t = searchParams.get('tab'); if (t === 'registers' && canCash)
        setTab('registers'); if (t === 'expenses' && canExp)
        setTab('expenses'); }, [searchParams, canCash, canExp]);
    const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); };
    const openCash = async () => {
        setBusy(true);
        try {
            await api.post('/cash/open', { opening_balance: Number(openBal) || 0 });
            toast(tr("Caisse ouverte."));
            await loadAll();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const tabs = [...(canCash ? [{ key: 'caisse', label: 'Ma caisse' }] : []), ...(canExp ? [{ key: 'expenses', label: 'Dépenses' }] : []), ...(canCash ? [{ key: 'registers', label: 'Historique des caisses' }] : [])];
    return (<div>
      <PageHead title={tr("Caisse & d\u00E9penses")} sub={tr("Ouverture et cl\u00F4ture de caisse, encaissements, d\u00E9caissements, d\u00E9penses et contr\u00F4le des \u00E9carts.")}>
        {canManageExp && <button className="btn btn-primary btn-sm" onClick={() => setExpOpen(true)}><Plus size={15}/> {tr("Nouvelle d\u00E9pense")}</button>}
      </PageHead>

      <div className="flex flex-wrap gap-1.5 mb-4">{tabs.map((t) => <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => changeTab(t.key)}>{tr(t.label)}</button>)}</div>

      {tab === 'caisse' && (!register ? (<div className="card card-pad max-w-lg mx-auto text-center py-9">
            <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-4" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Wallet size={26}/></div>
            <h2 className="text-[18px] font-extrabold m-0">{tr("Aucune caisse ouverte")}</h2>
            <p className="muted text-[13px] mt-1.5 mb-5">{tr("Ouvrez votre caisse pour la journ\u00E9e afin d\u2019imputer automatiquement les encaissements en esp\u00E8ces, les remboursements et les d\u00E9penses pay\u00E9es en liquide.")}</p>
            {canManageCash ? (<div className="max-w-[300px] mx-auto text-left space-y-3">
                <div><label className="label">{tr("Solde initial / fonds de caisse (CDF) *")}</label><input type="number" min={0} className="input" value={openBal} onChange={(e) => setOpenBal(e.target.value)}/></div>
                <button className="btn btn-primary w-full !py-3" onClick={openCash} disabled={busy}>{busy ? <Spinner size={16}/> : <Unlock size={16}/>} {tr("Ouvrir ma caisse")}</button>
              </div>) : <div className="muted text-[12.5px]">{tr("Vous n\u2019avez pas l\u2019autorisation d\u2019ouvrir une caisse.")}</div>}
          </div>) : (<div className="space-y-4">
            <div className="card card-pad">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
                <div><div className="flex items-center gap-2 flex-wrap"><h2 className="text-[18px] font-extrabold m-0">{tr("Caisse")} {register.reference}</h2><Badge tone="green">{tr("Ouverte")}</Badge></div><div className="muted text-[12.5px] mt-1">{tr("Ouverte le")} {fmtDateTime(register.opened_at)} · {register.notes || tr("Fonds de caisse")}</div></div>
                <div className="flex flex-wrap gap-2">
                  {canManageCash && <button className="btn btn-secondary btn-sm" onClick={() => setMvOpen('in')}><ArrowUpCircle size={15}/> {tr("Alimentation")}</button>}
                  {canManageCash && <button className="btn btn-secondary btn-sm" onClick={() => setMvOpen('out')}><ArrowDownCircle size={15}/> {tr("Retrait")}</button>}
                  {canManageCash && <button className="btn btn-danger btn-sm" onClick={() => setCloseOpen(true)}><LockKeyhole size={15}/> {tr("Cl\u00F4turer la caisse")}</button>}
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                <Box label={tr("Solde initial")} value={fmtCDF(register.opening_balance)}/>
                <Box label={tr("Total encaissements")} value={fmtCDF(register.total_in)} tone="green"/>
                <Box label={tr("Total d\u00E9caissements")} value={fmtCDF(register.total_out)} tone="red"/>
                <Box label={tr("Solde th\u00E9orique")} value={fmtCDF(register.expected)} tone="brand"/>
                <Box label={tr("Nombre de mouvements")} value={fmtNum(movements.length)}/>
                <Box label={tr("Devise")} value={curCode()}/>
              </div>
            </div>
            <div className="card overflow-hidden">
              <div className="px-5 py-4 font-extrabold text-[14.5px]">{tr("Mouvements de la caisse")}</div>
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Heure")}</th><th>{tr("Type")}</th><th>{tr("Cat\u00E9gorie")}</th><th>{tr("Description")}</th><th>{tr("Agent")}</th><th className="right">{tr("Entr\u00E9e")}</th><th className="right">{tr("Sortie")}</th></tr></thead>
                <tbody>{movements.map((m) => <tr key={m.id}><td className="whitespace-nowrap text-[12px]">{fmtDateTime(m.created_at)}</td><td><Badge tone={m.type === 'in' ? 'green' : 'red'}>{m.type === 'in' ? tr("Entr\u00E9e") : tr("Sortie")}</Badge></td><td className="text-[12px]">{tr(CAT_LABELS[m.category] ?? m.category)}</td><td className="text-[12px]">{m.description || '—'}</td><td className="text-[12px]">{m.user_name || '—'}</td><td className="num font-bold" style={{ color: m.type === 'in' ? 'var(--green)' : undefined }}>{m.type === 'in' ? fmtNum(m.amount) : '—'}</td><td className="num font-bold" style={{ color: m.type === 'out' ? 'var(--red)' : undefined }}>{m.type === 'out' ? fmtNum(m.amount) : '—'}</td></tr>)}</tbody>
              </table></div>
              {movements.length === 0 && <Empty icon={Wallet} title={tr("Aucun mouvement")} text={tr("Les ventes en esp\u00E8ces, remboursements, d\u00E9penses et paiements fournisseurs s\u2019affichent ici.")}/>}
            </div>
          </div>))}

      {tab === 'expenses' && (<>
          <div className="grid md:grid-cols-[1fr_320px] gap-4 items-start">
            <div>
              <div className="card card-pad mb-4"><div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 items-end">
                <div><label className="label">{tr("Du")}</label><input type="date" className="input" value={expFilters.from} onChange={(e) => setExpFilters({ ...expFilters, from: e.target.value })}/></div>
                <div><label className="label">{tr("Au")}</label><input type="date" className="input" value={expFilters.to} onChange={(e) => setExpFilters({ ...expFilters, to: e.target.value })}/></div>
                <div><label className="label">{tr("Cat\u00E9gorie")}</label><select className="select" value={expFilters.category} onChange={(e) => setExpFilters({ ...expFilters, category: e.target.value })}><option value="">{tr("Toutes")}</option>{expCats.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                <div><label className="label">{tr("Recherche")}</label><input className="input" placeholder={tr("Description, r\u00E9f\u00E9rence\u2026")} value={expFilters.search} onChange={(e) => setExpFilters({ ...expFilters, search: e.target.value })}/></div>
              </div></div>
              <div className="card overflow-hidden">
                <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("Date")}</th><th>{tr("Cat\u00E9gorie")}</th><th>{tr("Description")}</th><th>{tr("Paiement")}</th><th className="right">{tr("Montant")}</th><th>{tr("Agent")}</th></tr></thead>
                  <tbody>{!loading && expenses.items.map((e: any) => <tr key={e.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{e.reference}</td><td>{fmtDate(e.expense_date)}</td><td><Badge tone="slate">{e.category}</Badge></td><td className="text-[12.5px] max-w-[260px]">{e.description}</td><td className="text-[12px]">{PAYMENT_LABELS[e.payment_method] ?? e.payment_method}{e.register_reference ? <div className="muted text-[11px]">{tr("Caisse")} {e.register_reference}</div> : null}</td><td className="num font-bold" style={{ color: 'var(--red)' }}>{fmtNum(e.amount)}</td><td className="text-[12px]">{e.created_by_name || '—'}</td></tr>)}</tbody>
                </table></div>
                {!loading && expenses.items.length === 0 && <Empty icon={ArrowDownCircle} title={tr("Aucune d\u00E9pense")} text={tr("Enregistrez les charges de la pharmacie : loyer, salaires, \u00E9lectricit\u00E9, transport\u2026")} action={canManageExp ? <button className="btn btn-primary btn-sm" onClick={() => setExpOpen(true)}><Plus size={14}/> {tr("Nouvelle d\u00E9pense")}</button> : undefined}/>}
                {loading && <Loader />}
              </div>
            </div>
            <div className="card card-pad">
              <div className="text-[13px] font-extrabold mb-1">{tr("Total des d\u00E9penses (filtre)")}</div>
              <div className="text-[22px] font-extrabold tabular-nums" style={{ color: 'var(--red)' }}>{fmtCDF(expenses.total)}</div>
              <div className="divider my-3"/>
              <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2">{tr("R\u00E9partition par cat\u00E9gorie")}</div>
              {expenses.by_category.length === 0 && <div className="muted text-[12px]">{tr("Aucune d\u00E9pense sur la p\u00E9riode.")}</div>}
              <div className="space-y-2.5">{expenses.by_category.map((c: any) => <div key={c.category}><div className="flex justify-between text-[12px] mb-1"><span className="font-semibold">{c.category}</span><span className="tabular-nums muted">{fmtNum(c.total)}</span></div><div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}><div className="h-full rounded-full" style={{ width: `${expenses.total > 0 ? Math.max(2, (c.total / expenses.total) * 100) : 0}%`, background: 'linear-gradient(90deg,#d97706,#fbbf24)' }}/></div></div>)}</div>
            </div>
          </div>
        </>)}

      {tab === 'registers' && (<div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("Caissier")}</th><th>{tr("Ouverture")}</th><th>{tr("Cl\u00F4ture")}</th><th className="right">{tr("Solde initial")}</th><th className="right">{tr("Entr\u00E9es")}</th><th className="right">{tr("Sorties")}</th><th className="right">{tr("Th\u00E9orique")}</th><th className="right">{tr("Physique")}</th><th className="right">{tr("\u00C9cart")}</th><th>{tr("Statut")}</th><th className="right">{tr("Action")}</th></tr></thead>
            <tbody>{!loading && registers.map((r) => <tr key={r.id}><td className="font-bold" style={{ color: 'var(--brand)' }}>{r.reference}</td><td>{r.user_name}</td><td className="text-[12px]">{fmtDateTime(r.opened_at)}</td><td className="text-[12px]">{r.closed_at ? fmtDateTime(r.closed_at) : '—'}</td><td className="num">{fmtNum(r.opening_balance)}</td><td className="num" style={{ color: 'var(--green)' }}>{fmtNum(r.total_in)}</td><td className="num" style={{ color: 'var(--red)' }}>{fmtNum(r.total_out)}</td><td className="num font-bold">{fmtNum(r.expected)}</td><td className="num">{r.physical_balance === null ? '—' : fmtNum(r.physical_balance)}</td><td className="num font-extrabold" style={{ color: r.difference ? (r.difference > 0 ? 'var(--blue)' : 'var(--red)') : 'var(--green)' }}>{r.difference === null || r.difference === undefined ? '—' : `${r.difference > 0 ? '+' : ''}${fmtNum(r.difference)}`}</td><td>{r.status === 'open' ? <Badge tone="green">{tr("Ouverte")}</Badge> : <Badge tone="slate">{tr("Cl\u00F4tur\u00E9e")}</Badge>}</td><td className="right"><button className="btn btn-ghost btn-sm" onClick={() => setViewReg(r.id)}><Eye size={15}/></button></td></tr>)}</tbody>
          </table></div>
          {loading && <Loader />}{!loading && registers.length === 0 && <Empty icon={Wallet} title={tr("Aucune caisse enregistr\u00E9e")}/>}
        </div>)}

      <CloseModal open={closeOpen} register={register} onClose={() => setCloseOpen(false)} onDone={async () => { setCloseOpen(false); await loadAll(); }}/>
      <MovementModal open={mvOpen} register={register} onClose={() => setMvOpen(null)} onDone={async () => { setMvOpen(null); await loadAll(); }}/>
      <ExpenseModal open={expOpen} categories={expCats} onClose={() => setExpOpen(false)} onDone={async () => { setExpOpen(false); await loadAll(); }}/>
      <RegisterDetailModal regId={viewReg} onClose={() => setViewReg(null)}/>
    </div>);
}
function Box({ label, value, tone }: {
    label: string;
    value: string;
    tone?: 'green' | 'red' | 'brand';
}) {
    return <div className="rounded-xl px-3.5 py-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{label}</div><div className="text-[16.5px] font-extrabold tabular-nums mt-1" style={{ color: tone === 'green' ? 'var(--green)' : tone === 'red' ? 'var(--red)' : tone === 'brand' ? 'var(--brand)' : undefined }}>{value}</div></div>;
}
function CloseModal({ open, register, onClose, onDone }: {
    open: boolean;
    register: any;
    onClose: () => void;
    onDone: () => void;
}) {
    const toast = useToast();
    const [physical, setPhysical] = useState('');
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open) {
        setPhysical('');
        setNotes('');
    } }, [open]);
    const diff = Math.round(Number(physical) || 0) - (register?.expected ?? 0);
    const submit = async () => {
        if (physical === '' || !Number.isInteger(Number(physical)) || Number(physical) < 0) {
            toast(tr("Saisissez le montant physique compt\u00E9 (entier positif)."), 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post(`/cash/registers/${register.id}/close`, { physical_balance: Number(physical), notes });
            toast(r.difference === 0 ? `${tr('Caisse')} ${r.reference} ${tr('clôturée : aucun écart.')}` : `${tr('Caisse')} ${r.reference} ${tr('clôturée avec un écart de')} ${fmtCDF(r.difference)}.`, r.difference === 0 ? 'success' : 'info');
            onDone();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={480} title={tr("Cl\u00F4turer la caisse")} subtitle={register ? `${register.reference} · ${tr('un contrôle des espèces en caisse sera enregistré')}` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Cl\u00F4turer la caisse")}</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl px-3.5 py-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("Solde th\u00E9orique attendu")}</div><div className="text-[17px] font-extrabold tabular-nums mt-1">{fmtCDF(register?.expected ?? 0)}</div></div>
          <div className="rounded-xl px-3.5 py-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label">{tr("\u00C9cart constat\u00E9")}</div><div className="text-[17px] font-extrabold tabular-nums mt-1" style={{ color: diff === 0 ? 'var(--green)' : diff > 0 ? 'var(--blue)' : 'var(--red)' }}>{physical === '' ? '—' : `${diff > 0 ? '+' : ''}${fmtCDF(diff)}`}</div></div>
        </div>
        <div><label className="label">{tr("Montant physique r\u00E9ellement compt\u00E9 (CDF) *")}</label><input type="number" min={0} className="input" value={physical} onChange={(e) => setPhysical(e.target.value)} placeholder={tr("Comptez les billets et pi\u00E8ces en caisse")} autoFocus/></div>
        <div><label className="label">{tr("Observations")}</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr("ex. \u00C9cart li\u00E9 \u00E0 une erreur de rendu de monnaie\u2026")}/></div>
        {physical !== '' && diff !== 0 && <div className="rounded-xl px-3.5 py-2.5 text-[12px]" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>{tr("Un \u00E9cart de")} {fmtCDF(Math.abs(diff))} ({diff > 0 ? tr("exc\u00E9dent") : tr('manquant')}{tr(") sera enregistr\u00E9 et notifi\u00E9 aux responsables.")}</div>}
      </div>
    </Modal>);
}
function MovementModal({ open, register, onClose, onDone }: {
    open: 'in' | 'out' | null;
    register: any;
    onClose: () => void;
    onDone: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ amount: '', description: '' });
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open)
        setF({ amount: '', description: '' }); }, [open]);
    const submit = async () => {
        if (!Number.isInteger(Number(f.amount)) || Number(f.amount) <= 0 || !f.description.trim()) {
            toast(tr("Montant entier positif et description obligatoires."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post(`/cash/registers/${register.id}/movements`, { type: open, category: open === 'in' ? 'deposit' : 'withdrawal', amount: Number(f.amount), description: f.description });
            toast(open === 'in' ? tr('Alimentation de caisse enregistrée.') : tr('Retrait de caisse enregistré.'));
            onDone();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={!!open} onClose={onClose} width={430} title={open === 'in' ? tr("Alimentation de caisse") : tr("Retrait de caisse")} subtitle={register ? `${register.reference} · ${tr('solde théorique')} ${fmtCDF(register.expected)}` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer")}</button></>}>
      <div className="space-y-3">
        <div><label className="label">{tr("Montant (CDF) *")}</label><input type="number" min={1} className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus/></div>
        <div><label className="label">{tr("Description *")}</label><textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={open === 'in' ? tr("ex. Apport du responsable, fonds suppl\u00E9mentaire\u2026") : tr("ex. Versement en banque, avance sur salaire\u2026")}/></div>
      </div>
    </Modal>);
}
function ExpenseModal({ open, categories, onClose, onDone }: {
    open: boolean;
    categories: string[];
    onClose: () => void;
    onDone: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ category: '', description: '', amount: '', expense_date: todayISO(), payment_method: 'cash' });
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (open)
        setF({ category: categories[0] || 'Divers', description: '', amount: '', expense_date: todayISO(), payment_method: 'cash' }); }, [open, categories]);
    const submit = async () => {
        if (!f.category || !f.description.trim() || !Number.isInteger(Number(f.amount)) || Number(f.amount) <= 0) {
            toast(tr("Cat\u00E9gorie, description et montant entier positif obligatoires."), 'error');
            return;
        }
        setBusy(true);
        try {
            const r = await api.post('/expenses', { ...f, amount: Number(f.amount) });
            toast(`${tr('Dépense')} ${r.reference} ${tr('enregistrée')}${r.cash_register_imputed ? ` ${tr('et imputée à votre caisse.')}` : '.'}`);
            onDone();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={open} onClose={onClose} width={520} title={tr("Nouvelle d\u00E9pense")} subtitle={tr("Les d\u00E9penses pay\u00E9es en esp\u00E8ces sont imput\u00E9es \u00E0 votre caisse ouverte.")} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer la d\u00E9pense")}</button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div><label className="label">{tr("Cat\u00E9gorie *")}</label><select className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
        <div><label className="label">{tr("Date *")}</label><input type="date" className="input" value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })}/></div>
        <div className="sm:col-span-2"><label className="label">{tr("Description *")}</label><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={tr("ex. Facture SNEL du mois, achat de fournitures\u2026")}/></div>
        <div><label className="label">{tr("Montant (CDF) *")}</label><input type="number" min={1} className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })}/></div>
        <div><label className="label">{tr("Mode de paiement *")}</label><select className="select" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>{METHOD_KEYS.map((k) => <option key={k} value={k}>{tr(PAYMENT_LABELS[k])}</option>)}</select></div>
      </div>
    </Modal>);
}
function RegisterDetailModal({ regId, onClose }: {
    regId: number | null;
    onClose: () => void;
}) {
    const toast = useToast();
    const [d, setD] = useState<any>(null);
    useEffect(() => { if (regId) {
        setD(null);
        api.get(`/cash/registers/${regId}`).then(setD).catch((e) => { toast(errMsg(e), 'error'); onClose(); });
    } }, [regId, toast, onClose]);
    const r = d?.register;
    return (<Modal open={!!regId} onClose={onClose} width={840} title={r ? `${tr('Caisse')} ${r.reference}` : tr("Caisse")} subtitle={r ? `${r.user_name} · ${fmtDateTime(r.opened_at)}${r.closed_at ? ' → ' + fmtDateTime(r.closed_at) : ` (${tr('ouverte')})`}` : undefined} footer={<button className="btn btn-secondary" onClick={onClose}>{tr("Fermer")}</button>}>
      {!d ? <Loader /> : (<div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Box label={tr("Solde initial")} value={fmtCDF(r.opening_balance)}/><Box label={tr("Encaissements")} value={fmtCDF(r.total_in)} tone="green"/><Box label={tr("D\u00E9caissements")} value={fmtCDF(r.total_out)} tone="red"/><Box label={tr("Solde th\u00E9orique")} value={fmtCDF(r.expected)} tone="brand"/>
            {r.status === 'closed' && <><Box label={tr("Solde physique compt\u00E9")} value={fmtCDF(r.physical_balance)}/><Box label={tr("\u00C9cart de caisse")} value={fmtCDF(r.difference)} tone={r.difference === 0 ? 'green' : r.difference > 0 ? 'brand' : 'red'}/></>}
          </div>
          {(r.notes || r.closing_notes) && <div className="muted text-[12.5px]">{r.notes ? `${tr('Note d’ouverture :')} ${r.notes}` : ''}{r.closing_notes ? ` · ${tr('Note de clôture :')} ${r.closing_notes}` : ''}</div>}
          <div className="table-wrap max-h-[340px] overflow-y-auto"><table className="table"><thead><tr><th>{tr("Date")}</th><th>{tr("Type")}</th><th>{tr("Cat\u00E9gorie")}</th><th>{tr("Description")}</th><th>{tr("Agent")}</th><th className="right">{tr("Entr\u00E9e")}</th><th className="right">{tr("Sortie")}</th></tr></thead>
            <tbody>{d.movements.map((m: any) => <tr key={m.id}><td className="text-[12px] whitespace-nowrap">{fmtDateTime(m.created_at)}</td><td><Badge tone={m.type === 'in' ? 'green' : 'red'}>{m.type === 'in' ? tr("Entr\u00E9e") : tr("Sortie")}</Badge></td><td className="text-[12px]">{tr(CAT_LABELS[m.category] ?? m.category)}</td><td className="text-[12px]">{m.description || '—'}</td><td className="text-[12px]">{m.user_name || '—'}</td><td className="num">{m.type === 'in' ? fmtNum(m.amount) : '—'}</td><td className="num">{m.type === 'out' ? fmtNum(m.amount) : '—'}</td></tr>)}</tbody>
          </table></div>
        </div>)}
    </Modal>);
}
