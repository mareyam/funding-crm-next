'use client';
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';
import { DocTag } from '@/components/crm/DocStatus';

const TYPES = ['', 'Merchant', 'Lead', 'Lender', 'Referral partner', 'Accountant', 'Attorney', 'Vendor', 'Other'];

// Contacts: one directory built from deals, leads, lenders and saved contacts (original allContacts()).
export function ContactsPage() {
  const crm = useCrm();
  const pg = usePager();
  const [ctF, setCtF] = useState('');
  const [ctQ, setCtQ] = useState('');
  if (!crm) return <Loading />;
  const { h } = crm;
  const all = h.allContacts();
  const types = TYPES.filter(t => !t || all.some((r: any) => r.type === t));
  let rows = all;
  if (ctF) rows = rows.filter((r: any) => r.type === ctF);
  if (ctQ) { const q = ctQ.toLowerCase(); rows = rows.filter((r: any) => (r.name + ' ' + r.co + ' ' + r.phone + ' ' + r.email).toLowerCase().includes(q)); }
  rows = [...rows].sort((a: any, b: any) => String(a.name).localeCompare(b.name));

  // Original links are hash routes (e.g. "deal-D-1001", "leads"); map them to paths.
  const href = (hh: string) => { const m = hh.match(/^deal-(.+)$/); return m ? `/deals/${encodeURIComponent(m[1])}` : '/' + hh; };

  return (
    <main className="view">
      <PageHead
        crumb="Work"
        title="Contacts"
        sub="Every merchant, lead, lender and partner in one directory."
        actions={<><button className="btn" data-act="ct-export">Export CSV</button><button className="btn pri" data-act="ct-add">+ Add contact</button></>}
      />
      <div className="filters">
        {types.map(t => (
          <button key={t || 'all'} className={'chip' + (ctF === t ? ' on' : '')} onClick={() => setCtF(t)}>{t || 'All'} · {all.filter((r: any) => !t || r.type === t).length}</button>
        ))}
        <input placeholder="Search contacts" value={ctQ} onChange={e => setCtQ(e.target.value)} aria-label="Search contacts" />
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Name</th><th>Company</th><th>Type</th><th>Phone</th><th>Email</th><th>Documents</th><th>Last touch</th><th></th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((r: any, i: number) => (
              <tr key={(r.id || r.h || r.name) + i}>
                <td className="t1">{r.name}</td>
                <td>{r.co}</td>
                <td><span className="badge">{r.type}</span></td>
                <td style={{ whiteSpace: 'nowrap' }}>{r.phone}</td>
                <td className="t2">{r.email}</td>
                <td>{(() => { const m = String(r.h || '').match(/^deal-(.+)$/); const dd = m && crm.S.deals.find((x: any) => x.id === m[1]); return dd ? <Link href={`/deals/${encodeURIComponent(dd.id)}`} style={{ textDecoration: 'none' }}><DocTag d={dd} small /></Link> : <span className="mute">—</span>; })()}</td>
                <td className="t2">{r.last ? h.ago(r.last) : '—'}</td>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    {r.h ? <Link className="btn sm" href={href(r.h)}>Open</Link> : <button className="btn sm" data-act="ct-edit" data-id={r.id}>Edit</button>}
                    <button className="btn sm" data-act="ct-task" data-v={r.name} data-p={r.phone}>Call task</button>
                  </div>
                </td>
              </tr>
            )) : <tr><td colSpan={8} className="empty">No contacts match.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
    </main>
  );
}
