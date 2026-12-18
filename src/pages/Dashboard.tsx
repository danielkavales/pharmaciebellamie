import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowUpRight, CalendarDays, CircleDollarSign, Coins, Package, PackageX, PiggyBank, RefreshCw, TrendingDown, TrendingUp, Truck, Wallet } from 'lucide-react';
import { api, errMsg, fmtCDF, fmtDate, fmtNum, Loader, PageHead, payLabel, SALE_STATUS, Badge, Empty, useAuth, useToast } from '../lib';

const COLORS = ['#0e8276', '#2bb6a6', '#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b', '#ef4444', '#84cc16'];

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} M`;
  if (n >= 1_000) return `${Math.round(n / 1000)} k`;
  return String(Math.round(n));
}

export default function Dashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try { setData(await api.get('/dashboard')); }
    catch (e) { toast(errMsg(e), 'error'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [toast]);

  useEffect(() => {
    load();
    const timer = setInterval(() => load(true), 60000);
    return () => clearInterval(timer);
  }, [load]);

  const hour = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Kinshasa', hour: '2-digit', hour12: false }).format(new Date()));
  const greeting = hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir';

  if (loading && !data) return <Loader label="Préparation du tableau de bord…" />;
  if (!data) return <Empty icon={AlertTriangle} title="Tableau de bord indisponible" text="Vérifiez la connexion au serveur puis réessayez." action={<button className="btn btn-primary" onClick={() => load()}>Réessayer</button>} />;

  const k = data.kpis;
  const maxTop = Math.max(1, ...data.top_products.map((p: any) => p.qty));
  const maxLeast = Math.max(1, ...data.least_products.map((p: any) => p.qty));
  const catTotal = data.category_sales.reduce((s: number, c: any) => s + Number(c.revenue), 0) || 1;

  return (
    <div>
      <PageHead title={`${greeting}, ${user?.full_name?.split(' ')[0] ?? ''}`} sub={`Vue d’ensemble de l’activité du ${fmtDate(data.generated_at)} — les indicateurs se mettent à jour après chaque opération.`}>
        <button className="btn btn-secondary btn-sm" onClick={() => load(true)} disabled={refreshing}>{refreshing ? <RefreshCw size={14} className="spin" /> : <RefreshCw size={14} />} Actualiser</button>
        {user?.permissions.includes('pos.use') && <button className="btn btn-primary btn-sm" onClick={() => navigate('/pos')}><Coins size={15} /> Nouvelle vente</button>}
      </PageHead>

      {/* Indicateurs principaux */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Kpi icon={Coins} tone="#0e8276" label="Chiffre d’affaires du jour" value={fmtCDF(k.revenue_today)} sub={`${k.today_sales_count} vente${k.today_sales_count > 1 ? 's' : ''} aujourd’hui`} />
        <Kpi icon={CalendarDays} tone="#2563eb" label="Chiffre d’affaires de la semaine" value={fmtCDF(k.revenue_week)} sub="Depuis lundi (net des retours)" />
        <Kpi icon={TrendingUp} tone="#7c3aed" label="Chiffre d’affaires du mois" value={fmtCDF(k.revenue_month)} sub={`Remises : ${fmtCDF(k.discounts_month)}`} />
        <Kpi icon={PiggyBank} tone="#d97706" label="Bénéfice brut estimé (mois)" value={fmtCDF(k.gross_profit_month)} sub={`Marge brute : ${k.margin_month} % du CA`} />
      </div>

      {/* Indicateurs secondaires */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-4 gap-3 mt-4">
        <Mini icon={TrendingUp} label="Ventes réalisées (total)" value={fmtNum(k.total_sales)} sub="Hors ventes annulées" />
        <Mini icon={Package} label="Produits disponibles" value={`${k.products_available} / ${k.products_active}`} sub={`${k.products_active} produits actifs`} />
        <Mini icon={PackageX} label="Ruptures de stock" value={fmtNum(k.products_out_of_stock)} sub="Produits épuisés" danger={k.products_out_of_stock > 0} onClick={() => navigate('/stock?tab=alerts')} />
        <Mini icon={AlertTriangle} label="À réapprovisionner" value={fmtNum(k.products_reorder)} sub={`Dont ${k.products_low_stock} sous le seuil`} warn={k.products_reorder > 0} onClick={() => navigate('/stock?tab=alerts')} />
        <Mini icon={Wallet} label="Valeur du stock (achat)" value={fmtCDF(k.stock_value_purchase)} sub={`Valeur de vente : ${fmtCDF(k.stock_value_sale)}`} />
        <Mini icon={Truck} label="Approvisionnements" value={fmtCDF(k.purchases_total)} sub={`Ce mois : ${fmtCDF(k.purchases_month)}`} onClick={() => navigate('/purchases')} />
        <Mini icon={CircleDollarSign} label="Dettes fournisseurs" value={fmtCDF(k.supplier_debt)} sub={`${k.pending_orders} commande(s) en attente`} warn={k.supplier_debt > 0} onClick={() => navigate('/suppliers')} />
        <Mini icon={AlertTriangle} label="Péremptions à surveiller" value={`${k.expiring_count} / ${k.expired_count}`} sub="Lots proches / lots expirés" warn={k.expiring_count + k.expired_count > 0} danger={k.expired_count > 0} onClick={() => navigate('/stock?tab=expiring')} />
      </div>

      {/* Graphiques */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
        <div className="card card-pad xl:col-span-2">
          <div className="flex items-start justify-between gap-3 mb-1">
            <div>
              <h3 className="font-extrabold text-[15px] m-0">Évolution du chiffre d’affaires</h3>
              <p className="muted text-[12px] mt-0.5 mb-0">30 derniers jours — montants nets des retours (CDF)</p>
            </div>
            <span className="badge badge-brand">30 jours</span>
          </div>
          <div className="h-[268px] mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenue_evolution} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0e8276" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="#0e8276" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={(d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} interval={4} />
                <YAxis tickFormatter={(v) => compact(Number(v))} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} width={52} />
                <Tooltip formatter={(v: any) => [fmtCDF(Number(v)), 'Chiffre d’affaires']} labelFormatter={(d: any) => `Le ${fmtDate(String(d))}`} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12.5, color: 'var(--text)' }} />
                <Area type="monotone" dataKey="revenue" stroke="#0e8276" strokeWidth={2.6} fill="url(#revGrad)" activeDot={{ r: 5 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card card-pad">
          <h3 className="font-extrabold text-[15px] m-0">Répartition des ventes</h3>
          <p className="muted text-[12px] mt-0.5 mb-0">Par catégorie pharmaceutique — 30 derniers jours</p>
          {data.category_sales.length === 0 ? <Empty icon={Package} title="Aucune vente sur la période" /> : (
            <>
              <div className="h-[178px] mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.category_sales} dataKey="revenue" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none">
                      {data.category_sales.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: any, n: any) => [fmtCDF(Number(v)), n]} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12.5, color: 'var(--text)' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 max-h-[150px] overflow-y-auto pr-1">
                {data.category_sales.slice(0, 8).map((c: any, i: number) => (
                  <div key={c.name} className="flex items-center gap-2 text-[12px]">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="truncate font-semibold flex-1">{c.name}</span>
                    <span className="muted tabular-nums">{Math.round((c.revenue / catTotal) * 100)} %</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Top / flop produits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
        <div className="card card-pad">
          <div className="flex items-center gap-2 mb-3"><TrendingUp size={17} style={{ color: 'var(--green)' }} /><h3 className="font-extrabold text-[15px] m-0">Produits les plus vendus</h3><span className="badge badge-slate ml-auto">30 jours</span></div>
          {data.top_products.length === 0 ? <Empty icon={Package} title="Aucune vente récente" /> : (
            <div className="space-y-3">
              {data.top_products.map((p: any, i: number) => (
                <div key={p.product_id}>
                  <div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold truncate pr-2">{i + 1}. {p.name}</span><span className="tabular-nums muted whitespace-nowrap">{fmtNum(p.qty)} vendus · {fmtCDF(p.revenue)}</span></div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}><div className="h-full rounded-full" style={{ width: `${Math.max(4, (p.qty / maxTop) * 100)}%`, background: 'linear-gradient(90deg,#0e8276,#2bb6a6)' }} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card card-pad">
          <div className="flex items-center gap-2 mb-3"><TrendingDown size={17} style={{ color: 'var(--amber)' }} /><h3 className="font-extrabold text-[15px] m-0">Produits les moins vendus</h3><span className="badge badge-slate ml-auto">30 jours</span></div>
          <div className="space-y-3">
            {data.least_products.map((p: any, i: number) => (
              <div key={p.product_id}>
                <div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold truncate pr-2">{i + 1}. {p.name}</span><span className="tabular-nums muted whitespace-nowrap">{fmtNum(p.qty)} vendu{p.qty > 1 ? 's' : ''}</span></div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}><div className="h-full rounded-full" style={{ width: `${Math.max(3, (p.qty / maxLeast) * 100)}%`, background: p.qty === 0 ? 'var(--border-strong)' : 'linear-gradient(90deg,#d97706,#fbbf24)' }} /></div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dernières transactions + alertes */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
        <div className="card xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <div><h3 className="font-extrabold text-[15px] m-0">Dernières transactions</h3><p className="muted text-[12px] mt-0.5 mb-0">Les 7 ventes les plus récentes</p></div>
            <button className="link text-[12px] flex items-center gap-1" onClick={() => navigate('/sales')}>Tout voir <ArrowUpRight size={13} /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Facture</th><th>Date</th><th>Client</th><th>Vendeur</th><th>Paiement</th><th className="right">Montant</th><th>Statut</th></tr></thead>
              <tbody>
                {data.recent_sales.map((s: any) => {
                  const st = SALE_STATUS[s.status] ?? { label: s.status, tone: 'slate' as const };
                  return (
                    <tr key={s.id} className="cursor-pointer" onClick={() => navigate(`/sales?open=${s.id}`)}>
                      <td><span className="font-bold" style={{ color: 'var(--brand)' }}>{s.invoice_number}</span><div className="muted text-[11px]">{s.reference}</div></td>
                      <td className="whitespace-nowrap">{fmtDate(s.created_at)}<div className="muted text-[11px]">{s.created_at.slice(11, 16)}</div></td>
                      <td>{s.customer_name || <span className="muted">Client de passage</span>}</td>
                      <td className="whitespace-nowrap">{s.seller_name}</td>
                      <td className="text-[12px]">{payLabel(s.methods)}</td>
                      <td className="num font-bold">{fmtCDF(s.total)}</td>
                      <td><Badge tone={st.tone}>{st.label}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.recent_sales.length === 0 && <Empty icon={Coins} title="Aucune vente enregistrée" text="Enregistrez votre première vente depuis le comptoir." />}
          </div>
        </div>

        <div className="card card-pad">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2"><AlertTriangle size={17} style={{ color: 'var(--amber)' }} /><h3 className="font-extrabold text-[15px] m-0">Alertes de stock</h3></div>
            <button className="link text-[12px]" onClick={() => navigate('/stock?tab=alerts')}>Gérer</button>
          </div>
          {data.stock_alerts.length === 0 ? <Empty icon={Package} title="Stocks sous contrôle" text="Aucun produit sous le seuil minimal." /> : (
            <div className="space-y-2">
              {data.stock_alerts.map((p: any) => (
                <button key={p.id} onClick={() => navigate(`/products?open=${p.id}`)} className="w-full text-left flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 border hover:border-[var(--brand)] transition cursor-pointer" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                  <div className="min-w-0"><div className="font-semibold text-[12.5px] truncate">{p.name}</div><div className="muted text-[11px] mt-0.5">Seuil minimal : {p.min_stock} unité(s)</div></div>
                  <span className={`badge ${p.out ? 'badge-red' : 'badge-amber'} shrink-0`}>{p.out ? 'Rupture' : `${p.sellable} restant${p.sellable > 1 ? 's' : ''}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, tone, label, value, sub }: { icon: any; tone: string; label: string; value: string; sub: string }) {
  return (
    <div className="card card-pad relative overflow-hidden">
      <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full opacity-[0.07]" style={{ background: tone }} />
      <div className="flex items-center justify-between mb-3">
        <span className="kpi-label">{label}</span>
        <span className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}><Icon size={18} /></span>
      </div>
      <div className="kpi-value" style={{ fontSize: 'clamp(20px, 2vw, 26px)' }}>{value}</div>
      <div className="muted text-[11.5px] mt-1.5">{sub}</div>
    </div>
  );
}

function Mini({ icon: Icon, label, value, sub, onClick, warn, danger }: { icon: any; label: string; value: string; sub?: string; onClick?: () => void; warn?: boolean; danger?: boolean }) {
  return (
    <button onClick={onClick} disabled={!onClick} className={`card px-4 py-3.5 text-left ${onClick ? 'cursor-pointer hover:border-[var(--brand)] transition' : 'cursor-default'}`} style={{ borderColor: danger ? 'color-mix(in srgb, var(--red) 35%, var(--border))' : warn ? 'color-mix(in srgb, var(--amber) 32%, var(--border))' : undefined }}>
      <div className="flex items-center gap-2 muted text-[11px] font-bold uppercase tracking-wide"><Icon size={14} /> <span className="truncate">{label}</span></div>
      <div className="font-extrabold text-[17px] mt-1.5 tracking-tight tabular-nums" style={{ color: danger ? 'var(--red)' : warn ? 'var(--amber)' : 'var(--text)' }}>{value}</div>
      {sub && <div className="muted text-[11px] mt-0.5 truncate">{sub}</div>}
    </button>
  );
}
