'use client';
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead, dealHref } from '@/components/crm/ui';

type Item = any;
const TABS: [string, string, (x: Item) => boolean][] = [
  ['inbox', 'Inbox', x => x.status !== 'Completed'],
  ['assoc', 'Needs association', x => x.status === 'Needs association'],
  ['review', 'Needs review', x => x.status === 'Needs review'],
  ['exc', 'Exceptions', x => x.status === 'Exception'],
  ['done', 'Completed', x => x.status === 'Completed'],
];

function St({ s }: { s: string }) {
  return <span className={'badge ' + (s === 'Completed' ? 'b-good' : s === 'Exception' ? 'b-bad' : s === 'Needs review' ? 'b-warn' : 'b-acc')}>{s}</span>;
}

// Intake: tabs, drop zone (original drag-drop + file picker handlers), review / file / create-deal actions.
export function IntakePage() {
  const crm = useCrm();
  const pg = usePager();
  const [tab, setTab] = useState('inbox');
  if (!crm) return <Loading />;
  const { S, h, c } = crm;
  const cur = TABS.find(t => t[0] === tab) || TABS[0];
  const rows = S.intake.filter(cur[2]).sort((a: Item, b: Item) => b.received - a.received);

  const actions = (i: Item) => (
    <>
      {i.status !== 'Completed' && i.kind !== 'Application' ? <Link className="btn sm" href={`/doc-${encodeURIComponent(i.id)}`}>Review</Link> : null}
      {i.status === 'Completed' ? (
        i.deal ? <Link className="btn sm" href={dealHref(i.deal)}>Open deal</Link> : null
      ) : i.status === 'Needs review' ? (
        <><button className="btn sm ok" data-act="in-approve" data-id={i.id}>Approve</button><button className="btn sm" data-act="in-file" data-id={i.id}>Change</button></>
      ) : i.kind === 'Application' ? (
        <><button className="btn sm pri" data-act="in-newdeal" data-id={i.id}>Create deal</button><button className="btn sm" data-act="in-file" data-id={i.id}>File to deal</button></>
      ) : (
        <>
          <button className="btn sm pri" data-act="in-file" data-id={i.id}>File to deal</button>
          {i.status !== 'Exception' ? <button className="btn sm" data-act="in-exc" data-id={i.id}>Exception</button> : <button className="btn sm" data-act="in-dismiss" data-id={i.id}>Dismiss</button>}
        </>
      )}
    </>
  );

  return (
    <main className="view">
      <PageHead
        title="Intake"
        sub="Everything that arrives (emails, uploads, application forms) is reviewed and filed onto the right deal."
        actions={<><Link className="btn" href="/review">✦ Email review</Link><button className="btn" data-act="in-sample">Receive a sample email</button></>}
      />
      <div className="tabs">
        {TABS.map(([k, l, f]) => {
          const n = S.intake.filter(f).length;
          return <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}<span className="c">{n}</span></button>;
        })}
      </div>
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="drop" data-act="in-upload" tabIndex={0} role="button">
          <b>Drop files here or choose files</b>
          <div className="t2" style={{ marginTop: 4 }}>PDFs, photos or Word files. Each one becomes an intake item you file onto a deal.</div>
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 6 }}>How documents are filed</h2>
          <p className="t2" style={{ margin: 0 }}>
            Mail from a known contact is matched to their open deal and waits for your review. Anything unmatched waits in Needs association. Approving marks the checklist item received.{' '}
            {h.conn('email') ? '' : 'Email inbox is not connected, so items arrive from uploads and sample emails only.'}
          </p>
        </div>
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>From</th><th>Subject</th><th>Kind</th><th>Deal</th><th>Status</th><th>Received</th><th></th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((i: Item) => {
              const d = i.deal && h.deal(i.deal);
              return (
                <tr key={i.id}>
                  <td><div className="t1">{i.from}</div><div className="t2">{i.email}</div></td>
                  <td>{i.subject}<div className="t2">{i.files.join(', ')}{i.docKey ? ' → ' + c.DOCS[i.docKey] : ''}</div></td>
                  <td><span className="badge">{i.kind}</span></td>
                  <td>{d ? <Link href={dealHref(i.deal)}>{d.business}</Link> : <span className="mute">None</span>}</td>
                  <td><St s={i.status} /></td>
                  <td className="t2">{h.ago(i.received)}</td>
                  <td><div className="row" style={{ flexWrap: 'nowrap' }}>{actions(i)}</div></td>
                </tr>
              );
            }) : <tr><td colSpan={7} className="empty">Nothing here.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
    </main>
  );
}
