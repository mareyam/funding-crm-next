'use client';
import Link from 'next/link';
import * as C from '@/lib/crm/calc';
import { useRouter } from 'next/navigation';
import { setMine, useCrm, useMine, type Deal, type Task } from '@/lib/crm/store';
import { Av, DocBar, Loading, PageHead, ScopeSeg, StBadge, StageBadge, TaskRow, dealHref } from '@/components/crm/ui';

const offerValue = (d: Deal) => { const os = ((d as any).offers || []).filter((o: any) => o.status !== 'Declined' && o.status !== 'Revised'); const acc = os.find((o: any) => o.status === 'Accepted'); return acc ? acc.amount || 0 : os.length ? Math.max(...os.map((o: any) => o.amount || 0)) : d.amount || 0; }; // Pipeline value: approved deals not closed (Offers Received, Offer Accepted, Offer Not Accepted), best live offer each. Home dashboard: same sections, numbers and wording as the original home() + My view scope.
export function HomePage() {
  const crm = useCrm();
  const mine = useMine();
  const router = useRouter();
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
  const newToday = deals.filter(d => d.created >= today).length + S.leads.filter((l: any) => l.created >= today).length;
  const offersWaiting = od.filter(d => d.stage === 'OFR');
  const missingDocs = od.filter(d => h.missing(d).length && h.sIdx(d.stage) >= h.sIdx('APP'));
  const ready = od.filter(d => d.stage === 'RDY');
  const stl = od.filter(h.stalled);
  const overdue = tasks.filter(t => !t.done && h.parseDay(t.due) < today);
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const s = (n: number, one: string, many: string) => (n > 1 ? many : one);

  const items = [
    offersWaiting.length && [dealHref(offersWaiting[0].id), 'a', `${offersWaiting.length} deal${s(offersWaiting.length, '', 's')} with offers on the table, about ${h.money(offersWaiting.reduce((a, d) => a + h.estComm(d), 0))} in commission waiting on a decision.`],
    ready.length && ['/fit', '', `${ready.length} complete file${s(ready.length, '', 's')} ready for lender matching: ${ready.map(d => d.business).join(', ')}.`],
    missingDocs.length && ['/documents', 'a', `${missingDocs.length} applications blocked on documents (${missingDocs.reduce((a, d) => a + h.missing(d).length, 0)} items outstanding).`],
    stl.length && ['/deals', 'r', `${stl.length} open deal${s(stl.length, ' has', 's have')} had no activity for 3+ days.`],
    overdue.length && ['/tasks', 'r', `${overdue.length} task${s(overdue.length, ' is', 's are')} overdue.`],
    fundedM.length && ['/commissions', 'g', `${fundedM.length} funding${s(fundedM.length, '', 's')} (${C.merchantCount(fundedM)} merchant${s(C.merchantCount(fundedM), '', 's')}) this month for ${h.money(fundedM.reduce((a, d) => a + d.funding.amount, 0))}.`],
  ].filter(Boolean) as [string, string, string][];

  const recent = [...deals].sort((a, b) => b.created - a.created).slice(0, 6);
  const myTasks = tasks.filter(t => !t.done).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6);
  const byStage = S.stages.filter((st: any) => st.type === 'open').map((st: any) => ({ st, ds: od.filter(d => d.stage === st.id) }));
  const maxV = Math.max(1, ...byStage.map((x: any) => x.ds.reduce((a: number, d: Deal) => a + d.amount, 0)));
  const kpis: [string, string | number, string][] = [
    ['Pipeline value', h.short(pipe), pipeDeals.length + ' approved deals not closed'],
    ['New today', newToday, 'deals and leads'],
    ['Funded this month', h.short(fundedM.reduce((a, d) => a + d.funding.amount, 0)), h.pl(fundedM.length, 'funding') + ', ' + h.pl(C.merchantCount(fundedM), 'merchant')],
    ['Commission this month', h.money(fundedM.reduce((a, d) => a + d.funding.commission, 0)), 'one figure per funding'],
  ];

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
        <p>{od.length} open deals worth {h.short(pipe)}, with {h.money(wComm)} in probability-weighted commission. {newToday} new applications and leads today.</p>
        <ul>
          {items.length ? items.map(([href, c, t]) => (
            <li key={t}><Link href={href}><span className={'dot ' + c} /><span>{t}</span></Link></li>
          )) : <li className="mute">Nothing urgent. Nice.</li>}
        </ul>
      </div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        {kpis.map(([a, b, c]) => <div key={a} className="card kpi"><small>{a}</small><b>{b}</b><span>{c}</span></div>)}
      </div>
      <div className="split">
        <div className="grid">
          <div className="tw">
            <div style={{ padding: '14px 16px 6px' }} className="row"><h2>Applications received</h2><Link className="btn sm ghost" style={{ marginLeft: 'auto' }} href="/deals">All deals →</Link></div>
            <table className="stack">
              <thead><tr><th>Received</th><th>Business</th><th className="num">Amount</th><th>File</th><th>Owner</th><th></th></tr></thead>
              <tbody>
                {recent.map(d => (
                  <tr key={d.id} className="lk" onClick={e => { if (!(e.target as HTMLElement).closest('a,button,select,input')) router.push(dealHref(d.id)); }}>
                    <td className="t2">{h.ago(d.created)}</td>
                    <td><div className="t1">{d.business}</div><div className="t2">{d.industry} · {d.source}</div></td>
                    <td className="num"><b>{C.amountText(d)}</b><div className="t2">{d.product}</div></td>
                    <td><DocBar crm={crm} d={d} /></td>
                    <td><Av crm={crm} id={d.owner} /></td>
                    <td><StageBadge crm={crm} id={d.stage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card">
            <div className="hd"><h2>Pipeline by stage</h2><Link className="btn sm ghost" href="/deals?mode=board">Board →</Link></div>
            {byStage.map(({ st, ds }: any) => {
              const v = ds.reduce((a: number, d: Deal) => a + d.amount, 0);
              return (
                <div key={st.id} className="hbar">
                  <span>{st.name} <span className="mute">{ds.length}</span></span>
                  <span className="tr"><i style={{ width: `${(v / maxV) * 100}%` }} /></span>
                  <span className="num">{h.short(v)}</span>
                </div>
              );
            })}
          </div>
        </div>
        {(() => {
          const lname = (lid: string) => (S.lenders.find((l: any) => l.id === lid) || { name: lid || '—' }).name;
          const ren = deals.map((d: Deal) => ({ d, r: C.renewalOf(d) })).filter((x: any) => x.r && x.r.days >= 0 && x.r.days <= 30).sort((a: any, b: any) => a.r.days - b.r.days);
          return (
            <div className="card">
              <div className="hd"><h2>Upcoming renewals (next 30 days) <span className="mute" style={{ fontWeight: 500 }}>{ren.length}</span></h2><Link className="btn sm ghost" href="/nurture">Renewals →</Link></div>
              {ren.length ? (
                <div className="tw"><table className="stack" style={{ width: '100%' }}>
                  <thead><tr><th>Deal</th><th>Renewal date</th><th className="num">Days remaining</th><th>Funder</th><th>Owner</th></tr></thead>
                  <tbody>{ren.map(({ d, r }: any) => (
                    <tr key={d.id}>
                      <td><Link href={dealHref(d.id)} className="t1">{d.business}</Link><div className="t2">{d.id}</div></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{C.fdate(r.date)}</td>
                      <td className="num"><b style={{ color: r.days <= 7 ? '#f59e0b' : undefined }}>{r.days === 0 ? 'Today' : r.days + ' days'}</b></td>
                      <td>{lname(r.lender)}</td>
                      <td><Av crm={crm} id={d.owner} /></td>
                    </tr>
                  ))}</tbody>
                </table></div>
              ) : <p className="mute">No renewals in the next 30 days.</p>}
            </div>
          );
        })()}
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
                <div key={l.id}>
                  <div style={{ flex: 1 }}><div className="t1">{l.business}</div><div className="t2">{l.name} · {l.source} · {h.ago(l.created)}</div></div>
                  <StBadge s={l.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
