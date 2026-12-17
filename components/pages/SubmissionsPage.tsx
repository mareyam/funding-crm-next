'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Submissions (original submissions()). The status dropdown keeps the original action (data-act="sub-status").
const SUB_ST = ['Submitted', 'In review', 'Approved', 'Declined'];
const fdate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function SubmissionsPage() {
  const crm = useCrm();
  const pg = usePager();
  const [subF, setSubF] = useState('');
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const lname = (id: string) => (S.lenders.find((l: any) => l.id === id) || { name: 'Unknown lender' }).name;
  const subs = S.deals.flatMap((d: any) => d.subs);
  const all = S.deals.flatMap((d: any) => d.subs.map((s: any) => ({ d, s }))).filter((x: any) => !subF || x.s.status === subF).sort((a: any, b: any) => b.s.date - a.s.date);
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Submissions" sub="Every file sent to a lender and where it stands." />
      <div className="filters">
        {['', ...SUB_ST].map((s) => (
          <button key={s || 'all'} className={'chip' + (subF === s ? ' on' : '')} onClick={() => setSubF(s)}>{s || 'All'} · {subs.filter((x: any) => !s || x.status === s).length}</button>
        ))}
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Deal</th><th>Lender</th><th>Sent</th><th>Waiting</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            {all.length ? pager(pg, all).items.map(({ d, s }: any) => (
              <tr key={d.id + s.id}>
                <td><Link href={`/deals/${encodeURIComponent(d.id)}`} className="t1">{d.business}</Link><div className="t2">{d.id} · {C.money(d.amount)}</div></td>
                <td>{lname(s.lender)}</td>
                <td className="t2">{fdate(s.date)}</td>
                <td className="t2">{['Submitted', 'In review'].includes(s.status) ? Math.floor((Date.now() - s.date) / C.DAY) + ' days' : ''}</td>
                <td>
                  <select key={s.status} className="inp" data-act="sub-status" data-id={d.id} data-s={s.id} aria-label="Status" defaultValue={s.status}>
                    {SUB_ST.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </td>
                <td className="t2">{s.note}</td>
              </tr>
            )) : <tr><td colSpan={6} className="empty">No submissions yet.</td></tr>}
          </tbody>
        </table>
        {pager(pg, all).bar}
      </div>
    </main>
  );
}
