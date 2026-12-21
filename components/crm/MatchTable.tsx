'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Crm } from '@/lib/crm/store';
import * as C from '@/lib/crm/calc';

// Original matchTable(d): missing-documents warning, submit buttons and every lender ranked by fit.
// Used by Lender fit and the deal page's Lender match tab. Submit buttons keep the original actions.
export function MatchTable({ crm, d }: { crm: Crm; d: any }) {
  const S = crm.S as any;
  const m = C.matches(S, d), sent = new Set(d.subs.map((s: any) => s.lender)), el = m.filter((x) => x.f.ok && !sent.has(x.l.id));
  const miss = C.missing(S, d), s1 = el.filter((x) => x.l.stage === 1).length;
  const b2 = C.b2Matches(S, d), b2ok = b2.filter((x) => x.f.ok);
  return (
    <>
      {miss.length ? (
        <div className="alert warn"><div><b>{miss.length} documents still missing.</b> <span className="mute">Lenders will usually ask for {miss.map((k) => crm.c.DOCS[k]).join(', ')}.</span></div></div>
      ) : null}
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="mute">{m.filter((x) => x.f.ok).length} of {m.length} active lenders fit this deal.</span>
        <button className="btn" style={{ marginLeft: 'auto' }} data-act="submit-all" data-v="1" data-id={d.id} disabled={!s1}>Submit to {s1} Stage 1</button>
        <button className="btn pri" data-act="submit-all" data-id={d.id} disabled={!el.length}>Submit to all {el.length} eligible</button>
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Lender</th><th className="num">Fit</th><th>Guidelines</th><th className="num">Points</th><th className="num">Est. comm.</th><th></th></tr></thead>
          <tbody>
            {m.map(({ l, f }) => (
              <tr key={l.id}>
                <td><div className="t1">{l.name}{l.b2 ? <> <span className="badge" title="Also in the B2 system">B2</span></> : null}</div><div className="t2">{l.stage ? 'Stage ' + l.stage + ' · ' : ''}{l.products.join(', ')}{l.days ? ' · replies in ' + l.days + 'd' : ''}</div></td>
                <td className="num"><span className="score" style={{ color: f.ok ? 'var(--good)' : f.score >= 75 ? 'var(--warn)' : 'var(--bad)' }}>{f.score}%</span></td>
                <td>{f.checks.map(([ok, t], i) => <span key={i} className={'chk ' + (ok ? 'y' : 'n')}>{ok ? '✓' : '✕'} {t}</span>)}</td>
                <td className="num">{l.points}%</td>
                <td className="num">{C.money((d.amount * l.points) / 100)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{sent.has(l.id) ? <><span className="badge b-acc">Sent</span> <button className="btn sm" data-act="resend" data-id={d.id} data-l={l.id} title={`Send the file to ${l.name} again (makes a new Gmail draft)`}>Resend</button></>
                  : <button className={'btn sm' + (f.ok ? ' pri' : '')} data-act="submit" data-id={d.id} data-l={l.id}>Submit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {b2.length ? (
        <>
          <h3 style={{ margin: '20px 0 6px' }}>B2 lenders</h3>
          <div className="mute" style={{ marginBottom: 8 }}>{b2ok.length} of {b2.length} B2 lenders fit this deal. Separate from the list above; B2-only lenders are not emailed from the CRM.</div>
          <div className="tw">
            <table className="stack">
              <thead><tr><th>B2 lender</th><th className="num">Fit</th><th>Guidelines</th><th>In CRM</th></tr></thead>
              <tbody>
                {b2.map(({ l, f }) => (
                  <tr key={'b2' + l.id} style={l.active === false ? { opacity: 0.75 } : undefined}>
                    <td><div className="t1">{l.name}</div><div className="t2">{[l.b2Name && l.b2Name !== l.name ? 'B2: ' + l.b2Name : '', l.b2Tier || ''].filter(Boolean).join(' · ')}</div></td>
                    <td className="num"><span className="score" style={{ color: f.ok ? 'var(--good)' : f.score >= 75 ? 'var(--warn)' : 'var(--bad)' }}>{f.score}%</span></td>
                    <td>{f.checks.map(([ok, t], i) => <span key={i} className={'chk ' + (ok ? 'y' : 'n')}>{ok ? '✓' : '✕'} {t}</span>)}</td>
                    <td>{l.active !== false ? <span className="badge b-acc">Active in CRM</span> : <span className="mute">B2 only</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  );
}
