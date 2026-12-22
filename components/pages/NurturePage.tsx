'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Nurture Sequence: merchants who had a funding offer but did not finish get a 14-day, 6-email follow-up.
// Emails are written by Claude, checked and approved here, sent through Gmail only after you approve them (Day 1 at once, the rest on their days)
// Replies are read and sorted automatically (server: lib/nurture/engine.ts).
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHead } from '@/components/crm/ui';

type Step = { step: number; day: number; purpose: string };
const OFFER_STEPS: Step[] = [
  { step: 1, day: 1, purpose: 'Remind them about their previous funding offer' },
  { step: 2, day: 3, purpose: 'Ask if they are still interested' },
  { step: 3, day: 5, purpose: 'Reconnect and discuss their funding opportunity' },
  { step: 4, day: 7, purpose: 'Ask if anything prevented them from moving forward' },
  { step: 5, day: 10, purpose: 'Offer help reviewing their options' },
  { step: 6, day: 14, purpose: 'Final friendly follow-up' },
];
const STMT_STEPS: Step[] = [
  { step: 1, day: 1, purpose: 'Check in and ask for their latest business bank statements' },
  { step: 2, day: 4, purpose: 'Short reminder: which statements and how to send them' },
  { step: 3, day: 8, purpose: 'Why fresh statements help: options can change month to month' },
  { step: 4, day: 11, purpose: 'Offer help: reply with a question or a good time to talk' },
  { step: 5, day: 15, purpose: 'Make it easy: just reply with the PDFs attached' },
  { step: 6, day: 18, purpose: 'A different, gentle angle' },
  { step: 7, day: 22, purpose: 'Ask if later is better timing' },
  { step: 8, day: 25, purpose: 'Last friendly note: the door stays open' },
];
const RENEW_STEPS: Step[] = [
  { step: 1, day: 1, purpose: 'Check in: they may qualify for a renewal or more working capital' },
  { step: 2, day: 3, purpose: 'What we need: latest 3-4 months of bank statements' },
  { step: 3, day: 6, purpose: 'Ask about their plans: growth, inventory, slow season' },
  { step: 4, day: 10, purpose: 'Offer a quick call at a time that suits them' },
  { step: 5, day: 14, purpose: 'Last friendly note: the door stays open' },
];
const STAGE_STEPS: Record<string, Step[]> = {
  stage_docs: Array.from({ length: 7 }, (_, i) => ({ step: i + 1, day: i + 1, purpose: ['Request missing documents', 'Reminder: which documents and how to send', 'Why we need these documents', 'Just reply with the PDFs', 'Can I help with the documents?', 'Anything in the way?', 'Last reminder'][i] })),
  stage_ona: Array.from({ length: 7 }, (_, i) => ({ step: i + 1, day: i + 1, purpose: ['Following up on your offer', 'What would make it work?', 'Other options for you', 'Quick call?', 'Is later better?', 'Any questions?', 'The door stays open'][i] })),
  stage_review: [{ step: 1, day: 1, purpose: 'Your file is being reviewed' }],
  stage_accepted: [{ step: 1, day: 1, purpose: 'Congratulations: get ready for the agreement' }],
  stage_funded: [{ step: 1, day: 1, purpose: 'Congratulations on your funding' }, { step: 2, day: 7, purpose: 'One-week check-in' }, { step: 3, day: 30, purpose: '30-day check-in' }, { step: 4, day: 60, purpose: '60-day check-in' }, { step: 5, day: 90, purpose: '90-day check-in: future needs' }],
};
const PIPE_COLORS = ['var(--acc)', 'var(--good)', '#6366f1', '#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#f97316'];

const FILTERS: [string, string, (m: any) => boolean][] = [
  ['all', 'All', (m) => m.status !== 'excluded'],
  ['not_started', 'Not Started', (m) => m.status === 'not_started'],
  ['drafts_ready', 'Draft Ready', (m) => m.status === 'drafts_ready'],
  ['active', 'Active', (m) => m.status === 'active'],
  ['replied', 'Replied', (m) => !!m.last_reply_at || ['replied', 'interested', 'negotiating', 'ready'].includes(m.status)],
  ['paused', 'Paused', (m) => ['paused', 'follow_up'].includes(m.status)],
  ['completed', 'Completed', (m) => ['completed', 'stopped', 'opted_out', 'no_response'].includes(m.status)],
  ['excluded', 'Excluded', (m) => m.status === 'excluded'],
];
const LABEL: Record<string, [string, string]> = {
  not_started: ['Not started', ''], drafts_ready: ['Drafts ready', 'b-acc'], active: ['Active', 'b-good'], replied: ['Replied: review', 'b-warn'],
  interested: ['Interested', 'b-good'], negotiating: ['Negotiating', 'b-warn'], ready: ['Ready to proceed', 'b-good'], follow_up: ['Follow up later', ''],
  paused: ['Paused', ''], no_response: ['No response', ''], completed: ['Completed', ''], stopped: ['Stopped', 'b-bad'], opted_out: ['Opted out', 'b-bad'], excluded: ['Excluded', ''],
};
const money = (n: any) => (n ? '$' + Math.round(+n).toLocaleString('en-US') : '—');
const day = (t: any) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) : '—');
const when = (t: any) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const Badge = ({ s }: { s: string }) => { const [l, c] = LABEL[s] || [s, '']; return <span className={'badge ' + c}>{l}</span>; };

async function call(action: string, extra: any = {}) {
  const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}

