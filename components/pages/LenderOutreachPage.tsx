'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHead } from '@/components/crm/ui';

const LABEL: Record<string, [string, string]> = {
  not_started: ['Not started', ''], drafts_ready: ['Drafts ready', 'b-acc'], active: ['Active', 'b-good'], replied: ['Replied: review', 'b-warn'],
  interested: ['Interested', 'b-good'], negotiating: ['Negotiating', 'b-warn'], ready: ['Ready to proceed', 'b-good'], follow_up: ['Follow up later', ''],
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
  { step: 1, day: 1, purpose: 'Introduction: who Allstate Fund Pros is', subject: 'Introduction: Allstate Fund Pros',
    body: `Hi {name},\n\nMy name is Christine and I am with Allstate Fund Pros. We are a funding brokerage that works with business owners looking for working capital.\n\nWe send well-documented files with complete bank statements, applications and ID. I wanted to introduce ourselves and see if we could start sending deals your way.\n\nLooking forward to connecting.` },
  { step: 2, day: 3, purpose: 'What we bring: deal quality and documentation', subject: 'What we bring to the table',
    body: `Hi {name},\n\nJust following up on my last email. Here is what you can expect from files that come from us:\n\n- Complete bank statements (3-6 months)\n- Signed applications\n- Driver's license on file\n- Full business details verified\n\nWe focus on quality over quantity. Every file we send is ready for underwriting.\n\nWould you be open to receiving submissions from us?` },
  { step: 3, day: 7, purpose: 'Ask: what products/verticals they want', subject: 'What are you looking for?',
    body: `Hi {name},\n\nI would love to know what types of deals work best for you:\n\n- What industries do you prefer?\n- What is your sweet spot for deal size?\n- Any minimum FICO, time in business or revenue requirements?\n\nThis way I can make sure I only send you files that are a good fit. A quick reply helps me match the right deals to you.` },
  { step: 4, day: 14, purpose: 'Follow up: interest in seeing a file?', subject: 'Want to see a file?',
    body: `Hi {name},\n\nI have a few deals coming through that might be a fit. Would you like me to send one over so you can see the quality of our submissions?\n\nNo pressure — just want to get on your radar for when the right deal comes along.` },
  { step: 5, day: 21, purpose: 'Check in: open door for future', subject: 'Keeping the door open',
    body: `Hi {name},\n\nThis is my last note for now. Whenever you are looking for new brokers to work with, we are here.\n\nFeel free to reply anytime and we will pick things up. Have a great week.` },
];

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
    return ms.filter((m) => m.status !== 'excluded').filter((m) => !t || [m.business, m.contact_name, m.email, m.lender].some((v) => String(v || '').toLowerCase().includes(t)));
  }, [data, q, inSeq]);

  const ids = [...sel];
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const s = data?.stats?.lender_outreach;

  const stepCounts = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    const counts: Record<number, number> = {};
    for (const t of TEMPLATES) counts[t.step] = 0;
    for (const m of ms) {
      if (m.status === 'excluded') continue;
      counts[1] = (counts[1] || 0) + 1;
    }
    return counts;
  }, [data, inSeq]);

  const loadLenders = useCallback(async () => {
    const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'search_lenders' }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.lenders) setLenders(j.lenders);
  }, []);

  const enrolledKeys = useMemo(() => {
    const ms: any[] = (data?.merchants || []).filter(inSeq);
    return new Set(ms.map((m) => m.extra?.lender_id).filter(Boolean));
  }, [data, inSeq]);

  const addLender = async (lender: any) => {
    setAddBusy(true);
    try {
      const r = await call('import', { sequence: 'lender_outreach' });
      setMsg(`Added: ${r.added} lender${r.added === 1 ? '' : 's'}. Nothing was sent.`);
      await load();
    } catch (e) { setMsg((e as Error).message); }
    setAddBusy(false);
  };

  const B = (label: string, onClick: () => void, pri = false) => <button className={'btn sm' + (pri ? ' pri' : '')} disabled={!!busy || !sel.size} onClick={onClick}>{label}</button>;

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb={<><Link href="/nurture">Nurture Sequence</Link> / New Lender Outreach</>}
        title="New Lender Outreach (21 days)"
        sub="5 emails over 21 days to lenders you have never submitted a deal to. Introduce Allstate Fund Pros and build the relationship. NOTHING is sent until you press Approve."
        actions={<button className="btn sm" disabled={!!busy} onClick={() => run('Finding eligible lenders…', async () => {
          const r = await call('import', { sequence: 'lender_outreach' });
          return `Checked: ${r.added} lender${r.added === 1 ? '' : 's'} added, ${r.skipped.length} skipped. Nothing was sent.`;
        })}>Find eligible lenders</button>} />

      <div style={{ marginBottom: 12 }}><Link className="btn sm" href="/nurture">← All automations</Link></div>

      {err ? <div className="alert warn" role="alert"><div><b>Nurture Sequence is not ready.</b> <span>{err}</span></div></div> : null}

      {data ? <>
        {/* Stats cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 16 }}>
          {[['Eligible Lenders', s?.eligible ?? 0, ''], ['Emails Sent', s?.sent ?? 0, ''], ['Replies Received', s?.replies ?? 0, ''], ['Positive Replies', s?.positive ?? 0, 'var(--good)'], ['Negative Replies', s?.negative ?? 0, 'var(--bad)']]
            .map(([a, b, c]) => <div key={a as string} className="card" style={{ padding: '10px 14px', margin: 0 }}><div className="mute" style={{ fontSize: 12 }}>{a}</div><b style={{ fontSize: 24, color: (c as string) || undefined }}>{b}</b></div>)}
        </div>

        {/* Email Templates section */}
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="hd" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Email Templates</h3>
            <span className="mute">{list.length} lender{list.length === 1 ? '' : 's'} enrolled</span>
          </div>
          {TEMPLATES.map((t) => (
            <div key={t.step} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
              <div className="row" style={{ gap: 8, cursor: 'pointer' }} onClick={() => { if (editTpl === t.step) { setEditTpl(null); } else { setEditTpl(t.step); setTplEdits({ subject: t.subject, body: t.body }); } }}>
                <b style={{ minWidth: 50 }}>Day {t.day}</b>
                <span style={{ flex: 1 }}>{t.subject}</span>
                <span className="mute" style={{ fontSize: 13 }}>{t.purpose}</span>
                <span className="badge">{list.length} lender{list.length === 1 ? '' : 's'}</span>
                <span style={{ fontSize: 11, color: 'var(--mute)' }}>{editTpl === t.step ? '▲' : '▼'}</span>
              </div>
              {editTpl === t.step ? (
                <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--panel)', borderRadius: 8 }}>
                  <label className="mute" style={{ fontSize: 12 }}>Subject</label>
                  <input className="srch" style={{ width: '100%', marginBottom: 8 }} value={tplEdits.subject} onChange={(e) => setTplEdits({ ...tplEdits, subject: e.target.value })} />
                  <label className="mute" style={{ fontSize: 12 }}>Body <span style={{ fontWeight: 400 }}>({'{name}'} = lender contact name)</span></label>
                  <textarea style={{ width: '100%', minHeight: 160, padding: 8, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--bg)', color: 'var(--ink)', font: 'inherit' }} value={tplEdits.body} onChange={(e) => setTplEdits({ ...tplEdits, body: e.target.value })} />
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>
                    <button className="btn sm pri" onClick={() => { TEMPLATES[t.step - 1].subject = tplEdits.subject; TEMPLATES[t.step - 1].body = tplEdits.body; setEditTpl(null); setMsg(`Template ${t.step} updated. New enrollments will use this template.`); }}>Save template</button>
                    <button className="btn sm" onClick={() => setEditTpl(null)}>Cancel</button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 10 }}><span>{busy ? <><Spin />{busy.length > 12 ? busy : 'Working…'}</> : msg}</span></div> : null}

        {/* Action bar */}
        <div className="row" style={{ gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <div className="srch" style={{ flex: 1, maxWidth: 'none', position: 'relative' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input placeholder="Search by lender name, contact or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search lenders" />
          </div>
          <span className="mute" style={{ whiteSpace: 'nowrap' }}>{sel.size ? `${sel.size} selected` : `${list.length} shown`}</span>
          <button className="btn sm" onClick={() => { setAddOpen(true); loadLenders(); }}>+ Add lender</button>
          {B('Make Gmail drafts', () => run('Making Gmail drafts…', async () => { const r = await call('drafts', { ids }); const ok = r.results.filter((x: any) => x.ok).length; return `Gmail drafts made for ${ok} lender${ok === 1 ? '' : 's'}.`; }))}
          {B('Pause', () => run('Pausing…', async () => { await call('pause', { ids }); return 'Paused.'; }))}
          {B('Resume', () => run('Resuming…', async () => { await call('resume', { ids }); return 'Resumed.'; }))}
          {B('Stop', () => { if (confirm(`Stop the sequence for ${sel.size} lender${sel.size === 1 ? '' : 's'}? Unsent emails are cancelled.`)) run('Stopping…', async () => { await call('stop', { ids }); return 'Stopped.'; }); })}
          {sel.size ? <button className="btn sm ghost" onClick={() => setSel(new Set())}>Clear</button> : null}
        </div>

        {/* Lender table */}
        <div className="tw">
          <table className="stack" style={{ width: '100%' }}>
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all" checked={!!list.length && list.every((m) => sel.has(m.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((m) => m.id)) : new Set())} /></th>
              <th>Lender Name</th><th>Contact / Email</th><th>Phone</th><th>Status</th><th>Next action</th>
            </tr></thead>
            <tbody>
              {pager(pg, list).items.map((m) => (
                <tr key={m.id} style={{ cursor: 'pointer', background: open === m.id ? 'var(--accsoft)' : undefined }} onClick={() => setOpen(m.id)}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${m.business}`} checked={sel.has(m.id)} onChange={() => toggle(m.id)} /></td>
                  <td className="t1">{m.business}</td>
                  <td><div>{m.contact_name || '—'}</div><div className="t2">{m.email}</div></td>
                  <td className="t2">{m.phone || '—'}</td>
                  <td><Badge s={m.status} /></td>
                  <td style={{ minWidth: 220, maxWidth: 400 }}><span className="t2">{m.next_action || (m.status === 'not_started' ? 'Generate the emails' : '')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {pager(pg, list).bar}
          {!list.length ? <p className="mute" style={{ padding: 12 }}>No lenders yet. Press &quot;Find eligible lenders&quot; to add lenders you have never submitted to, or &quot;+ Add lender&quot; to add one manually.</p> : null}
        </div>
      </> : !err ? <div aria-busy="true">
        <div className="loadbox"><span className="spinner lg" /><b>Loading lenders…</b><span className="mute">Reading the list, emails and replies</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 12 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 62 }} />)}</div>
      </div> : null}

      {/* Detail drawer */}
      {open ? <Detail id={open} onClose={() => setOpen('')} onChange={load} /> : null}

      {/* Add lender modal */}
      {addOpen ? <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setAddOpen(false)}>
        <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(560px,90vw)', maxHeight: '80vh', overflow: 'auto', background: 'var(--bg)', borderRadius: 12, padding: 20, border: '1px solid var(--line)' }}>
          <div className="hd"><h3 style={{ margin: 0 }}>Add lender to sequence</h3><button className="btn sm" onClick={() => setAddOpen(false)}>Close</button></div>
          <p className="mute" style={{ margin: '8px 0' }}>Search for a lender in your CRM and add them to the outreach sequence.</p>
          <input className="srch" style={{ width: '100%', marginBottom: 12 }} placeholder="Search lender name or email…" value={addQ} onChange={(e) => setAddQ(e.target.value)} autoFocus />
          <div style={{ maxHeight: 320, overflow: 'auto' }}>
            {lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return t && [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).slice(0, 20).map((l) => (
              <div key={l.id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <div className="t1">{l.name}</div>
                  <div className="t2">{l.email || 'No email'}{l.phone ? ` · ${l.phone}` : ''}</div>
                </div>
                {enrolledKeys.has(l.id) ? <span className="badge b-acc">Already added</span> : (
                  <button className="btn sm" disabled={addBusy || !l.email} onClick={async () => {
                    setAddBusy(true);
                    try {
                      await call('import', { sequence: 'lender_outreach' });
                      await load(); setMsg(`Lenders enrolled. Nothing was sent.`);
                    } catch (e) { setMsg((e as Error).message); }
                    setAddBusy(false);
                  }}>{l.email ? 'Add' : 'No email'}</button>
                )}
              </div>
            ))}
            {addQ.trim() && !lenders.filter((l) => { const t = addQ.trim().toLowerCase(); return [l.name, l.email, l.contact].some((v) => String(v || '').toLowerCase().includes(t)); }).length ? <p className="mute">No lenders found matching &quot;{addQ}&quot;</p> : null}
            {!addQ.trim() ? <p className="mute">Type a lender name to search</p> : null}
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
  const total = 5;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0/.35)', display: 'flex', justifyContent: 'flex-end' }} onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} style={{ width: 'min(760px,100%)', height: '100%', overflow: 'auto', background: 'var(--bg)', borderLeft: '1px solid var(--line)', padding: 18 }}>
        {!d ? <div className="loadbox"><span className="spinner lg" /><b>Loading lender…</b></div> : d.error ? <p>{d.error}</p> : <>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}><h2 style={{ margin: 0 }}>{m.business}</h2><div className="mute">{m.contact_name || 'No contact name'} · {m.email}{m.phone ? ' · ' + m.phone : ''}</div></div>
            <button className="btn sm" onClick={onClose}>Close</button>
          </div>
          {note ? <div className="alert acc" role="status" style={{ margin: '8px 0' }}><span>{note}</span></div> : null}

          <div className="card" style={{ marginTop: 12, borderColor: 'var(--acc)' }}>
            <small className="mute">CURRENT STATUS · NEXT ACTION</small>
            <div style={{ fontSize: 17, fontWeight: 600, marginTop: 2 }}>{m.next_action || (m.status === 'not_started' ? 'Generate the emails' : '—')}</div>
            <div className="row" style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
              <Badge s={m.status} />{m.reply_category ? <span className="badge">{m.reply_category}</span> : null}
            </div>
          </div>

          <div className="grid g2" style={{ marginTop: 12 }}>
            <div className="card"><h3 style={{ marginTop: 0 }}>Lender details</h3>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: '6px 10px', fontSize: 14 }}>
                <dt className="mute">Lender</dt><dd>{m.business || '—'}</dd>
                <dt className="mute">Contact</dt><dd>{m.contact_name || '—'}</dd>
                <dt className="mute">Email</dt><dd>{m.email || '—'}</dd>
                <dt className="mute">Phone</dt><dd>{m.phone || '—'}</dd>
              </dl>
            </div>
            <div className="card"><h3 style={{ marginTop: 0 }}>Outreach status</h3>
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
            <div className="hd"><h3 style={{ margin: 0 }}>Email sequence (5 emails, 21 days)</h3>
              <span className="row" style={{ gap: 6 }}>
                {(d.emails || []).some((e: any) => e.status === 'draft') ? <Btn k="approve" w={w} doing="Approving and sending…" className="btn sm pri" onClick={() => { if (confirm(`Approve and SEND to ${m?.email}? Day 1 is emailed now, the rest on their days unless they reply.`)) act(async () => { const r = await call('approve', { ids: [id] }); if (r.errors?.length) throw new Error(r.errors[0]); }, 'Approved. Day 1 was sent; the other emails go out on their days.', 'approve'); }}>Approve sequence</Btn> : null}
                <Btn k="drafts" w={w} doing="Making Gmail draft…" className="btn sm" onClick={() => act(() => call('drafts', { ids: [id] }).then((r) => { if (!r.results[0]?.ok) throw new Error(r.results[0]?.error || 'not made'); }), 'Gmail drafts made.', 'drafts')}>Make Gmail draft</Btn>
              </span>
            </div>
            {!(d.emails || []).length ? <p className="mute">Emails are ready. Open to review them.</p> : null}
            {(d.emails || []).map((e: any) => (
              <div key={e.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
                <div className="row" style={{ gap: 8 }}>
                  <b>Day {e.day}</b><span className="mute" style={{ flex: 1 }}>{e.purpose}</span>
                  <span className={'badge ' + (e.status === 'sent' ? 'b-good' : e.status === 'approved' ? 'b-acc' : e.status === 'failed' ? 'b-bad' : '')}>{e.status}{e.status === 'approved' ? ` · ${when(e.scheduled_for)}` : e.status === 'sent' ? ` · ${when(e.sent_at)}` : ''}</span>
                </div>
                {edit?.id === e.id ? (
                  <div style={{ marginTop: 6 }}>
                    <input className="srch" style={{ width: '100%', marginBottom: 6 }} value={edit.subject} onChange={(x) => setEdit({ ...edit, subject: x.target.value })} aria-label="Subject" />
                    <textarea style={{ width: '100%', minHeight: 180, padding: 8, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--ink)', font: 'inherit' }} value={edit.body} onChange={(x) => setEdit({ ...edit, body: x.target.value })} aria-label="Body" />
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <Btn k="save" w={w} doing="Saving…" className="btn sm pri" onClick={() => act(async () => { const r = await fetch('/api/nurture/merchant', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emailId: e.id, subject: edit.subject, body: edit.body }) }); if (!r.ok) throw new Error((await r.json()).error); setEdit(null); }, 'Saved.', 'save')}>Save</Btn>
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
                  <small>{x.direction === 'out' ? 'Sent' : 'Received'} {when(x.occurred_at)}</small>
                </div>
              ))}
            </div> : <p className="mute">No emails sent or received yet.</p>}
          </div>

          <div className="row" style={{ gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            <Btn k="pause" w={w} doing="Pausing…" className="btn sm" onClick={() => act(() => call('pause', { ids: [id] }), 'Paused.', 'pause')}>Pause</Btn>
            <Btn k="resume" w={w} doing="Resuming…" className="btn sm" onClick={() => act(() => call('resume', { ids: [id] }), 'Resumed.', 'resume')}>Resume</Btn>
            <Btn k="stop" w={w} doing="Stopping…" className="btn sm" onClick={() => { if (confirm('Stop this sequence? Unsent emails are cancelled.')) act(() => call('stop', { ids: [id] }), 'Stopped.', 'stop'); }}>Stop</Btn>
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
