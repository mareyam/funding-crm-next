'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHead } from '@/components/crm/ui';

const LABEL: Record<string, [string, string]> = {
  not_started: ['Not started', ''], drafts_ready: ['Drafts ready', 'b-acc'], active: ['Active', 'b-good'], replied: ['Replied', 'b-warn'],
  interested: ['Interested', 'b-good'], negotiating: ['Negotiating', 'b-warn'], ready: ['Ready', 'b-good'], follow_up: ['Follow up', ''],
  paused: ['Paused', ''], no_response: ['No response', ''], completed: ['Completed', ''], stopped: ['Stopped', 'b-bad'], opted_out: ['Opted out', 'b-bad'], excluded: ['Excluded', ''],
};
const when = (t: any) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const Badge = ({ s }: { s: string }) => { const [l, c] = LABEL[s] || [s, '']; return <span className={'badge ' + c}>{l}</span>; };

async function call(action: string, extra: any = {}) {
  const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}

const TEMPLATES = [
  { step: 1, day: 1, subject: 'Introduction: Allstate Fund Pros',
    body: `Hi {name},\n\nMy name is Christine and I am with Allstate Fund Pros. We are a funding brokerage that works with business owners looking for working capital.\n\nWe send well-documented files with complete bank statements, applications and ID. I wanted to introduce ourselves and see if we could start sending deals your way.\n\nLooking forward to connecting.` },
  { step: 2, day: 3, subject: 'What we bring to the table',
    body: `Hi {name},\n\nJust following up on my last email. Here is what you can expect from files that come from us:\n\n- Complete bank statements (3-6 months)\n- Signed applications\n- Driver's license on file\n- Full business details verified\n\nWe focus on quality over quantity. Every file we send is ready for underwriting.\n\nWould you be open to receiving submissions from us?` },
  { step: 3, day: 7, subject: 'What are you looking for?',
    body: `Hi {name},\n\nI would love to know what types of deals work best for you:\n\n- What industries do you prefer?\n- What is your sweet spot for deal size?\n- Any minimum FICO, time in business or revenue requirements?\n\nThis way I can make sure I only send you files that are a good fit. A quick reply helps me match the right deals to you.` },
  { step: 4, day: 14, subject: 'Want to see a file?',
    body: `Hi {name},\n\nI have a few deals coming through that might be a fit. Would you like me to send one over so you can see the quality of our submissions?\n\nNo pressure — just want to get on your radar for when the right deal comes along.` },
  { step: 5, day: 21, subject: 'Keeping the door open',
    body: `Hi {name},\n\nThis is my last note for now. Whenever you are looking for new brokers to work with, we are here.\n\nFeel free to reply anytime and we will pick things up. Have a great week.` },
];

const DAY_COLORS = ['var(--acc)', 'var(--good)', '#6366f1', '#f59e0b', '#ec4899'];

