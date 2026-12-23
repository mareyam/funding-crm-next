'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Marketing > Campaigns: the 9 nurture sequences as campaigns. Pick a sequence, then the audience, look at the emails
// as people will get them, and approve. Nothing is saved before the last step and nothing is sent before Approve.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NurtureFill } from './NurtureFill';
import { WfModal } from './WfModal';
import { audienceOf, FOOTER, openBrackets, sequence, SEQUENCES, type Fill } from '@/lib/nurture/templates';
import { saveFill, STATUS, wfGet, wfPost } from '@/lib/workflows/client';
import * as C from '@/lib/crm/calc';

type Person = { ref: string; type: string; code?: string; stage?: string; name: string; business: string; email: string; why: string; also: string };
type Mail = { day: number; subject: string; body: string };
type Group = { key: string; label: string; emails: Set<string>; first?: boolean };
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
/** The audiences and deal stages that fit each sequence: shown first. */
const FITS: Record<string, string[]> = { offer: ['stage:OFR'], statements: ['aud:docs', 'stage:DOC'], stage_docs: ['stage:DOC', 'aud:docs'], stage_ona: ['stage:ONA', 'aud:declined'],
  stage_review: ['stage:SUB', 'stage:REV'], stage_accepted: ['stage:ACC'], stage_funded: ['aud:funded', 'stage:FND'], renewal: ['aud:renewal', 'stage:RNW'], lender_outreach: ['type:Lender'] };

