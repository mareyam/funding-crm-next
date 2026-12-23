'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { EligiblePeople } from '@/components/crm/EligiblePeople';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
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

export function LenderOutreachPage() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const [stamp, setStamp] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [addQ, setAddQ] = useState('');
  const [lenders, setLenders] = useState<any[]>([]);
  const [addBusy, setAddBusy] = useState(false);

  const inSeq = useCallback((m: any) => m.sequence === 'lender_outreach', []);

  const load = useCallback(async () => {
    const r = await fetch('/api/nurture', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j?.error || `Error ${r.status}`); return; }
    setErr(''); setData(j);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setMsg('');
    try { const m = await fn(); if (m) setMsg(m); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };

  const s = data?.stats?.lender_outreach;

  const loadLenders = useCallback(async () => {
    const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'search_lenders' }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.lenders) setLenders(j.lenders);
  }, []);

  const enrolledKeys = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    return new Set(ms.map((m) => m.extra?.lender_id).filter(Boolean));
  }, [data, inSeq]);

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb={<><Link href="/nurture">Nurture Sequence</Link> / New Lender Outreach</>}
        title="New Lender Outreach"
        sub="Lenders you have never submitted a deal to. 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve."
        actions={<div className="row" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => { setAddOpen(true); loadLenders(); }}>+ Add lender</button>
          <button className="btn sm pri" disabled={!!busy} onClick={() => run('Finding eligible lenders…', async () => {
            const r = await call('import', { sequence: 'lender_outreach' });
            return `${r.added} lender${r.added === 1 ? '' : 's'} added, ${r.skipped.length} skipped. Nothing was sent.`;
          })}>Find eligible lenders</button>
        </div>} />

      <div style={{ marginBottom: 16 }}><Link className="btn sm" href="/nurture">← All automations</Link></div>

      {err ? <div className="alert warn" role="alert"><div><b>Nurture Sequence is not ready.</b> <span>{err}</span></div></div> : null}

      {data ? <>
        {/* Stats cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
          {[['Eligible Lenders', s?.eligible ?? 0, ''], ['Emails Sent', s?.sent ?? 0, ''], ['Replies Received', s?.replies ?? 0, ''], ['Positive Replies', s?.positive ?? 0, 'var(--good)'], ['Negative Replies', s?.negative ?? 0, 'var(--bad)']]
            .map(([a, b, c]) => { const x = <><div className="mute" style={{ fontSize: 12, letterSpacing: '.03em' }}>{a}</div><b style={{ fontSize: 26, color: (c as string) || undefined }}>{b}</b></>;
              return a === 'Eligible Lenders' ? <button key={a} className="card" style={{ padding: '12px 16px', margin: 0, textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }} onClick={() => setOpen(true)}>{x}<div style={{ fontSize: 12, color: 'var(--acc)' }}>Open the list</div></button>
                : <div key={a as string} className="card" style={{ padding: '12px 16px', margin: 0 }}>{x}</div>; })}
        </div>

        {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 12 }}><span>{busy ? <><Spin />{busy.length > 12 ? busy : 'Working…'}</> : msg}</span></div> : null}

        <NurtureFill seq="lender_outreach" fill={data.settings?.fill || {}} save={async (fill) => { await call('settings', { fill }); await load(); }} />
        <EmailWorkflowPage folder="lender_outreach" stamp={stamp} />

      </> : !err ? <div aria-busy="true">
        <div className="loadbox"><span className="spinner lg" /><b>Loading lenders…</b><span className="mute">Reading the list, emails and replies</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 62 }} />)}</div>
      </div> : null}

      {open ? <EligiblePeople folder="lender_outreach" noun="lender" title="Eligible Lenders · New Lender Outreach" onClose={() => setOpen(false)} onChange={() => { setStamp((x) => x + 1); load(); }} /> : null}

      {/* Add lender modal */}
      {addOpen ? <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setAddOpen(false)}>
        <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(520px,92vw)', maxHeight: '80vh', overflow: 'hidden', background: 'var(--bg)', borderRadius: 12, border: '1px solid var(--line)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
            <div className="hd"><h3 style={{ margin: 0 }}>Add lender to sequence</h3><button className="btn sm" onClick={() => setAddOpen(false)}>Close</button></div>
            <div className="mute" style={{ fontSize: 13, marginTop: 4 }}>Search your CRM lenders and add them to the outreach sequence.</div>
            <div className="srch" style={{ width: '100%', marginTop: 10 }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input placeholder="Search lender name or email…" value={addQ} onChange={(e) => setAddQ(e.target.value)} autoFocus />
            </div>
          </div>
          <div style={{ overflow: 'auto', padding: '0 20px 16px', flex: 1 }}>
            {lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return t && [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).slice(0, 20).map((l) => (
              <div key={l.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--line)', gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--panel)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 600, flexShrink: 0, color: 'var(--mute)' }}>{(l.name || '?')[0]}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 14 }}>{l.name}</div>
                  <div className="mute" style={{ fontSize: 12 }}>{l.email || 'No email'}{l.phone ? ` · ${l.phone}` : ''}</div>
                </div>
                {enrolledKeys.has(l.id) ? <span className="badge b-acc" style={{ fontSize: 11 }}>Added</span> : (
                  <button className="btn sm" disabled={addBusy || !l.email} onClick={async () => {
                    setAddBusy(true);
                    try { await call('import', { sequence: 'lender_outreach' }); await load(); setMsg('Lenders enrolled. Nothing was sent.'); } catch (e) { setMsg((e as Error).message); }
                    setAddBusy(false);
                  }}>{l.email ? 'Add' : 'No email'}</button>
                )}
              </div>
            ))}
            {addQ.trim() && !lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).length ? <div style={{ textAlign: 'center', padding: '24px 0' }}><div className="mute">No lenders found</div></div> : null}
            {!addQ.trim() ? <div style={{ textAlign: 'center', padding: '24px 0' }}><div className="mute">Type a name to search</div></div> : null}
          </div>
        </div>
      </div> : null}
    </main>
  );
}
