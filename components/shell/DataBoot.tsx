'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAssets } from '@/lib/crm/assets';
import { createSample } from '@/lib/crm/sample';
import { sendHook } from '@/lib/crm/hooks';
import { useEffect, useRef, useState } from 'react';
import { preload } from 'react-dom';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/components/auth/SessionProvider';
import { addTimeline, createSync, load, readTimeline, type Newest, type SyncStatus } from '@/lib/crm/sync';
import { firstRows, firstRowsShown, isFastPage } from '@/lib/crm/quick';
import { cleanUpsWaiting, followTimeline, type Timeline } from '@/lib/crm/timeline';

const BUILD_V = process.env.NEXT_PUBLIC_BUILD || 'b20261230a';
const ENGINE = '/legacy/crm-engine.js?v=' + BUILD_V;

declare global {
  interface Window { __CRM_BOOT?: { S: any; floor: Record<string, number>; persist: (S: any) => void; timeline?: Timeline; now?: (code: string) => string; saved?: (code: string) => Promise<string>; refresh?: (table: 'deals' | 'leads', code: string) => Promise<Newest> | null }; __crmAssets?: ReturnType<typeof createAssets>; __crmSample?: ReturnType<typeof createSample>; __crmHook?: typeof sendHook; __crmDraft?: (deal: string, lenders: string[]) => Promise<any>; __CRM_SEED?: any }
}

// Loads the workspace from Supabase, hands it to the CRM engine, and saves every change back.
// The engine script is downloaded early but only starts once the data is here, so nothing is ever read from or
// written to browser storage. Deal timelines follow in the background (lib/crm/timeline.ts).
// On the Deals list and on a deal all of this waits for the first rows or that deal, which come straight from the database (lib/crm/quick.ts).
// A brand-new workspace gets the CRM's starting data imported once, by the owner.
export function DataBoot() {
  const session = useSession()!;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'waiting' | 'importing' | 'error'>('loading');
  const [status, setStatus] = useState<SyncStatus>({ state: 'idle' });
  const [error, setError] = useState('');
  const [tl, setTl] = useState<Timeline['state']>('ready');
  const started = useRef(false);
  const path = usePathname();
  const [held, setHeld] = useState(isFastPage(path) && session.memberId !== 'dev-no-auth');
  if (!held) preload(ENGINE, { as: 'script' });
  useEffect(() => { if (!isFastPage(path)) firstRowsShown(); }, [path]);   // left for another page: no reason to wait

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
        if (isFastPage(location.pathname)) { await firstRows(5000); setHeld(false); }
        const sb = createClient();
        const ctx = { sb, ws: session.workspaceId, myMemberId: session.memberId, role: session.role, access: session.access };
        let [{ S, initialized, maps, timeline }, floorRes] = await Promise.all([load(ctx), sb.rpc('crm_code_floor', { ws: session.workspaceId })]);
        for (let i = 0; !initialized && i < 2; i++) { await timeline.catch(() => {}); await new Promise((r) => setTimeout(r, 1500)); ({ S, initialized, maps, timeline } = await load(ctx)); }
        // before setup, leftover rows from a failed attempt are cleared, so numbering starts fresh
        const floor = initialized ? ((floorRes.data as unknown as Record<string, number>) || {}) : {};
        const sync = createSync(ctx, maps, setStatus, (moved) => {
          // a number was taken: the address follows without a reload, and the pages show the new number
          const here = location.pathname + location.search, there = here.replace(/\b[DL]-\d+\b/g, sync.now);
          if (there !== here) history.replaceState(null, '', there);
          if (!window.__CRM) return;
          window.__CRM.v++; window.dispatchEvent(new Event('crm:change'));
          window.dispatchEvent(new CustomEvent('crm:moved', { detail: moved }));
        });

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
          window.__crmAssets = createAssets(sb, session.workspaceId, maps.deal, sync.saved);
          // emails and webhooks carry the deal's number, so for a new deal they wait until it is final
          const draft = window.__crmDraft!;
          window.__crmDraft = async (deal, lenders) => draft(await sync.saved(deal), lenders);
          window.__crmHook = async (event, data: any, urls) => sendHook(event, data?.id ? { ...data, id: await sync.saved(data.id) } : data, urls);
          const follow = followTimeline(timeline, () => readTimeline(ctx), (rows) => addTimeline(window.__CRM?.S ?? S!, maps, rows), (t) => {
            setTl(t.state);
            // tell the pages to update; never the engine's own render(), which would replace what someone is typing
            if (window.__CRM) { window.__CRM.v++; window.dispatchEvent(new Event('crm:change')); }
          });
          setTl(follow.state);
          // the newest copy of one deal or lead; the pages show it without a reload
          const refresh = (table: 'deals' | 'leads', code: string) => sync.refresh(window.__CRM?.S ?? S!, table, code)?.then((r) => {
            if (r.changed && window.__CRM) { window.__CRM.v++; window.dispatchEvent(new Event('crm:change')); }
            return r;
          }) ?? null;
          window.__CRM_BOOT = { S, floor, persist: (x) => sync.persist(x), timeline: follow, now: sync.now, saved: sync.saved, refresh };
          addEventListener('beforeunload', (e) => { if (sync.busy()) e.preventDefault(); });
          if (cleanUpsWaiting(S)) await follow.ready;   // a one-time clean-up still has to run, and it may need the timeline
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
      <Script id="crm-table-labels" src={"/legacy/table-labels.js?v=" + BUILD_V} strategy="afterInteractive" />
      {phase === 'ready' || phase === 'importing' ? (
        <Script id="crm-engine" src={ENGINE} strategy="afterInteractive" />
      ) : null}
      {phase === 'loading' && tl !== 'error' && <Banner>Loading your CRM data…</Banner>}
      {tl === 'error' && phase !== 'error' && <Banner tone="bad">Could not load the timeline: {window.__CRM_BOOT?.timeline?.error} <button type="button" className="btn sm" onClick={() => window.__CRM_BOOT?.timeline?.retry()}>Retry</button></Banner>}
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
