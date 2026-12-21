import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, FileDown, FileSpreadsheet, FileText, Printer, RefreshCw } from 'lucide-react';
import { addDaysISO, api, Empty, errMsg, fmtCDF, fmtDate, fmtNum, Loader, monthStartISO, openApiFile, PageHead, Spinner, todayISO, useMoney, useAuth, useToast, yearStartISO } from '../lib';
import { tr } from '../i18n';
const GROUPS = ['Ventes', 'Approvisionnements', 'Stocks', 'Financier'];
function presets() {
    const t = todayISO();
    const m = monthStartISO();
    return [
        { key: 'today', label: "Aujourd'hui", range: { from: t, to: t } },
        { key: '7d', label: '7 derniers jours', range: { from: addDaysISO(t, -6), to: t } },
        { key: '30d', label: '30 derniers jours', range: { from: addDaysISO(t, -29), to: t } },
        { key: 'month', label: 'Ce mois', range: { from: m, to: t } },
        { key: 'lastmonth', label: 'Mois dernier', range: { from: addDaysISO(m, -1), to: addDaysISO(m, -1) > t ? t : dayBefore(m) } },
        { key: 'year', label: 'Cette année', range: { from: yearStartISO(), to: t } },
    ];
}
function dayBefore(iso: string) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
function formatCell(v: unknown, format?: string): string {
    if (v === null || v === undefined || v === '')
        return '—';
    if (format === 'cdf')
        return typeof v === 'number' ? fmtCDF(v) : String(v);
    if (format === 'number')
        return typeof v === 'number' ? fmtNum(v) : String(v);
    if (format === 'date') {
        const s = String(v);
        return /^\d{4}-\d{2}-\d{2}/.test(s) ? fmtDate(s.slice(0, 10)) : s;
    }
    return String(v);
}
export default function Reports() {
    useMoney(); // se met à jour quand la devise ou le taux change
    const { can } = useAuth();
    const toast = useToast();
    const [searchParams] = useSearchParams();
    const [catalog, setCatalog] = useState<any[]>([]);
    const [financial, setFinancial] = useState<string[]>([]);
    const [type, setType] = useState('');
    const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
    const [preset, setPreset] = useState('month');
    const [report, setReport] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState<string | null>(null);
    const canFinancial = can('reports.financial');
    useEffect(() => {
        api.get('/reports/catalog').then((r) => {
            setCatalog(r.items);
            setFinancial(r.financial_types || []);
            const wanted = new URLSearchParams(searchParams.toString()).get('type');
            const allowed = r.items.filter((i: any) => !i.financial || canFinancial);
            setType(wanted && allowed.some((i: any) => i.type === wanted) ? wanted : (allowed[0]?.type ?? ''));
        }).catch((e) => toast(errMsg(e), 'error'));
    }, [toast, searchParams, canFinancial]);
    const meta = useMemo(() => catalog.find((c) => c.type === type), [catalog, type]);
    const load = useCallback(async () => {
        if (!type)
            return;
        setLoading(true);
        try {
            const params: any = meta?.no_period ? {} : range;
            setReport(await api.get(`/reports/${type}`, params));
        }
        catch (e) {
            toast(errMsg(e), 'error');
            setReport(null);
        }
        finally {
            setLoading(false);
        }
    }, [type, meta, range, toast]);
    useEffect(() => { load(); }, [load]);
    const applyPreset = (p: {
        key: string;
        range: {
            from: string;
            to: string;
        };
    }) => { setPreset(p.key); setRange(p.range); };
    const exportReport = async (format: 'pdf' | 'xlsx') => {
        setExporting(format);
        try {
            openApiFile(`/reports/${type}/export?format=${format}${meta?.no_period ? '' : `&from=${range.from}&to=${range.to}`}`, undefined, false);
            toast(`${tr('Export')} ${format.toUpperCase()} ${tr('lancé.')}`);
        }
        catch (e) {
            toast(errMsg(e), 'error');
        }
        finally {
            setExporting(null);
        }
    };
    const visible = catalog.filter((c) => !c.financial || canFinancial);
    return (<div>
      <PageHead title={tr("Rapports & \u00E9tats")} sub={tr("Rapports de ventes, approvisionnements, stocks et financiers \u2014 consultation, export PDF/Excel et impression.")}/>
      <div className="grid lg:grid-cols-[290px_1fr] gap-4 items-start">
        <div className="card overflow-hidden lg:sticky lg:top-[84px]">
          <div className="px-4 py-3.5 font-extrabold text-[13.5px] border-b" style={{ borderColor: 'var(--border)' }}>{tr("Catalogue des rapports")}</div>
          <div className="max-h-[70vh] overflow-y-auto p-2">
            {GROUPS.map((g) => {
            const items = visible.filter((c) => c.group === g);
            if (!items.length)
                return null;
            return (<div key={g} className="mb-2">
                  <div className="px-2.5 pt-2 pb-1.5 text-[10.5px] font-extrabold uppercase tracking-wider muted">{tr(g)}</div>
                  {items.map((c) => (<button key={c.type} onClick={() => setType(c.type)} className={`w-full text-left px-2.5 py-2 rounded-lg text-[12.5px] font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${type === c.type ? 'active-tab' : 'hover:bg-[var(--surface-3)]'}`} style={type === c.type ? { background: 'var(--brand-soft)', color: 'var(--brand)' } : { color: 'var(--text-2)' }}>
                      <span>{tr(c.label)}</span>
                      {c.financial && <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>{tr("FIN")}</span>}
                    </button>))}
                </div>);
        })}
            {!canFinancial && <div className="px-2.5 py-2 muted text-[11.5px]">{tr("Les rapports financiers n\u00E9cessitent l\u2019autorisation \u00AB Consulter les rapports financiers \u00BB.")}</div>}
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          <div className="card card-pad">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="font-extrabold text-[15px]">{tr(meta?.label || 'Choisissez un rapport')}</div>
                <div className="muted text-[12px] mt-0.5 flex items-center gap-1.5"><CalendarDays size={13}/> {meta?.no_period ? tr("Situation instantan\u00E9e (aucune p\u00E9riode requise)") : tr("P\u00E9riode d\u2019analyse")}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-secondary btn-sm" onClick={() => exportReport('pdf')} disabled={!report || !!exporting}>{exporting === 'pdf' ? <Spinner size={14}/> : <FileText size={15}/>} {tr("PDF")}</button>
                <button className="btn btn-secondary btn-sm" onClick={() => exportReport('xlsx')} disabled={!report || !!exporting}>{exporting === 'xlsx' ? <Spinner size={14}/> : <FileSpreadsheet size={15}/>} {tr("Excel")}</button>
                <button className="btn btn-primary btn-sm" onClick={load} disabled={loading}>{loading ? <Spinner size={14}/> : <RefreshCw size={15}/>} {tr("Actualiser")}</button>
              </div>
            </div>
            {!meta?.no_period && (<>
                <div className="flex flex-wrap gap-1.5 mt-4">{presets().map((p) => <button key={p.key} className={`tab ${preset === p.key ? 'active' : ''}`} onClick={() => applyPreset(p)}>{tr(p.label)}</button>)}</div>
                <div className="flex flex-wrap items-end gap-3 mt-3">
                  <div><label className="label">{tr("Du")}</label><input type="date" className="input" value={range.from} onChange={(e) => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }}/></div>
                  <div><label className="label">{tr("Au")}</label><input type="date" className="input" value={range.to} onChange={(e) => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }}/></div>
                  {preset === 'custom' && <span className="badge badge-slate mb-2.5">{tr("P\u00E9riode personnalis\u00E9e")}</span>}
                </div>
              </>)}
          </div>

          {loading && <div className="card"><Loader /></div>}
          {!loading && report && (<>
              <div className="card px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="m-0 text-[18px] font-extrabold">{tr(report.title)}</h2><div className="muted text-[12.5px] mt-1">{tr(report.subtitle)}</div></div><div className="muted text-[12px] text-right"><b>{report.rows.length}</b> {tr("ligne(s)")}<br />{report.period ? `${tr('Du')} ${fmtDate(report.period.from)} ${tr('au')} ${fmtDate(report.period.to)}` : tr("Situation \u00E0 ce jour")}</div></div>
                {report.summary?.length > 0 && (<div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mt-4">
                    {report.summary.map((s: any, i: number) => <div key={i} className="rounded-xl px-3.5 py-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}><div className="kpi-label !text-[10.5px]">{tr(s.label)}</div><div className="text-[16px] font-extrabold tabular-nums mt-1">{formatCell(s.value, s.format)}</div></div>)}
                  </div>)}
              </div>
              <div className="card overflow-hidden">
                <div className="overflow-x-auto"><table className="table">
                  <thead><tr>{report.columns.map((c: any) => <th key={c.key} className={c.align === 'right' || c.format === 'cdf' || c.format === 'number' ? 'right' : ''}>{tr(c.label)}</th>)}</tr></thead>
                  <tbody>{report.rows.map((row: any, ri: number) => <tr key={ri}>{report.columns.map((c: any) => <td key={c.key} className={`${c.format === 'cdf' || c.format === 'number' ? 'num' : ''} ${c.format === 'text' && ['product', 'seller', 'supplier', 'category', 'reference', 'customer', 'user', 'label', 'name', 'payment_method'].includes(c.key) ? 'font-semibold' : ''}`}>{formatCell(row[c.key], c.format)}</td>)}</tr>)}</tbody>
                </table></div>
                {report.rows.length === 0 && <Empty icon={FileDown} title={tr("Aucune donn\u00E9e")} text={tr(report.empty_message || 'Aucune donnée pour cette période. Modifiez les dates ou choisissez un autre rapport.')}/>}
              </div>
              <div className="flex justify-end"><button className="btn btn-secondary btn-sm" onClick={() => window.print()}><Printer size={14}/> {tr("Imprimer la page")}</button></div>
            </>)}
          {!loading && !report && <div className="card"><Empty icon={FileDown} title={tr("Aucun rapport affich\u00E9")} text={tr("S\u00E9lectionnez un rapport dans le catalogue ou ajustez la p\u00E9riode.")}/></div>}
        </div>
      </div>
    </div>);
}