export function NurturePage({ seq }: { seq: 'offer' | 'statements' | 'renewal' | 'stages' }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const f = 'all';
  const [grp, setGrp] = useState(() => typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('grp') || '' : '');
  const [app, setApp] = useState<string | null>(null);
  const ST = seq === 'statements', RN = seq === 'renewal', SG = seq === 'stages';
  const STAGE_NAMES: Record<string, string> = { stage_docs: 'Missing Bank Statements', stage_ona: 'Offer Not Accepted', stage_review: 'In Underwriting', stage_accepted: 'Offer Accepted', stage_funded: 'Funded' };
  const stageName = grp && SG ? STAGE_NAMES[grp] || '' : '';
  const inSeq = useCallback((m: any) => (SG ? /^stage_/.test(m.sequence || '') && (!grp || m.sequence === grp) : (m.sequence || 'offer') === seq && (!ST || !grp || m.segment === grp)), [seq, ST, SG, grp]);
  const [q, setQ] = useState('');
  const pg = usePager();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string>('');

  const load = useCallback(async () => {
    const r = await fetch('/api/nurture', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j?.error || `Error ${r.status}`); return; }
    setErr(''); setData(j);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const [stepFilter, setStepFilter] = useState<number | null>(null);
  const [tplOpen, setTplOpen] = useState<number | null>(null);
  const [wfTab, setWfTab] = useState<'builder' | 'settings' | 'history' | 'logs'>('builder');
  const steps: Step[] = ST ? STMT_STEPS : RN ? RENEW_STEPS : SG ? (grp ? STAGE_STEPS[grp] || [] : []) : OFFER_STEPS;

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setMsg('');
    try { const m = await fn(); if (m) setMsg(m); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };
  const list = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    const flt = FILTERS.find((x) => x[0] === f)![2];
    const t = q.trim().toLowerCase();
    let out = ms.filter(flt).filter((m) => !t || [m.business, m.contact_name, m.email, m.lender].some((v) => String(v || '').toLowerCase().includes(t)));
    if (stepFilter !== null) {
      if (stepFilter === 0) out = out.filter((m) => (m.current_step ?? 0) === 0 && m.status !== 'excluded');
      else out = out.filter((m) => (m.current_step === stepFilter || m.next_step === stepFilter));
    }
    return out;
  }, [data, f, q, inSeq, stepFilter]);
  const ids = [...sel];
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // long jobs run in small batches so progress shows
  const generateMany = (todo: string[]) => run('generate', async () => {
    let ok = 0, bad = 0;
    for (let i = 0; i < todo.length; i += 6) {
      setBusy(`Writing emails… ${Math.min(i + 6, todo.length)} of ${todo.length}`);
      const r = await call('generate', { ids: todo.slice(i, i + 6) });
      ok += r.results.filter((x: any) => x.ok).length; bad += r.results.filter((x: any) => !x.ok).length;
      await load();
    }
    return `Emails written for ${ok} merchant${ok === 1 ? '' : 's'}${bad ? `, ${bad} skipped` : ''}. Open a merchant to read and approve them.`;
  });

  const s = data?.stats?.[seq];
  const notStarted = (data?.merchants || []).filter(inSeq).filter((m: any) => m.status === 'not_started').map((m: any) => m.id);
  const nEmails = ST ? 8 : RN ? 5 : 6;
  const seqCount = (k: string) => (data?.merchants || []).filter((m: any) => m.sequence === k && !['excluded', 'completed', 'stopped'].includes(m.status)).length;
  const segCount = (g: string) => (data?.merchants || []).filter((m: any) => m.sequence === 'statements' && m.segment === g && m.status !== 'excluded').length;
  const B = (label: string, onClick: () => void, pri = false) => <button className={'btn sm' + (pri ? ' pri' : '')} disabled={!!busy || !sel.size} onClick={onClick}>{label}</button>;

  const stepCounts = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq).filter((m: any) => m.status !== 'excluded');
    const counts: Record<number, { waiting: number; active: number; sent: number; replied: number }> = {};
    for (const st of steps) counts[st.step] = { waiting: 0, active: 0, sent: 0, replied: 0 };
    counts[0] = { waiting: 0, active: 0, sent: 0, replied: 0 };
    for (const m of ms) {
      const cs = m.current_step ?? 0;
      const ns = m.next_step ?? null;
      if (['completed', 'stopped', 'opted_out', 'no_response'].includes(m.status)) {
        if (counts[cs]) counts[cs].sent++;
      } else if (m.last_reply_at) {
        if (counts[cs]) counts[cs].replied++;
      } else if (cs > 0) {
        if (ns && counts[ns]) counts[ns].active++;
        else if (counts[cs]) counts[cs].sent++;
      } else {
        counts[0].waiting++;
      }
    }
    return counts;
  }, [data, inSeq, steps]);

  const leadsPerStep = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq).filter((m: any) => m.status !== 'excluded');
    const map: Record<number, any[]> = { 0: [] };
    for (const st of steps) map[st.step] = [];
    for (const m of ms) {
      const cs = m.current_step ?? 0;
      if (map[cs]) map[cs].push(m);
      else if (map[0]) map[0].push(m);
    }
    return map;
  }, [data, inSeq, steps]);

  const allInSeq = useMemo(() => (data?.merchants || []).filter(inSeq), [data, inSeq]);
  const sentEmails = useMemo(() => {
    const logs: any[] = [];
    for (const m of allInSeq) {
      if (m.sent && m.sent > 0) {
        for (let s = 1; s <= m.sent; s++) {
          logs.push({ business: m.business, email: m.email, step: s, status: 'sent', id: m.id });
        }
      }
    }
    return logs;
  }, [allInSeq]);

  const removeFromSeq = async (mid: string, biz: string) => {
    if (!confirm(`Remove ${biz} from this sequence? Unsent emails are cancelled.`)) return;
    await run('Removing…', async () => { await call('stop', { ids: [mid] }); return `${biz} removed from sequence.`; });
  };

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb={<><Link href="/nurture">Nurture Sequence</Link> / {SG ? (stageName || 'Stage emails') : ST ? 'Get bank statements' : RN ? 'Renewal follow-up' : 'Offer follow-up'}</>} title={SG ? (stageName || 'Stage emails (5 automations)') : ST ? 'Get bank statements (4 weeks)' : RN ? 'Renewal follow-up (14 days)' : 'Offer follow-up (14 days)'}
        sub={SG ? 'Deals are added by themselves when they reach a stage, with their emails already written. NOTHING is sent until you open a merchant and press Approve. Missing Bank Statements and Offer Not Accepted: 1 email a weekday for 7 days. Under review and Offer Accepted: 1 email. Funded: days 1, 7, 30, 60, 90. Stops when the deal moves to another stage, documents arrive, a reply comes in or they opt out.'
          : ST ? 'Get bank statements: 8 emails over 4 weeks (max 2 a week, weekdays) for 7 groups. Stops on reply, statements or opt-out.'
          : RN ? 'Funded merchants who reached their renewal date (50% of the term) are added here by themselves. 5 emails over 14 days. Nothing is sent until you press Approve. Stops on reply, renewal or opt-out.'
          : '14-day email follow-up for merchants who had an offer but did not fund. Gmail replies are read automatically.'}
        actions={SG ? <button className="btn sm" disabled={!!busy} onClick={() => run('Checking stages…', async () => {
          const r = await call('import', { sequence: 'stages' });
          return `Checked: ${r.added} added${r.stopped ? `, ${r.stopped} stopped (deal moved on)` : ''}, ${r.skipped.length} skipped${r.skipped.length ? ': ' + r.skipped.slice(0, 5).map((x: any) => `${x.code} (${x.why})`).join('; ') : ''}. Nothing was sent.`;
        })}>Check for new deals</button> : RN ? <button className="btn sm" disabled={!!busy} onClick={() => run('Checking renewals…', async () => {
          const p = await call('import', { sequence: 'renewal', dryRun: true });
          const skip = p.list.filter((x: any) => x.status === 'skip');
          const info = `${p.eligible} to add, ${p.already} already here, ${skip.length} skipped${skip.length ? ': ' + skip.slice(0, 5).map((x: any) => `${x.business} (${x.why})`).join('; ') : ''}.`;
          if (!p.eligible) return 'Renewals checked: ' + info;
          if (!confirm(`Add ${p.eligible} renewal-eligible merchant${p.eligible === 1 ? '' : 's'}? Nothing is sent.\n\n${info}`)) return 'Nothing added. ' + info;
          const r = await call('import', { sequence: 'renewal' }); return `Added ${r.added}. ${info}`;
        })}>Check for renewals</button> : <button className="btn sm" disabled={!!busy} onClick={() => run('Reading the sheet…', async () => {
          if (ST) { const r = await call('import', { sequence: 'statements' }); return `Lists read: ${r.people} people (${r.added} new, ${r.updated} updated, ${r.excluded} excluded, ${r.alreadyInOfferSequence} already in the offer sequence).`; }
          const r = await call('import'); return `Sheet read: ${r.people} people (${r.added} new, ${r.updated} updated).`;
        })}>{ST ? 'Load the 8 groups' : 'Load from Sheets'}</button>} />

      <div style={{ marginBottom: 12 }}><Link className="btn sm" href="/nurture">← All automations</Link></div>

      {err ? <div className="alert warn" role="alert"><div><b>Nurture Sequence is not ready.</b> <span>{err}</span></div></div> : null}

      {data ? <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>
          {[['Eligible Merchants', s.eligible, ''], ['Emails Sent', s.sent, ''], ['Replies Received', s.replies, ''], ['Positive Replies', s.positive, 'var(--good)'], ['Negative Replies', s.negative, 'var(--bad)']]
            .map(([a, b, c]) => <div key={a} className="card" style={{ padding: '10px 14px', margin: 0 }}><div className="mute" style={{ fontSize: 12 }}>{a}</div><b style={{ fontSize: 24, color: c || undefined }}>{b ?? 0}</b></div>)}
        </div>


        {/* GHL-Style Workflow Builder with Tabs */}
        {steps.length > 0 && (
          <div className="card" style={{ margin: '0 0 16px', padding: 0, overflow: 'hidden' }}>
            {/* Tab bar */}
            <div style={{ display: 'flex', borderBottom: '2px solid var(--line)', background: 'var(--panel)' }}>
              {([['builder', 'Builder'], ['settings', 'Settings'], ['history', 'Enrollment History'], ['logs', 'Execution Logs']] as const).map(([k, label]) => (
                <button key={k} onClick={() => setWfTab(k)} style={{ padding: '10px 20px', fontSize: 14, fontWeight: wfTab === k ? 700 : 500, border: 'none', borderBottom: wfTab === k ? '2px solid var(--acc)' : '2px solid transparent', marginBottom: -2, background: 'transparent', cursor: 'pointer', color: wfTab === k ? 'var(--acc)' : 'var(--fg)', transition: 'color .15s' }}>{label}</button>
              ))}
            </div>

            {/* Builder tab */}
            {wfTab === 'builder' && (
              <div style={{ padding: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                  <span className="mute" style={{ fontSize: 13 }}>{steps.length} step{steps.length === 1 ? '' : 's'} · {SG && grp ? (STAGE_STEPS[grp]?.[0]?.day === 1 && STAGE_STEPS[grp]?.length > 1 && STAGE_STEPS[grp]?.[1]?.day === 2 ? 'daily, weekdays' : '') : ST ? '4 weeks' : `${steps[steps.length - 1].day} days`} · Drip mode</span>
                  {stepFilter !== null && <button className="btn sm ghost" onClick={() => setStepFilter(null)} style={{ fontSize: 12 }}>Show all</button>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0 }}>
                  {/* Trigger node */}
                  <div onClick={() => setStepFilter(stepFilter === 0 ? null : 0)}
                    style={{ cursor: 'pointer', width: '100%', maxWidth: 440, padding: '12px 16px', borderRadius: 10, border: stepFilter === 0 ? '2px solid var(--acc)' : '2px solid var(--line)', background: stepFilter === 0 ? 'var(--accsoft)' : 'var(--panel)', display: 'flex', alignItems: 'center', gap: 12, transition: 'all .15s' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 8, background: '#6366f1', color: '#fff', fontSize: 16, flexShrink: 0 }}>⚡</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>Add Trigger</div>
                      <div className="mute" style={{ fontSize: 12 }}>Merchant enrolled into sequence</div>
                    </div>
                    <span style={{ background: 'var(--line)', borderRadius: 10, padding: '2px 10px', fontSize: 12, fontWeight: 600 }}>{stepCounts[0]?.waiting ?? 0} people</span>
                  </div>

                  {steps.map((st, i) => {
                    const c = stepCounts[st.step];
                    const total = (c?.waiting ?? 0) + (c?.active ?? 0) + (c?.sent ?? 0) + (c?.replied ?? 0);
                    const isActive = stepFilter === st.step;
                    const isOpen = tplOpen === st.step;
                    const waitDays = i > 0 ? st.day - steps[i - 1].day : st.day > 1 ? st.day - 1 : 0;
                    const leads = leadsPerStep[st.step] || [];
                    return (<div key={st.step} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                      {/* Connector line */}
                      <div style={{ width: 2, height: 12, background: 'var(--line)' }} />

                      {/* Wait node */}
                      {waitDays > 0 && (<>
                        <div style={{ width: '100%', maxWidth: 440, padding: '8px 16px', borderRadius: 8, border: '2px dashed var(--line)', background: 'var(--panel)', display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 6, background: '#f59e0b', color: '#fff', fontSize: 13, flexShrink: 0 }}>⏰</span>
                          <span style={{ fontWeight: 600, fontSize: 13 }}>Wait {waitDays} day{waitDays === 1 ? '' : 's'}</span>
                          <span className="mute" style={{ fontSize: 12 }}>· Drip</span>
                        </div>
                        <div style={{ width: 2, height: 8, background: 'var(--line)' }} />
                      </>)}

                      {/* People count badge on connector */}
                      {total > 0 && (<>
                        <div style={{ background: PIPE_COLORS[i % PIPE_COLORS.length], color: '#fff', fontSize: 11, fontWeight: 700, borderRadius: 10, padding: '1px 10px', lineHeight: '18px', minWidth: 28, textAlign: 'center' }}>{total} {total === 1 ? 'person' : 'people'}</div>
                        <div style={{ width: 2, height: 6, background: 'var(--line)' }} />
                      </>)}

                      {/* Arrow */}
                      <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '6px solid var(--line)' }} />

                      {/* Email step node */}
                      <div style={{ width: '100%', maxWidth: 440, borderRadius: 10, border: isActive ? '2px solid var(--acc)' : '2px solid var(--line)', background: isActive ? 'var(--accsoft)' : 'var(--bg)', overflow: 'hidden', transition: 'all .15s' }}>
                        <div onClick={() => { setStepFilter(isActive ? null : st.step); setTplOpen(isOpen ? null : st.step); }}
                          style={{ cursor: 'pointer', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 8, background: PIPE_COLORS[i % PIPE_COLORS.length], color: '#fff', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>✉</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14 }}>Email {st.step} — Day {st.day}</div>
                            <div className="mute" style={{ fontSize: 12 }}>{st.purpose}</div>
                          </div>
                          {c?.replied ? <span style={{ fontSize: 11, background: 'var(--warn)', color: '#fff', borderRadius: 10, padding: '1px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{c.replied} replied</span> : null}
                          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ flexShrink: 0, opacity: .4, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><path d="M4 6l4 4 4-4" /></svg>
                        </div>
                        {isOpen && (
                          <div style={{ borderTop: '1px solid var(--line)' }}>
                            <div style={{ padding: '10px 16px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                              <div style={{ background: 'var(--panel)', borderRadius: 6, padding: '6px 10px' }}>
                                <div className="mute" style={{ fontSize: 11 }}>Waiting</div>
                                <b style={{ fontSize: 15 }}>{c?.waiting ?? 0}</b>
                              </div>
                              <div style={{ background: 'var(--panel)', borderRadius: 6, padding: '6px 10px' }}>
                                <div className="mute" style={{ fontSize: 11 }}>Active</div>
                                <b style={{ fontSize: 15 }}>{c?.active ?? 0}</b>
                              </div>
                              <div style={{ background: 'var(--panel)', borderRadius: 6, padding: '6px 10px' }}>
                                <div className="mute" style={{ fontSize: 11 }}>Sent</div>
                                <b style={{ fontSize: 15 }}>{c?.sent ?? 0}</b>
                              </div>
                            </div>
                            {/* Leads at this step */}
                            {leads.length > 0 && (
                              <div style={{ padding: '0 16px 12px' }}>
                                <div className="mute" style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Leads at this step</div>
                                <div style={{ display: 'grid', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                                  {leads.map((ld: any) => (
                                    <div key={ld.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'var(--panel)', borderRadius: 6, fontSize: 13 }}>
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <span style={{ fontWeight: 600 }}>{ld.business}</span>
                                        <span className="mute" style={{ marginLeft: 6 }}>{ld.email}</span>
                                      </div>
                                      <Badge s={ld.status} />
                                      <button className="btn sm ghost" style={{ fontSize: 11, padding: '2px 8px', color: 'var(--bad)' }} onClick={(e) => { e.stopPropagation(); removeFromSeq(ld.id, ld.business); }}>Remove</button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {leads.length === 0 && (
                              <div style={{ padding: '0 16px 12px' }}>
                                <div className="mute" style={{ fontSize: 13 }}>No leads at this step right now.</div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>);
                  })}

                  {/* END node */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{ width: 2, height: 16, background: 'var(--line)' }} />
                    <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '6px solid var(--line)' }} />
                    <div style={{ width: '100%', maxWidth: 440, padding: '8px 16px', borderRadius: 10, border: '2px solid var(--line)', background: 'var(--panel)', display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 6, background: 'var(--bad)', color: '#fff', fontSize: 13 }}>✓</span>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>End Sequence</span>
                      <span className="mute" style={{ fontSize: 12 }}>· {allInSeq.filter((m: any) => ['completed', 'stopped', 'opted_out', 'no_response'].includes(m.status)).length} completed</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Settings tab */}
            {wfTab === 'settings' && (
              <div style={{ padding: 20 }}>
                <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 600 }}>Sequence Settings</h3>
                <div style={{ display: 'grid', gap: 12, maxWidth: 500 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Sequence name</span>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{SG ? (stageName || 'Stage emails') : ST ? 'Get bank statements' : RN ? 'Renewal follow-up' : 'Offer follow-up'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Total steps</span>
                    <span style={{ fontWeight: 600 }}>{steps.length} emails</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Duration</span>
                    <span style={{ fontWeight: 600 }}>{steps.length > 0 ? `${steps[steps.length - 1].day} days` : '—'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Drip mode</span>
                    <span style={{ fontWeight: 600 }}>Enabled — emails are spaced over the schedule</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Stop triggers</span>
                    <span style={{ fontSize: 13 }}>Reply received, opt-out, {SG ? 'deal moves to another stage, documents arrive' : RN ? 'renewal completed' : ST ? 'statements received' : 'merchant funds'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Sending</span>
                    <span style={{ fontSize: 13 }}>Nothing sent until Approve is pressed. {ST ? 'Max 2 a week, weekdays only.' : SG ? 'Weekdays only.' : 'Sent on schedule after Day 1 approval.'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                    <span className="mute" style={{ fontSize: 13 }}>Enrolled</span>
                    <span style={{ fontWeight: 600 }}>{allInSeq.length} merchants</span>
                  </div>
                </div>
              </div>
            )}

            {/* Enrollment History tab */}
            {wfTab === 'history' && (
              <div style={{ padding: 20 }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 600 }}>Enrollment History</h3>
                <div className="tw">
                  <table className="stack" style={{ width: '100%' }}>
                    <thead><tr><th>Business</th><th>Email</th><th>Status</th><th>Step</th><th>Enrolled</th><th>Action</th></tr></thead>
                    <tbody>
                      {allInSeq.length === 0 && <tr><td colSpan={6}><span className="mute">No merchants enrolled yet.</span></td></tr>}
                      {allInSeq.slice(0, 50).map((m: any) => (
                        <tr key={m.id}>
                          <td className="t1">{m.business}</td>
                          <td className="t2">{m.email}</td>
                          <td><Badge s={m.status} /></td>
                          <td style={{ whiteSpace: 'nowrap' }}>{m.current_step ? <span className="mute" style={{ fontSize: 12 }}>{m.sent || m.current_step} of {m.emails || nEmails}</span> : <span className="mute" style={{ fontSize: 12 }}>—</span>}</td>
                          <td className="t2">{day(m.created_at || m.enrolled_at)}</td>
                          <td>{!['completed', 'stopped', 'opted_out'].includes(m.status) ? <button className="btn sm ghost" style={{ fontSize: 11, color: 'var(--bad)' }} onClick={() => removeFromSeq(m.id, m.business)}>Remove</button> : <span className="mute" style={{ fontSize: 11 }}>Done</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {allInSeq.length > 50 && <p className="mute" style={{ padding: 8, fontSize: 13 }}>Showing 50 of {allInSeq.length}. Use the table below to see all.</p>}
                </div>
              </div>
            )}

            {/* Execution Logs tab */}
            {wfTab === 'logs' && (
              <div style={{ padding: 20 }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 600 }}>Execution Logs</h3>
                <div className="tw">
                  <table className="stack" style={{ width: '100%' }}>
                    <thead><tr><th>Business</th><th>Email</th><th>Step</th><th>Status</th><th>Current Step</th><th>Last Sent</th></tr></thead>
                    <tbody>
                      {allInSeq.filter((m: any) => m.sent > 0 || m.current_step > 0).length === 0 && <tr><td colSpan={6}><span className="mute">No emails have been executed yet.</span></td></tr>}
                      {allInSeq.filter((m: any) => m.sent > 0 || m.current_step > 0).map((m: any) => (
                        <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(m.id)}>
                          <td className="t1">{m.business}</td>
                          <td className="t2">{m.email}</td>
                          <td><span className="mute" style={{ fontSize: 12 }}>{m.sent || 0} of {m.emails || nEmails} sent</span></td>
                          <td><Badge s={m.status} /></td>
                          <td style={{ whiteSpace: 'nowrap' }}><span style={{ background: PIPE_COLORS[(m.current_step || 1) - 1] || 'var(--line)', color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: 11, fontWeight: 700 }}>Step {m.current_step || 0}</span></td>
                          <td className="t2">{when(m.last_sent_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {SG ? <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className={'btn sm' + (!grp ? ' pri' : '')} onClick={() => setGrp('')}>All</button>
          {(data.stageSeqs || []).map((g: any) => <button key={g.key} className={'btn sm' + (grp === g.key ? ' pri' : '')} onClick={() => setGrp(g.key)}>{g.name} ({seqCount(g.key)})</button>)}
        </div> : null}
        {ST ? <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className={'btn sm' + (!grp ? ' pri' : '')} onClick={() => setGrp('')}>All groups</button>
          {(data.segments || []).map((g: string) => <button key={g} className={'btn sm' + (grp === g ? ' pri' : '')} onClick={() => setGrp(g)}>{g} ({segCount(g)})</button>)}
        </div> : null}
        {ST ? <div className="row" style={{ gap: 6, marginBottom: 10, alignItems: 'center' }}>
          <label className="mute" htmlFor="appurl" style={{ whiteSpace: 'nowrap' }}>Application link in emails</label>
          <input id="appurl" className="srch" style={{ flex: 1, maxWidth: 520 }} placeholder="https://… (empty = the email asks them to reply for the application)" value={app ?? data.settings?.application_url ?? ''} onChange={(e) => setApp(e.target.value)} />
          <button className="btn sm" disabled={!!busy || app === null} onClick={() => run('Saving…', async () => { await call('settings', { application_url: app }); setApp(null); return 'Application link saved. New emails will use it.'; })}>Save link</button>
        </div> : null}

        {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 10 }}><span>{busy ? <><Spin />{busy.length > 12 ? busy : 'Working…'}</> : msg}</span></div> : null}

        <div className="row" style={{ gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <div className="srch" style={{ flex: 1, maxWidth: 'none', position: 'relative' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input placeholder="Search by business, contact, email or lender" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search merchants" />
          </div>
          <span className="mute" style={{ whiteSpace: 'nowrap' }}>{sel.size ? `${sel.size} selected` : `${list.length} shown`}</span>
          {SG ? null : <button className="btn sm pri" disabled={!!busy || (!sel.size && !notStarted.length)} onClick={() => {
            if (sel.size) return generateMany(ids);
            if (confirm(`Write ${nEmails} emails each for all ${notStarted.length} not-started merchants with Claude? Nothing is sent.`)) generateMany(notStarted);
          }}>Generate emails{sel.size ? '' : ` (${notStarted.length})`}</button>}
          {B('Make Gmail drafts', () => run('Making Gmail drafts…', async () => { const r = await call('drafts', { ids }); const ok = r.results.filter((x: any) => x.ok).length; const bad = r.results.find((x: any) => !x.ok); return `Gmail drafts made for ${ok} merchant${ok === 1 ? '' : 's'}.${bad ? ' Skipped: ' + bad.error : ''}`; }))}
          {B('Pause', () => run('Pausing…', async () => { await call('pause', { ids }); return 'Paused.'; }))}
          {B('Resume', () => run('Resuming…', async () => { await call('resume', { ids }); return 'Resumed.'; }))}
          {B('Stop', () => { if (confirm(`Stop the sequence for ${sel.size} merchant${sel.size === 1 ? '' : 's'}? Unsent emails are cancelled.`)) run('Stopping…', async () => { await call('stop', { ids }); return 'Stopped.'; }); })}
          {sel.size ? <button className="btn sm ghost" onClick={() => setSel(new Set())}>Clear</button> : null}
        </div>

        <div className="tw">
          <table className="stack" style={{ width: '100%' }}>
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all" checked={!!list.length && list.every((m) => sel.has(m.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((m) => m.id)) : new Set())} /></th>
              <th>Business</th><th>Contact / Email</th>{ST || SG ? <><th>{SG ? 'Sequence' : 'Group'}</th><th>From</th></> : <><th>{RN ? 'Lender' : 'Previous lender'}</th><th className="num">{RN ? 'Funded' : 'Previous offer'}</th></>}<th>Deal ID</th><th>Step</th><th>Status</th><th>Next action</th>
            </tr></thead>
            <tbody>
              {pager(pg, list).items.map((m) => (
                <tr key={m.id} style={{ cursor: 'pointer', background: open === m.id ? 'var(--accsoft)' : undefined }} onClick={() => setOpen(m.id)}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${m.business}`} checked={sel.has(m.id)} onChange={() => toggle(m.id)} /></td>
                  <td className="t1">{m.business}</td>
                  <td><div>{m.contact_name || '—'}</div><div className="t2">{m.email}</div></td>
                  {ST || SG ? <><td><span className="badge">{m.segment}</span></td><td className="t2">{m.extra?.from || '—'}</td></> : <><td>{m.lender || '—'}</td>
                  <td className="num">{money(m.offer_amount)}</td></>}
                  <td style={{ whiteSpace: 'nowrap' }}>{m.deal_code ? <Link href={`/deals/${m.deal_code}`} onClick={(e) => e.stopPropagation()}>{m.deal_code}</Link> : <span className="mute">—</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{m.current_step ? <span className="mute" style={{ fontSize: 12 }}>{m.sent} of {m.emails || nEmails}</span> : <span className="mute" style={{ fontSize: 12 }}>—</span>}</td>
                  <td><Badge s={m.status} /></td>
                  <td style={{ minWidth: 260, maxWidth: 420 }}><span className="t2">{m.next_action || (m.status === 'not_started' ? 'Generate the emails' : m.excluded_reason || '')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {pager(pg, list).bar}
          {!list.length ? <p className="mute" style={{ padding: 12 }}>{(data.merchants || []).some(inSeq) ? 'No merchants match.' : SG ? 'No deals yet. They are added by themselves when a deal reaches one of these stages, or press “Check for new deals”.' : RN ? 'No merchants yet. They are added by themselves when a funding reaches its renewal date, or press “Check for renewals”.' : `No merchants yet. Press “${ST ? 'Load the 8 groups' : 'Load from Sheets'}”.`}</p> : null}
        </div>
      </> : !err ? <div aria-busy="true">
        <div className="loadbox"><span className="spinner lg" /><b>Loading merchants…</b><span className="mute">Reading the list, emails and replies</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 62 }} />)}</div>
        <div style={{ display: 'grid', gap: 8 }}>{Array.from({ length: 8 }, (_, i) => <div key={i} className="skel" style={{ height: 40 }} />)}</div>
      </div> : null}

      {open ? <Detail id={open} onClose={() => setOpen('')} onChange={load} /> : null}
    </main>
  );
}

function Detail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [note, setNote] = useState('');
  const [w, setW] = useState('');
  const load = useCallback(async () => {
    const r = await fetch(`/api/nurture/merchant?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    const j = await r.json(); setD(r.ok ? j : { error: j?.error });
  }, [id]);
  useEffect(() => { setD(null); setEdit(null); setNote(''); load(); }, [load]);
  const act = async (fn: () => Promise<any>, done: string, k = 'x') => { setW(k); setNote(''); try { await fn(); setNote(done); await load(); onChange(); } catch (e) { setNote('Error: ' + (e as Error).message); } finally { setW(''); } };
  const noteBox = note ? <div className="alert acc" role="status" style={{ margin: '8px 0' }}><span>{note}</span></div> : null;
  const m = d?.merchant;
  const a = m?.extra?.analysis;
  const sent = (d?.emails || []).filter((e: any) => e.status === 'sent');
  const nextE = (d?.emails || []).find((e: any) => e.status === 'approved');
  const STm = m?.sequence === 'statements', RNm = m?.sequence === 'renewal', SGm = /^stage_/.test(m?.sequence || '');
  const total = SGm ? (d?.emails || []).length : STm ? 8 : RNm ? 5 : 6;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.35)', display: 'flex', justifyContent: 'flex-end' }} onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} style={{ width: 'min(760px,100%)', height: '100%', overflow: 'auto', background: 'var(--bg)', borderLeft: '1px solid var(--line)', padding: 18 }}>
        {!d ? <div className="loadbox"><span className="spinner lg" /><b>Loading merchant…</b></div> : d.error ? <p>{d.error}</p> : <>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}><h2 style={{ margin: 0 }}>{m.business}</h2><div className="mute">{m.contact_name || 'No contact name'} · {m.email}{m.phone ? ' · ' + m.phone : ''}</div></div>
            <button className="btn sm" onClick={onClose}>Close</button>
          </div>
          {noteBox}

          <div className="card" style={{ marginTop: 12, borderColor: 'var(--acc)' }}>
            <small className="mute">CURRENT STATUS · NEXT ACTION</small>
            <div style={{ fontSize: 17, fontWeight: 600, marginTop: 2 }}>{m.next_action || (m.status === 'not_started' ? 'Generate the emails' : '—')}</div>
            <div className="row" style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
              <Badge s={m.status} />{m.reply_category ? <span className="badge">{m.reply_category}</span> : null}
              {m.follow_up_at ? <span className="badge">Follow up {day(m.follow_up_at)}</span> : null}
              {m.excluded_reason ? <span className="badge b-bad">{m.excluded_reason}</span> : null}
            </div>
          </div>

          <div className="grid g2" style={{ marginTop: 12 }}>
            <div className="card"><h3 style={{ marginTop: 0 }}>{SGm ? `Stage emails: ${m.segment}` : STm ? `Group: ${m.segment}` : RNm ? `Funding ${m.extra?.fundingCode || ''} · renewal eligible ${m.extra?.renewalDate || ''}` : 'Previous offer'}</h3>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: '6px 10px', fontSize: 14 }}>
                <dt className="mute">Deal</dt><dd>{d.deal ? <Link href={`/deals/${d.deal.code}`}>{d.deal.code}</Link> : 'Not in the CRM'}{d.deal ? ` · ${d.deal.stage}` : ''}</dd>
                <dt className="mute">Previous lender</dt><dd>{m.lender || '—'}</dd>
                <dt className="mute">Previous offer</dt><dd>{money(m.offer_amount)} {m.offer_date ? `· ${day(m.offer_date)}` : ''}</dd>
                {STm || SGm ? <><dt className="mute">From</dt><dd>{m.extra?.from || '—'}</dd></> : null}
                <dt className="mute">Sheet status</dt><dd>{m.extra?.declineType || m.extra?.sheetStatus || '—'}</dd>
                <dt className="mute">Recovery</dt><dd>{m.extra?.recovery || '—'}</dd>
              </dl>
            </div>
            <div className="card"><h3 style={{ marginTop: 0 }}>Nurture status</h3>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: '6px 10px', fontSize: 14 }}>
                <dt className="mute">Sequence day</dt><dd>{sent.length ? `Day ${sent[sent.length - 1].day}` : 'Not started'}</dd>
                <dt className="mute">Emails sent</dt><dd>{sent.length} of {total} ({total - sent.length} left)</dd>
                <dt className="mute">Last email</dt><dd>{when(sent[sent.length - 1]?.sent_at)}</dd>
                <dt className="mute">Next scheduled</dt><dd>{nextE ? `${when(nextE.scheduled_for)} (email ${nextE.step})` : '—'}</dd>
                <dt className="mute">Last reply</dt><dd>{when(m.last_reply_at)}</dd>
              </dl>
            </div>
          </div>

          <div className="card" style={{ marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>✦ Latest AI reply summary</h3>
            <p style={{ margin: 0 }}>{m.ai_summary || <span className="mute">Written when the emails are generated, and updated after every reply.</span>}</p>
            {a ? <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {[['Interested', a.interested], ['Asks about old offer', a.asksPreviousOffer], ['Wants different terms', a.wantsDifferentTerms], ['Needs info', a.needsInfo], ['Ready', a.ready], ['Declined', a.declined]]
                .filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => <span key={k as string} className={'badge ' + (v ? 'b-acc' : '')}>{k}: {v ? 'yes' : 'no'}</span>)}
            </div> : null}
            {a?.explanation ? <p className="mute" style={{ margin: '6px 0 0', fontSize: 13 }}>{a.explanation}</p> : null}
          </div>

          <div className="card" style={{ marginTop: 12 }}>
            <div className="hd"><h3 style={{ margin: 0 }}>{SGm ? `Email sequence (${total} email${total === 1 ? '' : 's'}, template, nothing sent before Approve)` : STm ? 'Email sequence (8 emails, 4 weeks, weekdays)' : RNm ? 'Email sequence (5 emails, 14 days)' : 'Email sequence (6 emails, 14 days)'}</h3>
              <span className="row" style={{ gap: 6 }}>
                {(d.emails || []).some((e: any) => e.status === 'draft') ? <Btn k="approve" w={w} doing="Approving and sending…" className="btn sm pri" onClick={() => { if (confirm(`Approve and SEND to ${m?.email}? ${STm ? 'Email 1 goes out now (or next weekday), the rest twice a week' : 'Day 1 is emailed now, the rest on their days'} unless they reply.`)) act(async () => { const r = await call('approve', { ids: [id] }); if (r.errors?.length) throw new Error(r.errors[0]); }, 'Approved. Day 1 was sent; the other emails go out on their days unless the merchant replies.', 'approve'); }}>Approve sequence</Btn> : null}
                <Btn k="drafts" w={w} doing="Making Gmail draft…" className="btn sm" onClick={() => act(() => call('drafts', { ids: [id] }).then((r) => { if (!r.results[0]?.ok) throw new Error(r.results[0]?.error || 'not made'); }), 'Gmail drafts made for every unsent email. Find them in Gmail → Drafts.', 'drafts')}>Make Gmail draft</Btn>
              </span>
            </div>
            {!(d.emails || []).length ? <p className="mute">No emails yet. <Btn k="gen" w={w} doing={`Claude is writing ${total} emails…`} className="btn sm" onClick={() => act(() => call('generate', { ids: [id] }).then((r) => { if (!r.results[0]?.ok) throw new Error(r.results[0]?.error); }), 'Emails written. Read them below.', 'gen')}>Generate emails</Btn></p> : null}
            {(d.emails || []).map((e: any) => (
              <div key={e.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
                <div className="row" style={{ gap: 8 }}>
                  <b>{STm || SGm ? `Email ${e.step}` : `Day ${e.day}`}</b><span className="mute" style={{ flex: 1 }}>{e.purpose}</span>
                  <span className={'badge ' + (e.status === 'sent' ? 'b-good' : e.status === 'approved' ? 'b-acc' : e.status === 'failed' ? 'b-bad' : '')}>{e.status}{e.status === 'approved' ? ` · ${when(e.scheduled_for)}` : e.status === 'sent' ? ` · ${when(e.sent_at)}` : ''}</span>
                </div>
                {edit?.id === e.id ? (
                  <div style={{ marginTop: 6 }}>
                    <input className="srch" style={{ width: '100%', marginBottom: 6 }} value={edit.subject} onChange={(x) => setEdit({ ...edit, subject: x.target.value })} aria-label="Subject" />
                    <textarea style={{ width: '100%', minHeight: 180, padding: 8, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--ink)', font: 'inherit' }} value={edit.body} onChange={(x) => setEdit({ ...edit, body: x.target.value })} aria-label="Body" />
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <Btn k="save" w={w} doing="Saving…" className="btn sm pri" onClick={() => act(async () => { const r = await fetch('/api/nurture/merchant', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emailId: e.id, subject: edit.subject, body: edit.body }) }); if (!r.ok) throw new Error((await r.json()).error); setEdit(null); }, 'Saved as draft. Approve it again to schedule it.', 'save')}>Save draft</Btn>
                      <button className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: 4 }}>
                    <div className="t1">{e.subject}</div>
                    <div className="t2" style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{e.body}</div>
                    {e.error ? <div className="t2" style={{ color: 'var(--bad)' }}>{e.error}</div> : null}
                    {['draft', 'approved', 'failed'].includes(e.status) ? <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <button className="btn sm" onClick={() => setEdit({ id: e.id, subject: e.subject, body: e.body })}>Edit</button>
                      {e.status === 'draft' ? <Btn k={'ap' + e.id} w={w} doing="Approving…" className="btn sm" onClick={() => act(() => call('approve', { ids: [id], emailIds: [e.id] }), `Day ${e.day} email approved.`, 'ap' + e.id)}>Approve</Btn> : null}
                    </div> : null}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card" style={{ marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>Conversation</h3>
            {(d.events || []).length ? <div className="thread" style={{ maxHeight: 'none' }}>
              {d.events.map((x: any) => (
                <div key={x.id} className={'msg' + (x.direction === 'out' ? ' out' : '')}>
                  <b style={{ fontSize: 13 }}>{x.subject}</b>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{String(x.body).slice(0, 1500)}</div>
                  {x.category ? <div style={{ marginTop: 4 }}><span className="badge b-warn">{x.category}</span> <span className="mute" style={{ fontSize: 12 }}>{x.summary}</span></div> : null}
                  <small>{x.direction === 'out' ? 'Sent' : 'Received'} {when(x.occurred_at)}</small>
                </div>
              ))}
            </div> : <p className="mute">No emails sent or received yet.</p>}
          </div>

          <div className="row" style={{ gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            <Btn k="pause" w={w} doing="Pausing…" className="btn sm" onClick={() => act(() => call('pause', { ids: [id] }), 'Paused.', 'pause')}>Pause</Btn>
            <Btn k="resume" w={w} doing="Resuming…" className="btn sm" onClick={() => act(() => call('resume', { ids: [id] }), 'Resumed.', 'resume')}>Resume</Btn>
            <Btn k="stop" w={w} doing="Stopping…" className="btn sm" onClick={() => { if (confirm('Stop this sequence? Unsent emails are cancelled.')) act(() => call('stop', { ids: [id] }), 'Stopped.', 'stop'); }}>Stop</Btn>
            {d.deal ? <Link className="btn sm" href={`/deals/${d.deal.code}`}>View deal</Link> : null}
          </div>
          <details style={{ marginTop: 12 }}><summary className="mute">From the sheet (offer details and notes)</summary>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{m.offer_text}{'\n\n'}{m.sheet_notes}</pre>
          </details>
        </>}
      </aside>
    </div>
  );
}

function Spin() {
  return <span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, marginRight: 6, verticalAlign: -2, border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: '50%', animation: 'nspin .7s linear infinite' }}><style>{'@keyframes nspin{to{transform:rotate(360deg)}}'}</style></span>;
}
/** Button that shows a spinner and a "doing" label while its own action runs; other buttons wait. */
function Btn({ k, w, doing, children, ...p }: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return <button {...p} disabled={p.disabled || !!w} aria-busy={w === k}>{w === k ? <><Spin />{doing}</> : children}</button>;
}
