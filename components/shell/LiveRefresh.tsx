'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// For everyone on the team: every minute, checks whether anything new reached the database
// (sheet sync, Gmail, Jotform, a teammate's change). If so, the page reloads on its own once it is safe:
// nobody has touched the page for 45 seconds, not typing, no dialog open, nothing waiting to save.
// While you keep working it waits quietly; only if new data has waited 10+ minutes does a small bar offer
// "Reload to see" (with × to hide it). Gmail and Jotform write every few minutes, so the bar used to show all the time.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/components/auth/SessionProvider';

const EVERY = 60_000;
// a full reload loads every table; at most one automatic reload per 10 minutes, otherwise the bar offers it
const RELOAD_GAP = 2 * 60_000;
const IDLE = 45_000;          // no clicks, keys or scrolling for this long = safe to reload
const NAG_AFTER = 10 * 60_000; // show the bar only when new data has waited this long
const RELOAD_KEY = 'crm-auto-reload-at';
const TABLES: [string, string][] = [['deals', 'updated_at'], ['activities', 'created_at'], ['offers', 'updated_at'], ['submissions', 'updated_at'], ['documents', 'updated_at'], ['jotform_submissions', 'updated_at'], ['tasks', 'updated_at']];

export function LiveRefresh() {
  const session = useSession();
  const sb = useMemo(() => createClient(), []);
  const base = useRef<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const pendingSince = useRef(0);

  useEffect(() => {
    if (!session || session.memberId === 'dev-no-auth') return;
    let stop = false;
    let lastInput = Date.now();
    const touch = () => { lastInput = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const stamp = async () => {
      const got = await Promise.all(TABLES.map(async ([t, c]) => {
        const { data } = await sb.from(t as any).select(c).order(c, { ascending: false }).limit(1);
        return (data?.[0] as any)?.[c] || '';
      }));
      return got.join('|');
    };
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return;
      try {
        const s = await stamp();
        if (base.current === null) { base.current = s; return; }
        if (s === base.current) { pendingSince.current = 0; return; }
        if (!pendingSince.current) pendingSince.current = Date.now();
        const el = document.activeElement as HTMLElement | null;
        const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
        const dialog = !!document.querySelector('dialog[open], .modal, [role=dialog]');
        const saving = [...document.querySelectorAll('[role=status]')].some((e) => /Saving|Not saved/.test(e.textContent || ''));
        let lastAuto = 0; try { lastAuto = +(sessionStorage.getItem(RELOAD_KEY) || 0); } catch { /* no storage */ }
        const idle = Date.now() - lastInput > IDLE;
        if (idle && !typing && !dialog && !saving && Date.now() - lastAuto > RELOAD_GAP) {
          try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* no storage */ }
          location.reload(); return;
        }
        // no "Reload to see" bar any more (user, 12/19): the page just refreshes itself the next time you pause
      } catch { /* try again next time */ }
    };
    // this page's own saves: take the new state as the starting point instead of reloading
    const own = () => { setTimeout(async () => { try { base.current = await stamp(); pendingSince.current = 0; setFresh(false); } catch { /* next check */ } }, 800); };
    window.addEventListener('crm-saved', own);
    const t0 = setTimeout(check, 3000);
    const t = setInterval(check, EVERY / 2);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearTimeout(t0); clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('crm-saved', own); evs.forEach((e) => window.removeEventListener(e, touch)); };
  }, [sb, session]);

  if (!fresh || true) return null; // bar removed (user, 12/19)
  return (
    <div className="card" role="note" style={{ position: 'fixed', right: 16, bottom: 56, zIndex: 50, padding: '10px 12px', boxShadow: '0 4px 16px rgb(0 0 0/.25)', fontSize: 13 }}>
      <b>New data arrived</b> <span className="mute">(sheet, Gmail or Jotform)</span>{' '}
      <button className="btn sm pri" onClick={() => location.reload()}>Reload to see</button>{' '}
      <button className="btn sm ghost" aria-label="Hide" onClick={() => { setFresh(false); pendingSince.current = Date.now(); }}>×</button>
    </div>
  );
}
