'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Reads new Gmail every few minutes while any CRM page is open (owner only) and updates Deals on the server.
// When something changed, a small bar offers to reload so this page shows the new data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '@/components/auth/SessionProvider';

const EVERY = 5 * 60_000;
export const GMAIL_SYNC_KEY = 'gmail-auto-sync';

let sheetsRunning = false;
// Submission sheets: re-import every saved submissions tab so the CRM matches the sheet (unchanged rows are skipped).
// Runs on its own so a slow sheet never delays the Gmail and Nurture reply checks.
async function syncSheets() {
  if (sheetsRunning) return;
  sheetsRunning = true;
  try {
    const st = await fetch('/api/google/status').then((r) => r.json());
    for (const src of (st.sources || []).filter((x: any) => x.kind === 'submissions')) {
      await fetch('/api/google/sheets/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sourceId: src.id }) }).catch(() => {});
    }
  } catch { /* try again next run */ } finally { sheetsRunning = false; }
}

export function GmailAutoSync() {
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<any>(null);
  const [fresh, setFresh] = useState<any[]>([]);
  const [hide, setHide] = useState(false);
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try {
      // keep going while there is a backlog (a few batches per run)
      for (let i = 0; i < 5; i++) {
        const r = await fetch('/api/google/gmail/process', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setLast({ error: j?.error || `Error ${r.status}`, at: new Date().toISOString() }); break; }
        setLast(j);
        try { localStorage.setItem(GMAIL_SYNC_KEY, JSON.stringify(j)); } catch { /* no storage */ }
        if (j.changes?.length) {
          setFresh((f) => [...j.changes, ...f].slice(0, 50)); setHide(false);
          // refresh on its own when it is safe: not typing, no dialog open, nothing waiting to save
          const el = document.activeElement as HTMLElement | null;
          const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
          const dialog = !!document.querySelector('dialog[open], .modal, [role=dialog]');
          const saving = [...document.querySelectorAll('[role=status]')].some((e) => /Saving|Not saved/.test(e.textContent || ''));
          if (!typing && !dialog && !saving && document.visibilityState === 'visible') { location.reload(); return; }
        }
        if (!j.remaining) break;
      }
      // Nurture Sequence: read replies (pauses that merchant) and send approved emails that are due. Safe if the server runner also does it.
      await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'tick' }) }).catch(() => {});
    } catch (e) { setLast({ error: (e as Error).message, at: new Date().toISOString() }); }
    finally { running.current = false; setBusy(false); }
    void syncSheets();
  }, []);

  useEffect(() => {
    if (session?.role !== 'owner' || session.memberId === 'dev-no-auth') return;
    const t0 = setTimeout(run, 4000);
    const t = setInterval(run, EVERY);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, [run, session?.role, session?.memberId]);

  if (session?.role !== 'owner') return null;
  const deals = [...new Set(fresh.map((c) => c.deal).filter(Boolean))];
  return (
    <div style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 50, maxWidth: 420, fontSize: 13 }}>
      {fresh.length && !hide ? (
        <div className="card" style={{ padding: '10px 12px', marginBottom: 6, boxShadow: '0 4px 16px rgb(0 0 0/.25)' }}>
          <b>Gmail updated {deals.length} deal{deals.length === 1 ? '' : 's'}</b>
          <div className="mute" style={{ margin: '4px 0 8px', maxHeight: 120, overflow: 'auto' }}>
            {fresh.slice(0, 8).map((c, i) => <div key={i}>{c.deal ? `${c.deal} ${c.business}: ` : ''}{c.did.join('; ')}</div>)}
          </div>
          <button className="btn sm pri" onClick={() => location.reload()}>Reload to see</button>{' '}
          <button className="btn sm" onClick={() => setHide(true)}>Later</button>
        </div>
      ) : null}
      <div className="mute" title={last?.error || ''} style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, padding: '3px 8px', display: 'inline-block' }}>
        {busy ? 'Gmail: reading new emails…' : last?.error ? `Gmail: ${String(last.error).slice(0, 70)}` : last ? `Gmail: checked ${new Date(last.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${last.remaining ? `, ${last.remaining} still to read` : ''}` : 'Gmail: auto-read on'}
      </div>
    </div>
  );
}
