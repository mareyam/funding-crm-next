'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSession } from '@/components/auth/SessionProvider';
import { isGlobal } from '@/lib/crm/access';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';
import { SheetStats } from './SheetStats';

// Reports (original reports()): funded volume, close rate, pipeline by product, lender performance, lead sources.
export const SOURCES = ['Website form', 'Google Ads', 'Referral partner', 'Facebook Ads', 'Direct mail', 'Renewal', 'Cold call', 'Returning client', 'Fundly', 'Kick Deals', 'FL Leads', 'Shulman Leads', 'CRM Goldmine', 'GHL', 'Sendilio', 'Jotform', 'Web Leads', 'FB Leads', 'Tycoon', 'Clexi Packs', 'David Packs', 'Tribolt Packs']; // Funding Book sources added 12/25 (Fundly, Kick Deals already listed)
const pl = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's');

export function ReportsPage() {
  const ses = useSession();
  const crm = useCrm();
  const router = useRouter();
  const [month, setMonth] = useState('');
  if (!crm) return <Loading />;
  const S = crm.S as any;
  // monthly report per rep: files worked, submitted, approvals, offers, fundings in the picked month
  const inM = (t: number) => !!t && (!month || C.monthKey(t) === month);
  const live = S.deals.filter((d: any) => !C.isArchived(d));
  const fRows = C.fundingRowsOf(live);
  const reps = [...C.repList(S), { id: '', name: 'No owner' }].map((u: any) => {
    const ds = live.filter((d: any) => (d.owner || '') === u.id);
    const worked = ds.filter((d: any) => C.inMonth(d, month));
    const subs = ds.flatMap((d: any) => (d.subs || []).filter((s: any) => inM(s.date)));
    const appr = ds.flatMap((d: any) => (d.subs || []).filter((s: any) => s.status === 'Approved' && inM(s.date)));
    const offs = ds.flatMap((d: any) => d.offers.filter((o: any) => inM(o.date)));
    const fund = fRows.filter((d: any) => (d.owner || '') === u.id && inM(d.funding.date)); // each funding counts for its own rep
    return { u, files: worked.length, newFiles: ds.filter((d: any) => inM(C.dealDate(d))).length, subs: subs.length, appr: appr.length, offers: offs.length,
      funded: fund.length, merchants: C.merchantCount(fund), vol: fund.reduce((a: number, d: any) => a + d.funding.amount, 0), comm: fund.reduce((a: number, d: any) => a + (d.funding.commission || 0), 0) };
  }).filter((r: any) => r.files || r.subs || r.funded);
  const csv = () => C.downloadCsv(`rep-report-${month || 'all'}.csv`, [
    ['Month', 'Rep', 'Files worked', 'New files', 'Lender submissions', 'Approvals', 'Offers', 'Fundings', 'Merchants funded', 'Funded volume', 'Commission'],
    ...reps.map((r: any) => [month ? C.monthLabel(month) : 'All', r.u.name, r.files, r.newFiles, r.subs, r.appr, r.offers, r.funded, r.merchants, Math.round(r.vol), Math.round(r.comm * 100) / 100]),
    ['', 'Files', '', '', '', '', '', '', '', '', ''],
    ['Deal', 'Business', 'Owner', 'Stage', 'Submitted', 'Lenders', 'Approvals', 'Best offer', 'Funded', 'Fundings'],
    ...live.filter((d: any) => C.inMonth(d, month)).map((d: any) => [d.id, d.business, (S.team.find((u: any) => u.id === d.owner) || { name: '' }).name, C.stage(S, d.stage).name,
      C.fdate(C.dealDate(d)), (d.subs || []).length, (d.subs || []).filter((s: any) => s.status === 'Approved').length,
      Math.max(0, ...d.offers.map((o: any) => o.amount || 0)) || '', C.fundedTotal(d) || '', C.fundsOf(d).length || '']),
  ]);
  const fd = C.fundingRows(S), now = new Date();
  const months: { l: string; v: number; n: number }[] = [];
  // all time: every month from the first funding to now (at least 6 months shown)
  const first = fd.length ? new Date(Math.min(...fd.map((d: any) => d.funding.date))) : now;
  const span = Math.max(5, (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth());
  for (let i = span; i >= 0; i--) {
    const s = new Date(now.getFullYear(), now.getMonth() - i, 1), e = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    const ds = fd.filter((d: any) => d.funding.date >= +s && d.funding.date < +e);
    months.push({ l: s.toLocaleDateString('en-US', { month: 'short' }) + (span > 11 ? ' ' + String(s.getFullYear()).slice(2) : ''), v: ds.reduce((a: number, d: any) => a + d.funding.amount, 0), n: ds.length });
  }
  const mx = Math.max(1, ...months.map((m) => m.v));
  const lp = S.lenders.map((l: any) => {
    const subs = S.deals.flatMap((d: any) => d.subs.filter((s: any) => s.lender === l.id)), ap = subs.filter((s: any) => s.status === 'Approved').length, f = fd.filter((d: any) => d.funding.lender === l.id);
    return { l, n: subs.length, ap, f: f.length, v: f.reduce((a: number, d: any) => a + d.funding.amount, 0) };
  }).filter((x: any) => x.n).sort((a: any, b: any) => b.v - a.v);
  const src = SOURCES.map((s) => {
    const ds = S.deals.filter((d: any) => d.source === s), f = C.fundingRowsOf(ds);
    return { s, n: ds.length, f: f.length, v: f.reduce((a: number, d: any) => a + d.funding.amount, 0), l: S.leads.filter((l: any) => l.source === s).length };
  }).filter((x) => x.n || x.l).sort((a, b) => b.v - a.v);
  // Funded by source: every funding grouped by the deal's lead source (all sources, not only the fixed list)
  const fsMap = new Map<string, any[]>();
  for (const d of fd as any[]) { const k = String(d.source || '').trim() || 'Unknown'; fsMap.set(k, [...(fsMap.get(k) || []), d]); }
  const fTotal = (fd as any[]).reduce((a: number, d: any) => a + d.funding.amount, 0) || 1;
  const fsrc = [...fsMap].map(([s, ds]) => ({ s, f: ds.length, m: C.merchantCount(ds), v: ds.reduce((a: number, d: any) => a + d.funding.amount, 0), c: ds.reduce((a: number, d: any) => a + (+d.funding.commission || 0), 0) }))
    .sort((a, b) => b.v - a.v);
  const won = S.deals.filter((d: any) => C.stage(S, d.stage).type === 'won').length, lost = S.deals.filter((d: any) => C.stage(S, d.stage).type === 'lost').length;
  const byProd = crm.c.PRODUCTS.map((p) => { const ds = S.deals.filter((d: any) => C.isOpen(S, d) && d.product === p); return { p, v: ds.reduce((a: number, d: any) => a + d.amount, 0), n: ds.length }; })
    .filter((x) => x.n).sort((a, b) => b.v - a.v);
  const kpis: [string, any, string][] = [
    ['Funded, all time', C.short(fd.reduce((a: number, d: any) => a + d.funding.amount, 0)), pl(fd.length, 'funding') + ', ' + pl(C.merchantCount(fd), 'merchant')],
    ['Average funding', C.money(fd.length ? fd.reduce((a: number, d: any) => a + d.funding.amount, 0) / fd.length : 0), 'across ' + pl(fd.length, 'funding') + ', ' + pl(C.merchantCount(fd), 'merchant')],
    ['Close rate', (won + lost ? Math.round((won / (won + lost)) * 100) : 0) + '%', won + ' won, ' + lost + ' lost'],
    ['Avg. days to fund', fd.length ? Math.round(fd.reduce((a: number, d: any) => a + (d.funding.date - d.created) / C.DAY, 0) / fd.length) : 0, 'from application to funding'],
  ];
  return (
    <main className="view">
      <PageHead crumb="Work" title="Reports" sub="Funded volume, lender performance and where your best deals come from." />
      <div className="tw" style={{ marginBottom: 14 }}>
        <div className="row" style={{ padding: '14px 16px 6px', justifyContent: 'space-between' }}>
          <h2>Monthly report by rep</h2>
          <div className="row">
            <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">All months</option>
              {C.monthsOf(S).map((k: string) => <option key={k} value={k}>{C.monthLabel(k)}</option>)}
            </select>
            {isGlobal(ses) ? <button className="btn" onClick={csv}>Download CSV</button> : null}
          </div>
        </div>
        <table className="stack">
          <thead><tr><th>Rep</th><th className="num">Files worked</th><th className="num">New files</th><th className="num">Submissions</th><th className="num">Approvals</th><th className="num">Offers</th><th className="num">Fundings</th><th className="num">Merchants</th><th className="num">Volume</th><th className="num mny">Commission</th></tr></thead>
          <tbody>{reps.length ? reps.map((r: any) => (
            <tr key={r.u.id || 'none'}><td className="t1">{r.u.name}</td><td className="num">{r.files}</td><td className="num">{r.newFiles}</td><td className="num">{r.subs}</td><td className="num">{r.appr}</td><td className="num">{r.offers}</td><td className="num">{r.funded}</td><td className="num">{r.merchants}</td><td className="num">{C.short(r.vol)}</td><td className="num mny">{C.money(r.comm)}</td></tr>
          )) : <tr><td colSpan={10} className="empty">Nothing in this month.</td></tr>}</tbody>
        </table>
      </div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        {kpis.map(([a, b, c]) => <div key={a} className="card kpi"><small>{a}</small><b>{b}</b><span>{c}</span></div>)}
      </div>
      <SheetStats />
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card"><h2>Funded volume by month (all time)</h2>
          <div className="vbars">{months.map((m) => <div key={m.l}><b>{C.short(m.v)}</b><i style={{ height: (m.v / mx) * 100 + '%' }} />{m.l}</div>)}</div>
        </div>
        <div className="card"><h2 style={{ marginBottom: 10 }}>Open pipeline by product</h2>
          {byProd.map((x) => (
            <div key={x.p} className="hbar"><span>{x.p} <span className="mute">{x.n}</span></span><span className="tr"><i style={{ width: (x.v / byProd[0].v) * 100 + '%' }} /></span><span className="num">{C.short(x.v)}</span></div>
          ))}
        </div>
      </div>
      <div className="grid g2">
        <div className="tw"><div style={{ padding: '14px 16px 6px' }}><h2>Lender performance</h2></div>
          <table className="stack">
            <thead><tr><th>Lender</th><th className="num">Submitted</th><th className="num">Approved</th><th className="num">Approval rate</th><th className="num">Funded</th><th className="num">Volume</th></tr></thead>
            <tbody>{lp.map((x: any) => (
              <tr key={x.l.id} className="lk" style={{ cursor: 'pointer' }} onClick={() => router.push('/lenders')}><td className="t1">{x.l.name}</td><td className="num">{x.n}</td><td className="num">{x.ap}</td><td className="num">{Math.round((x.ap / x.n) * 100)}%</td><td className="num">{x.f}</td><td className="num">{C.short(x.v)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="tw"><div style={{ padding: '14px 16px 6px' }}><h2>Funded by source</h2><div className="t2">Every funding, grouped by where the deal came from</div></div>
          <table className="stack">
            <thead><tr><th>Source</th><th className="num">Fundings</th><th className="num">Merchants</th><th className="num">Funded</th><th className="num">Share</th><th className="num mny">Commission</th></tr></thead>
            <tbody>{fsrc.length ? fsrc.map((x) => (
              <tr key={x.s}><td className="t1">{x.s}</td><td className="num">{x.f}</td><td className="num">{x.m}</td><td className="num"><b>{C.money(x.v)}</b></td><td className="num">{Math.round((x.v / fTotal) * 100)}%</td><td className="num mny">{C.money(x.c)}</td></tr>
            )) : <tr><td colSpan={6} className="empty">No fundings yet.</td></tr>}</tbody>
          </table>
        </div>
        <div className="tw"><div style={{ padding: '14px 16px 6px' }}><h2>Lead sources</h2></div>
          <table className="stack">
            <thead><tr><th>Source</th><th className="num">Leads</th><th className="num">Deals</th><th className="num">Funded</th><th className="num">Volume</th></tr></thead>
            <tbody>{src.map((x) => (
              <tr key={x.s}><td className="t1">{x.s}</td><td className="num">{x.l}</td><td className="num">{x.n}</td><td className="num">{x.f}</td><td className="num">{C.short(x.v)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
