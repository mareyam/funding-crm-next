'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Av, Loading, PageHead, StageBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney } from '@/lib/crm/access';

// Commissions (original commissions() + tab wrapper: Overview, By deal, Direct vs. marketplace, Clawback watch).
// Paid ticks, clawback buttons, export and the split / window settings keep the original actions (data-act).
type Tab = 'overview' | 'bydeal' | 'direct' | 'claw';
const fdate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const pl = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's');
const Kpis = ({ items }: { items: [string, any, any][] }) => (
  <div className="grid g4" style={{ marginBottom: 14 }}>
    {items.map(([a, b, c]) => <div key={a} className="card kpi"><small>{a}</small><b>{b}</b><span>{c}</span></div>)}
  </div>
);

export function CommissionsPage() {
  const crm = useCrm();
  const pg = usePager();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('overview');
  const me = useSession();
  if (!crm) return <Loading />;
  if (!canMoney(me)) return (
    <main className="view"><PageHead crumb="Work" title="Commissions" sub="Your role cannot see commissions." /></main>
  );
  const S = crm.S as any;
  const now = Date.now();
  const lname = (id: string) => (S.lenders.find((l: any) => l.id === id) || { name: 'Unknown lender' }).name;
  const dealLink = (d: any) => <Link href={`/deals/${encodeURIComponent(d.id)}`} className="t1">{d.business}</Link>;
  // one row per funding (a merchant can have several, e.g. two lenders)
  const rows: any[] = C.fundingRows(S);
  const repCell = (id: string) => (String(id || '').startsWith('name:') ? <span className="t2">{id.slice(5)}</span> : <Av crm={crm} id={id} />);
  const clawCount = rows.filter((d: any) => !d.funding.clawback && now - d.funding.date < S.settings.clawDays * C.DAY).length;
  const tabs = (
    <div className="tabs">
      {([['overview', 'Overview'], ['bydeal', 'By deal'], ['direct', 'Direct vs. marketplace'], ['claw', 'Clawback watch', clawCount]] as [Tab, string, number?][]).map(([k, l, c]) => (
        <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{c !== undefined ? <span className="c">{c}</span> : null}</button>
      ))}
    </div>
  );

  if (tab === 'overview') {
    const n = new Date(now);
    const fd = [...rows].sort((a: any, b: any) => b.funding.date - a.funding.date);
    const mStart = new Date(n.getFullYear(), n.getMonth(), 1).getTime(), qStart = new Date(n.getFullYear(), Math.floor(n.getMonth() / 3) * 3, 1).getTime(), yStart = new Date(n.getFullYear(), 0, 1).getTime();
    const sum = (arr: any[], f: (d: any) => number) => arr.reduce((a, d) => a + f(d), 0), cm = (d: any) => d.funding.commission;
    const inOffers = S.deals.filter((d: any) => d.stage === 'OFR').reduce((a: number, d: any) => a + C.estComm(S, d), 0);
    const pipeEst = S.deals.filter((d: any) => C.isOpen(S, d)).reduce((a: number, d: any) => a + C.weightedComm(S, d), 0);
    const months: { l: string; c: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const s = new Date(n.getFullYear(), n.getMonth() - i, 1), e = new Date(n.getFullYear(), n.getMonth() - i + 1, 1);
      const ds = fd.filter((d: any) => d.funding.date >= +s && d.funding.date < +e);
      months.push({ l: s.toLocaleDateString('en-US', { month: 'short' }), c: sum(ds, cm) });
    }
    const mx = Math.max(1, ...months.map((m) => m.c));
    const reps = C.repList(S).map((u: any) => ({ u, e: sum(fd.filter((d: any) => d.owner === u.id && d.funding.date >= yStart), cm), p: sum(S.deals.filter((d: any) => C.isOpen(S, d) && d.owner === u.id), (d) => C.weightedComm(S, d)) }))
      .sort((a: any, b: any) => b.e - a.e);
    const lend = S.lenders.map((l: any) => ({ l, v: sum(fd.filter((d: any) => d.funding.lender === l.id), cm) })).filter((x: any) => x.v).sort((a: any, b: any) => b.v - a.v);
    const lmx = Math.max(1, ...lend.map((x: any) => x.v));
    const mFd = fd.filter((d: any) => d.funding.date >= mStart), qFd = fd.filter((d: any) => d.funding.date >= qStart), unpaid = fd.filter((d: any) => !d.funding.paid);
    return (
      <main className="view">
        <PageHead crumb="Work" title="Commissions" sub="Every figure is calculated from the deal and offer records." extra={tabs}
          actions={<button className="btn" data-act="export-comm">Export CSV</button>} />
        <Kpis items={[['Earned this month', C.money(sum(mFd, cm)), mFd.length + ' fundings, ' + C.merchantCount(mFd) + ' merchants'], ['Earned this quarter', C.money(sum(qFd, cm)), C.money(sum(qFd, (d) => d.funding.amount)) + ' funded'],
          ['Unpaid', C.money(sum(unpaid, cm)), unpaid.length + ' fundings waiting on lender payout'], ['In open offers', C.money(inOffers), C.money(pipeEst) + ' probability-weighted pipeline']]} />
        {/* fundings table first and full height, then the breakdowns (user, 12/24) */}
        <div className="tw" style={{ maxHeight: 'none', marginBottom: 14 }}>
          <table className="stack">
            <thead><tr><th>Deal</th><th>Lender</th><th>Source</th><th>Funded</th><th className="num">Amount</th><th className="num">Points</th><th className="num">Commission</th><th>Rep</th><th>Paid</th></tr></thead>
            <tbody>
              {fd.length ? pager(pg, fd).items.map((d: any) => (
                <tr key={d.fid}>
                  <td>{dealLink(d)}<div className="t2">{d.id}</div></td>
                  <td>{lname(d.funding.lender)}</td>
                  <td className="t2">{d.source || '—'}</td>
                  <td className="t2">{fdate(d.funding.date)}</td>
                  <td className="num">{C.money(d.funding.amount)}</td>
                  <td className="num">{d.funding.points}%</td>
                  <td className="num"><b>{C.money(d.funding.commission)}</b></td>
                  <td>{repCell(d.owner)}</td>
                  <td><button className={'check' + (d.funding.paid ? ' on' : '')} data-act="paid" data-id={d.id} data-f={d.fid} aria-label="Paid">{d.funding.paid ? '✓' : ''}</button></td>
                </tr>
              )) : <tr><td colSpan={9} className="empty">No fundings yet.</td></tr>}
            </tbody>
          </table>
          {pager(pg, fd).bar}
        </div>
        <div className="grid g3" style={{ marginBottom: 0 }}>
          <div className="card"><h2 style={{ marginBottom: 10 }}>By rep, this year</h2>
            <div className="list">{reps.map((r: any) => (
              <div key={r.u.id}>{repCell(r.u.id)}<div style={{ flex: 1 }}><div className="t1">{r.u.name}</div><div className="t2">{C.money(r.p)} weighted in pipeline</div></div><b>{C.money(r.e)}</b></div>
            ))}</div>
          </div>
          <div className="card"><h2 style={{ marginBottom: 10 }}>By lender</h2>
            {lend.length ? lend.map((x: any) => (
              <div key={x.l.id} className="hbar" style={{ gridTemplateColumns: '120px minmax(0,1fr) 70px' }}><span>{x.l.name}</span><span className="tr"><i style={{ width: (x.v / lmx) * 100 + '%' }} /></span><span className="num">{C.short(x.v)}</span></div>
            )) : <p className="mute">No funded deals yet.</p>}
          </div>
          <div className="card"><h2>Commission by month</h2>
            <div className="vbars">{months.map((m) => <div key={m.l}><b>{C.short(m.c)}</b><i style={{ height: (m.c / mx) * 100 + '%' }} />{m.l}</div>)}</div>
          </div>
        </div>
      </main>
    );
  }

  const ps = S.settings.partnerSplit / 100, part = (d: any) => d.source === 'Referral partner';
  const head = <PageHead crumb="Work" title="Commissions" sub="Every figure is calculated from the deal and offer records." extra={tabs} />;

  if (tab === 'bydeal') {
    const ds = S.deals.filter((d: any) => C.stage(S, d.stage).type !== 'lost').sort((a: any, b: any) => C.estComm(S, b) - C.estComm(S, a));
    return (
      <main className="view">
        {head}
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Deal</th><th>Stage</th><th>Lender</th><th className="num">Amount</th><th className="num">Points</th><th className="num">Gross</th><th className="num">Partner split</th><th className="num">Net to you</th><th>Status</th><th>Rep</th></tr></thead>
            <tbody>
              {ds.map((d: any) => {
                const o = d.funding || C.bestOffer(d), g = C.estComm(S, d), sp = part(d) ? Math.round(g * ps) : 0;
                return (
                  <tr key={d.id} className="lk" onClick={() => router.push(`/deals/${encodeURIComponent(d.id)}`)}>
                    <td><div className="t1">{d.business}</div><div className="t2">{d.id}</div></td>
                    <td><StageBadge crm={crm} id={d.stage} /></td>
                    <td>{o ? lname(o.lender) : <span className="mute">Not placed</span>}</td>
                    <td className="num">{C.money(o ? o.amount : d.amount)}</td>
                    <td className="num">{o ? o.points : S.settings.defPoints}%</td>
                    <td className="num">{C.money(g)}</td>
                    <td className="num">{sp ? C.money(sp) : '—'}</td>
                    <td className="num"><b>{C.money(g - sp)}</b></td>
                    <td>{d.funding ? (d.funding.clawback ? <span className="badge b-bad">Clawed back</span> : d.funding.paid ? <span className="badge b-good">Paid</span> : <span className="badge b-warn">Earned, unpaid</span>) : <span className="badge">Pipeline estimate</span>}</td>
                    <td><Av crm={crm} id={d.owner} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </main>
    );
  }

  if (tab === 'direct') {
    const fd = rows.filter((d: any) => !d.funding.clawback);
    const grp: [string, string, any[]][] = [['Direct', 'Deals you sourced yourself', fd.filter((d: any) => !part(d))],
      ['Marketplace / partner-sourced', 'Deals from referral partners. Partner split: ' + S.settings.partnerSplit + '%', fd.filter(part)]];
    return (
      <main className="view">
        {head}
        <div className="grid g2" style={{ marginBottom: 14 }}>
          {grp.map(([nm, s, ds], i) => {
            const g = ds.reduce((a, d) => a + d.funding.commission, 0), sp = i ? Math.round(g * ps) : 0;
            return (
              <div key={nm} className="card"><h2>{nm}</h2><p className="t2" style={{ margin: '2px 0 12px' }}>{s}</p>
                <div className="fin" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
                  <div><b>{ds.length}</b><small>Funded deals</small></div>
                  <div><b>{C.short(ds.reduce((a, d) => a + d.funding.amount, 0))}</b><small>Volume</small></div>
                  <div><b>{C.money(g)}</b><small>Gross commission</small></div>
                  <div><b>{C.money(g - sp)}</b><small>Net to you{sp ? ' after ' + C.money(sp) + ' split' : ''}</small></div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="card"><div className="row">
          <label className="t2">Partner split <input key={S.settings.partnerSplit} className="inp" type="number" min="0" max="100" style={{ width: 80 }} defaultValue={S.settings.partnerSplit} data-act="set-split" aria-label="Partner split" />%</label>
          <span className="t2">Deals with source &quot;Referral partner&quot; count as marketplace.</span>
        </div></div>
      </main>
    );
  }

  const cd = S.settings.clawDays, ds = rows.filter((d: any) => now - d.funding.date < cd * C.DAY).sort((a: any, b: any) => a.funding.date - b.funding.date);
  const live = ds.filter((d: any) => !d.funding.clawback), risky = live.filter((d: any) => d.funding.risk);
  return (
    <main className="view">
      {head}
      <Kpis items={[['Commission inside the window', C.money(live.reduce((a: number, d: any) => a + d.funding.commission, 0)), pl(live.length, 'funding')],
        ['Flagged at risk', risky.length, C.money(risky.reduce((a: number, d: any) => a + d.funding.commission, 0)) + ' exposed'],
        ['Clawed back', C.money(rows.filter((d: any) => d.funding.clawback).reduce((a: number, d: any) => a + d.funding.commission, 0)), 'all time'],
        ['Clawback window', cd + ' days', 'after funding']]} />
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Deal</th><th>Lender</th><th>Funded</th><th className="num">Days left</th><th className="num">Commission</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {ds.length ? pager(pg, ds).items.map((d: any) => (
              <tr key={d.fid}>
                <td>{dealLink(d)}</td>
                <td>{lname(d.funding.lender)}</td>
                <td className="t2">{fdate(d.funding.date)}</td>
                <td className="num">{Math.ceil(cd - (now - d.funding.date) / C.DAY)}</td>
                <td className="num">{C.money(d.funding.commission)}</td>
                <td>{d.funding.clawback ? <span className="badge b-bad">Clawed back</span> : d.funding.risk ? <span className="badge b-warn">At risk</span> : <span className="badge b-good">Performing</span>}</td>
                <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                  {d.funding.clawback ? <button className="btn sm" data-act="cb-undo" data-id={d.id} data-f={d.fid}>Undo</button>
                    : <><button className="btn sm" data-act="cb-risk" data-id={d.id} data-f={d.fid}>{d.funding.risk ? 'Clear flag' : 'Flag at risk'}</button><button className="btn sm" data-act="cb-claw" data-id={d.id} data-f={d.fid} style={{ color: 'var(--bad)' }}>Clawed back</button></>}
                </div></td>
              </tr>
            )) : <tr><td colSpan={7} className="empty">No deals inside the clawback window.</td></tr>}
          </tbody>
        </table>
        {pager(pg, ds).bar}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <label className="t2 row">Clawback window <input key={cd} className="inp" type="number" min="0" style={{ width: 90 }} defaultValue={cd} data-act="set-claw" aria-label="Clawback window" /> days after funding</label>
      </div>
    </main>
  );
}
