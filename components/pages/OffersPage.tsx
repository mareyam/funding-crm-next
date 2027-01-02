'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney } from '@/lib/crm/access';
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm, useWaiting } from '@/lib/crm/store';
import { Loading, PageHead, StBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Offers & funding (original offers() + offerRow()). Accept / Decline / Mark funded keep the original actions.
export function OfferRow({ crm, d, o, withDeal }: { crm: any; d: any; o: any; withDeal?: boolean }) {
  const S = crm.S, wait = useWaiting();
  // offers read from the sheet or Gmail store the number of payments (o.payments) and, when known, the payment itself
  // term holds the number of payments (sheet, Gmail and manual offers all store it that way)
  // offers typed in the Add offer / lender decision forms store the term in MONTHS (termUnit 'months', may be 4.5):
  // payments = months x 21 business days (daily), x 4.33 (weekly), x 2.17 (bi-weekly), x 1 (monthly)
  const months = o.termUnit === 'months' && +o.term > 0 ? +o.term : 0;
  const perMonth: Record<string, number> = { daily: 21, weekly: 4.33, 'bi-weekly': 2.17, monthly: 1 };
  const pay = o.amount * (o.factor || 0), n = months ? Math.round(months * (perMonth[String(o.freq || '').toLowerCase()] || 1)) : +o.payments || +o.term || 0;
  const each = o.payment ?? (pay && n ? pay / n : null);
  const revised = o.status === 'Revised';
  const lname = (S.lenders.find((l: any) => l.id === o.lender) || { name: 'Unknown lender' }).name;
  return (
    <tr style={revised ? { opacity: 0.55 } : undefined} title={o.note || undefined}>
      {withDeal ? <td><Link href={`/deals/${encodeURIComponent(d.id)}`} className="t1">{d.business}</Link><div className="t2">{d.id}</div></td> : null}
      <td className="t1">{lname}<div className="t2">{o.date ? C.fdate(o.date) : 'No date'}</div></td>
      <td className="num"><b>{C.money(o.amount)}</b></td>
      <td className="num">{o.factor || '—'}</td>
      <td className="num">{pay ? C.money(pay) : '—'}</td>
      <td>{months ? `${months} months · ` : ''}{n ? `${n}${o.freq ? ' ' + String(o.freq).toLowerCase() : ''} payments` : '—'}{o.note ? <div className="t2" style={{ maxWidth: 260, whiteSpace: 'normal' }}>{String(o.note).slice(0, 140)}</div> : null}</td>
      <td className="num">{each ? C.money(each) : '—'}</td>
      <td className="num mny">{C.money((o.amount * o.points) / 100)}<div className="t2">{o.points} pts</div></td>
      <td><StBadge s={o.status} /></td>
      <td>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          {o.status === 'Pending' && !d.funding ? <><button className="btn sm ok" data-act="accept" disabled={wait} data-id={d.id} data-o={o.id}>Accept</button><button className="btn sm" data-act="decline" disabled={wait} data-id={d.id} data-o={o.id}>Decline</button></> : null}
          {o.status === 'Accepted' && !d.funding ? <button className="btn sm pri" data-act="fund" disabled={wait} data-id={d.id}>Mark funded</button> : null}
        </div>
      </td>
    </tr>
  );
}

export function OffersPage() {
  const ses = useSession();
  const crm = useCrm();
  const pg = usePager();
  const [month, setMonth] = useState('');
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const all = S.deals.filter((d: any) => !C.isArchived(d)).flatMap((d: any) => d.offers.map((o: any) => ({ d, o }))).filter((x: any) => !month || C.monthKey(x.o.date) === month)
    .sort((a: any, b: any) => (a.o.status === 'Pending' ? 0 : a.o.status === 'Revised' ? 2 : 1) - (b.o.status === 'Pending' ? 0 : b.o.status === 'Revised' ? 2 : 1) || b.o.date - a.o.date);
  // only offers on live deals count as waiting (not Funded, Not Approved, Offer Not Accepted, Killed...)
  const pend = all.filter((x: any) => x.o.status === 'Pending' && C.isOpen(S, x.d) && !x.d.funding);
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Offers & funding"
        sub={`${pend.length} offers waiting on a decision${canMoney(ses) ? `, worth ${C.money(pend.reduce((a: number, x: any) => a + (x.o.amount * x.o.points) / 100, 0))} in commission` : ''}.`} />
      <div className="filters">
        <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">Month: all</option>
          {C.monthsOf(S).map((k: string) => <option key={k} value={k}>{C.monthLabel(k)}</option>)}
        </select>
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Deal</th><th>Lender</th><th className="num">Amount</th><th className="num">Factor</th><th className="num">Payback</th><th>Term</th><th className="num">Payment</th><th className="num mny">Commission</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {all.length ? pager(pg, all).items.map(({ d, o }: any) => <OfferRow key={d.id + o.id} crm={crm} d={d} o={o} withDeal />)
              : <tr><td colSpan={10} className="empty">No offers yet.</td></tr>}
          </tbody>
        </table>
        {pager(pg, all).bar}
      </div>
    </main>
  );
}
