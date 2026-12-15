'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// For everyone on the team: every minute, checks whether anything new reached the database
// (sheet sync, Gmail, Jotform, a teammate's change). If so, the page reloads on its own when it is safe
// (not typing, no dialog open, nothing waiting to save); otherwise a small bar offers "Reload to see".
import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/components/auth/SessionProvider';

const EVERY = 60_000;
// a full reload loads every table; at most one automatic reload per 10 minutes, otherwise the bar offers it
const RELOAD_GAP = 10 * 60_000;
const RELOAD_KEY = 'crm-auto-reload-at';
const TABLES: [string, string][] = [['deals', 'updated_at'], ['activities', 'created_at'], ['offers', 'updated_at'], ['submissions', 'updated_at'], ['documents', 'updated_at'], ['jotform_submissions', 'updated_at'], ['tasks', 'updated_at']];

export function LiveRefresh() {
  const session = useSession();
  const sb = useMemo(() => createClient(), []);
  const base = useRef<string | null>(null);
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    if (!session || session.memberId === 'dev-no-auth') return;
    let stop = false;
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
        if (s === base.current) return;
        const el = document.activeElement as HTMLElement | null;
        const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
        const dialog = !!document.querySelector('dialog[open], .modal, [role=dialog]');
        const saving = [...document.querySelectorAll('[role=status]')].some((e) => /Saving|Not saved/.test(e.textContent || ''));
        let lastAuto = 0; try { lastAuto = +(sessionStorage.getItem(RELOAD_KEY) || 0); } catch { /* no storage */ }
        if (!typing && !dialog && !saving && Date.now() - lastAuto > RELOAD_GAP) {
          try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* no storage */ }
          location.reload(); return;
        }
        setFresh(true);
      } catch { /* try again next time */ }
    };
    // this page's own saves: take the new state as the starting point instead of reloading
    const own = () => { setTimeout(async () => { try { base.current = await stamp(); } catch { /* next check */ } }, 800); };
    window.addEventListener('crm-saved', own);
    const t0 = setTimeout(check, 3000);
    const t = setInterval(check, EVERY);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearTimeout(t0); clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('crm-saved', own); };
  }, [sb, session]);

  if (!fresh) return null;
  return (
    <div className="card" role="note" style={{ position: 'fixed', right: 16, bottom: 56, zIndex: 50, padding: '10px 12px', boxShadow: '0 4px 16px rgb(0 0 0/.25)', fontSize: 13 }}>
      <b>New data arrived</b> <span className="mute">(sheet, Gmail or Jotform)</span>{' '}
      <button className="btn sm pri" onClick={() => location.reload()}>Reload to see</button>
    </div>
  );
}
