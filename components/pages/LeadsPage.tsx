'use client';
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Av, Loading, Options, PageHead, dealHref } from '@/components/crm/ui';

const STATUSES = ['New', 'Contacted', 'Qualified', 'Unqualified', 'Converted'];

// Leads: status filter chips, table, inline status change, edit, convert to deal.
// Saving actions (new, edit, status, convert) run through the original action handlers via data-act.
export function LeadsPage() {
  const crm = useCrm();
  const pg = usePager();
  const [leadF, setLeadF] = useState('');
  if (!crm) return <Loading />;
  const { S, h } = crm;
  const counts = (s: string) => S.leads.filter((l: any) => !s || l.status === s).length;
  const rows = S.leads.filter((l: any) => !leadF || l.status === leadF).sort((a: any, b: any) => b.created - a.created);

  return (
    <main className="view">
      <PageHead
        crumb="Pipeline"
        title="Leads"
        sub="Inquiries that have not become a deal yet. Qualify them, then convert them into a deal."
        actions={<button className="btn pri" data-act="new-lead">+ New lead</button>}
      />
      <div className="filters">
        {['', ...STATUSES].map(s => (
          <button key={s || 'all'} className={'chip' + (leadF === s ? ' on' : '')} onClick={() => setLeadF(s)}>{s || 'All'} · {counts(s)}</button>
        ))}
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Lead</th><th>Contact</th><th>Source</th><th>Product</th><th className="num">Requested</th><th>Status</th><th>Owner</th><th>Created</th><th></th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((l: any) => (
              <tr key={l.id}>
                <td><div className="t1">{l.business}</div><div className="t2">{l.id} · {l.city}, {l.state}</div></td>
                <td>{l.name}<div className="t2">{l.phone}</div></td>
                <td>{l.source}</td>
                <td>{l.product}</td>
                <td className="num">{h.money(l.amount)}</td>
                <td>
                  {/* Uncontrolled: the original change handler reads the new value and saves it. */}
                  <select key={l.id + l.status} className="inp" data-act="lead-status" data-id={l.id} aria-label="Status" defaultValue={l.status}>
                    <Options items={STATUSES} />
                  </select>
                </td>
                <td><Av crm={crm} id={l.owner} /></td>
                <td className="t2">{h.ago(l.created)}</td>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn sm" data-act="edit-lead" data-id={l.id}>Edit</button>
                    {l.status === 'Converted'
                      ? l.deal ? <Link className="btn sm" href={dealHref(l.deal)}>Open deal</Link> : null
                      : <button className="btn sm pri" data-act="convert" data-id={l.id}>Convert</button>}
                  </div>
                </td>
              </tr>
            )) : <tr><td colSpan={9} className="empty">No leads here.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
    </main>
  );
}
