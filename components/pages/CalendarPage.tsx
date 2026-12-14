'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';

const monthStart = (t = Date.now()) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };

// Calendar: month grid of tasks, callbacks, funding dates and clawback windows (original calEvents()).
export function CalendarPage() {
  const crm = useCrm();
  const [calM, setCalM] = useState(monthStart);
  const [sel, setSelState] = useState<string | null>(null);
  if (!crm) return <Loading />;
  const { h, c, ui } = crm;
  const calSel = sel ?? ui.getCalSel();
  // "+ Task on this day" uses the original handler, which reads the engine's selected day.
  const setSel = (v: string) => { ui.setCalSel(v); setSelState(v); };

  const m = new Date(calM), y = m.getFullYear(), mo = m.getMonth();
  const start = new Date(y, mo, 1 - new Date(y, mo, 1).getDay());
  const ev = h.calEvents(), today = h.localISO(Date.now());
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = h.localISO(d.getTime());
    return { d, k, es: ev.filter(e => e.day === k) };
  });
  const selEv = ev.filter(e => e.day === calSel);
  const nav = (v: number) => {
    if (v) setCalM(new Date(m.getFullYear(), m.getMonth() + v, 1).getTime());
    else { setCalM(monthStart()); setSel(h.localISO(Date.now())); }
  };
  const href = (hh: string) => { const mm = hh.match(/^deal-(.+)$/); return mm ? `/deals/${encodeURIComponent(mm[1])}` : '/' + hh; };

  return (
    <main className="view">
      <PageHead
        crumb="Work"
        title="Calendar"
        sub="Tasks, callbacks, funding dates and clawback windows by day."
        actions={<>
          <button className="btn" onClick={() => nav(-1)}>←</button>
          <b style={{ minWidth: 140, textAlign: 'center' }}>{m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b>
          <button className="btn" onClick={() => nav(1)}>→</button>
          <button className="btn" onClick={() => nav(0)}>Today</button>
        </>}
      />
      <div className="cal">
        {c.DAYN.map(d => <div key={d} className="dh">{d}</div>)}
        {cells.map(({ d, k, es }) => (
          <div key={k} className={'dc' + (d.getMonth() !== mo ? ' out' : '') + (k === today ? ' today' : '') + (k === calSel ? ' sel' : '')} onClick={() => setSel(k)}>
            <div className="n">{d.getDate()}</div>
            {es.slice(0, 3).map((e, i) => <div key={i} className={'ev ' + e.c}>{e.txt}</div>)}
            {es.length > 3 ? <div className="t2">+{es.length - 3} more</div> : null}
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="hd">
          <h2>{new Date(h.parseDay(calSel)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
          <button className="btn sm pri" data-act="cal-task">+ Task on this day</button>
        </div>
        <div className="list">
          {selEv.length ? selEv.map((e, i) => (
            <div key={i}><span className={'dot ' + e.c} /><div style={{ flex: 1 }}><Link className="t1" href={href(e.h)}>{e.txt}</Link><div className="t2">{e.kind}</div></div></div>
          )) : <p className="mute" style={{ margin: 0 }}>Nothing scheduled.</p>}
        </div>
      </div>
    </main>
  );
}
