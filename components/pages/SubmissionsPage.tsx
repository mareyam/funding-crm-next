'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { subColumns } from '@/lib/crm/subText';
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
          <thead><tr><th>Deal · stage now</th><th>Lender</th><th>Sent</th><th>Status</th><th style={{ minWidth: 260 }}>Where it stands</th><th style={{ minWidth: 260 }}>Lender answer / decline reason</th></tr></thead>
          <tbody>
            {all.length ? pager(pg, all).items.map(({ d, s }: any) => (
              <tr key={d.id + s.id}>
                <td><Link href={`/deals/${encodeURIComponent(d.id)}`} className="t1">{d.business}</Link><div className="t2">{d.id} · {C.money(d.amount)}</div>
                  <span className="badge" style={{ marginTop: 4, display: 'inline-block' }}>{C.stage(S, d.stage).name}</span></td>
                <td><b>{lname(s.lender)}</b></td>
                <td className="t2">{fdate(s.date)}{['Submitted', 'In review'].includes(s.status) ? <div>waiting {Math.floor((Date.now() - s.date) / C.DAY)} days</div> : null}</td>
                <td>
                  <select key={s.status} className="inp" data-act="sub-status" data-id={d.id} data-s={s.id} aria-label="Status" defaultValue={s.status}>
                    {SUB_ST.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </td>
                {(() => { const x = subColumns(s.status, s.note, s.date); return <><td style={{ fontSize: 13, lineHeight: 1.45 }}>{x.d}</td><td style={{ fontSize: 13, lineHeight: 1.45, color: s.status === 'Declined' ? 'var(--bad, #c0392b)' : undefined }}>{x.e || <span className="mute">No answer yet</span>}</td></>; })()}
              </tr>
            )) : <tr><td colSpan={6} className="empty">No submissions yet.</td></tr>}
          </tbody>
        </table>
        {pager(pg, all).bar}
      </div>
    </main>
  );
}
