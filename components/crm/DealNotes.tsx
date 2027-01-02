'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Notes on a deal. Type "@" to tag a teammate: they get a notification (bell, top right) that links here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWaiting } from '@/lib/crm/store';

const ago = (t: string) => {
  const s = (Date.now() - Date.parse(t)) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

// a new deal has its final number after its first save; until then notes wait, so they never go to another deal
const savedCode = async (deal: string): Promise<string> => window.__CRM_BOOT?.saved?.(deal) ?? deal;

export function DealNotes({ deal }: { deal: string }) {
  const [data, setData] = useState<any>(null);
  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [pick, setPick] = useState<{ q: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLTextAreaElement>(null), wait = useWaiting();

  const load = useCallback(async () => {
    let code = deal;
    try { code = await savedCode(deal); } catch (e) { setData({ error: (e as Error).message, notes: [], members: [] }); return; }
    const r = await fetch(`/api/deals/notes?deal=${encodeURIComponent(code)}`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    setData(r.ok ? j : { error: j.error || `Error ${r.status}`, notes: [], members: [] });
  }, [deal]);
  useEffect(() => { load(); }, [load]);

  const members: any[] = data?.members || [];
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name || 'Someone';
  const onType = (v: string, caret: number) => {
    setText(v);
    const m = v.slice(0, caret).match(/(^|\s)@([\w .'-]{0,30})$/);
    setPick(m ? { q: m[2].toLowerCase(), at: caret - m[2].length - 1 } : null);
  };
  const choose = (m: any) => {
    if (!pick) return;
    const caret = box.current?.selectionStart ?? text.length;
    const v = text.slice(0, pick.at) + '@' + m.name + ' ' + text.slice(caret);
    setText(v); setTags((t) => [...new Set([...t, m.id])]); setPick(null);
    setTimeout(() => box.current?.focus(), 0);
  };
  const matches = pick ? members.filter((m) => m.name.toLowerCase().includes(pick.q.trim())).slice(0, 6) : [];

  const save = async () => {
    if (wait || !text.trim()) return;
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/deals/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deal: await savedCode(deal), body: text, mentions: tags }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setText(''); setTags([]);
      setMsg(j.notified?.length ? `Saved. Notified ${j.notified.join(', ')}.` : 'Saved.');
      if (j.noLogin?.length) setMsg((s) => `${s} ${j.noLogin.join(', ')} has no login yet, so no notification was sent.`);
      await load();
    } catch (e) { setMsg('Error: ' + (e as Error).message); } finally { setBusy(false); }
  };

  // show "@Name" in bold inside saved notes
  const render = (n: any) => {
    const names = (n.mentions || []).map(nameOf).filter(Boolean).map((x: string) => '@' + x);
    if (!names.length) return n.body;
    const re = new RegExp('(' + names.map((x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g');
    return String(n.body).split(re).map((part: string, i: number) => names.includes(part) ? <b key={i} style={{ color: 'var(--acc)' }}>{part}</b> : part);
  };

  return (
    <div className="card">
      <div className="hd"><h2>Notes</h2></div>
      <div style={{ position: 'relative' }}>
        <textarea ref={box} value={text} placeholder="Write a note… type @ to tag someone" aria-label="New note" rows={3}
          onChange={(e) => onType(e.target.value, e.target.selectionStart)}
          onKeyDown={(e) => { if (pick && matches.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); choose(matches[0]); } else if (e.key === 'Escape') setPick(null); else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }}
          style={{ width: '100%', padding: 8, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--ink)', font: 'inherit', resize: 'vertical' }} />
        {pick && matches.length ? (
          <div className="res" style={{ position: 'absolute', left: 0, top: '100%', zIndex: 20, width: 240 }}>
            {matches.map((m) => <a key={m.id} href="#" onMouseDown={(e) => { e.preventDefault(); choose(m); }}><span>@{m.name}</span>{m.canNotify ? null : <small>no login</small>}</a>)}
          </div>
        ) : null}
      </div>
      <div className="row" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
        <button className="btn sm pri" disabled={wait || busy || !text.trim()} onClick={save}>{busy ? 'Saving…' : 'Add note'}</button>
        {msg ? <span className="t2">{msg}</span> : null}
      </div>
      <div className="list" style={{ marginTop: 10 }}>
        {data?.error ? <p className="mute" style={{ margin: 0 }}>{data.error}</p> : null}
        {!data ? <p className="mute" style={{ margin: 0 }}>Loading…</p> : null}
        {data && !data.error && !data.notes.length ? <p className="mute" style={{ margin: 0 }}>No notes yet.</p> : null}
        {(data?.notes || []).map((n: any) => (
          <div key={n.id} style={{ display: 'block' }}>
            <div style={{ whiteSpace: 'pre-wrap' }}>{render(n)}</div>
            <div className="t2">{nameOf(n.author_id)} · {ago(n.created_at)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
