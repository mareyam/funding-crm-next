'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSyncExternalStore } from 'react';
import { useWaiting } from '@/lib/crm/store';

// Claude reading a deal's stored files. One shared status per deal (so the upload page, the deal page and the
// engine never start two reads), a banner while it runs, and after it finishes the page reloads and shows
// what was filled in.
type St = { state: 'running' | 'done' | 'error'; msg?: string; at: number };
const ST: Record<string, St> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const DONE_KEY = (id: string) => 'ai-read-done:' + id;

export function startAiRead(id: string, keep = false) {
  if (ST[id]?.state === 'running') return;
  ST[id] = { state: 'running', at: Date.now() }; emit();
  Promise.resolve(window.__CRM_BOOT?.saved?.(id) ?? id).then((deal) =>   // a new deal: its final number
    fetch('/api/deals/read-docs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deal, keep }) }))
    .then(async (r) => {
      const j = await r.json().catch(() => ({}));
      const x = j.result || {};
      if (!r.ok || j.error || x.status === 'failed') throw new Error(j.error || x.note || 'the read failed');
      ST[id] = { state: 'done', at: Date.now() }; emit();
      sessionStorage.setItem(DONE_KEY(id), JSON.stringify({ at: Date.now(), lenders: x.topLenders || [], note: x.note || '' }));
      setTimeout(() => location.reload(), 800); // load the filled-in numbers, verdict and labels
    })
    .catch((e) => { ST[id] = { state: 'error', msg: e.message, at: Date.now() }; emit(); });
}
if (typeof window !== 'undefined') (window as any).__crmAiStart = startAiRead;

export function useAiRead(id: string): St | undefined {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => ST[id], () => undefined);
}

// The AI only runs when someone presses "Process with AI" (user, 12/19): nothing starts by itself on this page.
const unread = (d: any) => Object.values(d.blobs || {}).filter((b: any) => !b.ai && /pdf|image/i.test((b.type || '') + (b.name || ''))).length;

/** On the deal page: starts the read by itself when a stored file has not been read, and shows the status. */
export function AiReadBanner({ d, h }: { d: any; h: any }) {
  const st = useAiRead(d.id), n = unread(d), wait = useWaiting();
  const doneRaw = typeof window !== 'undefined' ? sessionStorage.getItem(DONE_KEY(d.id)) : null;
  const done = doneRaw ? JSON.parse(doneRaw) : null;
  const fresh = done && Date.now() - done.at < 10 * 60_000;
  if (st?.state === 'running') return (
    <div className="alert warn" style={{ marginBottom: 12 }}><div><b>⏳ Processing by AI…</b>
      <div className="t2">Claude is reading {n || 'the'} file{n === 1 ? '' : 's'}: Overview numbers, underwriting verdict, document check and lender match. This takes about 20–60 seconds; the page refreshes when it is done.</div></div></div>);
  if (st?.state === 'error') return (
    <div className="alert bad" style={{ marginBottom: 12 }}><div><b>AI could not read the files:</b> {st.msg}
      <div style={{ marginTop: 6 }}><button className="btn sm pri" disabled={wait} onClick={() => startAiRead(d.id, !!d.ai?.at)}>Try again</button></div></div></div>);
  if (!fresh) return null;
  const f = d.fin || {}, uw = d.ai?.uw, dc = d.docCheck;
  const items: [string, string][] = [
    ['Monthly revenue', f.revenue ? h.money(f.revenue) : '—'], ['Avg. daily balance', f.adb ? h.money(f.adb) : '—'],
    ['NSF / negative days', String(f.nsf ?? '—')], ['Open positions', String(f.positions ?? '—')],
    ['Deposits / mo', String(f.deposits || '—')], ['Time in business', f.tib ? Math.floor(f.tib / 12) + ' yr ' + (f.tib % 12) + ' mo' : '—'],
    ['Claude underwriting', uw ? String(uw.decision).toUpperCase() + (uw.grade ? ' · grade ' + uw.grade : '') : '—'],
    ['Documents', dc ? (dc.complete ? 'All received' : 'Missing: ' + dc.missing.join('; ')) : '—'],
    ['Top lenders', (done.lenders || []).slice(0, 4).join(', ') || '—'],
  ];
  return (
    <div className="alert ok" style={{ marginBottom: 12, display: 'block' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>✓ Processed by AI — these fields were filled in</b>
        <button className="btn sm" onClick={() => { sessionStorage.removeItem(DONE_KEY(d.id)); location.reload(); }}>Hide</button></div>
      <div className="grid g3" style={{ marginTop: 8, gap: 8 }}>{items.map(([k, v]) => (
        <div key={k}><div className="t2">{k}</div><b>{v}</b></div>))}</div>
    </div>);
}

/** Small label next to one file in the Documents tab. */
export function AiFileLabel({ d, k }: { d: any; k: string }) {
  const st = useAiRead(d.id), b = (d.blobs || {})[k];
  if (!b) return null;
  if (b.ai) return <div style={{ color: '#22c55e', fontWeight: 700, fontSize: 12, marginTop: 2 }}>✓ Processed by AI{k === 'app' && b.ai.signed === true ? ' · signed' : k === 'app' && b.ai.signed === false ? ' · NOT signed' : ''}</div>;
  if (st?.state === 'running') return <div style={{ color: '#f59e0b', fontWeight: 700, fontSize: 12, marginTop: 2 }}>⏳ Processing by AI…</div>;
  if (st?.state === 'error') return <div style={{ color: '#ef4444', fontWeight: 700, fontSize: 12, marginTop: 2 }}>AI read failed — use Try again above</div>;
  return <div className="t2" style={{ fontWeight: 600 }}>Not processed by AI — press Process with AI</div>;
}

/** The only way to start the AI on a deal's files. */
export function AiProcessButton({ d }: { d: any }) {
  const st = useAiRead(d.id), files = Object.keys(d.blobs || {}).length, wait = useWaiting();
  return (
    <button className="btn sm pri" disabled={wait || st?.state === 'running' || !files} title={files ? '' : 'Attach files first'}
      onClick={() => startAiRead(d.id, false)}>{st?.state === 'running' ? '⏳ Processing by AI…' : '✦ Process with AI'}</button>);
}
