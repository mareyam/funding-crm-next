'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Reports: numbers straight from the Funding Book (read only) — "funded by source" and "where the leads came from".
// All time by default; pick a year or a month to narrow it.
import { useEffect, useState } from 'react';

type Funded = { business: string; source: string; owner: string; status: string; date: string; lender: string };
type Data = { funded: { tab: string; rows: Funded[] }; leads: { tab: string; rows: [string, string][] }; at: string };
const BOOK = 'https://docs.google.com/spreadsheets/d/1bKsgDi9dBC213DBpoOwCOjyxDU_RQDcxHruzg_k6PW4/edit';
const mLabel = (k: string) => new Date(k + '-15T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0) + '%';

export function SheetStats() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [per, setPer] = useState('');
  useEffect(() => { fetch('/api/reports/sheet-stats').then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not read the Funding Book'); setD(j); }).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="card" style={{ marginBottom: 14 }}><h2>Funding Book stats</h2><p className="mute">{err}</p></div>;
  if (!d) return <div className="card" style={{ marginBottom: 14 }}><h2>Funding Book stats</h2><p className="mute">Loading from the Funding Book…</p></div>;
  const inP = (day: string) => !per || (day || '').startsWith(per);
  const periods = [...new Set([...d.funded.rows.map((r) => r.date), ...d.leads.rows.map((r) => r[1])].filter(Boolean).map((x) => x.slice(0, 7)))].sort().reverse();
  const years = [...new Set(periods.map((p) => p.slice(0, 4)))];
  const F = d.funded.rows.filter((r) => inP(r.date)), L = d.leads.rows.filter((r) => inP(r[1]));
  const leadBy = new Map<string, number>(); L.forEach(([s]) => leadBy.set(s, (leadBy.get(s) || 0) + 1));
  const fBy = new Map<string, Funded[]>(); F.forEach((r) => fBy.set(r.source, [...(fBy.get(r.source) || []), r]));
  const fRows = [...fBy].map(([s, rs]) => ({ s, n: rs.length, nw: rs.filter((r) => /new/i.test(r.status)).length, rn: rs.filter((r) => /renew/i.test(r.status)).length,
    rt: rs.filter((r) => /return/i.test(r.status)).length, st: rs.filter((r) => /stack/i.test(r.status)).length, leads: leadBy.get(s) || 0 })).sort((a, b) => b.n - a.n);
  const lRows = [...leadBy].map(([s, n]) => ({ s, n, f: fBy.get(s)?.length || 0 })).sort((a, b) => b.n - a.n);
  const sel = (
    <select aria-label="Period" value={per} onChange={(e) => setPer(e.target.value)}>
      <option value="">All time</option>
      {years.map((y) => <option key={y} value={y}>{y}</option>)}
      {periods.map((p) => <option key={p} value={p}>{mLabel(p)}</option>)}
    </select>
  );
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', margin: '4px 0 10px', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>From the Funding Book</h2>
        <span className="row" style={{ gap: 8, alignItems: 'center' }}>{sel}<a className="btn sm" href={BOOK} target="_blank" rel="noreferrer">Open sheet ↗</a></span>
      </div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card kpi"><small>Fundings</small><b>{F.length}</b><span>{new Set(F.map((r) => r.business.toLowerCase())).size} merchants</span></div>
        <div className="card kpi"><small>New / Renewal / Returning</small><b>{F.filter((r) => /new/i.test(r.status)).length} / {F.filter((r) => /renew/i.test(r.status)).length} / {F.filter((r) => /return/i.test(r.status)).length}</b><span>by deal status</span></div>
        <div className="card kpi"><small>Leads</small><b>{L.length.toLocaleString()}</b><span>{L.filter((r) => r[0] === 'No source').length} with no source</span></div>
        <div className="card kpi"><small>Top source</small><b style={{ fontSize: 22 }}>{fRows[0]?.s || '—'}</b><span>{fRows[0] ? `${fRows[0].n} fundings (${pct(fRows[0].n, F.length)})` : ''}</span></div>
      </div>
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="tw"><div style={{ padding: '14px 16px 6px' }}><h2>Funded by source</h2><div className="t2">{d.funded.tab} tab · one row per funding</div></div>
          <table className="stack">
            <thead><tr><th>Source</th><th className="num">Fundings</th><th className="num">Share</th><th className="num">New</th><th className="num">Renewal</th><th className="num">Returning</th><th className="num">Leads</th></tr></thead>
            <tbody>{fRows.length ? fRows.map((x) => (
              <tr key={x.s}><td className="t1">{x.s}</td><td className="num"><b>{x.n}</b></td><td className="num">{pct(x.n, F.length)}</td><td className="num">{x.nw}</td><td className="num">{x.rn}</td><td className="num">{x.rt + x.st}</td><td className="num">{x.leads || '—'}</td></tr>
            )) : <tr><td colSpan={7} className="empty">No fundings in this period.</td></tr>}</tbody>
          </table>
        </div>
        <div className="tw"><div style={{ padding: '14px 16px 6px' }}><h2>Where the leads came from</h2><div className="t2">{d.leads.tab} tab · funded = fundings from that source in the same period</div></div>
          <table className="stack">
            <thead><tr><th>Source</th><th className="num">Leads</th><th className="num">Share</th><th className="num">Funded</th><th className="num">Funded per 100 leads</th></tr></thead>
            <tbody>{lRows.length ? lRows.map((x) => (
              <tr key={x.s}><td className="t1">{x.s}</td><td className="num"><b>{x.n.toLocaleString()}</b></td><td className="num">{pct(x.n, L.length)}</td><td className="num">{x.f || '—'}</td><td className="num">{x.f ? ((x.f / x.n) * 100).toFixed(1) : '—'}</td></tr>
            )) : <tr><td colSpan={5} className="empty">No leads in this period.</td></tr>}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}
