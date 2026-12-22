'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import * as C from '@/lib/crm/calc';
import { useRouter } from 'next/navigation';
import { setMine, useCrm, useMine, type Deal, type Task } from '@/lib/crm/store';
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney } from '@/lib/crm/access';
import { Av, Loading, PageHead, ScopeSeg, StBadge, TaskRow, dealHref } from '@/components/crm/ui';

const offerValue = (d: Deal) => { const os = ((d as any).offers || []).filter((o: any) => o.status !== 'Declined' && o.status !== 'Revised'); const acc = os.find((o: any) => o.status === 'Accepted'); return acc ? acc.amount || 0 : os.length ? Math.max(...os.map((o: any) => o.amount || 0)) : d.amount || 0; }; // Pipeline value: approved deals not closed (Offers Received, Offer Accepted, Offer Not Accepted), best live offer each. Home dashboard: same sections, numbers and wording as the original home() + My view scope.
/** This month's PSF from the Funding Book, for the whole team. */
function PsfCard({ money }: { money: (n: number) => string }) {
  const [d, setD] = useState<{ total: number; monthTotal: number; withPsf: number; fundings: number } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/fundings/psf').then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setD(j); }).catch((e) => setErr(e.message || 'Could not read the Funding Book')); }, []);
  return <div className="card kpi"><small>PSF 2026</small><b>{d ? money(d.total) : err ? '—' : '…'}</b><span>{d ? `${money(d.monthTotal)} this month · ${d.withPsf} of ${d.fundings} fundings, from the Funding Book` : err || 'Reading the Funding Book'}</span></div>;
}

