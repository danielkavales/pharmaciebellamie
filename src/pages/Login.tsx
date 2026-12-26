import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BarChart3, Eye, EyeOff, Lock, PackageCheck, ShieldCheck, User } from 'lucide-react';
import { api, errMsg, LogoMark, Spinner, useAuth, useToast } from '../lib';
import { tr, useLang } from '../i18n';

const DEMO = [
  { u: 'admin', p: 'Admin@2026', role: 'Administrateur' },
  { u: 'caissier', p: 'Caisse@2026', role: 'Caissier' },
  { u: 'gerant', p: 'Gerant@2026', role: 'Gérant' },
  { u: 'stock', p: 'Stock@2026', role: 'Gestionnaire de stock' },
  { u: 'comptable', p: 'Compta@2026', role: 'Comptable' },
];

export default function Login() {
  const { login } = useAuth();
  const { lang, setLang } = useLang();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [tenant, setTenant] = useState(searchParams.get('tenant') ?? '');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Admin@2026');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [regEnabled, setRegEnabled] = useState(false);

  // La création de pharmacie est désactivée dans la version hors ligne.
  useEffect(() => {
    api.get('/tenants/config')
      .then((r) => setRegEnabled(!!r.registration_enabled))
      .catch(() => setRegEnabled(false));
  }, []);

  const submit = async (e?: React.FormEvent, u = username, p = password) => {
    e?.preventDefault();
    setError('');
    if (!u.trim() || !p) { setError(tr('Saisissez votre nom d’utilisateur et votre mot de passe.')); return; }
    setBusy(true);
    try {
      await login(u.trim(), p, tenant.trim() || undefined);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errMsg(err));
      toast(errMsg(err), 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.05fr_1fr]">
      {/* Panneau de marque */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden p-12 text-white" style={{ background: 'linear-gradient(150deg,#062e28 0%,#0a4a41 45%,#0e8276 100%)' }}>
        <div className="absolute -right-28 -top-28 w-[420px] h-[420px] rounded-full" style={{ background: 'radial-gradient(circle,rgba(79,209,197,.28),transparent 65%)' }} />
        <div className="absolute -left-32 bottom-[-120px] w-[480px] h-[480px] rounded-full" style={{ background: 'radial-gradient(circle,rgba(251,191,36,.14),transparent 65%)' }} />
        <div className="relative flex items-center gap-3">
          <LogoMark size={46} />
          <div className="leading-tight">
            <div className="text-[17px] font-extrabold tracking-[0.06em]">PHARMACIE BELLAMIE</div>
            <div className="text-[11px] font-semibold tracking-[0.2em] uppercase" style={{ color: '#8fe0d5' }}>{tr('Gestion pharmaceutique')}</div>
          </div>
        </div>

        <div className="relative max-w-[520px]">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-bold mb-6" style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.14)' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" /> {tr('Votre santé, notre priorité')}
          </div>
          <h1 className="text-[42px] leading-[1.08] font-extrabold tracking-tight m-0">{tr('Pilotez votre pharmacie')}<br />{tr('avec sérénité.')}</h1>
          <p className="mt-5 text-[15px] leading-relaxed" style={{ color: '#bfe0d9' }}>
            {tr('Ventes au comptoir, lots et péremptions, approvisionnements, caisse, rapports financiers et factures : tout votre officine dans une seule application fiable, pensée pour le quotidien en RDC.')}
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3.5">
            {[
              { icon: PackageCheck, t: 'Stock FEFO maîtrisé', s: 'Lots, expirations et seuils suivis en temps réel.' },
              { icon: BarChart3, t: 'Rapports clairs', s: 'Ventes, marges, dettes et trésorerie exportables.' },
              { icon: ShieldCheck, t: 'Accès sécurisés', s: 'Rôles, permissions et journal d’activité.' },
              { icon: Lock, t: 'Données protégées', s: 'Sauvegardes automatiques et restauration contrôlée.' },
            ].map((f) => (
              <div key={f.t} className="rounded-2xl p-4" style={{ background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.1)' }}>
                <f.icon size={19} style={{ color: '#7fe0d5' }} />
                <div className="font-bold text-[13.5px] mt-2.5">{tr(f.t)}</div>
                <div className="text-[11.5px] mt-1 leading-snug" style={{ color: '#a9d2ca' }}>{tr(f.s)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11.5px]" style={{ color: '#8fbdb4' }}>© {new Date().getFullYear()} PHARMACIE BELLAMIE — Kinshasa, République Démocratique du Congo · {tr('Montants en CDF')}</div>
      </div>

      {/* Formulaire */}
      <div className="flex items-center justify-center p-5 sm:p-10" style={{ background: 'var(--bg)' }}>
        <div className="w-full max-w-[430px]">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <LogoMark size={42} />
            <div className="leading-tight">
              <div className="font-extrabold tracking-[0.05em] text-[16px]">PHARMACIE BELLAMIE</div>
              <div className="muted text-[11px] font-semibold uppercase tracking-[0.16em]">{tr('Gestion pharmaceutique')}</div>
            </div>
          </div>
          <div className="card card-pad !p-7">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] font-extrabold tracking-[0.16em] uppercase" style={{ color: 'var(--brand)' }}>{tr('Espace sécurisé')}</div>
              <div className="flex gap-1">
                {(['fr', 'en'] as const).map((code) => (
                  <button key={code} type="button" onClick={() => setLang(code)} className="text-[10.5px] font-bold px-2 py-0.5 rounded-md border cursor-pointer"
                    style={{ borderColor: lang === code ? 'var(--brand)' : 'var(--border)', background: lang === code ? 'var(--brand-soft)' : 'transparent', color: lang === code ? 'var(--brand-ink)' : 'var(--muted)' }}>
                    {code === 'fr' ? 'FR' : 'EN'}
                  </button>
                ))}
              </div>
            </div>
            <h2 className="text-[25px] font-extrabold tracking-tight mt-1 mb-1">{tr('Connexion')}</h2>
            <p className="muted text-[13px] mb-6">{tr('Accédez à votre espace de travail selon votre rôle.')}</p>

            <form onSubmit={submit} className="space-y-4">
              <div>
                <label className="label">{tr('Code pharmacie')}</label>
                <input className="input" value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder={tr('ex. bellamie (laisser vide par defaut)')} autoComplete="organization" />
                <div className="muted text-[11px] mt-1">{tr('Identifiant de votre pharmacie. Laissez vide pour la pharmacie par defaut.')}</div>
              </div>
              <div>
                <label className="label">{tr('Nom d’utilisateur')}</label>
                <div className="relative">
                  <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
                  <input className="input pl-9" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ex. admin" autoComplete="username" autoFocus />
                </div>
              </div>
              <div>
                <label className="label">{tr('Mot de passe')}</label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
                  <input className="input pl-9 pr-10" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
                  <button type="button" className="absolute right-2.5 top-1/2 -translate-y-1/2 muted hover:opacity-80 cursor-pointer" onClick={() => setShow((s) => !s)} aria-label={tr('Afficher le mot de passe')}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </div>
              </div>
              {error && <div className="rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>{error}</div>}
              <button type="submit" className="btn btn-primary w-full !py-3 !text-[14px]" disabled={busy}>
                {busy ? <Spinner size={17} /> : null} {tr('Se connecter')} <ArrowRight size={16} />
              </button>
            </form>

            <div className="divider my-6" />
            <div className="text-[11px] font-extrabold uppercase tracking-wider muted mb-2.5">{tr('Comptes de démonstration')}</div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO.map((d) => (
                <button key={d.u} type="button" disabled={busy} onClick={() => { setUsername(d.u); setPassword(d.p); submit(undefined, d.u, d.p); }}
                  className="text-left rounded-xl px-3 py-2 border hover:border-[var(--brand)] hover:bg-[var(--surface-2)] transition cursor-pointer" style={{ borderColor: 'var(--border)' }}>
                  <div className="text-[12px] font-bold">{tr(d.role)}</div>
                  <div className="muted text-[10.5px] mt-0.5">{d.u} · {d.p}</div>
                </button>
              ))}
            </div>
            <p className="muted text-[11px] mt-3 leading-snug">{tr('Comptes créés pour la démonstration. Modifiez les mots de passe après la première connexion.')}</p>
            {regEnabled && <p className="muted text-[11px] mt-2 text-center">{tr('Nouvelle pharmacie ?')} <a href="/register" className="font-bold" style={{ color: 'var(--brand)' }}>{tr('Creer un compte pharmacie')}</a></p>}
          </div>
          <p className="muted text-[11px] text-center mt-5">{tr('Fuseau horaire : Africa/Kinshasa · Devise : Franc congolais (CDF) · Dates : JJ/MM/AAAA')}</p>
        </div>
      </div>
    </div>
  );
}