export function LenderOutreachPage() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const pg = usePager();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState('');
  const [editTpl, setEditTpl] = useState<number | null>(null);
  const [tplEdits, setTplEdits] = useState<{ subject: string; body: string }>({ subject: '', body: '' });
  const [addOpen, setAddOpen] = useState(false);
  const [addQ, setAddQ] = useState('');
  const [lenders, setLenders] = useState<any[]>([]);
  const [addBusy, setAddBusy] = useState(false);
  const [stepFilter, setStepFilter] = useState<number | null>(null);
  const [wfTab, setWfTab] = useState<'builder' | 'settings' | 'history' | 'logs'>('builder');

  const inSeq = useCallback((m: any) => m.sequence === 'lender_outreach', []);

  const load = useCallback(async () => {
    const r = await fetch('/api/nurture', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j?.error || `Error ${r.status}`); return; }
    setErr(''); setData(j);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setMsg('');
    try { const m = await fn(); if (m) setMsg(m); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };

  const list = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    const t = q.trim().toLowerCase();
    let out = ms.filter((m) => m.status !== 'excluded').filter((m) => !t || [m.business, m.contact_name, m.email, m.lender].some((v) => String(v || '').toLowerCase().includes(t)));
    if (stepFilter !== null) {
      if (stepFilter === 0) out = out.filter((m) => (m.current_step ?? 0) === 0);
      else out = out.filter((m) => m.current_step === stepFilter || m.next_step === stepFilter);
    }
    return out;
  }, [data, q, inSeq, stepFilter]);

  const stepCounts = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq).filter((m: any) => m.status !== 'excluded');
    const counts: Record<number, { waiting: number; active: number; sent: number; replied: number }> = {};
    for (const t of TEMPLATES) counts[t.step] = { waiting: 0, active: 0, sent: 0, replied: 0 };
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
  }, [data, inSeq]);

  const allInSeq = useMemo(() => (data?.merchants || []).filter(inSeq), [data, inSeq]);
  const leadsPerStep = useMemo(() => {
    const ms: any[] = allInSeq.filter((m: any) => m.status !== 'excluded');
    const map: Record<number, any[]> = { 0: [] };
    for (const t of TEMPLATES) map[t.step] = [];
    for (const m of ms) {
      const cs = m.current_step ?? 0;
      if (map[cs]) map[cs].push(m);
      else map[0].push(m);
    }
    return map;
  }, [allInSeq]);

  const removeFromSeq = async (mid: string, biz: string) => {
    if (!confirm(`Remove ${biz} from this sequence? Unsent emails are cancelled.`)) return;
    await run('Removing…', async () => { await call('stop', { ids: [mid] }); return `${biz} removed from sequence.`; });
  };

  const ids = [...sel];
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const s = data?.stats?.lender_outreach;

  const loadLenders = useCallback(async () => {
    const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'search_lenders' }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.lenders) setLenders(j.lenders);
  }, []);

  const enrolledKeys = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    return new Set(ms.map((m) => m.extra?.lender_id).filter(Boolean));
  }, [data, inSeq]);

  const B = (label: string, onClick: () => void) => <button className="btn sm" disabled={!!busy || !sel.size} onClick={onClick}>{label}</button>;

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb={<><Link href="/nurture">Nurture Sequence</Link> / New Lender Outreach</>}
        title="New Lender Outreach (21 days)"
        sub="5 emails over 21 days to lenders you have never submitted a deal to. Introduce Allstate Fund Pros and build the relationship. NOTHING is sent until you press Approve."
        actions={<div className="row" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => { setAddOpen(true); loadLenders(); }}>+ Add lender</button>
          <button className="btn sm pri" disabled={!!busy} onClick={() => run('Finding eligible lenders…', async () => {
            const r = await call('import', { sequence: 'lender_outreach' });
            return `${r.added} lender${r.added === 1 ? '' : 's'} added, ${r.skipped.length} skipped. Nothing was sent.`;
          })}>Find eligible lenders</button>
        </div>} />

      <div style={{ marginBottom: 16 }}><Link className="btn sm" href="/nurture">← All automations</Link></div>

      {err ? <div className="alert warn" role="alert"><div><b>Nurture Sequence is not ready.</b> <span>{err}</span></div></div> : null}

      {data ? <>
        {/* Stats cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
          {[['Eligible Lenders', s?.eligible ?? 0, ''], ['Emails Sent', s?.sent ?? 0, ''], ['Replies Received', s?.replies ?? 0, ''], ['Positive Replies', s?.positive ?? 0, 'var(--good)'], ['Negative Replies', s?.negative ?? 0, 'var(--bad)']]
            .map(([a, b, c]) => <div key={a as string} className="card" style={{ padding: '12px 16px', margin: 0 }}><div className="mute" style={{ fontSize: 12, letterSpacing: '.03em' }}>{a}</div><b style={{ fontSize: 26, color: (c as string) || undefined }}>{b}</b></div>)}
        </div>

        {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 12 }}><span>{busy ? <><Spin />{busy.length > 12 ? busy : 'Working…'}</> : msg}</span></div> : null}

        {/* GHL-Style Workflow Builder with Tabs */}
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
                <span className="mute" style={{ fontSize: 13 }}>5 steps · 21 days · Drip mode · {'{name}'} = contact name</span>
                {stepFilter !== null && <button className="btn sm ghost" onClick={() => setStepFilter(null)} style={{ fontSize: 12 }}>Show all</button>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0 }}>
                {/* Trigger node */}
                <div onClick={() => setStepFilter(stepFilter === 0 ? null : 0)}
                  style={{ cursor: 'pointer', width: '100%', maxWidth: 440, padding: '12px 16px', borderRadius: 10, border: stepFilter === 0 ? '2px solid var(--acc)' : '2px solid var(--line)', background: stepFilter === 0 ? 'var(--accsoft)' : 'var(--panel)', display: 'flex', alignItems: 'center', gap: 12, transition: 'all .15s' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 8, background: '#6366f1', color: '#fff', fontSize: 16, flexShrink: 0 }}>⚡</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>Add Trigger</div>
                    <div className="mute" style={{ fontSize: 12 }}>Lender enrolled into outreach</div>
                  </div>
                  <span style={{ background: 'var(--line)', borderRadius: 10, padding: '2px 10px', fontSize: 12, fontWeight: 600 }}>{stepCounts[0]?.waiting ?? 0} people</span>
                </div>

                {TEMPLATES.map((t, i) => {
                  const c = stepCounts[t.step];
                  const total = (c?.waiting ?? 0) + (c?.active ?? 0) + (c?.sent ?? 0) + (c?.replied ?? 0);
                  const isActive = stepFilter === t.step;
                  const isOpen = editTpl === t.step;
                  const waitDays = i > 0 ? t.day - TEMPLATES[i - 1].day : 0;
                  const leads = leadsPerStep[t.step] || [];
                  return (<div key={t.step} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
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

                    {/* People count badge */}
                    {total > 0 && (<>
                      <div style={{ background: DAY_COLORS[i], color: '#fff', fontSize: 11, fontWeight: 700, borderRadius: 10, padding: '1px 10px', lineHeight: '18px', minWidth: 28, textAlign: 'center' }}>{total} {total === 1 ? 'person' : 'people'}</div>
                      <div style={{ width: 2, height: 6, background: 'var(--line)' }} />
                    </>)}

                    {/* Arrow */}
                    <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '6px solid var(--line)' }} />

                    {/* Email step node */}
                    <div style={{ width: '100%', maxWidth: 440, borderRadius: 10, border: isActive ? '2px solid var(--acc)' : '2px solid var(--line)', background: isActive ? 'var(--accsoft)' : 'var(--bg)', overflow: 'hidden', transition: 'all .15s' }}>
                      <div onClick={() => { setStepFilter(isActive ? null : t.step); if (isOpen) setEditTpl(null); else { setEditTpl(t.step); setTplEdits({ subject: t.subject, body: t.body }); } }}
                        style={{ cursor: 'pointer', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 8, background: DAY_COLORS[i], color: '#fff', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>✉</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>Email {t.step} — Day {t.day}</div>
                          <div className="mute" style={{ fontSize: 12 }}>{t.subject}</div>
                        </div>
                        {c?.replied ? <span style={{ fontSize: 11, background: 'var(--warn)', color: '#fff', borderRadius: 10, padding: '1px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{c.replied} replied</span> : null}
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ flexShrink: 0, opacity: .4, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><path d="M4 6l4 4 4-4" /></svg>
                      </div>
                      {isOpen && (
                        <div style={{ borderTop: '1px solid var(--line)' }}>
                          {/* Template editor */}
                          <div style={{ padding: '12px 16px' }}>
                            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--mute)', display: 'block', marginBottom: 4 }}>Subject</label>
                            <input className="srch" style={{ width: '100%' }} value={tplEdits.subject} onChange={(e) => setTplEdits({ ...tplEdits, subject: e.target.value })} />
                            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--mute)', display: 'block', margin: '10px 0 4px' }}>Body</label>
                            <textarea style={{ width: '100%', minHeight: 120, padding: 10, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg)', color: 'var(--ink)', font: 'inherit', fontSize: 13, lineHeight: 1.5, resize: 'vertical' }} value={tplEdits.body} onChange={(e) => setTplEdits({ ...tplEdits, body: e.target.value })} />
                            <div className="row" style={{ gap: 6, marginTop: 8 }}>
                              <button className="btn sm pri" onClick={() => { TEMPLATES[t.step - 1].subject = tplEdits.subject; TEMPLATES[t.step - 1].body = tplEdits.body; setEditTpl(null); setMsg(`Template ${t.step} saved.`); }}>Save template</button>
                              <button className="btn sm" onClick={() => setEditTpl(null)}>Cancel</button>
                            </div>
                          </div>
                          {/* Stats */}
                          <div style={{ padding: '0 16px 10px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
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
                  <span style={{ fontWeight: 600, fontSize: 14 }}>New Lender Outreach</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Total steps</span>
                  <span style={{ fontWeight: 600 }}>5 emails</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Duration</span>
                  <span style={{ fontWeight: 600 }}>21 days</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Drip mode</span>
                  <span style={{ fontWeight: 600 }}>Enabled — emails are spaced over the schedule</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Stop triggers</span>
                  <span style={{ fontSize: 13 }}>Reply received, opt-out, lender responds</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Sending</span>
                  <span style={{ fontSize: 13 }}>Nothing sent until Approve is pressed. Emails go out on schedule after Day 1 approval.</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, alignItems: 'center' }}>
                  <span className="mute" style={{ fontSize: 13 }}>Enrolled</span>
                  <span style={{ fontWeight: 600 }}>{allInSeq.length} lenders</span>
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
                  <thead><tr><th>Lender</th><th>Email</th><th>Status</th><th>Step</th><th>Enrolled</th><th>Action</th></tr></thead>
                  <tbody>
                    {allInSeq.length === 0 && <tr><td colSpan={6}><span className="mute">No lenders enrolled yet.</span></td></tr>}
                    {allInSeq.slice(0, 50).map((m: any) => (
                      <tr key={m.id}>
                        <td className="t1">{m.business}</td>
                        <td className="t2">{m.email}</td>
                        <td><Badge s={m.status} /></td>
                        <td style={{ whiteSpace: 'nowrap' }}><span className="mute" style={{ fontSize: 12 }}>{m.sent || 0} of 5</span></td>
                        <td className="t2">{when(m.created_at || m.enrolled_at)}</td>
                        <td>{!['completed', 'stopped', 'opted_out'].includes(m.status) ? <button className="btn sm ghost" style={{ fontSize: 11, color: 'var(--bad)' }} onClick={() => removeFromSeq(m.id, m.business)}>Remove</button> : <span className="mute" style={{ fontSize: 11 }}>Done</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {allInSeq.length > 50 && <p className="mute" style={{ padding: 8, fontSize: 13 }}>Showing 50 of {allInSeq.length}.</p>}
              </div>
            </div>
          )}

          {/* Execution Logs tab */}
          {wfTab === 'logs' && (
            <div style={{ padding: 20 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 600 }}>Execution Logs</h3>
              <div className="tw">
                <table className="stack" style={{ width: '100%' }}>
                  <thead><tr><th>Lender</th><th>Email</th><th>Step</th><th>Status</th><th>Current Step</th><th>Last Sent</th></tr></thead>
                  <tbody>
                    {allInSeq.filter((m: any) => m.sent > 0 || m.current_step > 0).length === 0 && <tr><td colSpan={6}><span className="mute">No emails have been executed yet.</span></td></tr>}
                    {allInSeq.filter((m: any) => m.sent > 0 || m.current_step > 0).map((m: any) => (
                      <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(m.id)}>
                        <td className="t1">{m.business}</td>
                        <td className="t2">{m.email}</td>
                        <td><span className="mute" style={{ fontSize: 12 }}>{m.sent || 0} of 5 sent</span></td>
                        <td><Badge s={m.status} /></td>
                        <td style={{ whiteSpace: 'nowrap' }}><span style={{ background: DAY_COLORS[(m.current_step || 1) - 1] || 'var(--line)', color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: 11, fontWeight: 700 }}>Step {m.current_step || 0}</span></td>
                        <td className="t2">{when(m.last_sent_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Lenders heading + action bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Enrolled Lenders</h3>
          <span className="mute" style={{ fontSize: 13 }}>{list.length} lender{list.length === 1 ? '' : 's'}</span>
        </div>
        <div className="row" style={{ gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <div className="srch" style={{ flex: 1, maxWidth: 'none', position: 'relative' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input placeholder="Search by lender name, contact or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search lenders" />
          </div>
          <span className="mute" style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{sel.size ? `${sel.size} selected` : ''}</span>
          {B('Gmail drafts', () => run('Making Gmail drafts…', async () => { const r = await call('drafts', { ids }); const ok = r.results.filter((x: any) => x.ok).length; return `Gmail drafts made for ${ok} lender${ok === 1 ? '' : 's'}.`; }))}
          {B('Pause', () => run('Pausing…', async () => { await call('pause', { ids }); return 'Paused.'; }))}
          {B('Resume', () => run('Resuming…', async () => { await call('resume', { ids }); return 'Resumed.'; }))}
          {B('Stop', () => { if (confirm(`Stop the sequence for ${sel.size} lender${sel.size === 1 ? '' : 's'}?`)) run('Stopping…', async () => { await call('stop', { ids }); return 'Stopped.'; }); })}
          {sel.size ? <button className="btn sm ghost" onClick={() => setSel(new Set())}>Clear</button> : null}
        </div>

        {/* Lender table */}
        <div className="tw">
          <table className="stack" style={{ width: '100%' }}>
            <thead><tr>
              <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all" checked={!!list.length && list.every((m) => sel.has(m.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((m) => m.id)) : new Set())} /></th>
              <th>Lender Name</th><th>Contact / Email</th><th>Phone</th><th>Step</th><th>Status</th><th>Next action</th>
            </tr></thead>
            <tbody>
              {pager(pg, list).items.map((m) => (
                <tr key={m.id} style={{ cursor: 'pointer', background: open === m.id ? 'var(--accsoft)' : undefined }} onClick={() => setOpen(m.id)}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${m.business}`} checked={sel.has(m.id)} onChange={() => toggle(m.id)} /></td>
                  <td className="t1">{m.business}</td>
                  <td><div>{m.contact_name || '—'}</div><div className="t2">{m.email}</div></td>
                  <td className="t2">{m.phone || '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{m.current_step ? <span className="mute" style={{ fontSize: 12 }}>{m.sent} of 5</span> : <span className="mute" style={{ fontSize: 12 }}>—</span>}</td>
                  <td><Badge s={m.status} /></td>
                  <td style={{ maxWidth: 360 }}><span className="t2">{m.next_action || (m.status === 'not_started' ? 'Generate the emails' : '')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {pager(pg, list).bar}
          {!list.length ? <div style={{ textAlign: 'center', padding: '32px 16px' }}>
            <div className="mute" style={{ fontSize: 14, marginBottom: 8 }}>No lenders enrolled yet</div>
            <div className="mute" style={{ fontSize: 13 }}>Press <b>Find eligible lenders</b> to auto-add lenders you have never submitted to, or <b>+ Add lender</b> to add one manually.</div>
          </div> : null}
        </div>
      </> : !err ? <div aria-busy="true">
        <div className="loadbox"><span className="spinner lg" /><b>Loading lenders…</b><span className="mute">Reading the list, emails and replies</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 62 }} />)}</div>
      </div> : null}

      {open ? <Detail id={open} onClose={() => setOpen('')} onChange={load} /> : null}

      {/* Add lender modal */}
      {addOpen ? <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setAddOpen(false)}>
        <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(520px,92vw)', maxHeight: '80vh', overflow: 'hidden', background: 'var(--bg)', borderRadius: 12, border: '1px solid var(--line)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
            <div className="hd"><h3 style={{ margin: 0 }}>Add lender to sequence</h3><button className="btn sm" onClick={() => setAddOpen(false)}>Close</button></div>
            <div className="mute" style={{ fontSize: 13, marginTop: 4 }}>Search your CRM lenders and add them to the outreach sequence.</div>
            <div className="srch" style={{ width: '100%', marginTop: 10 }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input placeholder="Search lender name or email…" value={addQ} onChange={(e) => setAddQ(e.target.value)} autoFocus />
            </div>
          </div>
          <div style={{ overflow: 'auto', padding: '0 20px 16px', flex: 1 }}>
            {lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return t && [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).slice(0, 20).map((l) => (
              <div key={l.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--line)', gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--panel)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 600, flexShrink: 0, color: 'var(--mute)' }}>{(l.name || '?')[0]}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 14 }}>{l.name}</div>
                  <div className="mute" style={{ fontSize: 12 }}>{l.email || 'No email'}{l.phone ? ` · ${l.phone}` : ''}</div>
                </div>
                {enrolledKeys.has(l.id) ? <span className="badge b-acc" style={{ fontSize: 11 }}>Added</span> : (
                  <button className="btn sm" disabled={addBusy || !l.email} onClick={async () => {
                    setAddBusy(true);
                    try { await call('import', { sequence: 'lender_outreach' }); await load(); setMsg('Lenders enrolled. Nothing was sent.'); } catch (e) { setMsg((e as Error).message); }
                    setAddBusy(false);
                  }}>{l.email ? 'Add' : 'No email'}</button>
                )}
              </div>
            ))}
            {addQ.trim() && !lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).length ? <div style={{ textAlign: 'center', padding: '24px 0' }}><div className="mute">No lenders found</div></div> : null}
            {!addQ.trim() ? <div style={{ textAlign: 'center', padding: '24px 0' }}><div className="mute">Type a name to search</div></div> : null}
          </div>
        </div>
      </div> : null}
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
  const m = d?.merchant;
  const sent = (d?.emails || []).filter((e: any) => e.status === 'sent');
  const nextE = (d?.emails || []).find((e: any) => e.status === 'approved');

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.4)', display: 'flex', justifyContent: 'flex-end' }} onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} style={{ width: 'min(720px,100%)', height: '100%', overflow: 'auto', background: 'var(--bg)', borderLeft: '1px solid var(--line)', padding: '20px 24px' }}>
        {!d ? <div className="loadbox"><span className="spinner lg" /><b>Loading lender…</b></div> : d.error ? <p>{d.error}</p> : <>
          <div className="row" style={{ alignItems: 'flex-start', marginBottom: 16 }}>
            <div style={{ flex: 1 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>{m.business}</h2>
              <div className="mute" style={{ marginTop: 2 }}>{m.contact_name || 'No contact'} · {m.email}{m.phone ? ' · ' + m.phone : ''}</div>
            </div>
            <button className="btn sm" onClick={onClose}>Close</button>
          </div>
          {note ? <div className="alert acc" role="status" style={{ marginBottom: 12 }}><span>{note}</span></div> : null}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
            <div className="card" style={{ margin: 0, padding: '12px 14px' }}>
              <div className="mute" style={{ fontSize: 11, letterSpacing: '.04em', marginBottom: 4 }}>STATUS</div>
              <Badge s={m.status} />
              {m.reply_category ? <span className="badge" style={{ marginLeft: 4 }}>{m.reply_category}</span> : null}
            </div>
            <div className="card" style={{ margin: 0, padding: '12px 14px' }}>
              <div className="mute" style={{ fontSize: 11, letterSpacing: '.04em', marginBottom: 4 }}>PROGRESS</div>
              <div style={{ fontSize: 14 }}>{sent.length} of 5 sent{nextE ? ` · next ${when(nextE.scheduled_for)}` : ''}</div>
            </div>
          </div>

          <div className="card" style={{ margin: '0 0 14px', padding: '14px 16px' }}>
            <div className="hd" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>Email sequence</h3>
              <span className="row" style={{ gap: 6 }}>
                {(d.emails || []).some((e: any) => e.status === 'draft') ? <Btn k="approve" w={w} doing="Sending…" className="btn sm pri" onClick={() => { if (confirm(`Approve and SEND to ${m?.email}? Day 1 goes now, the rest on their days.`)) act(async () => { const r = await call('approve', { ids: [id] }); if (r.errors?.length) throw new Error(r.errors[0]); }, 'Approved and sent.', 'approve'); }}>Approve</Btn> : null}
                <Btn k="drafts" w={w} doing="Drafting…" className="btn sm" onClick={() => act(() => call('drafts', { ids: [id] }).then((r) => { if (!r.results[0]?.ok) throw new Error(r.results[0]?.error || 'failed'); }), 'Gmail drafts made.', 'drafts')}>Gmail draft</Btn>
              </span>
            </div>
            {(d.emails || []).map((e: any, i: number) => (
              <div key={e.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 6, background: DAY_COLORS[i] || 'var(--panel)', color: '#fff', fontWeight: 700, fontSize: 11, flexShrink: 0 }}>D{e.day}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 13 }}>{e.subject}</div>
                  </div>
                  <span className={'badge ' + (e.status === 'sent' ? 'b-good' : e.status === 'approved' ? 'b-acc' : e.status === 'failed' ? 'b-bad' : '')} style={{ fontSize: 11 }}>{e.status}{e.status === 'sent' ? ` ${when(e.sent_at)}` : ''}</span>
                </div>
                {edit?.id === e.id ? (
                  <div style={{ marginTop: 8 }}>
                    <input className="srch" style={{ width: '100%', marginBottom: 6 }} value={edit.subject} onChange={(x) => setEdit({ ...edit, subject: x.target.value })} />
                    <textarea style={{ width: '100%', minHeight: 140, padding: 10, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--ink)', font: 'inherit', fontSize: 13, lineHeight: 1.5, resize: 'vertical' }} value={edit.body} onChange={(x) => setEdit({ ...edit, body: x.target.value })} />
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <Btn k="save" w={w} doing="Saving…" className="btn sm pri" onClick={() => act(async () => { const r = await fetch('/api/nurture/merchant', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emailId: e.id, subject: edit.subject, body: edit.body }) }); if (!r.ok) throw new Error((await r.json()).error); setEdit(null); }, 'Saved.', 'save')}>Save</Btn>
                      <button className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: 4 }}>
                    <div className="t2" style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{e.body}</div>
                    {e.error ? <div className="t2" style={{ color: 'var(--bad)', marginTop: 4 }}>{e.error}</div> : null}
                    {['draft', 'approved', 'failed'].includes(e.status) ? <div style={{ marginTop: 6 }}>
                      <button className="btn sm" onClick={() => setEdit({ id: e.id, subject: e.subject, body: e.body })}>Edit</button>
                      {e.status === 'draft' ? <Btn k={'ap' + e.id} w={w} doing="Approving…" className="btn sm" onClick={() => act(() => call('approve', { ids: [id], emailIds: [e.id] }), `Day ${e.day} approved.`, 'ap' + e.id)}>Approve this</Btn> : null}
                    </div> : null}
                  </div>
                )}
              </div>
            ))}
            {!(d.emails || []).length ? <div className="mute" style={{ padding: '12px 0', textAlign: 'center' }}>Emails are ready. Open to review.</div> : null}
          </div>

          <div className="card" style={{ margin: '0 0 14px', padding: '14px 16px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Conversation</h3>
            {(d.events || []).length ? <div className="thread" style={{ maxHeight: 'none' }}>
              {d.events.map((x: any) => (
                <div key={x.id} className={'msg' + (x.direction === 'out' ? ' out' : '')}>
                  <b style={{ fontSize: 13 }}>{x.subject}</b>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{String(x.body).slice(0, 1500)}</div>
                  <small>{x.direction === 'out' ? 'Sent' : 'Received'} {when(x.occurred_at)}</small>
                </div>
              ))}
            </div> : <div className="mute" style={{ fontSize: 13 }}>No emails sent or received yet.</div>}
          </div>

          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <Btn k="pause" w={w} doing="Pausing…" className="btn sm" onClick={() => act(() => call('pause', { ids: [id] }), 'Paused.', 'pause')}>Pause</Btn>
            <Btn k="resume" w={w} doing="Resuming…" className="btn sm" onClick={() => act(() => call('resume', { ids: [id] }), 'Resumed.', 'resume')}>Resume</Btn>
            <Btn k="stop" w={w} doing="Stopping…" className="btn sm" onClick={() => { if (confirm('Stop this sequence?')) act(() => call('stop', { ids: [id] }), 'Stopped.', 'stop'); }}>Stop</Btn>
          </div>
        </>}
      </aside>
    </div>
  );
}

function Spin() {
  return <span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, marginRight: 6, verticalAlign: -2, border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: '50%', animation: 'nspin .7s linear infinite' }}><style>{'@keyframes nspin{to{transform:rotate(360deg)}}'}</style></span>;
}
function Btn({ k, w, doing, children, ...p }: any) {
  return <button {...p} disabled={p.disabled || !!w} aria-busy={w === k}>{w === k ? <><Spin />{doing}</> : children}</button>;
}