export function HomePage() {
  const crm = useCrm();
  const mine = useMine();
  const router = useRouter();
  const ses = useSession();
  const [renP, setRenP] = useState<'day' | 'week' | 'month' | 'm3' | 'all'>('month');
  if (!crm) return <Loading />;
  const { S, h } = crm;
  const me = S.settings.user;
  // My view: only my deals and tasks (leads stay all, as in the original).
  const deals: Deal[] = mine ? S.deals.filter((d: Deal) => d.owner === me) : S.deals;
  const tasks: Task[] = mine ? S.tasks.filter((t: Task) => t.owner === me) : S.tasks;

  const now = Date.now(), od = deals.filter(h.open), today = h.startDay(now);
  const pipeDeals = deals.filter(d => ['OFR', 'ACC', 'ONA'].includes(d.stage)); const pipe = pipeDeals.reduce((a, d) => a + offerValue(d), 0); const wComm = od.reduce((a, d) => a + h.estComm(d) * h.stage(d.stage).prob, 0);
  const mStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const fundedM: any[] = C.fundingRowsOf(deals).filter((d: any) => d.funding.date >= mStart); // one row per funding
  const newToday = deals.filter(d => d.created >= today).length; // applications in from Gmail / Jotform today
  const offersWaiting = od.filter(d => d.stage === 'OFR');
  const missingDocs = od.filter(d => h.missing(d).length && h.sIdx(d.stage) >= h.sIdx('APP'));
  const ready = od.filter(d => d.stage === 'RDY');
  const stl = od.filter(h.stalled);
  const overdue = tasks.filter(t => !t.done && h.parseDay(t.due) < today);
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const s = (n: number, one: string, many: string) => (n > 1 ? many : one);

  const items = [
    offersWaiting.length && [dealHref(offersWaiting[0].id), 'a', `${offersWaiting.length} deal${s(offersWaiting.length, '', 's')} with offers on the table${canMoney(ses) ? `, about ${h.money(offersWaiting.reduce((a, d) => a + h.estComm(d), 0))} in commission` : ''} waiting on a decision.`],
    ready.length && ['/fit', '', `${ready.length} complete file${s(ready.length, '', 's')} ready for lender matching: ${ready.map(d => d.business).join(', ')}.`],
    missingDocs.length && ['/documents', 'a', `${missingDocs.length} applications blocked on documents (${missingDocs.reduce((a, d) => a + h.missing(d).length, 0)} items outstanding).`],
    stl.length && ['/deals', 'r', `${stl.length} open deal${s(stl.length, ' has', 's have')} had no activity for 3+ days.`],
    overdue.length && ['/tasks', 'r', `${overdue.length} task${s(overdue.length, ' is', 's are')} overdue.`],
    fundedM.length && canMoney(ses) && ['/commissions', 'g', `${fundedM.length} funding${s(fundedM.length, '', 's')} (${C.merchantCount(fundedM)} merchant${s(C.merchantCount(fundedM), '', 's')}) this month for ${h.money(fundedM.reduce((a, d) => a + d.funding.amount, 0))}.`],
  ].filter(Boolean) as [string, string, string][];

  const myTasks = tasks.filter(t => !t.done).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6);
  // this month's submissions: rows from the submission sheet's month tab (ref GS-…, some dated late last month) plus Gmail / Jotform deals created this month
  const monthDeals = deals.filter(d => String((d as any).ref || '').startsWith('GS-') || d.created >= mStart);
  const byStage = S.stages.map((st: any) => ({ st, ds: monthDeals.filter(d => d.stage === st.id) })).filter((x: any) => x.st.type === 'open' || x.ds.length);
  const maxV = Math.max(1, ...byStage.map((x: any) => x.ds.reduce((a: number, d: Deal) => a + d.amount, 0)));
  const seeComm = canMoney(ses);
  const kpis = ([
    ['Pipeline value', h.short(pipe), pipeDeals.length + ' approved deals not closed', '/deals'],
    ['New today', newToday, 'new applications (Gmail / Jotform)', '/deals'],
    seeComm ? ['Funded this month', h.short(fundedM.reduce((a, d) => a + d.funding.amount, 0)), h.pl(fundedM.length, 'funding') + ', ' + h.pl(C.merchantCount(fundedM), 'merchant'), '/commissions'] : null,
    seeComm ? ['Commission this month', h.money(fundedM.reduce((a, d) => a + d.funding.commission, 0)), 'one figure per funding', '/commissions'] : null,
  ] as ([string, string | number, string, string] | null)[]).filter(Boolean) as [string, string | number, string, string][];

  return (
    <main className="view">
      <PageHead
        title={`${greet}, ${h.user(me).name.split(' ')[0]}`}
        sub={`Here is where the brokerage stands today. ${items.length} things need you.`}
        actions={<Link className="btn" href="/reports">Reports</Link>}
        extra={<ScopeSeg crm={crm} mine={mine} onChange={setMine} />}
      />
      <div className="brief">
        <h2>Daily briefing</h2>
        <p>{od.length} open deals worth {h.short(pipe)}{seeComm ? <>, with {h.money(wComm)} in probability-weighted commission</> : null}. {newToday} new applications and leads today.</p>
        <ul>
          {items.length ? items.map(([href, c, t]) => (
            <li key={t}><Link href={href}><span className={'dot ' + c} /><span>{t}</span></Link></li>
          )) : <li className="mute">Nothing urgent. Nice.</li>}
        </ul>
      </div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        {kpis.map(([a, b, c, href]) => <Link key={a} href={href} className="card kpi" style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}><small>{a}</small><b>{b}</b><span>{c}</span></Link>)}
        {canMoney(ses) ? <PsfCard money={h.money} /> : null}
      </div>
      <div className="split">
        <div className="grid">
          {(() => {
            const lname = (lid: string) => (S.lenders.find((l: any) => l.id === lid) || { name: lid || '—' }).name;
            const LIM = { day: 0, week: 7, month: 30, m3: 90, all: 100000 } as const; const max = LIM[renP];
            const all = deals.map((d: Deal) => ({ d, r: C.renewalOf(d) })).filter((x: any) => x.r && x.r.days >= 0).sort((a: any, b: any) => a.r.days - b.r.days);
            const ren = all.filter((x: any) => x.r.days <= max);
            const n = (m: number) => all.filter((x: any) => x.r.days <= m).length;
            const P: [typeof renP, string, number][] = [['day', 'Today', n(0)], ['week', 'This week', n(7)], ['month', 'This month', n(30)], ['m3', 'Next 3 months', n(90)], ['all', 'All upcoming', n(100000)]];
            return (
              <div className="tw">
                <div style={{ padding: '14px 16px 6px', gap: 8, flexWrap: 'wrap' }} className="row">
                  <h2>Upcoming renewals <span className="mute" style={{ fontWeight: 500 }}>{ren.length}</span></h2>
                  <span className="seg" style={{ marginLeft: 8 }}>{P.map(([k, t, c]) => <button key={k} className={renP === k ? 'on' : ''} onClick={() => setRenP(k)}>{t} · {c}</button>)}</span>
                  <Link className="btn sm ghost" style={{ marginLeft: 'auto' }} href="/nurture">Renewals →</Link>
                </div>
                <table className="stack">
                  <thead><tr><th>Deal</th><th>Renewal date</th><th className="num">Days remaining</th><th>Funder</th><th>Owner</th></tr></thead>
                  <tbody>
                    {ren.length ? ren.map(({ d, r }: any) => (
                      <tr key={d.id} className="lk" onClick={e => { if (!(e.target as HTMLElement).closest('a,button,select,input')) router.push(dealHref(d.id)); }}>
                        <td><div className="t1">{d.business}</div><div className="t2">{d.id}</div></td>
                        <td style={{ whiteSpace: 'nowrap' }}>{C.fdate(r.date)}</td>
                        <td className="num"><b style={{ color: r.days <= 7 ? '#f59e0b' : undefined }}>{r.days === 0 ? 'Today' : r.days + ' days'}</b></td>
                        <td>{lname(r.lender)}</td>
                        <td><Av crm={crm} id={d.owner} /></td>
                      </tr>
                    )) : <tr><td colSpan={5} className="empty">No renewals {({ day: 'today', week: 'in the next 7 days', month: 'in the next 30 days', m3: 'in the next 3 months', all: 'coming up' } as const)[renP]}.</td></tr>}
                  </tbody>
                </table>
              </div>
            );
          })()}
          <div className="card">
            <div className="hd"><h2>Pipeline by stage <span className="mute" style={{ fontWeight: 500 }}>{new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' })} · {monthDeals.length} deals</span></h2><Link className="btn sm ghost" href="/deals?mode=board">Board →</Link></div>
            {byStage.map(({ st, ds }: any) => {
              const v = ds.reduce((a: number, d: Deal) => a + d.amount, 0);
              return (
                <Link key={st.id} href={`/deals?stage=${st.id}`} className="hbar" style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}>
                  <span>{st.name} <span className="mute">{ds.length}</span></span>
                  <span className="tr"><i style={{ width: `${(v / maxV) * 100}%` }} /></span>
                  <span className="num">{h.short(v)}</span>
                </Link>
              );
            })}
          </div>
        </div>
        <div className="grid">
          <div className="card">
            <div className="hd"><h2>Tasks</h2><button className="btn sm" data-act="new-task">+ Add</button></div>
            <div className="list">{myTasks.length ? myTasks.map(t => <TaskRow key={t.id} crm={crm} t={t} />) : <p className="mute">No open tasks.</p>}</div>
            <Link className="btn sm ghost" href="/tasks">All tasks →</Link>
          </div>
          <div className="card">
            <div className="hd"><h2>Newest leads</h2><Link className="btn sm ghost" href="/leads">Leads →</Link></div>
            <div className="list">
              {[...S.leads].sort((a: any, b: any) => b.created - a.created).slice(0, 5).map((l: any) => (
                <Link key={l.id} href="/leads" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <div style={{ flex: 1 }}><div className="t1">{l.business}</div><div className="t2">{l.name} · {l.source} · {h.ago(l.created)}</div></div>
                  <StBadge s={l.status} />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
