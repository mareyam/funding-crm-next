'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { subColumns } from '@/lib/crm/subText';
import { SentProof, SourceTag } from '@/components/crm/SourceTag';
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Submissions (original submissions()). The status dropdown keeps the original action (data-act="sub-status").
const SUB_ST = ['Submitted', 'In review', 'Approved', 'Declined'];
const fdate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const NYD = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const dayNY = (ms: number) => (ms ? NYD.format(new Date(ms)) : '');
// newest MM-DD-YY date written in the "where it stands" / answer text, as YYYY-MM-DD; else the sent day
const lastDay = (txt: string, sent: number) => {
  const ds = [...String(txt || '').matchAll(/\b(\d{2})-(\d{2})-(\d{2})\b/g)].map((m) => `20${m[3]}-${m[1]}-${m[2]}`).sort();
  return ds.length ? ds[ds.length - 1] : dayNY(sent);
};
const inRange = (k: string, from: string, to: string) => (!from || (!!k && k >= from)) && (!to || (!!k && k <= to));
// one colour per stage / status, by name (readable on the dark theme)
const COLOR: [RegExp, string][] = [
  [/killed|dead|lost/i, '#ec4899'],
  [/not approved|declin/i, '#ef4444'],
  [/not accepted/i, '#f97316'],
  [/offer accepted|contract/i, '#14b8a6'],
  [/offer/i, '#a855f7'],
  [/fund/i, '#22c55e'],
  [/approved/i, '#22c55e'],
  [/review|underwrit/i, '#f59e0b'],
  [/submit|sent|new|lead/i, '#3b82f6'],
];
const colorOf = (name: string) => (COLOR.find(([re]) => re.test(name)) || [null, '#94a3b8'])[1];
const chipStyle = (name: string, on: boolean) => {
  const c = colorOf(name);
  return on ? { background: c + '33', borderColor: c, color: '#fff' } : { borderColor: c + '88', color: c };
};
const toggle = (set: string[], v: string) => (set.includes(v) ? set.filter((x) => x !== v) : [...set, v]);

