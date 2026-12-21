'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { pager, usePager } from '@/components/crm/Pager';
import { useSearchParams } from 'next/navigation';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead, StageBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';
import { MatchTable } from '@/components/crm/MatchTable';

// Lender fit (original fit() + matchTable()). Scores come from lib/crm/calc, tested against the original.
// Submit buttons keep the original actions (data-act), so submitting works exactly as before.
export function LenderFitPage() {
  const crm = useCrm();
  const params = useSearchParams();
  const pg = usePager();
  if (!crm) return <Loading />;
  const S = crm.S as any, h = crm.h;
  const d = params.get('deal') ? S.deals.find((x: any) => x.id === params.get('deal')) : null;

  if (d) {
    return (
      <main className="view">
        <PageHead crumb={<Link href="/fit">Lender fit</Link>} title={'Lender fit: ' + d.business}
          sub={`${C.money(d.amount)} ${d.product} · ${d.industry} · ${d.state}`}
          actions={<><Link className="btn" href="/fit">← All applications</Link><Link className="btn" href={`/deals/${encodeURIComponent(d.id)}`}>Open deal</Link></>} />
        <MatchTable crm={crm} d={d} />
      </main>
    );
  }

  const cand = S.deals.filter((x: any) => C.isOpen(S, x)).sort((a: any, b: any) => C.sIdx(S, b.stage) - C.sIdx(S, a.stage));
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Lender fit" sub="Match an application against every lender guideline in your network, with the reasoning for each result." />
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Application</th><th>Stage</th><th>Product</th><th className="num">Amount</th><th className="num">Eligible</th><th className="num">Close</th><th className="num">Needs info</th><th className="num">B2 eligible</th><th className="num">Praxis eligible</th><th>Submitted</th><th></th></tr></thead>
          <tbody>
            {pager(pg, cand).items.map((x: any) => {
              const m = C.matches(S, x), el = m.filter((y) => y.f.ok).length, cl = m.filter((y) => !y.f.ok && y.f.score >= 75).length;
              return (
                <tr key={x.id}>
                  <td><div className="t1">{x.business}</div><div className="t2">{x.industry} · {x.state}</div></td>
                  <td><StageBadge crm={crm} id={x.stage} /></td>
                  <td>{x.product}</td>
                  <td className="num">{h.money(x.amount)}</td>
                  <td className="num" style={{ color: 'var(--good)', fontWeight: 700 }}>{el}</td>
                  <td className="num">{cl}</td>
                  <td className="num">{C.missing(S, x).length}</td>
                  <td className="num">{C.b2Matches(S, x).filter((y) => y.f.ok).length}</td>
                  <td className="num">{C.groupMatches(S, x, 'praxis').filter((y) => y.f.ok).length}</td>
                  <td>{x.subs.length ? x.subs.length + ' lenders' : <span className="mute">None</span>}</td>
                  <td><Link className="btn sm" href={`/fit?deal=${encodeURIComponent(x.id)}`}>Match</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {pager(pg, cand).bar}
      </div>
    </main>
  );
}
