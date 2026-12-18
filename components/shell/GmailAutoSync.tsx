'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Reads new Gmail every few minutes while any CRM page is open (owner only) and updates Deals on the server.
// When something changed, a small bar offers to reload so this page shows the new data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '@/components/auth/SessionProvider';

const EVERY = 2 * 60_000;
export const GMAIL_SYNC_KEY = 'gmail-auto-sync';

export function GmailAutoSync() {
  const session = useSession();
  const busy = false;
  const [last, setLast] = useState<any>(null);
  const fresh: any[] = [];
  const [hide, setHide] = useState(false);
  const running = useRef(false);

  // The server reads Gmail, Nurture and the sheets (15-minute check + instant alerts). This badge only shows
  // its last run; the browser no longer runs its own copy (that doubled the database load for every open tab).
  const run = useCallback(async () => {
    if (running.current || document.visibilityState !== 'visible') return;
    running.current = true;
    try {
      const r = await fetch('/api/jobs', { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setLast({ at: j?.gmail?.last || null, remaining: j?.gmail?.waiting || 0 });
    } catch { /* next time */ } finally { running.current = false; }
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
      {false && fresh.length && !hide ? ( /* "Gmail updated… Reload to see" pop-up removed (user, 12/19); the page refreshes itself when you pause */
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
        {busy ? 'Gmail: reading new emails…' : last?.error ? `Gmail: ${String(last.error).slice(0, 70)}` : last?.at ? `Gmail: checked ${new Date(last.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${last.remaining ? `, ${last.remaining} still to read` : ''}` : 'Gmail: read by the server'}
      </div>
    </div>
  );
}
