'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useCrm } from '@/lib/crm/store';
import { Av, DocBar, Loading, PageHead, StageBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Documents (original documents()): open deals from Contacted on with missing files. Ticking an item keeps the
// original action (data-act="doc"), which also moves complete files to Ready for Matching.
export function DocumentsPage() {
  const crm = useCrm();
  const pg = usePager();
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const ds = S.deals.filter((d: any) => C.isOpen(S, d) && C.missing(S, d).length && C.sIdx(S, d.stage) >= C.sIdx(S, 'CON'))
    .sort((a: any, b: any) => C.missing(S, b).length - C.missing(S, a).length);
  const tot = ds.reduce((a: number, d: any) => a + C.missing(S, d).length, 0);
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Documents" sub={`${tot} documents outstanding across ${ds.length} deals. Tick an item when it arrives; complete files move to Ready for Matching on their own.`} />
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Deal</th><th>Stage</th><th>File</th><th>Still needed</th><th>Owner</th><th></th></tr></thead>
          <tbody>
            {ds.length ? pager(pg, ds).items.map((d: any) => (
              <tr key={d.id}>
                <td><div className="t1">{d.business}</div><div className="t2">{d.id} · {d.contact.name}</div></td>
                <td><StageBadge crm={crm} id={d.stage} /></td>
                <td><DocBar crm={crm} d={d} /></td>
                <td>{C.missing(S, d).map((k: string) => (
                  <button key={k} className="chk n" style={{ border: 0, cursor: 'pointer' }} data-act="doc" data-id={d.id} data-k={k} title="Mark received">{crm.c.DOCS[k]}</button>
                ))}</td>
                <td><Av crm={crm} id={d.owner} /></td>
                <td><Link className="btn sm" href={`/deals/${encodeURIComponent(d.id)}`}>Open</Link></td>
              </tr>
            )) : <tr><td colSpan={6} className="empty">Every open file is complete.</td></tr>}
          </tbody>
        </table>
        {pager(pg, ds).bar}
      </div>
      <p className="note">Click a red item to mark it received.</p>
    </main>
  );
}
