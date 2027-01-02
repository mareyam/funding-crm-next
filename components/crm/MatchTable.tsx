'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { useWaiting, type Crm } from '@/lib/crm/store';
import * as C from '@/lib/crm/calc';

type Filter = 'all' | 'b2' | 'sheet';

export function MatchTable({ crm, d }: { crm: Crm; d: any }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const wait = useWaiting();
  const S = crm.S as any;
  const allM = C.matches(S, d), sent = new Set(d.subs.map((s: any) => s.lender));
  const miss = C.missing(S, d);
  const groups = C.LENDER_GROUPS.map((g) => ({ ...g, m: C.groupMatches(S, d, g.key) })).filter((g) => g.m.length);

  const ql = q.toLowerCase();
  const sorted = [...allM].sort((a, b) => (+(b.l.b2 || false) - +(a.l.b2 || false)) || b.f.score - a.f.score || a.l.name.localeCompare(b.l.name));
  const filtered = filter === 'all' ? sorted
    : filter === 'b2' ? sorted.filter((x) => x.l.b2)
    : sorted;
  const m = ql ? filtered.filter((x) => x.l.name.toLowerCase().includes(ql)) : filtered;

  const filteredGroups = filter === 'all' ? groups
    : filter === 'b2' ? groups.filter((g) => g.key === 'b2')
    : [];

  const el = m.filter((x) => x.f.ok && !sent.has(x.l.id));
  const s1 = el.filter((x) => x.l.stage === 1).length;

  const b2Count = allM.filter((x) => x.l.b2).length;
  const b2GroupCount = groups.find((g) => g.key === 'b2')?.m.length || 0;

  return (
    <>
      {miss.length ? (
        <div className="alert warn"><div><b>{miss.length} documents still missing.</b> <span className="mute">Lenders will usually ask for {miss.map((k) => crm.c.DOCS[k]).join(', ')}.</span></div></div>
      ) : null}

      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        <button className={'btn sm' + (filter === 'all' ? ' pri' : '')} onClick={() => setFilter('all')}>All ({allM.length})</button>
        <button className={'btn sm' + (filter === 'b2' ? ' pri' : '')} onClick={() => setFilter('b2')}>B2 ({b2Count + b2GroupCount})</button>
        <button className={'btn sm' + (filter === 'sheet' ? ' pri' : '')} onClick={() => setFilter('sheet')}>Lender Match Sheet ({allM.length})</button>
        <input className="inp" placeholder="Search lenders" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginLeft: 'auto', maxWidth: 220 }} aria-label="Search lenders" />
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <span className="mute">{m.filter((x) => x.f.ok).length} of {m.length} active lenders fit this deal.</span>
        <button className="btn" style={{ marginLeft: 'auto' }} data-act="submit-all" data-v="1" data-id={d.id} disabled={wait || !s1}>Submit to {s1} Stage 1</button>
        <button className="btn pri" data-act="submit-all" data-id={d.id} disabled={wait || !el.length}>Submit to all {el.length} eligible</button>
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Lender</th><th>Selected</th><th className="num">Fit</th><th>Guidelines</th><th className="num">Points</th><th className="num">Est. comm.</th><th></th></tr></thead>
          <tbody>
            {m.map(({ l, f }) => (
              <tr key={l.id}>
                <td><div className="t1">{l.name}{C.LENDER_GROUPS.filter((g) => l[g.key]).map((g) => <span key={g.key} className="badge" style={{ marginLeft: 4 }} title={'Also in ' + g.title}>{g.badge}</span>)}</div><div className="t2">{l.stage ? 'Stage ' + l.stage + ' · ' : ''}{l.products.join(', ')}{l.days ? ' · replies in ' + l.days + 'd' : ''}</div></td>
                <td><button className={'check' + (l.b2 ? ' on' : '')} data-act="lender-b2" disabled={wait} data-id={l.id} aria-label="B2 Selected" title={l.b2 ? 'B2 Selected' : 'Not selected'}>{l.b2 ? '✓' : ''}</button></td>
                <td className="num"><span className="score" style={{ color: f.ok ? 'var(--good)' : f.score >= 75 ? 'var(--warn)' : 'var(--bad)' }}>{f.score}%</span></td>
                <td>{f.checks.map(([ok, t], i) => <span key={i} className={'chk ' + (ok ? 'y' : 'n')}>{ok ? '✓' : '✕'} {t}</span>)}</td>
                <td className="num">{l.points}%</td>
                <td className="num">{C.money((d.amount * l.points) / 100)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{sent.has(l.id) ? <><span className="badge b-acc">Sent</span> <button className="btn sm" data-act="resend" disabled={wait} data-id={d.id} data-l={l.id} title={`Send the file to ${l.name} again (makes a new Gmail draft)`}>Resend</button></>
                  : <button className={'btn sm' + (f.ok ? ' pri' : '')} data-act="submit" disabled={wait} data-id={d.id} data-l={l.id}>Submit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filteredGroups.map((g) => (
        <div key={g.key}>
          <h3 style={{ margin: '20px 0 6px' }}>{g.title}</h3>
          <div className="mute" style={{ marginBottom: 8 }}>{g.m.filter((x) => x.f.ok).length} of {g.m.length} {g.title} fit this deal. Separate from the list above; lenders only in this group are not emailed from the CRM.</div>
          <div className="tw">
            <table className="stack">
              <thead><tr><th>{g.title}</th><th className="num">Fit</th><th>Guidelines</th><th>In CRM</th></tr></thead>
              <tbody>
                {g.m.map(({ l, f }) => (
                  <tr key={g.key + l.id} style={l.active === false ? { opacity: 0.75 } : undefined}>
                    <td><div className="t1">{l.name}</div><div className="t2">{[l.b2Name && l.b2Name !== l.name ? 'B2: ' + l.b2Name : '', l.b2Tier || ''].filter(Boolean).join(' · ')}</div></td>
                    <td className="num"><span className="score" style={{ color: f.ok ? 'var(--good)' : f.score >= 75 ? 'var(--warn)' : 'var(--bad)' }}>{f.score}%</span></td>
                    <td>{f.checks.map(([ok, t], i) => <span key={i} className={'chk ' + (ok ? 'y' : 'n')}>{ok ? '✓' : '✕'} {t}</span>)}</td>
                    <td>{l.active !== false ? <span className="badge b-acc">Active in CRM</span> : <span className="mute">{g.badge} only</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}
