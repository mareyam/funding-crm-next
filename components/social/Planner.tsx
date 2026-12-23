'use client';
import { useMemo, useState } from 'react';
import { NETWORK_IDS, NETWORKS, type NetworkId } from '@/lib/social/networks';
import { Avatar, Logo, Pop, Thumb } from './bits';
import { day, isoDay, STATUS, time, type Account, type Board, type Row, type Status } from './client';

export type Act = { open: (r: Row) => void; edit: (r: Row) => void; copy: (r: Row) => void; create: (at?: string) => void; retry: (r: Row) => void; unschedule: (posts: string[]) => void; remove: (posts: string[]) => void };
const VIEWS: [string, string][] = [['', 'All'], ['published', 'Published'], ['scheduled', 'Scheduled'], ['draft', 'Drafts'], ['failed', 'Needs attention']];
const KINDS = ['Photo', 'Carousel', 'Video', 'Text'];
export const canEdit = (r: Row) => !!r.post && (r.status === 'draft' || r.status === 'scheduled');
export const StatusTag = ({ s }: { s: Status }) => <span className={'soc-st ' + STATUS[s][1]}>{s === 'published' ? <span aria-hidden>➢</span> : s === 'publishing' ? <span className="spinner" style={{ margin: 0 }} /> : null}{STATUS[s][0]}</span>;
const months = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), 28));

