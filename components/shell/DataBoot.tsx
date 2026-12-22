'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAssets } from '@/lib/crm/assets';
import { createSample } from '@/lib/crm/sample';
import { sendHook } from '@/lib/crm/hooks';
import { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/components/auth/SessionProvider';
import { createSync, load, type SyncStatus } from '@/lib/crm/sync';

declare global {
  interface Window { __CRM_BOOT?: { S: any; floor: Record<string, number>; persist: (S: any) => void }; __crmAssets?: ReturnType<typeof createAssets>; __crmSample?: ReturnType<typeof createSample>; __crmHook?: typeof sendHook; __crmDraft?: (deal: string, lenders: string[]) => Promise<any>; __CRM_SEED?: any }
}

// Loads the workspace from Supabase, hands it to the CRM engine, and saves every change back.
// The engine script only starts once the data is here, so nothing is ever read from or written to
// browser storage. A brand-new workspace gets the CRM's starting data imported once, by the owner.
export function DataBoot() {
  const session = useSession()!;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'waiting' | 'importing' | 'error'>('loading');
  const [status, setStatus] = useState<SyncStatus>({ state: 'idle' });
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    window.__crmSample = createSample();
    window.__crmHook = sendHook;
    // lender submissions also become Gmail drafts (server side; nothing is sent)
    window.__crmDraft = async (deal, lenders) => {
      const r = await fetch('/api/google/gmail/drafts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deal, lenders }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
      return j;
    };
    const loadSeed = () => fetch('/api/seed', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) window.__CRM_SEED = j; }).catch(() => {});
    if (session.memberId === 'dev-no-auth') { loadSeed().then(() => setPhase('ready')); return; } // TEMPORARY: no login, browser storage
    (async () => {
      try {
        const sb = createClient();
        const ctx = { sb, ws: session.workspaceId, myMemberId: session.memberId, role: session.role, access: session.access };
        let [{ S, initialized, maps }, floorRes] = await Promise.all([load(ctx), sb.rpc('crm_code_floor', { ws: session.workspaceId })]);
        for (let i = 0; !initialized && i < 2; i++) { await new Promise((r) => setTimeout(r, 1500)); ({ S, initialized, maps } = await load(ctx)); }
        // before setup, leftover rows from a failed attempt are cleared, so numbering starts fresh
        const floor = initialized ? ((floorRes.data as unknown as Record<string, number>) || {}) : {};
        const sync = createSync(ctx, maps, setStatus);

        if (!initialized) {
          // anyone may be the first to log in: the starting setup runs for them too
          await loadSeed();   // starting records, served only to the owner of a new workspace
          // First visit by the owner: the engine builds its starting data, the first save imports it.
          let done = false;
          window.__CRM_BOOT = {
            S: null, floor,
            persist: (S) => {
              if (done) return;
              done = true;
              setPhase('importing');
              sync.importAll(S, setStatus).then((r) => {
                if (r.errors.length) { setError(r.errors.join(' · ')); setPhase('error'); }
                else location.reload();   // reload from the database, so what you see is what was saved
              });
            },
          };
        } else {
          sync.prime(S!);
          window.__crmAssets = createAssets(sb, session.workspaceId, maps.deal);
          window.__CRM_BOOT = { S, floor, persist: (x) => sync.persist(x) };
          addEventListener('beforeunload', (e) => { if (sync.busy()) e.preventDefault(); });
        }
        setPhase('ready');
      } catch (e: any) {
        setError(e?.message || String(e));
        setPhase('error');
      }
    })();
  }, [session]);

  return (
    <>
      {phase === 'ready' || phase === 'importing' ? (
        <>
          <Script id="crm-table-labels" src={"/legacy/table-labels.js?v=" + process.env.NEXT_PUBLIC_BUILD} strategy="afterInteractive" />
          <Script id="crm-engine" src={"/legacy/crm-engine.js?v=" + process.env.NEXT_PUBLIC_BUILD} strategy="afterInteractive" />
        </>
      ) : null}
      {phase === 'loading' && <Banner>Loading your CRM data…</Banner>}
      {phase === 'importing' && <Banner>Setting up your workspace: importing the CRM data into the database…</Banner>}
      {phase === 'waiting' && <Banner tone="warn">This workspace has not been set up yet. Ask the owner to log in once, then reload this page.</Banner>}
      {phase === 'error' && <Banner tone="bad">Could not load or save the CRM data: {error}</Banner>}
      {phase === 'ready' && <SaveDot s={status} />}
    </>
  );
}

function Banner({ children, tone }: { children: React.ReactNode; tone?: 'warn' | 'bad' }) {
  const c = tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--acc)';
  return (
    <div role="status" style={{ position: 'fixed', left: '50%', top: 72, transform: 'translateX(-50%)', zIndex: 60, maxWidth: 560,
      background: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', borderLeft: `4px solid ${c}`,
      borderRadius: 10, padding: '10px 14px', boxShadow: '0 6px 24px rgba(0,0,0,.12)', fontSize: 14 }}>{children}</div>
  );
}

function SaveDot({ s }: { s: SyncStatus }) {
  // tells LiveRefresh that this page's own save changed the database (so it does not reload for it)
  useEffect(() => { if (s.state === 'saved') window.dispatchEvent(new Event('crm-saved')); }, [s.state, s.at]);
  if (s.state === 'idle') return null;
  const txt = s.state === 'saving' ? 'Saving…' : s.state === 'saved' ? 'Saved' : 'Not saved';
  const c = s.state === 'error' ? 'var(--bad)' : s.state === 'saving' ? 'var(--warn)' : 'var(--good)';
  return (
    <div role="status" aria-live="polite" title={s.message || ''}
      style={{ position: 'fixed', right: 14, bottom: 14, zIndex: 60, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12,
        background: 'var(--panel)', color: 'var(--mute)', border: '1px solid var(--line)', borderRadius: 999, padding: '4px 10px' }}>
      <span style={{ width: 8, height: 8, borderRadius: 8, background: c }} />{txt}
      {s.state === 'error' && <span style={{ color: 'var(--bad)', maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>: {s.message}</span>}
    </div>
  );
}
