'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// "My workflows" at the top of the Nurture page: manual email workflows (user, 12/23).
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { STATUS, wfGet, wfPost } from '@/lib/workflows/client';
import { WfModal } from './WfModal';

export function EmailWorkflowList() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { wfGet().then(setData, (e) => setErr(e.message)); }, []);
  const close = useCallback(() => setName(null), []);
  const create = async () => {
    if (!name?.trim() || busy) return;
    setBusy(true); setErr('');
    try { const r = await wfPost('create', { name }); router.push('/nurture/w/' + r.id); } catch (e) { setErr((e as Error).message); setName(null); setBusy(false); }
  };
  return (
    <section style={{ maxWidth: 900, marginBottom: 28 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>My workflows</h2>
        <button className="btn pri" disabled={!data || !!data.setup} onClick={() => setName('')}>+ New workflow</button>
      </div>
      {err || data?.setup ? <div className="alert warn" role="alert"><span>{err || data.setup}</span></div> : null}
      {!data && !err ? <div className="mute"><span className="spinner" />Loading workflows…</div> : null}
      {data && !data.setup && !data.workflows.length ? <div className="card mute">No workflows yet. Press “New workflow” to build one.</div> : null}
      <div style={{ display: 'grid', gap: 12 }}>
        {(data?.workflows || []).map((w: any) => (
          <Link key={w.id} href={'/nurture/w/' + w.id} className="card" style={{ margin: 0, padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none', color: 'inherit' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 600, overflowWrap: 'anywhere' }}>{w.name}</div>
              <div className="mute" style={{ marginTop: 4, fontSize: 13 }}>{w.active} in workflow · {w.people} added in total · {w.sent} emails sent</div>
            </div>
            <span className={'badge ' + STATUS[w.status][1]}>{STATUS[w.status][0]}</span>
            <span aria-hidden style={{ fontSize: 22 }}>›</span>
          </Link>
        ))}
      </div>
      {name !== null ? (
        <WfModal title="New workflow" onClose={close}>
          <div className="fg"><label className="w">Name<input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(); }} /></label></div>
          <div className="mact"><button className="btn" onClick={close}>Cancel</button><button className="btn pri" disabled={!name.trim() || busy} onClick={create}>{busy ? 'Creating…' : 'Create'}</button></div>
        </WfModal>
      ) : null}
    </section>
  );
}