/** The list and the calendar, with the same filters. */
export function Planner({ b, act }: { b: Board; act: Act }) {
  const [view, setView] = useState(''), [from, setFrom] = useState(() => isoDay(months(new Date(), -5))), [to, setTo] = useState(() => isoDay(months(new Date(), 1))), [q, setQ] = useState(''), [cal, setCal] = useState(false);
  const [accs, setAccs] = useState<string[]>([]), [nets, setNets] = useState<NetworkId[]>([]), [kinds, setKinds] = useState<string[]>([]), [sel, setSel] = useState<string[]>([]), [page, setPage] = useState(0), [size, setSize] = useState(10), [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const by = useMemo(() => new Map(b.accounts.map((a) => [a.id, a])), [b.accounts]), live = b.accounts.filter((a) => a.status !== 'disconnected' || b.rows.some((r) => r.account === a.id));
  const flip = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); setSel([]); };
  const find = q.trim().toLowerCase();
  const base = b.rows.filter((r) => (!view || (view === 'failed' ? ['failed', 'unsure'].includes(r.status) : view === 'scheduled' ? ['scheduled', 'publishing'].includes(r.status) : r.status === view))
    && (!accs.length || (r.account && accs.includes(r.account))) && (!nets.length || (r.account && nets.includes(by.get(r.account)!.network))) && (!kinds.length || kinds.includes(r.kind)) && (find.length < 3 || r.caption.toLowerCase().includes(find)));
  const rows = base.filter((r) => { const d = isoDay(new Date(r.at)); return (!from || d >= from) && (!to || d <= to); });
  const pages = Math.max(1, Math.ceil(rows.length / size)), p = Math.min(page, pages - 1), shown = rows.slice(p * size, p * size + size), on = nets.length + kinds.length;
  const picked = shown.filter((r) => sel.includes(r.key)), posts = (s: Status[]) => [...new Set(picked.filter((r) => r.post && s.includes(r.status)).map((r) => r.post!))], able = shown.filter(canEdit);
  const near = [...new Set([0, p - 1, p, p + 1, pages - 1, ...(p < 3 ? [1, 2, 3, 4, 5, 6] : [])])].filter((x) => x >= 0 && x < pages).sort((x, y) => x - y);

  return (
    <>
      <div className="soc-tools">
        <select aria-label="Filter views" value={view} onChange={(e) => reset(setView)(e.target.value)}>{VIEWS.map(([k, l]) => <option key={k} value={k}>Filter views: {l}</option>)}</select>
        <Pop title="Filters" label={<>⧩ Filters{on ? ` · ${on}` : ''}</>}>{() => <>
          <p>Network</p>{NETWORK_IDS.map((n) => <label key={n}><input type="checkbox" checked={nets.includes(n)} onChange={() => reset(setNets)(flip(nets, n))} /><Logo n={n} size={18} />{NETWORKS[n].name}</label>)}
          <p>Type</p>{KINDS.map((k) => <label key={k}><input type="checkbox" checked={kinds.includes(k)} onChange={() => reset(setKinds)(flip(kinds, k))} />{k}</label>)}
          {on ? <button onClick={() => { setNets([]); reset(setKinds)([]); }}>Clear filters</button> : null}</>}</Pop>
        <span className="sp" />
        {cal ? null : <div className="soc-dates"><input type="date" aria-label="From" value={from} max={to || undefined} onChange={(e) => reset(setFrom)(e.target.value)} /><input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => reset(setTo)(e.target.value)} /></div>}
        {live.length ? <Pop right title="Accounts" label={<><span style={{ display: 'inline-flex', gap: 8 }}>{live.filter((a) => !accs.length || accs.includes(a.id)).slice(0, 4).map((a) => <Avatar key={a.id} a={a} size={24} />)}</span> ⌄</>}>{() => <>{live.map((a) => <label key={a.id}><input type="checkbox" checked={accs.includes(a.id)} onChange={() => reset(setAccs)(flip(accs, a.id))} /><Avatar a={a} size={24} /><span style={{ marginLeft: 4 }}>{a.name}</span></label>)}{accs.length ? <button onClick={() => reset(setAccs)([])}>Show all accounts</button> : null}</>}</Pop> : null}
        <div className="soc-seg"><button className={cal ? '' : 'on'} aria-label="List" title="List" aria-pressed={!cal} onClick={() => setCal(false)}><Ic d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></button><button className={cal ? 'on' : ''} aria-label="Calendar" title="Calendar" aria-pressed={cal} onClick={() => setCal(true)}><Ic d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" /></button></div>
        <input className="soc-find" type="search" aria-label="Search by caption" placeholder="Search by caption (min 3 chars)" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
      </div>

      {cal ? <Calendar rows={base} by={by} month={month} setMonth={setMonth} act={act} canPost={b.canPost} /> : <>
        {picked.length ? <div className="alert acc"><span>{picked.length} selected</span><div className="row">
          {posts(['scheduled']).length ? <button className="btn sm" onClick={() => { act.unschedule(posts(['scheduled'])); setSel([]); }}>Back to draft</button> : null}
          <button className="btn sm" style={{ color: 'var(--bad)' }} onClick={() => { act.remove(posts(['draft', 'scheduled'])); setSel([]); }}>Delete</button><button className="btn sm ghost" onClick={() => setSel([])}>Clear</button></div></div> : null}
        <div className="tw"><table className="stack soc-t">
          <thead><tr>{b.canPost ? <th style={{ width: 44 }}><input type="checkbox" aria-label="Select all drafts and scheduled posts on this page" disabled={!able.length} checked={!!able.length && able.every((r) => sel.includes(r.key))} onChange={(e) => setSel(e.target.checked ? able.map((r) => r.key) : [])} /></th> : null}<th>Caption</th><th>Media</th><th>Status</th><th>Type</th><th>Date</th><th>Social</th><th style={{ width: 56 }} aria-label="Actions" /></tr></thead>
          <tbody>{shown.map((r) => { const a = r.account ? by.get(r.account) : null; return (
            <tr key={r.key}>
              {b.canPost ? <td><input type="checkbox" aria-label="Select" title={canEdit(r) ? undefined : 'Only drafts and scheduled posts can be selected'} disabled={!canEdit(r)} checked={sel.includes(r.key)} onChange={() => setSel(flip(sel, r.key))} /></td> : null}
              <td><button className="cap" onClick={() => act.open(r)}>{r.caption.replace(/\s+/g, ' ').slice(0, 220) || <span className="mute">No text</span>}</button></td>
              <td>{r.thumb ? <button className="soc-dots" style={{ width: 'auto', height: 'auto' }} aria-label="Open post" onClick={() => act.open(r)}><Thumb m={r.thumb} /></button> : null}</td>
              <td><StatusTag s={r.status} /></td><td><span className="soc-kind">{r.kind}</span></td>
              <td><div>{day(r.at)}</div><div className="t2">{time(r.at)}</div></td><td>{a ? <Avatar a={a} /> : <span className="mute">—</span>}</td>
              <td><RowMenu r={r} act={act} canPost={b.canPost} /></td>
            </tr>); })}</tbody>
        </table>{!rows.length ? <div className="empty">{b.rows.length ? 'No posts match these filters.' : <>No posts yet.{b.canPost ? <div style={{ marginTop: 10 }}><button className="btn pri" onClick={() => act.create()}>+ New Post</button></div> : null}</>}</div> : null}</div>
        {rows.length ? <div className="soc-foot"><span className="mute" style={{ marginRight: 'auto' }}>{p * size + 1} to {Math.min(rows.length, p * size + size)} of {rows.length} result(s)</span>
          <label>Rows per page <select value={size} onChange={(e) => { setSize(+e.target.value); setPage(0); setSel([]); }}>{[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select></label>
          <button className="btn sm" disabled={!p} onClick={() => reset(setPage)(p - 1)}>Previous</button>{near.map((n, i) => <span key={n}>{i && n - near[i - 1] > 1 ? '… ' : ''}<button className={'btn sm' + (n === p ? ' on' : ' ghost')} aria-current={n === p ? 'page' : undefined} onClick={() => { setPage(n); setSel([]); }}>{n + 1}</button></span>)}<button className="btn sm" disabled={p >= pages - 1} onClick={() => { setPage(p + 1); setSel([]); }}>Next</button></div> : null}
      </>}
    </>
  );
}
const Ic = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

