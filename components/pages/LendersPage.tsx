'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { useSession } from '@/components/auth/SessionProvider';
import { Av, Loading, PageHead } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Lender network (original lenders() + the tab wrapper: Directory, Compare credit boxes, Performance,
// Guideline changes). Opening, adding and switching lenders on/off keep the original actions (data-act).
type Tab = 'directory' | 'compare' | 'performance' | 'changes';
const CHIPS: [string, string][] = [['all', 'All'], ['1', 'Stage 1'], ['2', 'Stage 2'], ['3', 'Stage 3'], ['4', 'Stage 4'], ['5', 'Stage 5'], ['6', 'Stage 6'], ['none', 'No stage'], ['inactive', 'Inactive']];
// Lender groups: a separate filter row, combined with the stage chips above
const GROUPS: [string, string][] = [['all', 'All lenders'], ['crm', 'CRM lenders'], ['b2', 'B2 lenders'], ['praxis', 'Praxis Lenders']];
const fdate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function LendersPage() {
  const crm = useCrm();
  const pg = usePager();
  const me = useSession();
  const owner = me?.role === 'owner';
  const [tab, setTab] = useState<Tab>('directory');
  const [lenStage, setLenStage] = useState('all');
  const [lenGroup, setLenGroup] = useState('all');
  const [q, setQ] = useState('');
  const [cmpProd, setCmpProd] = useState('');
  if (!crm) return <Loading />;
  const S = crm.S as any;

  const tabs = (
    <div className="tabs">
      {([['directory', 'Directory', S.lenders.length], ['compare', 'Compare credit boxes'], ['performance', 'Performance'], ['changes', 'Guideline changes', S.glog.length]] as [Tab, string, number?][]).map(([k, l, c]) => (
        <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{c !== undefined ? <span className="c">{c}</span> : null}</button>
      ))}
    </div>
  );
  const addBtn = <button className="btn pri" data-act="new-lender">+ Add lender</button>;
  const lname = (id: string) => (S.lenders.find((l: any) => l.id === id) || { name: 'Unknown lender' }).name;

  if (tab === 'directory') {
    const inStage = (l: any, st: string) => st === 'all' ? true : st === 'inactive' ? l.active === false : st === 'none' ? (l.active !== false && !l.stage) : (l.active !== false && String(l.stage) === st);
    // CRM lenders = in neither group, plus group lenders that are also active in the CRM
    const inGroup = (l: any, g: string) => g === 'all' ? true : g === 'crm' ? (!l.b2 && !l.praxis) || l.active !== false : l[g] === true;
    const ql = q.toLowerCase();
    const rows = S.lenders.filter((l: any) => inGroup(l, lenGroup) && inStage(l, lenStage) && (!ql || (l.name + ' ' + (l.contact || '') + ' ' + (l.email || '')).toLowerCase().includes(ql)))
      .sort((a: any, b: any) => (+(a.active === false) - +(b.active === false)) || C.lstg(a) - C.lstg(b) || a.name.localeCompare(b.name));
    return (
      <main className="view">
        <PageHead crumb="Lending" title="Lender network" extra={tabs} actions={addBtn}
          sub={`${S.lenders.filter((l: any) => l.active !== false).length} active of ${S.lenders.length} lenders. Stage 1 is sent first. Every guideline here drives Lender fit.`} />
        <div className="filters">
          {CHIPS.map(([v, t]) => <button key={v} className={'chip' + (lenStage === v ? ' on' : '')} onClick={() => setLenStage(v)}>{t} · {S.lenders.filter((l: any) => inGroup(l, lenGroup) && inStage(l, v)).length}</button>)}
        </div>
        <div className="filters" style={{ marginTop: -4 }}>
          <span className="mute" style={{ alignSelf: 'center', marginRight: 4 }}>Group:</span>
          {GROUPS.map(([v, t]) => <button key={v} className={'chip' + (lenGroup === v ? ' on' : '')} onClick={() => setLenGroup(v)}>{t} · {S.lenders.filter((l: any) => inGroup(l, v)).length}</button>)}
          <input className="inp" placeholder="Search lenders" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginLeft: 'auto', maxWidth: 220 }} aria-label="Search lenders" />
        </div>
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Lender</th><th>Group</th><th>Stage</th><th>Products</th><th className="num">Min rev.</th><th className="num">Min FICO</th><th className="num">Min TIB</th><th className="num">Positions</th><th className="num">Max NSF</th><th className="num">Subs / approved</th><th className="num">Points</th><th>Active</th><th></th></tr></thead>
            <tbody>
              {rows.length ? pager(pg, rows).items.map((l: any) => {
                const subs = S.deals.flatMap((d: any) => d.subs.filter((s: any) => s.lender === l.id)), ap = subs.filter((s: any) => s.status === 'Approved').length;
                return (
                  <tr key={l.id} className="lk" data-act="edit-lender" data-id={l.id} title={'Open ' + l.name} style={l.active === false ? { opacity: 0.6 } : undefined}>
                    <td><div className="t1">{l.name}</div><div className="t2">{[l.contact, l.email || (l.portal ? 'Portal' : '')].filter(Boolean).join(' · ')}{l.inactiveWhy && l.active === false ? ' · ' + l.inactiveWhy : ''}</div></td>
                    <td>{l.b2 || l.praxis ? <>{l.b2 ? <span className="badge" style={{ margin: 1 }} title={l.b2Name && l.b2Name !== l.name ? 'In B2 as ' + l.b2Name : 'In the B2 system'}>B2</span> : null}{l.praxis ? <span className="badge" style={{ margin: 1 }} title="Praxis Lenders">Praxis</span> : null}</> : <span className="mute">—</span>}</td>
                    <td>{l.stage ? <span className="badge">Stage {l.stage}</span> : <span className="mute">None</span>}</td>
                    <td>{l.products.length ? l.products.map((p: string) => <span key={p} className="badge" style={{ margin: 1 }}>{p}</span>) : <span className="mute">None</span>}</td>
                    <td className="num">{l.minRev ? C.short(l.minRev) : 'none'}</td>
                    <td className="num">{l.minFico || 'none'}</td>
                    <td className="num">{l.minTib ? l.minTib + ' mo' : 'none'}</td>
                    <td className="num">{l.maxPos >= 99 ? (l.minPos || 0) + '+' : (l.minPos || 0) + ' to ' + l.maxPos}</td>
                    <td className="num">{l.maxNsf != null && l.maxNsf !== '' ? l.maxNsf : 'none'}</td>
                    <td className="num">{subs.length} / {ap}</td>
                    <td className="num" onClick={(e) => e.stopPropagation()}>{owner
                      ? <span style={{ whiteSpace: 'nowrap' }}><input key={l.id + ':' + l.points} type="number" step="0.25" min="0" max="50" defaultValue={l.points ?? 0} data-act="lender-points" data-id={l.id} aria-label={'Points for ' + l.name} title="Type new points and press Enter or click away to save" style={{ width: 70, textAlign: 'right' }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />%</span>
                      : <>{l.points ?? 0}%</>}</td>
                    <td><button className={'check' + (l.active !== false ? ' on' : '')} data-act="lender-active" data-id={l.id} aria-label="Active">{l.active !== false ? '✓' : ''}</button></td>
                    <td><button className="btn sm" data-act="edit-lender" data-id={l.id}>Open</button></td>
                  </tr>
                );
              }) : <tr><td colSpan={13} className="empty">No lenders here.</td></tr>}
            </tbody>
          </table>
          {pager(pg, rows).bar}
        </div>
        <p className="note">Loaded from your LENDER CRITERIA 2.0 sheet. Open a lender to see its submission email, contacts, restricted industries and full notes.</p>
      </main>
    );
  }

  const head = <PageHead crumb="Lending" title="Lender network" sub={`${S.lenders.length} lender relationships. Every guideline here drives Lender fit.`} actions={addBtn} extra={tabs} />;

  if (tab === 'compare') {
    const ls = S.lenders.filter((l: any) => l.active !== false && (!cmpProd || l.products.includes(cmpProd))).sort((a: any, b: any) => C.lstg(a) - C.lstg(b));
    const R2: [string, (l: any) => any][] = [['Products', (l) => l.products.join(', ')], ['Stage', (l) => (l.stage ? 'Stage ' + l.stage : 'None')], ['Funding range', C.rng],
      ['Min monthly revenue', (l) => C.short(l.minRev)], ['Min FICO', (l) => l.minFico || 'none'], ['Min time in business', (l) => l.minTib + ' mo'], ['Open positions', C.posTxt],
      ['Max NSFs', (l) => l.maxNsf ?? 'none'], ['Min daily balance', (l) => (l.minAdb ? C.short(l.minAdb) : 'none')], ['Restricted industries', (l) => l.noInd.join(', ') || 'none'],
      ['States not funded', (l) => l.noStates.join(', ') || 'none'], ['Points', (l) => l.points + '%'], ['Typical reply', (l) => (l.days ? l.days + ' days' : 'not set')], ['Active', (l) => (l.active !== false ? 'Yes' : 'No')]];
    return (
      <main className="view">
        {head}
        <div className="filters">
          <select value={cmpProd} onChange={(e) => setCmpProd(e.target.value)} aria-label="Product">
            <option value="">All products</option>
            {crm.c.PRODUCTS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="t2">{ls.length} lenders</span>
        </div>
        <div className="tw">
          <table className="cmp">
            <thead><tr><th>Guideline</th>{ls.map((l: any) => <th key={l.id}>{l.name}</th>)}</tr></thead>
            <tbody>{R2.map(([n, f]) => <tr key={n}><td>{n}</td>{ls.map((l: any) => <td key={l.id}>{String(f(l))}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </main>
    );
  }

  if (tab === 'performance') {
    const rows = S.lenders.map((l: any) => {
      const subs = S.deals.flatMap((d: any) => d.subs.filter((s: any) => s.lender === l.id));
      const ap = subs.filter((s: any) => s.status === 'Approved').length, dec = subs.filter((s: any) => s.status === 'Declined').length;
      const wait = subs.filter((s: any) => ['Submitted', 'In review'].includes(s.status)).length, fd = C.fundingRows(S).filter((d: any) => d.funding.lender === l.id); // every funding from this lender
      return { l, n: subs.length, ap, dec, wait, f: fd.length, v: fd.reduce((a: number, d: any) => a + d.funding.amount, 0), c: fd.reduce((a: number, d: any) => a + d.funding.commission, 0) };
    }).sort((a: any, b: any) => b.v - a.v);
    return (
      <main className="view">
        {head}
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Lender</th><th className="num">Submitted</th><th className="num">Approved</th><th className="num">Declined</th><th className="num">Waiting</th><th className="num">Approval rate</th><th className="num">Funded</th><th className="num">Volume</th><th className="num">Your commission</th></tr></thead>
            <tbody>
              {rows.map((x: any) => (
                <tr key={x.l.id}>
                  <td className="t1">{x.l.name}</td><td className="num">{x.n}</td><td className="num">{x.ap}</td><td className="num">{x.dec}</td><td className="num">{x.wait}</td>
                  <td className="num">{x.ap + x.dec ? Math.round((x.ap / (x.ap + x.dec)) * 100) + '%' : '—'}</td>
                  <td className="num">{x.f}</td><td className="num">{C.short(x.v)}</td><td className="num">{C.money(x.c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    );
  }

  return (
    <main className="view">
      {head}
      <div className="tw">
        <table className="stack">
          <thead><tr><th>When</th><th>Lender</th><th>What changed</th><th>By</th></tr></thead>
          <tbody>
            {S.glog.length ? S.glog.map((g: any, i: number) => (
              <tr key={i}>
                <td className="t2">{fdate(g.t)}</td>
                <td className="t1">{lname(g.lender)}</td>
                <td>{g.changes.map((c: any, j: number) => <div key={j}>{c[0]}: <s className="mute">{c[1]}</s> → <b>{c[2]}</b></div>)}</td>
                <td><Av crm={crm} id={g.by} /></td>
              </tr>
            )) : <tr><td colSpan={4} className="empty">No changes yet. Edits to lender guidelines show up here.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
