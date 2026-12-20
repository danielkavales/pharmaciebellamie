import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Lock, User } from 'lucide-react';
import { api, errMsg, LogoMark, Spinner, useToast } from '../lib';

export default function Register() {
  const navigate = useNavigate();
  const toast = useToast();
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminName, setAdminName] = useState('Administrateur');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    if (!slug.trim() || !name.trim() || !adminUsername.trim() || !adminPassword) {
      setError('Tous les champs sont obligatoires.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/tenants/register', {
        slug: slug.trim(),
        name: name.trim(),
        admin_username: adminUsername.trim(),
        admin_password: adminPassword,
        admin_full_name: adminName.trim() || 'Administrateur',
      });
      toast('Pharmacie creee. Connectez-vous maintenant.', 'success');
      navigate(`/login?tenant=${slug.trim().toLowerCase()}`, { replace: true });
    } catch (err) {
      setError(errMsg(err));
      toast(errMsg(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid place-items-center p-5" style={{ background: 'var(--bg)' }}>
      <div className="w-full max-w-[460px]">
        <div className="flex items-center gap-3 mb-6 justify-center">
          <LogoMark size={42} />
          <div className="leading-tight text-left">
            <div className="font-extrabold tracking-[0.05em] text-[16px]">PHARMACIE BELLAMIE</div>
            <div className="muted text-[11px] font-semibold uppercase tracking-[0.16em]">Nouvelle pharmacie</div>
          </div>
        </div>
        <div className="card card-pad !p-7">
          <h2 className="text-[22px] font-extrabold tracking-tight mt-0 mb-1">Creer une pharmacie</h2>
          <p className="muted text-[13px] mb-5">Chaque pharmacie dispose de son espace isole.</p>
          {error && <div className="rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold mb-4" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>{error}</div>}
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">Code pharmacie</label>
              <div className="relative">
                <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input className="input pl-9" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="ex. bellamie" />
              </div>
            </div>
            <div>
              <label className="label">Nom de la pharmacie</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="PHARMACIE BELLAMIE" />
            </div>
            <div>
              <label className="label">Nom de l'administrateur</label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input className="input pl-9" value={adminName} onChange={(e) => setAdminName(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label">Nom d'utilisateur admin</label>
              <input className="input" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} />
            </div>
            <div>
              <label className="label">Mot de passe admin</label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input className="input pl-9" type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="8 caracteres minimum" />
              </div>
            </div>
            <button type="submit" className="btn btn-primary w-full !py-3 !text-[14px]" disabled={busy}>
              {busy ? <Spinner size={17} /> : null} Creer la pharmacie <ArrowRight size={16} />
            </button>
          </form>
          <div className="muted text-[12px] mt-4 text-center">
            Deja une pharmacie ? <Link to="/login" className="font-bold" style={{ color: 'var(--brand)' }}>Se connecter</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
