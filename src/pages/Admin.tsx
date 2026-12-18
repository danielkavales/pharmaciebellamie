import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, DatabaseBackup, Download, HardDriveDownload, History, KeyRound, Pencil, Plus, RefreshCw, RotateCcw, Save, ShieldCheck, UserCheck, UserX, Users as UsersIcon } from 'lucide-react';
import { api, Badge, Confirm, Empty, errMsg, fmtBytes, fmtDate, fmtDateTime, fmtNum, Loader, Modal, openApiFile, PageHead, Pagination, Spinner, useAuth, useToast } from '../lib';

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
    try { const [u, m] = await Promise.all([api.get('/users'), api.get('/users/meta')]); setUsers(u.items); setMeta(m); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = searchParams.get('tab'); if (t === 'audit' && canAudit) setTab('audit'); if (t === 'users') setTab('users'); }, [searchParams, canAudit]);
  const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); };

  const toggleActive = async () => {
    if (!toggleUser) return;
    try { await api.put(`/users/${toggleUser.id}`, { full_name: toggleUser.full_name, email: toggleUser.email || '', phone: toggleUser.phone || '', role_id: toggleUser.role_id, active: !toggleUser.active, permissions: toggleUser.permissions }); toast(toggleUser.active ? 'Utilisateur désactivé : il ne peut plus se connecter.' : 'Utilisateur réactivé.'); setToggleUser(null); load(); }
    catch (e) { toast(errMsg(e), 'error'); }
  };

  return (
    <div>
      <PageHead title="Utilisateurs, rôles & audit" sub="Comptes, rôles et permissions fines, traçabilité des connexions et des actions sensibles.">
        {tab === 'users' && <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={15} /> Nouvel utilisateur</button>}
      </PageHead>
      <div className="flex flex-wrap gap-1.5 mb-4">
        <button className={`tab ${tab === 'users' ? 'active' : ''}`} onClick={() => changeTab('users')}><UsersIcon size={14} className="inline mr-1.5" />Utilisateurs</button>
        {canAudit && <button className={`tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => changeTab('audit')}><Activity size={14} className="inline mr-1.5" />Journal d’activité & connexions</button>}
      </div>
      {tab === 'users' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Utilisateur</th><th>Identifiant</th><th>Rôle</th><th>Contact</th><th>Dernière connexion</th><th>Statut</th><th className="right">Actions</th></tr></thead>
            <tbody>{!loading && users.map((u) => (
              <tr key={u.id}>
                <td><div className="font-bold">{u.full_name}{u.id === user?.id && <span className="muted font-normal"> (vous)</span>}</div>{u.has_custom_permissions && <Badge tone="violet">Permissions personnalisées</Badge>}</td>
                <td className="font-mono text-[12.5px]">{u.username}</td><td><Badge tone="blue">{u.role_name}</Badge></td>
                <td className="text-[12px]">{u.email || '—'}<div className="muted">{u.phone || ''}</div></td>
                <td className="text-[12px]">{u.last_login_at ? fmtDateTime(u.last_login_at) : 'Jamais connecté'}</td>
                <td>{u.active ? <Badge tone="green">Actif</Badge> : <Badge tone="slate">Désactivé</Badge>}{u.must_change_password && <> <Badge tone="amber">Doit changer le mot de passe</Badge></>}</td>
                <td className="right whitespace-nowrap">
                  <button className="btn btn-ghost btn-sm" title="Modifier" onClick={() => { setEditing(u); setFormOpen(true); }}><Pencil size={15} /></button>
                  <button className="btn btn-ghost btn-sm" title="Réinitialiser le mot de passe" onClick={() => setResetUser(u)}><KeyRound size={15} /></button>
                  {u.id !== user?.id && <button className="btn btn-ghost btn-sm" title={u.active ? 'Désactiver' : 'Réactiver'} onClick={() => setToggleUser(u)}>{u.active ? <UserX size={15} /> : <UserCheck size={15} />}</button>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
          {loading && <Loader />}
        </div>
      )}
      {tab === 'audit' && canAudit && <AuditPanel />}
      <UserFormModal open={formOpen} user={editing} roles={meta.roles} permissions={meta.permissions} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load(); }} />
      <ResetPasswordModal user={resetUser} onClose={() => setResetUser(null)} />
      <Confirm open={!!toggleUser} title={toggleUser?.active ? 'Désactiver cet utilisateur ?' : 'Réactiver cet utilisateur ?'} message={toggleUser?.active ? <><b>{toggleUser?.full_name}</b> ne pourra plus se connecter. Son historique et ses ventes sont conservés.</> : <><b>{toggleUser?.full_name}</b> pourra de nouveau se connecter avec son mot de passe actuel.</>} confirmLabel={toggleUser?.active ? 'Désactiver' : 'Réactiver'} danger={toggleUser?.active} onClose={() => setToggleUser(null)} onConfirm={toggleActive} />
    </div>
  );
}

function UserFormModal({ open, user, roles, permissions, onClose, onSaved }: { open: boolean; user: any; roles: any[]; permissions: any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({ username: '', full_name: '', email: '', phone: '', role_id: '', password: '', active: true, must_change_password: true });
  const [custom, setCustom] = useState(false);
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const roleDefaults = useMemo(() => new Set((roles.find((r) => String(r.id) === String(f.role_id))?.permissions ?? []) as string[]), [roles, f.role_id]);

  useEffect(() => {
    if (!open) return;
    if (user) { setF({ username: user.username, full_name: user.full_name || '', email: user.email || '', phone: user.phone || '', role_id: String(user.role_id), password: '', active: !!user.active, must_change_password: false }); setCustom(!!user.has_custom_permissions); setPerms(new Set(user.permissions || [])); }
    else { const def = roles.find((r) => r.code === 'cashier') || roles[0]; setF({ username: '', full_name: '', email: '', phone: '', role_id: def ? String(def.id) : '', password: '', active: true, must_change_password: true }); setCustom(false); setPerms(new Set(def?.permissions || [])); }
  }, [open, user, roles]);

  const onRoleChange = (rid: string) => { setF({ ...f, role_id: rid }); setCustom(false); setPerms(new Set(roles.find((r) => String(r.id) === rid)?.permissions || [])); };
  const togglePerm = (code: string) => { const n = new Set(perms); if (n.has(code)) n.delete(code); else n.add(code); setPerms(n); setCustom(true); };
  const toggleCustom = (checked: boolean) => {
    if (!checked) { setPerms(new Set(roleDefaults)); setCustom(false); } else { setCustom(true); }
  };
  const modules = useMemo(() => { const map = new Map<string, any[]>(); for (const p of permissions) { if (!map.has(p.module)) map.set(p.module, []); map.get(p.module)!.push(p); } return [...map.entries()]; }, [permissions]);

  const submit = async () => {
    if (!f.username.trim() || !f.full_name.trim() || !f.role_id) { toast('Identifiant, nom complet et rôle sont obligatoires.', 'error'); return; }
    if (!user && !f.password) { toast('Le mot de passe est obligatoire.', 'error'); return; }
    setBusy(true);
    const permissionList = custom ? [...perms] : [...roleDefaults];
    try {
      if (user) { await api.put(`/users/${user.id}`, { full_name: f.full_name, email: f.email, phone: f.phone, role_id: Number(f.role_id), active: f.active, permissions: permissionList }); toast('Utilisateur mis à jour.'); }
      else { await api.post('/users', { username: f.username.trim(), full_name: f.full_name, email: f.email, phone: f.phone, role_id: Number(f.role_id), password: f.password, must_change_password: f.must_change_password, permissions: permissionList }); toast('Utilisateur créé.'); }
      onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} width={820} title={user ? `Modifier ${user.full_name}` : 'Nouvel utilisateur'} subtitle="Le rôle donne un ensemble de permissions par défaut ; vous pouvez les ajuster individuellement."
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Enregistrer</button></>}>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">Nom complet *</label><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
          <div><label className="label">Identifiant de connexion *</label><input className="input" value={f.username} disabled={!!user} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="ex. jdupont" /></div>
          <div><label className="label">Adresse électronique</label><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div><label className="label">Téléphone</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label className="label">Rôle *</label><select className="select" value={f.role_id} onChange={(e) => onRoleChange(e.target.value)}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          {!user && <div><label className="label">Mot de passe initial *</label><input className="input" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="8+ caractères, majuscule, minuscule, chiffre" autoComplete="new-password" /></div>}
        </div>
        <div className="flex flex-wrap gap-4">
          {user ? <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Compte actif</label>
            : <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={!!f.must_change_password} onChange={(e) => setF({ ...f, must_change_password: e.target.checked })} /> Exiger le changement du mot de passe à la première connexion</label>}
        </div>
        <div className="rounded-xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div><div className="font-extrabold text-[13.5px]">Permissions</div><div className="muted text-[12px]">Par défaut celles du rôle « {roles.find((r) => String(r.id) === String(f.role_id))?.name || '—'} ».</div></div>
            <label className="flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={custom} onChange={(e) => toggleCustom(e.target.checked)} /> Personnaliser les permissions</label>
          </div>
          {custom && (
            <div className="grid sm:grid-cols-2 gap-x-5 gap-y-2 mt-3 max-h-[260px] overflow-y-auto pr-1">
              {modules.map(([mod, list]) => (
                <div key={mod}>
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider muted mt-2 mb-1">{mod}</div>
                  {list.map((p) => <label key={p.code} className="flex items-start gap-2 text-[12.5px] py-0.5 cursor-pointer"><input type="checkbox" className="w-3.5 h-3.5 mt-0.5 accent-[var(--brand)]" checked={perms.has(p.code)} onChange={() => togglePerm(p.code)} /><span>{p.label}</span></label>)}
                </div>
              ))}
            </div>
          )}
          {!custom && <div className="muted text-[12px] mt-2">{roleDefaults.size} permission(s) accordée(s) via le rôle.</div>}
        </div>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }: { user: any; onClose: () => void }) {
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [requireChange, setRequireChange] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (user) { setPw(''); setRequireChange(true); } }, [user]);
  const submit = async () => {
    if (!pw) { toast('Saisissez le nouveau mot de passe.', 'error'); return; }
    setBusy(true);
    try { await api.post(`/users/${user.id}/reset-password`, { new_password: pw, require_change: requireChange }); toast(`Mot de passe de ${user.full_name} réinitialisé.`); onClose(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!user} onClose={onClose} width={440} title="Réinitialiser le mot de passe" subtitle={user ? `${user.full_name} (${user.username})` : ''} footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Annuler</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner size={15} />} Réinitialiser</button></>}>
      <div className="space-y-3">
        <div><label className="label">Nouveau mot de passe *</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8+ caractères, majuscule, minuscule, chiffre" autoComplete="new-password" /></div>
        <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={requireChange} onChange={(e) => setRequireChange(e.target.checked)} /> Exiger le changement à la prochaine connexion</label>
      </div>
    </Modal>
  );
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
    try { if (tab === 'activity') setActivity(await api.get('/audit/activity', filters)); else setLogins((await api.get('/audit/logins', lf)).items); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [tab, filters, lf, toast]);
  useEffect(() => { const t = setTimeout(load, 220); return () => clearTimeout(t); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5"><button className={`tab ${tab === 'activity' ? 'active' : ''}`} onClick={() => setTab('activity')}><Activity size={14} className="inline mr-1.5" />Actions enregistrées</button><button className={`tab ${tab === 'logins' ? 'active' : ''}`} onClick={() => setTab('logins')}><History size={14} className="inline mr-1.5" />Historique des connexions</button></div>
      {tab === 'activity' ? (
        <>
          <div className="card card-pad"><div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="lg:col-span-2"><label className="label">Recherche</label><input className="input" placeholder="Action, utilisateur, détail…" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value, page: 1 })} /></div>
            <div><label className="label">Module</label><select className="select" value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value, page: 1 })}><option value="">Tous</option>{activity.modules.map((m: string) => <option key={m} value={m}>{m}</option>)}</select></div>
            <div><label className="label">Du</label><input type="date" className="input" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value, page: 1 })} /></div>
            <div><label className="label">Au</label><input type="date" className="input" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value, page: 1 })} /></div>
          </div></div>
          <div className="card overflow-hidden">
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date / heure</th><th>Utilisateur</th><th>Action</th><th>Module</th><th>Référence</th><th>Détails</th></tr></thead>
              <tbody>{!loading && activity.items.map((a: any) => <tr key={a.id}><td className="text-[12px] whitespace-nowrap">{fmtDateTime(a.created_at)}</td><td className="text-[12.5px] font-semibold">{a.username || 'Système'}</td><td className="font-semibold text-[12.5px]">{a.action}</td><td><Badge tone="slate">{a.module}</Badge></td><td className="text-[12px]">{a.entity_type ? `${a.entity_type}${a.entity_id ? ' #' + a.entity_id : ''}` : '—'}</td><td className="text-[12px] max-w-[380px] break-words">{a.details || '—'}</td></tr>)}</tbody>
            </table></div>
            {loading && <Loader />}{!loading && activity.items.length === 0 && <Empty icon={Activity} title="Aucune action" text="Les ventes, annulations, retours, réceptions, ajustements, paramètres et connexions sont tracés automatiquement." />}
            <Pagination page={activity.page} pages={activity.pages} onPage={(p) => setFilters({ ...filters, page: p })} />
          </div>
        </>
      ) : (
        <>
          <div className="card card-pad"><div className="grid sm:grid-cols-3 gap-3 items-end">
            <div><label className="label">Identifiant</label><input className="input" placeholder="Rechercher un utilisateur…" value={lf.username} onChange={(e) => setLf({ ...lf, username: e.target.value })} /></div>
            <div><label className="label">Résultat</label><select className="select" value={lf.success} onChange={(e) => setLf({ ...lf, success: e.target.value })}><option value="">Tous</option><option value="1">Connexions réussies</option><option value="0">Échecs de connexion</option></select></div>
          </div></div>
          <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="table"><thead><tr><th>Date / heure</th><th>Identifiant</th><th>Résultat</th><th>Motif d’échec</th><th>Adresse IP</th><th>Navigateur / appareil</th></tr></thead>
            <tbody>{!loading && logins.map((l: any) => <tr key={l.id}><td className="text-[12px] whitespace-nowrap">{fmtDateTime(l.created_at)}</td><td className="font-mono text-[12.5px]">{l.username}</td><td>{l.success ? <Badge tone="green">Réussie</Badge> : <Badge tone="red">Échouée</Badge>}</td><td className="text-[12px]">{l.failure_reason || l.reason || '—'}</td><td className="text-[12px] font-mono">{l.ip_address || '—'}</td><td className="text-[12px] max-w-[320px] truncate" title={l.user_agent || ''}>{l.user_agent || '—'}</td></tr>)}</tbody>
          </table></div>{loading && <Loader />}{!loading && logins.length === 0 && <Empty icon={History} title="Aucune connexion enregistrée" />}</div>
        </>
      )}
    </div>
  );
}

// ============================ PARAMÈTRES & SAUVEGARDES ===============
const SETTING_GROUPS: { title: string; fields: { key: string; label: string; type?: 'text' | 'number' | 'textarea' | 'checkbox'; hint?: string }[] }[] = [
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
    try { setSettings((await api.get('/settings')).settings); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (searchParams.get('tab') === 'backups' && canBackup) setTab('backups'); }, [searchParams, canBackup]);
  const changeTab = (k: string) => { setTab(k); setSearchParams({ tab: k }); };

  const save = async () => {
    setBusy(true);
    try { const r = await api.put('/settings', settings); setSettings(r.settings); toast('Paramètres enregistrés.'); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHead title="Paramètres & sauvegardes" sub="Identité de l’officine, règles de gestion, sécurité, sauvegardes et intégrité de la base de données." />
      <div className="flex flex-wrap gap-1.5 mb-4">
        <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => changeTab('settings')}>Paramètres généraux</button>
        {canBackup && <button className={`tab ${tab === 'backups' ? 'active' : ''}`} onClick={() => changeTab('backups')}><DatabaseBackup size={14} className="inline mr-1.5" />Sauvegardes & intégrité</button>}
      </div>
      {tab === 'settings' && (
        loading ? <div className="card"><Loader /></div> : (
          <div className="space-y-4">
            {!editable && <div className="rounded-xl px-4 py-3 text-[12.5px]" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>Lecture seule : la modification des paramètres nécessite l’autorisation « Gérer les paramètres ».</div>}
            {SETTING_GROUPS.map((g) => (
              <div key={g.title} className="card card-pad">
                <h3 className="m-0 mb-4 text-[15px] font-extrabold">{g.title}</h3>
                <div className="grid md:grid-cols-2 gap-x-5 gap-y-4">
                  {g.fields.map((fl) => {
                    const val = settings[fl.key] ?? '';
                    return (
                      <div key={fl.key} className={fl.type === 'textarea' || fl.key === 'pharmacy_address' ? 'md:col-span-2' : ''}>
                        {fl.type === 'checkbox' ? (
                          <label className="flex items-center gap-2.5 text-[13.5px] font-semibold cursor-pointer pt-1"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={val === 'true'} disabled={!editable} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.checked ? 'true' : 'false' })} /> {fl.label}</label>
                        ) : (
                          <><label className="label">{fl.label}</label>
                            {fl.type === 'textarea' ? <textarea className="textarea" disabled={!editable} value={val} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.value })} /> : <input type={fl.type === 'number' ? 'number' : 'text'} className="input" disabled={!editable} value={val} onChange={(e) => setSettings({ ...settings, [fl.key]: e.target.value })} />}
                          </>
                        )}
                        {fl.hint && <div className="muted text-[11.5px] mt-1.5">{fl.hint}</div>}
                      </div>
                    );
                  })}
                  {g.title === 'Identité de la pharmacie' && <div className="md:col-span-2"><label className="label">Devise</label><input className="input" disabled value="Franc congolais (CDF) — montants stockés en entiers" /></div>}
                </div>
              </div>
            ))}
            {editable && <div className="flex justify-end sticky bottom-3"><button className="btn btn-primary !px-6 !py-3 shadow-lg" onClick={save} disabled={busy}>{busy ? <Spinner size={16} /> : <Save size={16} />} Enregistrer les paramètres</button></div>}
          </div>
        )
      )}
      {tab === 'backups' && canBackup && <BackupsPanel />}
    </div>
  );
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
    try { const [b, i] = await Promise.all([api.get('/backups'), api.get('/backups/integrity')]); setItems(b.items); setIntegrity(i); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    try { const r = await api.post('/backups', { note: note || undefined }); toast(`Sauvegarde ${r.filename} créée (${fmtBytes(r.size)}).`); setNote(''); await load(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const restore = async () => {
    if (confirmText.trim().toUpperCase() !== 'RESTAURER') { toast('Saisissez exactement RESTAURER pour confirmer.', 'error'); return; }
    setRestoring(true);
    try { await api.post('/backups/restore', { id: restoreItem.id, confirmation: 'RESTAURER' }); toast('Base de données restaurée. Reconnectez-vous.', 'success'); setTimeout(() => { window.location.href = '/login'; }, 900); }
    catch (e) { toast(errMsg(e), 'error'); setRestoring(false); }
  };

  return (
    <div className="space-y-4">
      {integrity && (
        <div className="card card-pad">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: integrity.ok ? 'var(--green-soft)' : 'var(--red-soft)', color: integrity.ok ? 'var(--green)' : 'var(--red)' }}><ShieldCheck size={20} /></div><div><div className="font-extrabold text-[15px]">Intégrité de la base : {integrity.ok ? 'OK' : 'Anomalies détectées'}</div><div className="muted text-[12px]">Contrôle du {fmtDateTime(integrity.checked_at)} · journal {integrity.journal_mode} · taille {fmtBytes(integrity.db_size)}</div></div></div>
            <button className="btn btn-secondary btn-sm" onClick={load}><RefreshCw size={14} /> Revérifier</button>
          </div>
          <div className="grid grid-cols-3 md:grid-cols-5 xl:grid-cols-9 gap-2.5">
            {Object.entries(integrity.counts).map(([k, v]) => <div key={k} className="rounded-xl px-3 py-2.5 text-center" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="text-[16px] font-extrabold tabular-nums">{fmtNum(v as number)}</div><div className="muted text-[10.5px] uppercase tracking-wide font-bold">{k.replaceAll('_', ' ')}</div></div>)}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[12px] muted"><span>Résultat PRAGMA integrity_check : <b style={{ color: 'var(--text)' }}>{(integrity.integrity || []).join(', ')}</b></span><span>Erreurs de clés étrangères : <b style={{ color: 'var(--text)' }}>{integrity.foreign_key_errors}</b></span><span>Dernière sauvegarde : <b style={{ color: 'var(--text)' }}>{integrity.last_backup ? `${integrity.last_backup.filename} (${fmtDateTime(integrity.last_backup.created_at)})` : 'aucune'}</b></span></div>
        </div>
      )}
      <div className="card card-pad">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]"><label className="label">Nouvelle sauvegarde manuelle</label><input className="input" placeholder="Note facultative (ex. avant inventaire, avant mise à jour…)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <button className="btn btn-primary" onClick={create} disabled={busy}>{busy ? <Spinner size={15} /> : <DatabaseBackup size={16} />} Créer une sauvegarde</button>
        </div>
        <div className="muted text-[12px] mt-2.5">La sauvegarde utilise l’API de sauvegarde en ligne SQLite (cohérente même pendant l’utilisation), vérifie son empreinte SHA-256 puis applique la rétention configurée. Les sauvegardes automatiques sont planifiées par le serveur selon les paramètres.</div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Fichier</th><th>Type</th><th>Date</th><th className="right">Taille</th><th>Statut</th><th>Note</th><th>Agent</th><th className="right">Actions</th></tr></thead>
          <tbody>{!loading && items.map((b) => (
            <tr key={b.id}>
              <td className="font-mono text-[12px] font-semibold">{b.filename}<div className="muted font-sans font-normal text-[10.5px]">{(b.checksum || '').slice(0, 16)}…</div></td>
              <td>{b.type === 'auto' ? <Badge tone="blue">Automatique</Badge> : <Badge tone="violet">Manuelle</Badge>}</td><td className="text-[12px] whitespace-nowrap">{fmtDateTime(b.created_at)}</td><td className="num">{fmtBytes(b.size)}</td>
              <td>{b.status === 'success' ? <Badge tone="green">Réussie</Badge> : <Badge tone="red">Échec</Badge>}{b.verified ? <span className="muted text-[11px]"> · vérifiée</span> : null}</td>
              <td className="text-[12px] max-w-[220px]">{b.note || '—'}</td><td className="text-[12px]">{b.created_by_name || 'Système'}</td>
              <td className="right whitespace-nowrap">
                {b.status === 'success' && <button className="btn btn-ghost btn-sm" title="Télécharger" onClick={() => openApiFile(`/backups/${b.id}/download`, undefined, false)}><Download size={15} /></button>}
                {b.status === 'success' && <button className="btn btn-secondary btn-sm" onClick={() => { setRestoreItem(b); setConfirmText(''); }}><RotateCcw size={13} /> Restaurer</button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
        {loading && <Loader />}{!loading && items.length === 0 && <Empty icon={DatabaseBackup} title="Aucune sauvegarde" text="Créez une première sauvegarde manuelle ou attendez la prochaine sauvegarde automatique." />}
      </div>
      <Modal open={!!restoreItem} onClose={() => { if (!restoring) setRestoreItem(null); }} width={520} title="Restaurer une sauvegarde" subtitle={restoreItem?.filename}
        footer={<><button className="btn btn-secondary" onClick={() => setRestoreItem(null)} disabled={restoring}>Annuler</button><button className="btn btn-danger" onClick={restore} disabled={restoring || confirmText.trim().toUpperCase() !== 'RESTAURER'}>{restoring ? <Spinner size={15} /> : <HardDriveDownload size={15} />} Restaurer la base</button></>}>
        <div className="space-y-3">
          <div className="rounded-xl px-4 py-3 text-[12.5px]" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>Attention : la base actuelle sera remplacée par la sauvegarde du <b>{fmtDateTime(restoreItem?.created_at)}</b>. Toutes les données créées après cette date seront perdues. Une sauvegarde de sécurité de la base actuelle est créée automatiquement avant la restauration. Tous les utilisateurs devront se reconnecter.</div>
          <div><label className="label">Saisissez RESTAURER pour confirmer *</label><input className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="RESTAURER" autoFocus /></div>
        </div>
      </Modal>
    </div>
  );
}
