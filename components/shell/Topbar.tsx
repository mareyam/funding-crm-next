'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Me } from './Overlays';

// Top bar, same markup as the original: search (press /), notifications, Copilot, New deal, current user.
// Search results and the notification list come from the original code (crm.ui.search / crm.ui.notifs), so they
// are the same lists; React draws them. Links keep the original "#deal-…" form, which the engine turns into routes.
function Search() {
  const crm = useCrm();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(-1);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const results = crm && q.trim() ? crm.ui.search(q.trim()) : [];

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.('.srch')) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const go = (h: string) => {
    setOpen(false); setQ('');
    const a = document.createElement('a');
    a.href = '#' + h;
    box.current?.appendChild(a); a.click(); a.remove(); // the engine's link handler turns #hash into a route
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length) setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    }
    if (e.key === 'Enter' && results.length) { go(results[Math.max(0, sel)][0]); e.currentTarget.blur(); }
    if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); }
  };

  return (
    <div className="srch">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input id="q" placeholder="Search deals, leads, lenders  ( / )" autoComplete="off" aria-label="Search" value={q}
        onChange={(e) => { setQ(e.target.value); setSel(-1); setOpen(!!e.target.value.trim()); }} onKeyDown={onKey} />
      <div className="res" id="res" ref={box} hidden={!open || !q.trim()} onClick={() => { setOpen(false); setQ(''); }}>
        {results.length ? results.map(([h, t, s], i) => (
          <a key={h + i} href={'#' + h} className={i === sel ? 'sel' : undefined}><span>{t}</span><small>{s}</small></a>
        )) : <div className="empty">No matches</div>}
      </div>
    </div>
  );
}

function Bell() {
  const crm = useCrm();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = (e: MouseEvent) => { const t = e.target as HTMLElement; if (!t.closest?.('#bellbox') && !t.closest?.('#bell')) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  // @mentions and other saved notifications for this person (refreshed every minute)
  const [mine, setMine] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => fetch('/api/notifications', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (live) setMine(j.items || []); }).catch(() => {});
    load(); const t = setInterval(load, 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const markMine = () => { fetch('/api/notifications', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {}); setMine((m) => m.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() }))); };
  const n = crm ? crm.ui.notifs() : [];
  const read: string[] = crm?.S.notifRead || [];
  const un = n.filter((x) => !read.includes(x.k)).length + mine.filter((x) => !x.read_at).length;
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn" id="bell" aria-label="Notifications" onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
          <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
        </svg>
        <span id="bellN">{un ? (un > 99 ? '99+' : un) : ''}</span>
      </button>
      <div className="res" id="bellbox" hidden={!open} style={{ left: 'auto', right: 0, width: 'min(380px,90vw)' }}>
        {open && crm ? (
          <>
            <div className="row" style={{ padding: '6px 8px', justifyContent: 'space-between' }}><b>Notifications</b><button className="btn sm ghost" onClick={() => { crm.ui.markAllRead(); markMine(); }}>Mark all read</button></div>
            {mine.slice(0, 20).map((x) => (
              <a key={x.id} href={x.link || '#'} style={x.read_at ? { opacity: 0.6 } : undefined} onClick={() => { setOpen(false); if (!x.read_at) fetch('/api/notifications', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: x.id }) }).catch(() => {}); }}>
                <span className="row" style={{ flexWrap: 'nowrap', gap: 8, alignItems: 'flex-start' }}><span className="dot a" /><span><b>{x.title}</b><br /><span className="mute">{String(x.body || '').slice(0, 140)}</span></span></span>
                <small style={{ whiteSpace: 'nowrap' }}>{crm.h.ago(Date.parse(x.created_at))}</small>
              </a>
            ))}
            {n.length || mine.length ? n.slice(0, 30).map((x) => (
              <a key={x.k} href={'#' + x.h} style={read.includes(x.k) ? { opacity: 0.6 } : undefined} onClick={() => setOpen(false)}>
                <span className="row" style={{ flexWrap: 'nowrap', gap: 8, alignItems: 'flex-start' }}><span className={'dot ' + x.c} /><span>{x.txt}</span></span>
                <small style={{ whiteSpace: 'nowrap' }}>{crm.h.ago(x.t)}</small>
              </a>
            )) : null}{!n.length && !mine.length ? <div className="empty">All caught up.</div> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

export function Topbar() {
  return (
    <header className="top">
      <Search />
      <Bell />
      <button className="btn" data-act="copilot" style={{ color: 'var(--acc)' }}>✦ Copilot</button>
      <button className="btn pri" data-act="new-deal">+ New deal</button>
      <span style={{ flex: 1 }} aria-hidden />
      <Me />
    </header>
  );
}
