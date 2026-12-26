import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, DatabaseBackup, Download, HardDriveDownload, History, KeyRound, Pencil, Plus, RefreshCw, RotateCcw, Save, ShieldCheck, UserCheck, UserX, Users as UsersIcon } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtBytes, fmtDate, fmtDateTime, fmtNum, Loader, Modal, openApiFile, PageHead, Pagination, Spinner, useAuth, useLicense, useMoney, useToast } from '../lib';
import { tr, useLang } from '../i18n';
// ============================ UTILISATEURS & AUDIT ===================
export function UsersPage() {
    const { user, can } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const tabParam = searchParams.get('tab');
    const canAudit = can('audit.view');
    const [tab, setTab] = useState(tabParam === 'audit' && canAudit ? 'audit' : 'users');
    const [users, setUsers] = useState<any[]>([]);
    const [meta, setMeta] = useState<any>({ roles: [], permissions: [] });
    const [loading, setLoading] = useState(true);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [resetUser, setResetUser] = useState<any>(null);
    const [toggleUser, setToggleUser] = useState<any>(null);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [u, m] = await Promise.all([api.get('/users'), api.get('/users/meta')]);
            setUsers(u.items);
            setMeta(m);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [toast]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { const t = searchParams.get('tab'); if (t === 'audit' && canAudit)
        setTab('audit'); if (t === 'users')
        setTab('users'); }, [searchParams, canAudit]);
    const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); };
    const toggleActive = async () => {
        if (!toggleUser)
            return;
        try {
            await api.put(`/users/${toggleUser.id}`, { full_name: toggleUser.full_name, email: toggleUser.email || '', phone: toggleUser.phone || '', role_id: toggleUser.role_id, active: !toggleUser.active, permissions: toggleUser.permissions });
            toast(toggleUser.active ? tr('Utilisateur désactivé : il ne peut plus se connecter.') : tr('Utilisateur réactivé.'));
            setToggleUser(null);
            load();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
    };
    return (<div>
      <PageHead title={tr("Utilisateurs, r\u00F4les & audit")} sub={tr("Comptes, r\u00F4les et permissions fines, tra\u00E7abilit\u00E9 des connexions et des actions sensibles.")}>
        {tab === 'users' && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15}/> {tr("Nouvel utilisateur")}</button>}
      </PageHead>
      <div className="flex flex-wrap gap-1.5 mb-4">
        <button className={`tab ${tab === 'users' ? 'active' : ''}`} onClick={() => changeTab('users')}><UsersIcon size={14} className="inline mr-1.5"/>{tr("Utilisateurs")}</button>
        {canAudit && <button className={`tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => changeTab('audit')}><Activity size={14} className="inline mr-1.5"/>{tr("Journal d\u2019activit\u00E9 & connexions")}</button>}
      </div>
      {tab === 'users' && (<div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Utilisateur")}</th><th>{tr("Identifiant")}</th><th>{tr("R\u00F4le")}</th><th>{tr("Contact")}</th><th>{tr("Derni\u00E8re connexion")}</th><th>{tr("Statut")}</th><th className="right">{tr("Actions")}</th></tr></thead>
            <tbody>{!loading && users.map((u) => (<tr key={u.id}>
                <td><div className="font-bold">{u.full_name}{u.id === user?.id && <span className="muted font-normal"> {tr("(vous)")}</span>}</div>{u.has_custom_permissions && <Badge tone="violet">{tr("Permissions personnalis\u00E9es")}</Badge>}</td>
                <td className="font-mono text-[12.5px]">{u.username}</td><td><Badge tone="blue">{tr(u.role_name)}</Badge></td>
                <td className="text-[12px]">{u.email || '—'}<div className="muted">{u.phone || ''}</div></td>
                <td className="text-[12px]">{u.last_login_at ? fmtDateTime(u.last_login_at) : tr("Jamais connect\u00E9")}</td>
                <td>{u.active ? <Badge tone="green">{tr("Actif")}</Badge> : <Badge tone="slate">{tr("D\u00E9sactiv\u00E9")}</Badge>}{u.must_change_password && <> <Badge tone="amber">{tr("Doit changer le mot de passe")}</Badge></>}</td>
                <td className="right whitespace-nowrap">
                  <button className="btn btn-ghost btn-sm" title={tr("Modifier")} onClick={() => { setEditing(u); setFormOpen(true); }}><Pencil size={15}/></button>
                  <button className="btn btn-ghost btn-sm" title={tr("R\u00E9initialiser le mot de passe")} onClick={() => setResetUser(u)}><KeyRound size={15}/></button>
                  {u.id !== user?.id && <button className="btn btn-ghost btn-sm" title={u.active ? tr("D\u00E9sactiver") : tr("R\u00E9activer")} onClick={() => setToggleUser(u)}>{u.active ? <UserX size={15}/> : <UserCheck size={15}/>}</button>}
                </td>
              </tr>))}</tbody>
          </table></div>
          {loading && <Loader />}
        </div>)}
      {tab === 'audit' && canAudit && <AuditPanel />}
      <UserFormModal open={formOpen} user={editing} roles={meta.roles} permissions={meta.permissions} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load(); }}/>
      <ResetPasswordModal user={resetUser} onClose={() => setResetUser(null)}/>
      <Confirm open={!!toggleUser} title={toggleUser?.active ? tr("D\u00E9sactiver cet utilisateur ?") : tr("R\u00E9activer cet utilisateur ?")} message={toggleUser?.active ? <><b>{toggleUser?.full_name}</b> {tr("ne pourra plus se connecter. Son historique et ses ventes sont conserv\u00E9s.")}</> : <><b>{toggleUser?.full_name}</b> {tr("pourra de nouveau se connecter avec son mot de passe actuel.")}</>} confirmLabel={toggleUser?.active ? tr("D\u00E9sactiver") : tr("R\u00E9activer")} danger={toggleUser?.active} onClose={() => setToggleUser(null)} onConfirm={toggleActive}/>
    </div>);
}
function UserFormModal({ open, user, roles, permissions, onClose, onSaved }: {
    open: boolean;
    user: any;
    roles: any[];
    permissions: any[];
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    const [f, setF] = useState<any>({ username: '', full_name: '', email: '', phone: '', role_id: '', password: '', active: true, must_change_password: true });
    const [custom, setCustom] = useState(false);
    const [perms, setPerms] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const roleDefaults = useMemo(() => new Set((roles.find((r) => String(r.id) === String(f.role_id))?.permissions ?? []) as string[]), [roles, f.role_id]);
    useEffect(() => {
        if (!open)
            return;
        if (user) {
            setF({ username: user.username, full_name: user.full_name || '', email: user.email || '', phone: user.phone || '', role_id: String(user.role_id), password: '', active: !!user.active, must_change_password: false });
            setCustom(!!user.has_custom_permissions);
            setPerms(new Set(user.permissions || []));
        }
        else {
            const def = roles.find((r) => r.code === 'cashier') || roles[0];
            setF({ username: '', full_name: '', email: '', phone: '', role_id: def ? String(def.id) : '', password: '', active: true, must_change_password: true });
            setCustom(false);
            setPerms(new Set(def?.permissions || []));
        }
    }, [open, user, roles]);
    const onRoleChange = (rid: string) => { setF({ ...f, role_id: rid }); setCustom(false); setPerms(new Set(roles.find((r) => String(r.id) === rid)?.permissions || [])); };
    const togglePerm = (code: string) => { const n = new Set(perms); if (n.has(code))
        n.delete(code);
    else
        n.add(code); setPerms(n); setCustom(true); };
    const toggleCustom = (checked: boolean) => {
        if (!checked) {
            setPerms(new Set(roleDefaults));
            setCustom(false);
        }
        else {
            setCustom(true);
        }
    };
    const modules = useMemo(() => { const map = new Map<string, any[]>(); for (const p of permissions) {
        if (!map.has(p.module))
            map.set(p.module, []);
        map.get(p.module)!.push(p);
    } return [...map.entries()]; }, [permissions]);
    const submit = async () => {
        if (!f.username.trim() || !f.full_name.trim() || !f.role_id) {
            toast(tr("Identifiant, nom complet et r\u00F4le sont obligatoires."), 'error');
            return;
        }
        if (!user && !f.password) {
            toast(tr("Le mot de passe est obligatoire."), 'error');
            return;
        }
        setBusy(true);
        const permissionList = custom ? [...perms] : [...roleDefaults];
        try {
            if (user) {
                await api.put(`/users/${user.id}`, { full_name: f.full_name, email: f.email, phone: f.phone, role_id: Number(f.role_id), active: f.active, permissions: permissionList });
                toast(tr("Utilisateur mis \u00E0 jour."));
            }
            else {
                await api.post('/users', { username: f.username.trim(), full_name: f.full_name, email: f.email, phone: f.phone, role_id: Number(f.role_id), password: f.password, must_change_password: f.must_change_password, permissions: permissionList });
                toast(tr("Utilisateur cr\u00E9\u00E9."));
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
    return (<Modal open={open} onClose={onClose} width={820} title={user ? `Modifier ${user.full_name}` : tr("Nouvel utilisateur")} subtitle={tr("Le r\u00F4le donne un ensemble de permissions par d\u00E9faut ; vous pouvez les ajuster individuellement.")} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("Enregistrer")}</button></>}>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">{tr("Nom complet *")}</label><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })}/></div>
          <div><label className="label">{tr("Identifiant de connexion *")}</label><input className="input" value={f.username} disabled={!!user} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder={tr("ex. jdupont")}/></div>
          <div><label className="label">{tr("Adresse \u00E9lectronique")}</label><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })}/></div>
          <div><label className="label">{tr("T\u00E9l\u00E9phone")}</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })}/></div>
          <div><label className="label">{tr("R\u00F4le *")}</label><select className="select" value={f.role_id} onChange={(e) => onRoleChange(e.target.value)}>{roles.map((r) => <option key={r.id} value={r.id}>{tr(r.name)}</option>)}</select></div>
          {!user && <div><label className="label">{tr("Mot de passe initial *")}</label><input className="input" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder={tr("8+ caract\u00E8res, majuscule, minuscule, chiffre")} autoComplete="new-password"/></div>}
        </div>
        <div className="flex flex-wrap gap-4">
          {user ? <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })}/> {tr("Compte actif")}</label>
            : <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.must_change_password} onChange={(e) => setF({ ...f, must_change_password: e.target.checked })}/> {tr("Exiger le changement du mot de passe \u00E0 la premi\u00E8re connexion")}</label>}
        </div>
        <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div><div className="font-extrabold text-[13.5px]">{tr("Permissions")}</div><div className="muted text-[12px]">{tr("Par d\u00E9faut celles du r\u00F4le \u00AB")} {tr(roles.find((r) => String(r.id) === String(f.role_id))?.name || '—')} ».</div></div>
            <label className="flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={custom} onChange={(e) => toggleCustom(e.target.checked)}/> {tr("Personnaliser les permissions")}</label>
          </div>
          {custom && (<div className="grid sm:grid-cols-2 gap-x-5 gap-y-2 mt-3 max-h-[260px] overflow-y-auto pr-1">
              {modules.map(([mod, list]) => (<div key={mod}>
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider muted mt-2 mb-1">{tr(mod)}</div>
                  {list.map((p) => <label key={p.code} className="flex items-start gap-2 text-[12.5px] py-0.5 cursor-pointer"><input type="checkbox" className="w-3.5 h-3.5 mt-0.5 accent-[var(--brand)]" checked={perms.has(p.code)} onChange={() => togglePerm(p.code)}/><span>{tr(p.label)}</span></label>)}
                </div>))}
            </div>)}
          {!custom && <div className="muted text-[12px] mt-2">{roleDefaults.size} {tr("permission(s) accord\u00E9e(s) via le r\u00F4le.")}</div>}
        </div>
      </div>
    </Modal>);
}
function ResetPasswordModal({ user, onClose }: {
    user: any;
    onClose: () => void;
}) {
    const toast = useToast();
    const [pw, setPw] = useState('');
    const [requireChange, setRequireChange] = useState(true);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (user) {
        setPw('');
        setRequireChange(true);
    } }, [user]);
    const submit = async () => {
        if (!pw) {
            toast(tr("Saisissez le nouveau mot de passe."), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post(`/users/${user.id}/reset-password`, { new_password: pw, require_change: requireChange });
            toast(`${tr('Mot de passe réinitialisé pour')} ${user.full_name}.`);
            onClose();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<Modal open={!!user} onClose={onClose} width={440} title={tr("R\u00E9initialiser le mot de passe")} subtitle={user ? `${user.full_name} (${user.username})` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>{tr("Annuler")}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15}/>} {tr("R\u00E9initialiser")}</button></>}>
      <div className="space-y-3">
        <div><label className="label">{tr("Nouveau mot de passe *")}</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={tr("8+ caract\u00E8res, majuscule, minuscule, chiffre")} autoComplete="new-password"/></div>
        <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={requireChange} onChange={(e) => setRequireChange(e.target.checked)}/> {tr("Exiger le changement \u00E0 la prochaine connexion")}</label>
      </div>
    </Modal>);
}
function AuditPanel() {
    const toast = useToast();
    const [tab, setTab] = useState<'activity' | 'logins'>('activity');
    const [filters, setFilters] = useState({ search: '', module: '', from: '', to: '', page: 1 });
    const [activity, setActivity] = useState<any>({ items: [], total: 0, page: 1, pages: 1, modules: [] });
    const [logins, setLogins] = useState<any[]>([]);
    const [lf, setLf] = useState({ username: '', success: '' });
    const [loading, setLoading] = useState(true);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            if (tab === 'activity')
                setActivity(await api.get('/audit/activity', filters));
            else
                setLogins((await api.get('/audit/logins', lf)).items);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [tab, filters, lf, toast]);
    useEffect(() => { const t = setTimeout(load, 220); return () => clearTimeout(t); }, [load]);
    return (<div className="space-y-4">
      <div className="flex gap-1.5"><button className={`tab ${tab === 'activity' ? 'active' : ''}`} onClick={() => setTab('activity')}><Activity size={14} className="inline mr-1.5"/>{tr("Actions enregistr\u00E9es")}</button><button className={`tab ${tab === 'logins' ? 'active' : ''}`} onClick={() => setTab('logins')}><History size={14} className="inline mr-1.5"/>{tr("Historique des connexions")}</button></div>
      {tab === 'activity' ? (<>
          <div className="card card-pad"><div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="lg:col-span-2"><label className="label">{tr("Recherche")}</label><input className="input" placeholder={tr("Action, utilisateur, d\u00E9tail\u2026")} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value, page: 1 })}/></div>
            <div><label className="label">{tr("Module")}</label><select className="select" value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value, page: 1 })}><option value="">{tr("Tous")}</option>{activity.modules.map((m: string) => <option key={m} value={m}>{m}</option>)}</select></div>
            <div><label className="label">{tr("Du")}</label><input type="date" className="input" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value, page: 1 })}/></div>
            <div><label className="label">{tr("Au")}</label><input type="date" className="input" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value, page: 1 })}/></div>
          </div></div>
          <div className="card overflow-hidden">
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Date / heure")}</th><th>{tr("Utilisateur")}</th><th>{tr("Action")}</th><th>{tr("Module")}</th><th>{tr("R\u00E9f\u00E9rence")}</th><th>{tr("D\u00E9tails")}</th></tr></thead>
              <tbody>{!loading && activity.items.map((a: any) => <tr key={a.id}><td className="text-[12px] whitespace-nowrap">{fmtDateTime(a.created_at)}</td><td className="text-[12.5px] font-semibold">{a.username || tr("Syst\u00E8me")}</td><td className="font-semibold text-[12.5px]">{a.action}</td><td><Badge tone="slate">{a.module}</Badge></td><td className="text-[12px]">{a.entity_type ? `${a.entity_type}${a.entity_id ? ' #' + a.entity_id : ''}` : '—'}</td><td className="text-[12px] max-w-[380px] break-words">{a.details || '—'}</td></tr>)}</tbody>
            </table></div>
            {loading && <Loader />}{!loading && activity.items.length === 0 && <Empty icon={Activity} title={tr("Aucune action")} text={tr("Les ventes, annulations, retours, r\u00E9ceptions, ajustements, param\u00E8tres et connexions sont trac\u00E9s automatiquement.")}/>}
            <Pagination page={activity.page} pages={activity.pages} onPage={(p) => setFilters({ ...filters, page: p })}/>
          </div>
        </>) : (<>
          <div className="card card-pad"><div className="grid sm:grid-cols-3 gap-3 items-end">
            <div><label className="label">{tr("Identifiant")}</label><input className="input" placeholder={tr("Rechercher un utilisateur\u2026")} value={lf.username} onChange={(e) => setLf({ ...lf, username: e.target.value })}/></div>
            <div><label className="label">{tr("R\u00E9sultat")}</label><select className="select" value={lf.success} onChange={(e) => setLf({ ...lf, success: e.target.value })}><option value="">{tr("Tous")}</option><option value="1">{tr("Connexions r\u00E9ussies")}</option><option value="0">{tr("\u00C9checs de connexion")}</option></select></div>
          </div></div>
          <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Date / heure")}</th><th>{tr("Identifiant")}</th><th>{tr("R\u00E9sultat")}</th><th>{tr("Motif d\u2019\u00E9chec")}</th><th>{tr("Adresse IP")}</th><th>{tr("Navigateur / appareil")}</th></tr></thead>
            <tbody>{!loading && logins.map((l: any) => <tr key={l.id}><td className="text-[12px] whitespace-nowrap">{fmtDateTime(l.created_at)}</td><td className="font-mono text-[12.5px]">{l.username}</td><td>{l.success ? <Badge tone="green">{tr("R\u00E9ussie")}</Badge> : <Badge tone="red">{tr("\u00C9chou\u00E9e")}</Badge>}</td><td className="text-[12px]">{l.failure_reason || l.reason || '—'}</td><td className="text-[12px] font-mono">{l.ip_address || '—'}</td><td className="text-[12px] max-w-[320px] truncate" title={l.user_agent || ''}>{l.user_agent || '—'}</td></tr>)}</tbody>
          </table></div>{loading && <Loader />}{!loading && logins.length === 0 && <Empty icon={History} title={tr("Aucune connexion enregistr\u00E9e")}/>}</div>
        </>)}
    </div>);
}
// ============================ PARAMÈTRES & SAUVEGARDES ===============
const SETTING_GROUPS: {
    title: string;
    fields: {
        key: string;
        label: string;
        type?: 'text' | 'number' | 'textarea' | 'checkbox' | 'select';
        options?: {
            value: string;
            label: string;
        }[];
        hint?: string;
    }[];
}[] = [
    { title: 'Devise et taux de change', fields: [
            { key: 'currency', label: 'Devise d’affichage', type: 'select', options: [{ value: 'CDF', label: 'Franc congolais (CDF)' }, { value: 'USD', label: 'Dollar américain (USD)' }], hint: 'Les montants restent enregistrés en francs congolais (CDF) dans la base. Si vous choisissez le dollar américain (USD), tous les montants affichés et imprimés sont convertis selon ce taux.' },
            { key: 'exchange_rate_usd', label: 'Taux de change (CDF pour 1 USD)', type: 'number', hint: 'Nombre entier de francs congolais pour 1 dollar américain. Exemple : 2800.' },
        ] },
    { title: 'Identité de la pharmacie', fields: [
            { key: 'pharmacy_name', label: 'Nom de la pharmacie' }, { key: 'pharmacy_slogan', label: 'Slogan' },
            { key: 'pharmacy_address', label: 'Adresse' }, { key: 'pharmacy_phone', label: 'Téléphone' }, { key: 'pharmacy_email', label: 'Adresse électronique' },
            { key: 'pharmacy_rccm', label: 'Numéro RCCM' }, { key: 'pharmacy_id_national', label: 'Identifiant national' }, { key: 'invoice_footer', label: 'Message de bas de facture', type: 'textarea' },
        ] },
    { title: 'Ventes & stock', fields: [
            { key: 'max_discount_percent', label: 'Remise maximale sans autorisation illimitée (%)', type: 'number', hint: 'Plafond appliqué aux utilisateurs ayant la permission « Accorder une remise ». Les utilisateurs sans cette permission ne peuvent pas remiser.' },
            { key: 'expiry_alert_days', label: 'Seuil d’alerte d’expiration (jours)', type: 'number', hint: 'Les lots qui expirent dans ce délai déclenchent une alerte et une notification.' },
        ] },
    { title: 'Sécurité', fields: [{ key: 'session_timeout_minutes', label: 'Délai d’inactivité avant déconnexion (minutes)', type: 'number', hint: 'Entre 5 et 480 minutes.' }] },
    { title: 'Sauvegardes automatiques', fields: [
            { key: 'auto_backup_enabled', label: 'Activer les sauvegardes automatiques', type: 'checkbox' },
            { key: 'auto_backup_frequency_hours', label: 'Fréquence (heures)', type: 'number' }, { key: 'backup_retention', label: 'Nombre de sauvegardes conservées', type: 'number' },
        ] },
];
export function SettingsPage() {
    const { can } = useAuth();
    const money = useMoney();
    const { lang, setLang } = useLang();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const canBackup = can('backup.manage');
    const [tab, setTab] = useState(searchParams.get('tab') === 'backups' && canBackup ? 'backups' : 'settings');
    const [settings, setSettings] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const editable = can('settings.manage');
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setSettings((await api.get('/settings')).settings);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [toast]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { if (searchParams.get('tab') === 'backups' && canBackup)
        setTab('backups'); }, [searchParams, canBackup]);
    const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); };
    const save = async () => {
        setBusy(true);
        try {
            const r = await api.put('/settings', settings);
            setSettings(r.settings);
            await money.refresh();
            toast(tr('Paramètres enregistrés.'));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<div>
      <PageHead title={tr('Paramètres & sauvegardes')} sub={tr('Identité de l’officine, règles de gestion, sécurité, sauvegardes et intégrité de la base de données.')}/>
      <div className="flex flex-wrap gap-1.5 mb-4">
        <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => changeTab('settings')}>{tr('Paramètres généraux')}</button>
        {canBackup && <button className={`tab ${tab === 'backups' ? 'active' : ''}`} onClick={() => changeTab('backups')}><DatabaseBackup size={14} className="inline mr-1.5"/>{tr('Sauvegardes & intégrité')}</button>}
      </div>
      {tab === 'settings' && (loading ? <div className="card"><Loader /></div> : (<div className="space-y-4">
            {!editable && <div className="rounded-xl px-4 py-3 text-[12.5px]" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>{tr('Lecture seule : la modification des paramètres nécessite l’autorisation « Gérer les paramètres ».')}</div>}
            {SETTING_GROUPS.map((g) => (<div key={g.title} className="card card-pad">
                <h3 className="m-0 mb-4 text-[15px] font-extrabold">{tr(g.title)}</h3>
                <div className="grid md:grid-cols-2 gap-x-5 gap-y-4">
                  {g.fields.map((fl) => {
                    const val = settings[fl.key] ?? '';
                    return (<div key={fl.key} className={fl.type === 'textarea' || fl.key === 'pharmacy_address' ? 'md:col-span-2' : ''}>
                        {fl.type === 'checkbox' ? (<label className="flex items-center gap-2.5 text-[13.5px] font-semibold cursor-pointer pt-1"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={val === 'true'} disabled={!editable} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.checked ? 'true' : 'false' })}/> {tr(fl.label)}</label>) : fl.type === 'select' ? (<><label className="label">{tr(fl.label)}</label><select className="select" disabled={!editable} value={val} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.value })}>{(fl.options ?? []).map((o) => <option key={o.value} value={o.value}>{tr(o.label)}</option>)}</select></>) : (<><label className="label">{tr(fl.label)}</label>
                            {fl.type === 'textarea' ? <textarea className="textarea" disabled={!editable} value={val} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.value })}/> : <input type={fl.type === 'number' ? 'number' : 'text'} className="input" disabled={!editable} value={val} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.value })}/>}
                          </>)}
                        {fl.hint && <div className="muted text-[11.5px] mt-1.5">{tr(fl.hint)}</div>}
                      </div>);
                })}
                </div>
              </div>))}
            <LicenseCard />
            <div className="card card-pad">
              <h3 className="m-0 mb-4 text-[15px] font-extrabold">{tr('Langue de l’interface')}</h3>
              <div className="max-w-xs">
                <label className="label">{tr('Langue')}</label>
                <select className="select" value={lang} onChange={(e) => setLang(e.target.value as 'fr' | 'en')}>
                  <option value="fr">{tr('Français')}</option>
                  <option value="en">{tr("English")}</option>
                </select>
                <div className="muted text-[11.5px] mt-1.5">{tr('Langue affichée dans les menus et écrans traduits.')}</div>
              </div>
            </div>
            {editable && <div className="flex justify-end sticky bottom-3"><button className="btn btn-primary !px-6 !py-3 shadow-lg" onClick={save} disabled={busy}>{busy ? <Spinner size={16}/> : <Save size={16}/>} {tr('Enregistrer les paramètres')}</button></div>}
          </div>))}
      {tab === 'backups' && canBackup && <BackupsPanel />}
    </div>);
}
function LicenseCard() {
    const toast = useToast();
    const { can } = useAuth();
    const { license, refresh } = useLicense();
    const editable = can('settings.manage');
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState(false);
    const activate = async () => {
        if (!key.trim()) {
            toast(tr('La clé de licence est obligatoire.'), 'error');
            return;
        }
        setBusy(true);
        try {
            await api.post('/license', { key: key.trim() });
            setKey('');
            await refresh();
            toast(tr('Clé de licence activée.'));
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    return (<div className="card card-pad">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="m-0 text-[15px] font-extrabold">{tr('Licence du produit')}</h3>
        {license && (license.status === 'licensed' ? <Badge tone="green">{tr('Licence active')}</Badge> : license.status === 'trial' ? <Badge tone="amber">{tr('Essai gratuit')}</Badge> : <Badge tone="red">{tr('Essai terminé')}</Badge>)}
      </div>
      {license && (<div className="grid sm:grid-cols-2 gap-3 mb-4 text-[13px]">
          {license.status === 'licensed' && (<div>
              <div className="muted text-[11.5px] font-bold uppercase tracking-wide">{tr(license.perpetual ? 'Licence perpétuelle' : 'Licence valable jusqu’au')}</div>
              <div className="font-extrabold mt-0.5">{license.perpetual ? '—' : fmtDate(license.expires_at)}</div>
            </div>)}
          {license.status === 'trial' && (<>
              <div>
                <div className="muted text-[11.5px] font-bold uppercase tracking-wide">{tr('Jours restants')}</div>
                <div className="font-extrabold mt-0.5">{license.days_left} / {license.trial_days}</div>
              </div>
              <div>
                <div className="muted text-[11.5px] font-bold uppercase tracking-wide">{tr('Fin de la période d’essai')}</div>
                <div className="font-extrabold mt-0.5">{fmtDate(license.trial_ends_at)}</div>
              </div>
            </>)}
          {license.status === 'expired' && (<div>
              <div className="muted text-[11.5px] font-bold uppercase tracking-wide">{tr('Fin de la période d’essai')}</div>
              <div className="font-extrabold mt-0.5">{fmtDate(license.trial_ends_at)}</div>
            </div>)}
        </div>)}
      {editable && (<div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[240px]">
            <label className="label">{tr('Clé de licence')}</label>
            <input className="input font-mono" value={key} onChange={(e) => setKey(e.target.value)} placeholder="PB-XXXX-XXXX-XXXX-XXXX"/>
          </div>
          <button className="btn btn-primary" onClick={activate} disabled={busy}>{busy ? <Spinner size={15}/> : <KeyRound size={16}/>} {tr('Activer la licence')}</button>
        </div>)}
      <div className="muted text-[11.5px] mt-2.5">{tr('Entrez votre clé de licence pour activer le produit.')} {tr('La licence est enregistrée dans le dossier de données de l’application et reste valable après une mise à jour.')}</div>
    </div>);
}

function BackupsPanel() {
    const toast = useToast();
    const [items, setItems] = useState<any[]>([]);
    const [integrity, setIntegrity] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState('');
    const [restoreItem, setRestoreItem] = useState<any>(null);
    const [confirmText, setConfirmText] = useState('');
    const [restoring, setRestoring] = useState(false);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [b, i] = await Promise.all([api.get('/backups'), api.get('/backups/integrity')]);
            setItems(b.items);
            setIntegrity(i);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setLoading(false);
        }
    }, [toast]);
    useEffect(() => { load(); }, [load]);
    const create = async () => {
        setBusy(true);
        try {
            const r = await api.post('/backups', { note: note || undefined });
            toast(`${tr('Sauvegarde')} ${r.filename} ${tr('créée')} (${fmtBytes(r.size)}).`);
            setNote('');
            await load();
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setBusy(false);
        }
    };
    const restore = async () => {
        if (confirmText.trim().toUpperCase() !== 'RESTAURER') {
            toast(tr("Saisissez exactement RESTAURER pour confirmer."), 'error');
            return;
        }
        setRestoring(true);
        try {
            await api.post('/backups/restore', { id: restoreItem.id, confirmation: 'RESTAURER' });
            toast(tr("Base de donn\u00E9es restaur\u00E9e. Reconnectez-vous."), 'success');
            setTimeout(() => { window.location.href = '/login'; }, 900);
        }
        catch (e) {
            toast(errMsg(e), 'error');
            setRestoring(false);
        }
    };
    return (<div className="space-y-4">
      {integrity && (<div className="card card-pad">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: integrity.ok ? 'var(--green-soft)' : 'var(--red-soft)', color: integrity.ok ? 'var(--green)' : 'var(--red)' }}><ShieldCheck size={20}/></div><div><div className="font-extrabold text-[15px]">{tr("Int\u00E9grit\u00E9 de la base :")} {integrity.ok ? 'OK' : tr("Anomalies d\u00E9tect\u00E9es")}</div><div className="muted text-[12px]">{tr("Contr\u00F4le du")} {fmtDateTime(integrity.checked_at)} {tr("\u00B7 journal")} {integrity.journal_mode} {tr("\u00B7 taille")} {fmtBytes(integrity.db_size)}</div></div></div>
            <button className="btn btn-secondary btn-sm" onClick={load}><RefreshCw size={14}/> {tr("Rev\u00E9rifier")}</button>
          </div>
          <div className="grid grid-cols-3 md:grid-cols-5 xl:grid-cols-9 gap-2.5">
            {Object.entries(integrity.counts).map(([k, v]) => <div key={k} className="rounded-xl px-3 py-2.5 text-center" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="text-[16px] font-extrabold tabular-nums">{fmtNum(v as number)}</div><div className="muted text-[10.5px] uppercase tracking-wide font-bold">{k.replaceAll('_', ' ')}</div></div>)}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[12px] muted"><span>{tr("R\u00E9sultat PRAGMA integrity_check :")} <b style={{ color: 'var(--text)' }}>{(integrity.integrity || []).join(', ')}</b></span><span>{tr("Erreurs de cl\u00E9s \u00E9trang\u00E8res :")} <b style={{ color: 'var(--text)' }}>{integrity.foreign_key_errors}</b></span><span>{tr("Derni\u00E8re sauvegarde :")} <b style={{ color: 'var(--text)' }}>{integrity.last_backup ? `${integrity.last_backup.filename} (${fmtDateTime(integrity.last_backup.created_at)})` : 'aucune'}</b></span></div>
        </div>)}
      <div className="card card-pad">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]"><label className="label">{tr("Nouvelle sauvegarde manuelle")}</label><input className="input" placeholder={tr("Note facultative (ex. avant inventaire, avant mise \u00E0 jour\u2026)")} value={note} onChange={(e) => setNote(e.target.value)}/></div>
          <button className="btn btn-primary" onClick={create} disabled={busy}>{busy ? <Spinner size={15}/> : <DatabaseBackup size={16}/>} {tr("Cr\u00E9er une sauvegarde")}</button>
        </div>
        <div className="muted text-[12px] mt-2.5">{tr("La sauvegarde utilise l\u2019API de sauvegarde en ligne SQLite (coh\u00E9rente m\u00EAme pendant l\u2019utilisation), v\u00E9rifie son empreinte SHA-256 puis applique la r\u00E9tention configur\u00E9e. Les sauvegardes automatiques sont planifi\u00E9es par le serveur selon les param\u00E8tres.")}</div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>{tr("Fichier")}</th><th>{tr("Type")}</th><th>{tr("Date")}</th><th className="right">{tr("Taille")}</th><th>{tr("Statut")}</th><th>{tr("Note")}</th><th>{tr("Agent")}</th><th className="right">{tr("Actions")}</th></tr></thead>
          <tbody>{!loading && items.map((b) => (<tr key={b.id}>
              <td className="font-mono text-[12px] font-semibold">{b.filename}<div className="muted font-sans font-normal text-[10.5px]">{(b.checksum || '').slice(0, 16)}…</div></td>
              <td>{b.type === 'auto' ? <Badge tone="blue">{tr("Automatique")}</Badge> : <Badge tone="violet">{tr("Manuelle")}</Badge>}</td><td className="text-[12px] whitespace-nowrap">{fmtDateTime(b.created_at)}</td><td className="num">{fmtBytes(b.size)}</td>
              <td>{b.status === 'success' ? <Badge tone="green">{tr("R\u00E9ussie")}</Badge> : <Badge tone="red">{tr("\u00C9chec")}</Badge>}{b.verified ? <span className="muted text-[11px]"> {tr("\u00B7 v\u00E9rifi\u00E9e")}</span> : null}</td>
              <td className="text-[12px] max-w-[220px]">{b.note || '—'}</td><td className="text-[12px]">{b.created_by_name || tr("Syst\u00E8me")}</td>
              <td className="right whitespace-nowrap">
                {b.status === 'success' && <button className="btn btn-ghost btn-sm" title={tr("T\u00E9l\u00E9charger")} onClick={() => openApiFile(`/backups/${b.id}/download`, undefined, false)}><Download size={15}/></button>}
                {b.status === 'success' && <button className="btn btn-secondary btn-sm" onClick={() => { setRestoreItem(b); setConfirmText(''); }}><RotateCcw size={13}/> {tr("Restaurer")}</button>}
              </td>
            </tr>))}</tbody>
        </table></div>
        {loading && <Loader />}{!loading && items.length === 0 && <Empty icon={DatabaseBackup} title={tr("Aucune sauvegarde")} text={tr("Cr\u00E9ez une premi\u00E8re sauvegarde manuelle ou attendez la prochaine sauvegarde automatique.")}/>}
      </div>
      <Modal open={!!restoreItem} onClose={() => { if (!restoring)
        setRestoreItem(null); }} width={520} title={tr("Restaurer une sauvegarde")} subtitle={restoreItem?.filename} footer={<><button className="btn btn-secondary" onClick={() => setRestoreItem(null)} disabled={restoring}>{tr("Annuler")}</button><button className="btn btn-danger" onClick={restore} disabled={restoring || confirmText.trim().toUpperCase() !== 'RESTAURER'}>{restoring ? <Spinner size={15}/> : <HardDriveDownload size={15}/>} {tr("Restaurer la base")}</button></>}>
        <div className="space-y-3">
          <div className="rounded-xl px-4 py-3 text-[12.5px]" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>{tr("Attention : la base actuelle sera remplac\u00E9e par la sauvegarde du")} <b>{fmtDateTime(restoreItem?.created_at)}</b>{tr(". Toutes les donn\u00E9es cr\u00E9\u00E9es apr\u00E8s cette date seront perdues. Une sauvegarde de s\u00E9curit\u00E9 de la base actuelle est cr\u00E9\u00E9e automatiquement avant la restauration. Tous les utilisateurs devront se reconnecter.")}</div>
          <div><label className="label">{tr("Saisissez RESTAURER pour confirmer *")}</label><input className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={tr("RESTAURER")} autoFocus/></div>
        </div>
      </Modal>
    </div>);
}
