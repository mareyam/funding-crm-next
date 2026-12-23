'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// A Nurture folder: its numbers, its email workflow, and its people behind the Eligible Merchants card (user, 12/23).
// The old Claude-written emails and their Approve list were removed the same day; their records stay in the database.
import { EligiblePeople } from '@/components/crm/EligiblePeople';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { PageHead } from '@/components/crm/ui';
import { EmailWorkflowPage } from './EmailWorkflowPage';
import { NurtureFill } from '@/components/crm/NurtureFill';

const Spin = () => <span className="spinner" />;
async function call(action: string, extra: any = {}) {
  const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}

export function NurturePage({ seq }: { seq: 'offer' | 'statements' | 'renewal' | 'stages' }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [grp, setGrp] = useState(useSearchParams().get('grp') || ''); // not window.location: it still holds the old page right after a click
  const [app, setApp] = useState<string | null>(null);
  const ST = seq === 'statements', RN = seq === 'renewal', SG = seq === 'stages';
  const STAGE_NAMES: Record<string, string> = { stage_docs: 'Missing Bank Statements', stage_ona: 'Offer Not Accepted', stage_review: 'In Underwriting', stage_accepted: 'Offer Accepted', stage_funded: 'Funded' };
  const stageName = grp && SG ? STAGE_NAMES[grp] || '' : '';
  const [list, setList] = useState(false);
  const [stamp, setStamp] = useState(0);

  const load = useCallback(async () => {
    const r = await fetch('/api/nurture', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j?.error || `Error ${r.status}`); return; }
    setErr(''); setData(j);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  // the folder this page shows; "All" stages is not one folder, so it has no workflow
  const folder = SG ? (STAGE_NAMES[grp] ? grp : '') : seq;
  const [dirty, setDirty] = useState(false);
  const goStage = (g: string) => { if (g !== grp && (!dirty || confirm('Your workflow changes are not saved. Leave them?'))) { setDirty(false); setGrp(g); } };

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setMsg('');
    try { const m = await fn(); if (m) setMsg(m); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };
  const s = data?.stats?.[folder || seq];
  const seqCount = (k: string) => (data?.merchants || []).filter((m: any) => m.sequence === k && !['excluded', 'completed', 'stopped'].includes(m.status)).length;

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb={<><Link href="/nurture">Nurture Sequence</Link> / {SG ? (stageName || 'Stage emails') : ST ? 'Get bank statements' : RN ? 'Renewal follow-up' : 'Offer follow-up'}</>} title={SG ? (stageName || 'Stage emails (5 automations)') : ST ? 'Get bank statements' : RN ? 'Renewal follow-up' : 'Offer follow-up'}
        sub={SG ? 'Deals join by themselves when they reach a stage and leave when they move on. 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve.'
          : ST ? 'Merchants we need bank statements from. They leave when statements arrive or the deal moves on. 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve.'
          : RN ? 'Funded merchants who reached their renewal date (50% of the term) join by themselves and leave when they renew. 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve.'
          : 'Merchants who had an offer but did not fund. They leave when the deal moves to another stage. 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve.'}
        actions={SG ? <button className="btn sm" disabled={!!busy} onClick={() => run('Checking stages…', async () => {
          const r = await call('import', { sequence: 'stages' });
          return `Checked: ${r.added} added${r.stopped ? `, ${r.stopped} stopped (deal moved on)` : ''}, ${r.skipped.length} skipped${r.skipped.length ? ': ' + r.skipped.slice(0, 5).map((x: any) => `${x.code} (${x.why})`).join('; ') : ''}. Nothing was sent.`;
        })}>Check for new deals</button> : RN ? <button className="btn sm" disabled={!!busy} onClick={() => run('Checking renewals…', async () => {
          const p = await call('import', { sequence: 'renewal', dryRun: true });
          const skip = p.list.filter((x: any) => x.status === 'skip');
          const info = `${p.eligible} to add, ${p.already} already here, ${skip.length} skipped${skip.length ? ': ' + skip.slice(0, 5).map((x: any) => `${x.business} (${x.why})`).join('; ') : ''}.`;
          if (!p.eligible) return 'Renewals checked: ' + info;
          if (!confirm(`Add ${p.eligible} renewal-eligible merchant${p.eligible === 1 ? '' : 's'}? Nothing is sent.\n\n${info}`)) return 'Nothing added. ' + info;
          const r = await call('import', { sequence: 'renewal' }); return `Added ${r.added}. ${info}`;
        })}>Check for renewals</button> : <button className="btn sm" disabled={!!busy} onClick={() => run('Reading the sheet…', async () => {
          if (ST) { const r = await call('import', { sequence: 'statements' }); return `Lists read: ${r.people} people (${r.added} new, ${r.updated} updated, ${r.excluded} excluded, ${r.alreadyInOfferSequence} already in the offer sequence).`; }
          const r = await call('import'); return `Sheet read: ${r.people} people (${r.added} new, ${r.updated} updated).`;
        })}>{ST ? 'Load the 8 groups' : 'Load from Sheets'}</button>} />

      <div style={{ marginBottom: 12 }}><Link className="btn sm" href="/nurture">← All automations</Link></div>

      {err ? <div className="alert warn" role="alert"><div><b>Nurture Sequence is not ready.</b> <span>{err}</span></div></div> : null}

      {data ? <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>
          {[['Eligible Merchants', s.eligible, ''], ['Emails Sent', s.sent, ''], ['Replies Received', s.replies, ''], ['Positive Replies', s.positive, 'var(--good)'], ['Negative Replies', s.negative, 'var(--bad)']]
            .map(([a, b, c]) => { const x = <><div className="mute" style={{ fontSize: 12 }}>{a}</div><b style={{ fontSize: 24, color: c || undefined }}>{b ?? 0}</b></>;
              return a === 'Eligible Merchants' && folder ? <button key={a} className="card" style={{ padding: '10px 14px', margin: 0, textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }} onClick={() => setList(true)}>{x}<div style={{ fontSize: 12, color: 'var(--acc)' }}>Open the list</div></button>
                : <div key={a} className="card" style={{ padding: '10px 14px', margin: 0 }}>{x}</div>; })}
        </div>


        {folder ? <NurtureFill key={'fill-' + folder} seq={folder} fill={data.settings?.fill || {}} save={async (fill) => { await call('settings', { fill }); await load(); }} /> : null}
        {folder ? <EmailWorkflowPage key={folder} folder={folder} onDirty={setDirty} stamp={stamp} /> : null}

        {SG ? <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className={'btn sm' + (!grp ? ' pri' : '')} onClick={() => goStage('')}>All</button>
          {(data.stageSeqs || []).map((g: any) => <button key={g.key} className={'btn sm' + (grp === g.key ? ' pri' : '')} onClick={() => goStage(g.key)}>{g.name} ({seqCount(g.key)})</button>)}
        </div> : null}
        {ST ? <div className="row" style={{ gap: 6, marginBottom: 10, alignItems: 'center' }}>
          <label className="mute" htmlFor="appurl" style={{ whiteSpace: 'nowrap' }}>Application link in emails</label>
          <input id="appurl" className="srch" style={{ flex: 1, maxWidth: 520 }} placeholder="https://… (empty = the email asks them to reply for the application)" value={app ?? data.settings?.application_url ?? ''} onChange={(e) => setApp(e.target.value)} />
          <button className="btn sm" disabled={!!busy || app === null} onClick={() => run('Saving…', async () => { await call('settings', { application_url: app }); setApp(null); return 'Application link saved. New emails will use it.'; })}>Save link</button>
        </div> : null}

        {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 10 }}><span>{busy ? <><Spin />{busy.length > 12 ? busy : 'Working…'}</> : msg}</span></div> : null}

      </> : !err ? <div aria-busy="true">
        <div className="loadbox"><span className="spinner lg" /><b>Loading merchants…</b><span className="mute">Reading the list, emails and replies</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 62 }} />)}</div>
        <div style={{ display: 'grid', gap: 8 }}>{Array.from({ length: 8 }, (_, i) => <div key={i} className="skel" style={{ height: 40 }} />)}</div>
      </div> : null}

      {list && folder ? <EligiblePeople folder={folder} title={`Eligible Merchants · ${SG ? stageName : ST ? 'Get bank statements' : RN ? 'Renewal follow-up' : 'Offer follow-up'}`} onClose={() => setList(false)} onChange={() => { setStamp((x) => x + 1); load(); }} /> : null}
    </main>
  );
}