export function SequenceCampaigns({ aud, stages }: { aud: [string, string, any[]][]; stages: { id: string; name: string }[] }) {
  const [list, setList] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [open, setOpen] = useState('');
  const load = useCallback(() => wfGet('?campaigns=1').then((j) => { setList(j.campaigns); setErr(''); }, (e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (open) return <Setup key={open} seq={open} aud={aud} stages={stages} onClose={() => setOpen('')} onDone={(t) => { setOpen(''); setNote(t); load(); }} />;
  return (
    <section aria-label="Email sequences" style={{ marginBottom: 24 }}>
      <h2 style={{ margin: '0 0 4px' }}>Email sequences</h2>
      <p className="mute" style={{ margin: '0 0 12px', fontSize: 14 }}>The 9 Nurture sequences: 7 emails on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing is sent before you press Approve.</p>
      {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}
      {note ? <div className="alert good" role="status"><span>{note}</span></div> : null}
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', marginBottom: 16 }}>
        {SEQUENCES.map((s) => (
          <div key={s.key} className="card" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ flex: 1 }}><div className="t1" style={{ fontSize: 15 }}>{s.name}</div><div className="t2" style={{ marginTop: 3 }}>First email: {s.emails[0].subject}</div></div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={!list} onClick={() => { setNote(''); setOpen(s.key); }} aria-label={`Set up a ${s.name} campaign`}>Set up campaign</button>
          </div>
        ))}
      </div>
      {!list && !err ? <div className="mute"><span className="spinner" />Loading campaigns…</div> : null}
      {list?.length ? (
        <div className="tw"><table className="stack">
          <thead><tr><th>Campaign</th><th>Status</th><th className="num">People</th><th className="num">Still getting emails</th><th className="num">Emails sent</th><th className="num">Replies</th><th>Created</th><th></th></tr></thead>
          <tbody>{list.map((c) => (
            <tr key={c.id}>
              <td><div className="t1"><Link href={'/nurture/w/' + c.id}>{c.name}</Link></div><div className="t2">{sequence(c.campaign)?.name}</div></td>
              <td><span className={'badge ' + STATUS[c.status][1]}>{STATUS[c.status][0]}</span></td>
              <td className="num">{c.people}</td><td className="num">{c.active}</td><td className="num">{c.sent}</td><td className="num">{c.replied}</td><td className="t2">{C.fdate(Date.parse(c.created_at))}</td>
              <td><Link className={'btn sm' + (c.status === 'draft' ? ' pri' : '')} href={'/nurture/w/' + c.id}>{c.status === 'draft' ? 'Review and approve' : 'Open'}</Link></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : null}
    </section>
  );
}

function Setup({ seq, aud, stages, onClose, onDone }: { seq: string; aud: [string, string, any[]][]; stages: { id: string; name: string }[]; onClose: () => void; onDone: (note: string) => void }) {
  const s = sequence(seq)!;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [all, setAll] = useState<Person[] | null>(null);
  const [fill, setFill] = useState<Fill>({});
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const [hand, setHand] = useState<Map<string, boolean>>(new Map()); // email -> ticked or unticked by hand
  const [name, setName] = useState(s.name);
  const [mails, setMails] = useState<Mail[]>(() => s.emails.map((e) => ({ day: e.day, subject: e.subject, body: `${e.body}\n\n${FOOTER}` })));
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(false);
  useEffect(() => { wfGet('?audience=' + seq).then((j) => { setAll(j.people); setFill(j.fill); }, (e) => setErr(e.message)); }, [seq]);

  const options = useMemo<Group[]>(() => {
    const list = all || [], set = (f: (p: Person) => boolean) => new Set(list.filter((p) => p.email && f(p)).map((p) => p.email));
    const mail = (x: any) => String(x.email || x.contact?.email || '').trim().toLowerCase();
    const out: Group[] = [
      ...aud.map(([k, l, rows]) => { const m = new Set(rows.map(mail)); return { key: 'aud:' + k, label: l, emails: set((p) => ['Deal', 'Lead'].includes(p.type) && m.has(p.email)) }; }),
      ...stages.map((x) => ({ key: 'stage:' + x.id, label: 'Deals: ' + x.name, emails: set((p) => p.type === 'Deal' && p.stage === x.id) })),
      ...[...new Set(list.map((p) => p.type))].map((t) => ({ key: 'type:' + t, label: t === 'Deal' ? 'All deals' : t === 'Lead' ? 'All leads' : t === 'Lender' ? 'All lenders' : `Contacts: ${t}`, emails: set((p) => p.type === t) })),
    ].map((g) => ({ ...g, first: FITS[seq]?.includes(g.key) }));
    return out.filter((g) => g.emails.size).sort((a, b) => +!!b.first - +!!a.first);
  }, [all, aud, stages, seq]);
  // one row per address; the deal comes first, because it knows the stage and the documents
  const rows = useMemo(() => { const m = new Map<string, Person>(); for (const p of all || []) { const o = m.get(p.email); if (p.email && (!o || (o.type !== 'Deal' && p.type === 'Deal'))) m.set(p.email, p); } return [...m.values()]; }, [all]);
  const inGroup = useMemo(() => { const x = new Set<string>(); for (const g of options) if (groups.has(g.key)) for (const e of g.emails) x.add(e); return x; }, [options, groups]);
  const isOn = (p: Person) => !p.why && (hand.get(p.email) ?? inGroup.has(p.email));
  const chosen = rows.filter(isOn);
  const gaps = openBrackets(mails.map((m) => ({ kind: 'email', subject: m.subject, body: m.body })), fill);
  const empty = mails.findIndex((m) => !m.subject.trim() || !m.body.trim());
  const ready = !gaps.length && empty < 0;

  const send = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'draft'); setErr(''); setAsk(false);
    try {
      const r = await wfPost('campaign', { key: seq, name, refs: chosen.map((p) => p.ref), emails: mails.map(({ subject, body }) => ({ subject, body })), approve });
      const left = r.blocked?.length ? ` ${people(r.blocked.length)} left out: ${r.blocked.map((b: any) => `${b.email} (${b.why})`).join(', ')}.` : '';
      onDone((approve ? `"${name}" is approved for ${people(r.added)}. The first emails go out within about 15 minutes, Monday to Friday.` : `"${name}" is saved as a draft with ${people(r.added)}. Nothing is sent until you approve it.`) + left);
    } catch (e) { setErr((e as Error).message); setBusy(''); }
  };
  const touched = !!hand.size || !!groups.size || mails.some((m, i) => m.subject !== s.emails[i].subject || m.body !== `${s.emails[i].body}\n\n${FOOTER}`);

  return (
    <section className="card" aria-label={`${s.name} campaign`} style={{ marginBottom: 24 }}>
      <div className="hd" style={{ flexWrap: 'wrap', gap: 10 }}>
        <h2>{s.name} campaign</h2>
        <button className="btn sm" disabled={!!busy} onClick={() => { if (!touched || confirm('Close without saving this campaign?')) onClose(); }}>Close</button>
      </div>
      <div className="tabs" style={{ marginBottom: 14 }}>
        {([[1, 'Audience'], [2, 'Preview'], [3, 'Approve']] as const).map(([n, l]) => (
          <button key={n} className={step === n ? 'on' : ''} aria-current={step === n ? 'step' : undefined} disabled={!!busy || (n > 1 && !chosen.length)} onClick={() => setStep(n)}>{n}. {l}{n === 1 && chosen.length ? ` · ${chosen.length}` : ''}</button>
        ))}
      </div>
      {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}
      {!all ? (err ? null : <div className="mute"><span className="spinner" />Loading people…</div>)
        : step === 1 ? <Audience seq={seq} options={options} rows={rows} groups={groups} inGroup={inGroup} isOn={isOn} stages={stages}
            toggleGroup={(k) => { const g = new Set(groups); if (!g.delete(k)) g.add(k); setGroups(g); }}
            set={(ps, on) => { const m = new Map(hand); for (const p of ps) { if (on === inGroup.has(p.email)) m.delete(p.email); else m.set(p.email, on); } setHand(m); }} />
          : step === 2 ? <Preview seq={seq} mails={mails} setMails={setMails} fill={fill} setFill={setFill} chosen={chosen} />
            : (
              <div style={{ maxWidth: 640 }}>
                <div className="fg" style={{ gridTemplateColumns: '1fr', marginBottom: 14 }}><label>Campaign name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label></div>
                <ul style={{ margin: '0 0 14px', paddingLeft: 20, lineHeight: 1.7 }}>
                  <li><b>{people(chosen.length)}</b> will get this sequence: {chosen.slice(0, 5).map((p) => p.business || p.name || p.email).join(', ')}{chosen.length > 5 ? ` and ${chosen.length - 5} more` : ''}.</li>
                  <li>7 emails each, on workdays 1, 3, 5, 7, 9, 11 and 14.</li>
                  <li>Someone stops getting them when they reply, opt out, or their deal moves to another stage.</li>
                  {chosen.some((p) => p.also) ? <li><b>{people(chosen.filter((p) => p.also).length)}</b> also {chosen.filter((p) => p.also).length === 1 ? 'gets' : 'get'} emails from another workflow right now. You can untick them under Audience.</li> : null}
                </ul>
                {!ready ? <div className="alert warn" role="status"><span>{empty >= 0 ? `Email ${empty + 1} needs a subject and text.` : <>Fill these in before you approve: {[...new Set(gaps.flatMap((g) => g.open))].join(', ')}.</>}</span><button className="btn sm" onClick={() => setStep(2)}>Open Preview</button></div> : null}
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn" disabled={!!busy || !name.trim()} onClick={() => send(false)}>{busy === 'draft' ? 'Saving…' : 'Save as draft'}</button>
                  <button className="btn pri" disabled={!!busy || !ready || !name.trim()} onClick={() => setAsk(true)}>{busy === 'approve' ? 'Approving…' : 'Approve'}</button>
                </div>
              </div>
            )}
      {step < 3 && all ? <div className="row" style={{ justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
        <span className="mute" style={{ fontSize: 14 }}>{people(chosen.length)} chosen</span>
        {step === 2 ? <button className="btn" onClick={() => setStep(1)}>Back</button> : null}
        <button className="btn pri" disabled={!chosen.length} onClick={() => setStep(step === 1 ? 2 : 3)}>Next: {step === 1 ? 'Preview' : 'Approve'}</button>
      </div> : null}
      {ask ? <WfModal title={`Start emailing ${people(chosen.length)}?`} onClose={() => setAsk(false)}>
        <p style={{ margin: 0 }}>The first email goes out from info@ within about 15 minutes, Monday to Friday. The other 6 follow by themselves. You can pause the campaign at any time.</p>
        <div className="mact"><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn pri" onClick={() => send(true)}>Approve for {people(chosen.length)}</button></div>
      </WfModal> : null}
    </section>
  );
}

function Audience({ seq, options, rows, groups, inGroup, isOn, toggleGroup, set, stages }: { seq: string; options: Group[]; rows: Person[]; groups: Set<string>; inGroup: Set<string>; isOn: (p: Person) => boolean;
  toggleGroup: (k: string) => void; set: (ps: Person[], on: boolean) => void; stages: { id: string; name: string }[] }) {
  const [q, setQ] = useState('');
  const [max, setMax] = useState(100);
  const kind = audienceOf(seq), find = q.trim().toLowerCase();
  const stageName = (id?: string) => stages.find((x) => x.id === id)?.name || id;
  const shown = rows.filter((p) => (find ? [p.business, p.name, p.email, p.code, stageName(p.stage)].join(' ').toLowerCase().includes(find) : inGroup.has(p.email) || isOn(p)));
  const free = shown.filter((p) => !p.why), allOn = free.length > 0 && free.every(isOn);
  const row = (g: Group) => <button key={g.key} className={'chip' + (groups.has(g.key) ? ' on' : '')} aria-pressed={groups.has(g.key)} onClick={() => toggleGroup(g.key)}>{g.label} · {g.emails.size}</button>;
  const fit = options.filter((g) => g.first), rest = options.filter((g) => !g.first);
  return (
    <>
      <p style={{ margin: '0 0 10px' }}>Choose who gets it. {kind === 'lenders' ? 'This sequence is written for lenders.' : kind === 'deals' ? 'This sequence lists what is missing on each deal, so only deals can be chosen.' : 'You can combine groups and untick anyone.'}</p>
      {fit.length ? <><div className="t2" style={{ marginBottom: 6 }}>Fits this sequence</div><div className="filters">{fit.map(row)}</div></> : null}
      {rest.length ? <><div className="t2" style={{ marginBottom: 6 }}>{fit.length ? 'Other groups' : 'Groups'}</div><div className="filters">{rest.map(row)}</div></> : null}
      <div className="filters"><input style={{ flex: 1, minWidth: 200, maxWidth: 420 }} placeholder="Or search a name, business, email or stage" value={q} onChange={(e) => { setQ(e.target.value); setMax(100); }} aria-label="Search people" /></div>
      {shown.length ? <>
        <label className="row" style={{ padding: '6px 10px', fontWeight: 600, cursor: 'pointer' }}><input type="checkbox" checked={allOn} disabled={!free.length} onChange={() => set(free, !allOn)} />Select all {free.length}{find ? ' found' : ''}</label>
        <div style={{ maxHeight: '46vh', overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
          {shown.slice(0, max).map((p) => (
            <label key={p.email} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center', padding: '8px 10px', borderBottom: '1px solid var(--line)', cursor: p.why ? 'default' : 'pointer' }}>
              <input type="checkbox" disabled={!!p.why} checked={isOn(p)} onChange={() => set([p], !isOn(p))} />
              <span style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}><b style={p.why ? { color: 'var(--mute)' } : undefined}>{p.business || p.name || p.email}</b> <span className="mute" style={{ fontSize: 13 }}>{[p.code, p.name, p.email].filter(Boolean).join(' · ')}</span></span>
              {p.why ? <span className="mute" style={{ fontSize: 13, textAlign: 'right' }}>{p.why}</span> : <>{p.also ? <span className="badge b-warn">Also in: {p.also}</span> : null}{p.stage ? <span className="badge">{stageName(p.stage)}</span> : null}</>}
            </label>
          ))}
        </div>
        {shown.length > max ? <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setMax(max + 200)}>Show more ({shown.length - max} left)</button> : null}
      </> : <div className="mute" style={{ padding: '14px 0' }}>{find ? 'Nobody found.' : 'Choose a group or search for someone.'}</div>}
    </>
  );
}

function Preview({ seq, mails, setMails, fill, setFill, chosen }: { seq: string; mails: Mail[]; setMails: (m: Mail[]) => void; fill: Fill; setFill: (f: Fill) => void; chosen: Person[] }) {
  const [at, setAt] = useState(0);
  const [who, setWho] = useState(chosen[0]?.ref || '');
  const [edit, setEdit] = useState(false);
  const [got, setGot] = useState<{ subject: string; html: string; open: string[] } | null>(null);
  const [err, setErr] = useState('');
  const m = mails[at], gaps = new Map(openBrackets(mails.map((x) => ({ kind: 'email', ...x })), fill).map((x) => [x.step - 1, x.open]));
  const put = (x: Partial<Mail>) => setMails(mails.map((y, i) => (i === at ? { ...y, ...x } : y)));
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => wfPost('preview', { key: seq, ref: who, emails: [{ subject: m.subject, body: m.body }] }).then((j) => { if (on) { setGot(j.emails[0]); setErr(''); } }, (e) => on && setErr(e.message)), 250);
    return () => { on = false; clearTimeout(t); };
  }, [seq, who, m.subject, m.body, fill]);
  const hint: ReactNode = got?.open.length ? <div className="alert warn"><span>Not filled in yet for this person: {got.open.join(', ')}. An email with a gap is never sent.</span></div> : null;
  return (
    <>
      <NurtureFill seq={seq} fill={fill} save={async (f) => {
        await saveFill(f); setFill({ ...fill, ...f });
      }} />
      <style>{'.sqp{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}@media(max-width:900px){.sqp{grid-template-columns:minmax(0,1fr)}}'}</style>
      <div className="sqp">
        <div style={{ display: 'grid', gap: 6 }}>
          {mails.map((x, i) => (
            <button key={x.day} onClick={() => setAt(i)} aria-pressed={at === i} style={{ textAlign: 'left', padding: '9px 11px', borderRadius: 9, cursor: 'pointer', font: 'inherit', color: 'inherit', border: `1px solid ${at === i ? 'var(--acc)' : 'var(--line)'}`, background: at === i ? 'var(--accsoft)' : 'var(--panel)' }}>
              <span className="t2">Workday {x.day}</span>{gaps.has(i) ? <span className="badge b-warn" style={{ marginLeft: 8 }}>Fill in</span> : null}
              <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{x.subject || 'No subject'}</div>
            </button>
          ))}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="filters">
            <label className="row" style={{ gap: 8 }}>As seen by <select value={who} onChange={(e) => setWho(e.target.value)} style={{ maxWidth: 280 }}>{chosen.slice(0, 200).map((p) => <option key={p.ref} value={p.ref}>{p.business || p.name || p.email}</option>)}</select></label>
            <button className="btn sm" aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? 'Done editing' : 'Edit this email'}</button>
          </div>
          {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}
          {edit ? (
            <div className="fg" style={{ gridTemplateColumns: '1fr', marginBottom: 14 }}>
              <label>Subject<input value={m.subject} maxLength={200} onChange={(e) => put({ subject: e.target.value })} /></label>
              <label>Text<textarea value={m.body} maxLength={10000} style={{ height: 260 }} onChange={(e) => put({ body: e.target.value })} /></label>
              <p className="mute" style={{ margin: 0, fontSize: 13 }}>This changes only this campaign, not the Nurture folder.</p>
            </div>
          ) : null}
          {hint}
          {got ? <div style={{ border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
            <div style={{ padding: '10px 14px', borderBottom: '1px solid #e3e6ea', color: '#111', fontSize: 14, overflowWrap: 'anywhere' }}><b>Subject:</b> {got.subject}</div>
            <iframe title={`Email of workday ${m.day}`} sandbox="" srcDoc={got.html} style={{ width: '100%', height: 460, border: 0, display: 'block' }} />
          </div> : <div className="mute"><span className="spinner" />Loading the preview…</div>}
        </div>
      </div>
    </>
  );
}