export function SubmissionsPage() {
  const crm = useCrm();
  const pg = usePager();
  const [stF, setStF] = useState<string[]>([]); // Stage now (several allowed)
  const [subF, setSubF] = useState<string[]>([]); // Status (several allowed)
  const [sent, setSent] = useState<[string, string]>(['', '']);
  const [upd, setUpd] = useState<[string, string]>(['', '']);
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const lname = (id: string) => (S.lenders.find((l: any) => l.id === id) || { name: 'Unknown lender' }).name;
  const rows = S.deals.flatMap((d: any) => d.subs.map((s: any) => { const x = subColumns(s.status, s.note, s.date); return { d, s, x, up: lastDay(`${x.d}\n${x.e}`, s.date) }; }));
  // dates first, then each chip row counts what the other filters leave
  const dated = rows.filter((r: any) => inRange(dayNY(r.s.date), sent[0], sent[1]) && inRange(r.up, upd[0], upd[1]));
  const byStage = (r: any) => !stF.length || stF.includes(r.d.stage);
  const byStatus = (r: any) => !subF.length || subF.includes(r.s.status);
  const all = dated.filter((r: any) => byStage(r) && byStatus(r)).sort((a: any, b: any) => b.s.date - a.s.date);
  const stagesHere = [...new Set(rows.map((r: any) => r.d.stage))].sort((a: any, b: any) => C.sIdx(S, a) - C.sIdx(S, b)) as string[];
  const any = stF.length || subF.length || sent[0] || sent[1] || upd[0] || upd[1];
  const dateBox = (label: string, v: [string, string], set: (x: [string, string]) => void) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 13, color: 'var(--mute, #9aa3b2)' }}>{label}</span>
      <input type="date" className="inp" style={{ width: 140, height: 34 }} value={v[0]} onChange={(e) => set([e.target.value, v[1]])} aria-label={label + ' from'} />
      <span style={{ fontSize: 13, color: 'var(--mute, #9aa3b2)' }}>–</span>
      <input type="date" className="inp" style={{ width: 140, height: 34 }} value={v[1]} onChange={(e) => set([v[0], e.target.value])} aria-label={label + ' to'} />
    </span>
  );
  // compact pill: same height everywhere, one line, colour from the stage/status name
  const pill = (name: string, on: boolean, count: number | null, onClick: () => void, plain = false) => (
    <button key={name} type="button" onClick={onClick}
      style={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 999, border: '1px solid', fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', cursor: 'pointer', background: 'transparent',
        ...(plain ? (on ? { background: '#3b82f633', borderColor: '#3b82f6', color: '#fff' } : { borderColor: '#ffffff26', color: '#cbd5e1' }) : chipStyle(name, on)) }}>
      {plain ? null : <span style={{ width: 7, height: 7, borderRadius: 7, background: colorOf(name) }} />}
      <span>{name}</span>
      {count === null ? null : <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{count}</span>}
    </button>
  );
  const label = { fontSize: 12, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--mute, #9aa3b2)', paddingTop: 7 } as const;
  // one line per filter row; slides sideways if it does not fit (scrollbar hidden: .noscroll)
  const row = { display: 'flex', flexWrap: 'nowrap', gap: 8, alignItems: 'center', overflowX: 'auto', minWidth: 0 } as const;
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Submissions" sub="Every file sent to a lender and where it stands." />
      <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', rowGap: 12, columnGap: 16, padding: '14px 16px', marginBottom: 14, border: '1px solid #ffffff1a', borderRadius: 12, background: '#ffffff05' }}>
        <div style={label}>Stage now</div>
        <div className="noscroll" style={row}>
          {pill('All', !stF.length, null, () => setStF([]), true)}
          {stagesHere.map((k) => pill(C.stage(S, k).name, stF.includes(k), dated.filter((r: any) => r.d.stage === k && byStatus(r)).length, () => setStF(toggle(stF, k))))}
        </div>
        <div style={label}>Status</div>
        <div className="noscroll" style={row}>
          {pill('All', !subF.length, null, () => setSubF([]), true)}
          {SUB_ST.map((k) => pill(k, subF.includes(k), dated.filter((r: any) => r.s.status === k && byStage(r)).length, () => setSubF(toggle(subF, k))))}
        </div>
        <div style={label}>Dates</div>
        <div style={{ ...row, gap: 20, flexWrap: 'wrap', overflowX: 'visible' }}>
          {dateBox('Sent', sent, setSent)}
          {dateBox('Last update', upd, setUpd)}
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 13, color: 'var(--mute, #9aa3b2)' }}><b style={{ color: '#fff' }}>{all.length}</b> of {rows.length} shown</span>
            {any ? <button className="btn" style={{ height: 32 }} onClick={() => { setStF([]); setSubF([]); setSent(['', '']); setUpd(['', '']); }}>Clear filters</button> : null}
          </span>
        </div>
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th style={{ minWidth: 200 }}>Deal</th><th style={{ minWidth: 120 }}>Stage now</th><th style={{ minWidth: 150 }}>Lender</th><th style={{ minWidth: 130 }}>Sent</th><th style={{ minWidth: 140 }}>Status</th><th style={{ minWidth: 260 }}>Where it stands</th><th style={{ minWidth: 260 }}>Lender answer / decline reason</th></tr></thead>
          <tbody>
            {all.length ? pager(pg, all).items.map(({ d, s, x }: any) => (
              <tr key={d.id + s.id}>
                <td><Link href={`/deals/${encodeURIComponent(d.id)}`} className="t1">{d.business}</Link><div className="t2">{d.id} · {C.money(d.amount)}</div></td>
                <td>{C.stage(S, d.stage).name}</td>
                <td><b>{lname(s.lender)}</b></td>
                <td style={{ whiteSpace: 'nowrap', fontSize: 13, lineHeight: 1.5 }}><div>{fdate(s.date)}</div>{['Submitted', 'In review'].includes(s.status) ? <div className="mute">Waiting {Math.floor((Date.now() - s.date) / C.DAY)} days</div> : null}</td>
                <td>
                  <select key={s.status} className="inp" data-act="sub-status" data-id={d.id} data-s={s.id} aria-label="Status" defaultValue={s.status}>
                    {SUB_ST.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><SourceTag s={s} /><SentProof s={s} /></div>
                </td>
                {(() => <><td style={{ fontSize: 13, lineHeight: 1.45 }}>{x.d}</td><td style={{ fontSize: 13, lineHeight: 1.45, color: s.status === 'Declined' ? 'var(--bad, #c0392b)' : undefined }}>{x.e || <span className="mute">No answer yet</span>}</td></>)()}
              </tr>
            )) : <tr><td colSpan={7} className="empty">{rows.length ? 'No submissions match these filters.' : 'No submissions yet.'}</td></tr>}
          </tbody>
        </table>
        {pager(pg, all).bar}
      </div>
    </main>
  );
}