function RowMenu({ r, act, canPost }: { r: Row; act: Act; canPost: boolean }) {
  return <Pop right className="soc-dots" title="Actions" label="⋮">{(close) => { const go = (f: () => void) => () => { close(); f(); }; return <>
    <button onClick={go(() => act.open(r))}>View details</button>
    {r.link ? <a href={r.link} target="_blank" rel="noreferrer" onClick={close}>Open on the network ↗</a> : null}
    {canPost ? <>
      {canEdit(r) ? <button onClick={go(() => act.edit(r))}>Edit</button> : null}
      <button onClick={go(() => act.copy(r))}>{r.own ? 'Duplicate' : 'Use the text again'}</button>
      {r.status === 'failed' && r.target ? <button onClick={go(() => act.retry(r))}>Try again</button> : null}
      {r.status === 'scheduled' ? <button onClick={go(() => act.unschedule([r.post!]))}>Back to draft</button> : null}
      {canEdit(r) ? <button style={{ color: 'var(--bad)' }} onClick={go(() => act.remove([r.post!]))}>Delete</button> : null}
    </> : null}</>; }}</Pop>;
}

function Calendar({ rows, by, month, setMonth, act, canPost }: { rows: Row[]; by: Map<string, Account>; month: Date; setMonth: (d: Date) => void; act: Act; canPost: boolean }) {
  const [all, setAll] = useState(''), start = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay()), today = isoDay(new Date());
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)), on = new Map<string, Row[]>();
  for (const r of rows) { const k = isoDay(new Date(r.at)); on.set(k, [...(on.get(k) || []), r]); }
  const go = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return <>
    <div className="row" style={{ marginBottom: 12 }}><button className="btn sm" aria-label="Previous month" onClick={() => go(-1)}>‹</button><b style={{ minWidth: 150, textAlign: 'center' }}>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b><button className="btn sm" aria-label="Next month" onClick={() => go(1)}>›</button><button className="btn sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button></div>
    <div className="cal soc-cal">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="dh">{d}</div>)}
      {days.map((d) => { const k = isoDay(d), list = (on.get(k) || []).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), can = canPost && k >= today; return (
        <div key={k} className={'dc' + (d.getMonth() !== month.getMonth() ? ' out' : '') + (k === today ? ' today' : '')} style={{ cursor: can ? undefined : 'default' }} title={can ? 'Click to plan a post on this day' : undefined}
          onClick={() => { if (!can) return; const t = new Date(d); t.setHours(10, 0, 0, 0); if (t.getTime() < Date.now()) t.setTime(Math.ceil((Date.now() + 1800_000) / 1800_000) * 1800_000); act.create(t.toISOString()); }}>
          <div className="n">{d.getDate()}</div>
          {list.slice(0, all === k ? 99 : 4).map((r) => { const a = r.account ? by.get(r.account) : null; return <button key={r.key} className={'ev ' + ({ published: 'g', failed: 'r', unsure: 'r', draft: 'a' } as Record<string, string>)[r.status]} title={`${STATUS[r.status][0]} · ${time(r.at)} · ${r.caption.slice(0, 120)}`} onClick={(e) => { e.stopPropagation(); act.open(r); }}>{a ? <Logo n={a.network} size={14} /> : null}<span>{time(r.at)} {r.caption.slice(0, 40)}</span></button>; })}
          {list.length > 4 && all !== k ? <button className="btn sm ghost" style={{ height: 20 }} onClick={(e) => { e.stopPropagation(); setAll(k); }}>+{list.length - 4} more</button> : null}
        </div>); })}</div>
  </>;
}
