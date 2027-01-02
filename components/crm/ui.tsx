'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useWaiting, type Crm, type Deal, type Task } from '@/lib/crm/store';

// React versions of the original markup helpers (page, av, badge, stBadge, paperBadge, docBar, taskRow, opts).
// Same elements, classes and inline styles, so the original CSS renders them identically.

export function PageHead({ crumb, title, sub, actions, extra }: { crumb?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; extra?: ReactNode }) {
  return (
    <>
      <div className="crumbs">
        <Link href="/">Home</Link>
        {crumb ? <> / {crumb}</> : null}
      </div>
      <div className="ph">
        <div>
          <h1>{title}</h1>
          {sub ? <p>{sub}</p> : null}
        </div>
        <div className="row">{actions}</div>
      </div>
      {extra}
    </>
  );
}

export function Loading() {
  return (
    <main className="view">
      <p className="mute">Loading Allstate Fund Pros CRM…</p>
    </main>
  );
}

export function Av({ crm, id }: { crm: Crm; id: string }) {
  const u = crm.h.user(id);
  return <span className="av" style={{ background: u.color }} title={u.name}>{crm.h.initials(u.name)}</span>;
}

// Stage colours (user, 12/21): submission yellow, offer accepted purple, contract blue, funded green.
export const STAGE_COLOR: Record<string, string> = { SUB: '#d4a017', REV: '#d4a017', ACC: '#8b5cf6', CTS: '#2f6bff', CON: '#2f6bff', FRV: '#2f6bff', FND: '#16a34a' };
export function StageBadge({ crm, id }: { crm: Crm; id: string }) {
  const s = crm.h.stage(id);
  const col = STAGE_COLOR[id];
  if (col) return <span className="badge" style={{ color: col, borderColor: col, background: col + '1f' }}>{s.name}</span>;
  const cls = s.type === 'won' ? 'b-good' : s.type === 'lost' ? '' : id === 'OFR' ? 'b-warn' : id === 'RDY' ? 'b-acc' : '';
  return <span className={'badge ' + cls}>{s.name}</span>;
}

export function StBadge({ s }: { s: string }) {
  const cls =
    s === 'Approved' || s === 'Accepted' || s === 'Qualified' || s === 'Converted' ? 'b-good'
      : s === 'Declined' || s === 'Unqualified' ? 'b-bad'
        : s === 'In review' || s === 'Pending' || s === 'Contacted' ? 'b-warn' : 'b-acc';
  return <span className={'badge ' + cls}>{s}</span>;
}

const PAPER_STYLE: Record<string, React.CSSProperties> = {
  A: { background: 'var(--goodsoft)', color: 'var(--good)' },
  B: { background: '#e3efff', color: '#1f4fd1' },
  C: { background: 'var(--warnsoft)', color: 'var(--warn)' },
  D: { background: '#fde8e8', color: '#b42318' },
};
export function PaperBadge({ crm, d }: { crm: Crm; d: Deal }) {
  const p = crm.h.paper(d);
  if (!p.g) return <span className="badge" title={p.why} style={{ opacity: 0.7 }}>No grade yet</span>;
  return <span className="badge" title={p.why} style={{ ...PAPER_STYLE[p.g], borderColor: 'transparent' }}>{p.g}-paper</span>;
}

export function DocBar({ crm, d }: { crm: Crm; d: Deal }) {
  const n = crm.h.need(d).length, h = n - crm.h.missing(d).length;
  return (
    <>
      <span className="bar"><i className={h === n ? 'full' : ''} style={{ width: `${n ? (h / n) * 100 : 0}%` }} /></span>{' '}
      <span className="t2">{h === n ? 'complete' : n - h + ' missing'}</span>
    </>
  );
}

export function TaskRow({ crm, t }: { crm: Crm; t: Task }) {
  const { h, c } = crm, wait = useWaiting();
  const today = h.startDay(Date.now()), due = h.parseDay(t.due), d = t.deal && h.deal(t.deal), late = !t.done && due < today;
  return (
    <div>
      <button className={'check' + (t.done ? ' on' : '')} data-act="task-done" disabled={wait} data-id={t.id} aria-label="Done">{t.done ? '✓' : ''}</button>
      <div style={{ flex: 1 }}>
        <div className="t1" style={t.done ? { textDecoration: 'line-through', color: 'var(--mute)' } : undefined}>{t.title}</div>
        <div className="t2">
          {d ? <><Link href={`/deals/${encodeURIComponent(d.id)}`}>{d.business}</Link> · </> : null}
          <span style={late ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{due < today + c.DAY && due >= today ? 'Today' : h.fdate(due)}</span>
        </div>
      </div>
      <Av crm={crm} id={t.owner} />
      <button className="btn sm ghost" data-act="edit-task" disabled={wait} data-id={t.id} aria-label="Edit task">✎</button>
      <button className="btn sm ghost" data-act="del-task" disabled={wait} data-id={t.id} aria-label="Delete task">✕</button>
    </div>
  );
}

export function Options({ items }: { items: (string | [string, string])[] }) {
  return <>{items.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</>;
}

/** Original Owner view / My view switch (shown on Home and Deals). */
export function ScopeSeg({ crm, mine, onChange }: { crm: Crm; mine: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="filters">
      <div className="seg">
        <button className={mine ? '' : 'on'} onClick={() => onChange(false)}>Owner view (everyone)</button>
        <button className={mine ? 'on' : ''} onClick={() => onChange(true)}>My view ({crm.h.first(crm.h.user(crm.S.settings.user).name)})</button>
      </div>
    </div>
  );
}

export const dealHref = (id: string) => `/deals/${encodeURIComponent(id)}`;
