'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// folder = shown inside a Nurture folder: its one workflow, or an empty one that is created on the first Save.
// One manual email workflow: canvas, people and controls (user, 12/23). The rules for people already in it are in
// supabase/migrations/20261224000047_email_workflows.sql (email_workflow_save).
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PageHead } from '@/components/crm/ui';
import { EmailWorkflowCanvas } from '@/components/crm/EmailWorkflowCanvas';
import { NurtureFill } from '@/components/crm/NurtureFill';
import { WfModal } from '@/components/crm/WfModal';
import { FOLDERS } from '@/lib/workflows/folders';
import { isExact, templateSteps } from '@/lib/nurture/templates';
import { PERSON, saveFill, splitWait, STATUS, UNITS, waitText, wfGet, wfPost, type WfStep } from '@/lib/workflows/client';

const when = (t: string) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const clean = (s: any): WfStep => ({ id: s.id, kind: s.kind, subject: s.subject, body: s.body, wait_minutes: s.wait_minutes, workdays: !!s.workdays });
/** The 7 emails of a folder and the workdays between them, as new steps (nothing is saved yet). */
const fromTemplates = (folder: string): WfStep[] => templateSteps(folder).map((s) => ({ ...s, id: crypto.randomUUID() }));

export function EmailWorkflowPage({ id: given = '', folder, onDirty, stamp = 0 }: { id?: string; folder?: string; onDirty?: (d: boolean) => void; stamp?: number }) {
  const [id, setId] = useState(given);
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [steps, setStepsRaw] = useState<WfStep[]>([]);
  const [name, setNameRaw] = useState('');
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<'builder' | 'people'>('builder');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState<{ title: string; text: ReactNode; yes: string; go: () => void } | null>(null);
  const [adding, setAdding] = useState(false);
  const setSteps = useCallback((s: WfStep[]) => { setStepsRaw(s); setDirty(true); }, []);

  const load = useCallback(async (keepEdits = false, open = id) => {
    const j = open ? await wfGet('?id=' + encodeURIComponent(open)) : { workflow: { name: FOLDERS[folder!], status: 'draft', version: 1 }, steps: fromTemplates(folder!), people: [], sentByStep: {}, canDelete: false };
    setD(j);
    if (!keepEdits) { setStepsRaw(j.steps.map(clean)); setNameRaw(j.workflow.name); setDirty(false); }
    return j;
  }, [id, folder]);
  const first = useRef(load);
  useEffect(() => { (async () => {
    const own = folder ? (await wfGet('?folder=' + folder)).id || '' : given;
    if (own) setId(own);
    await first.current(false, own);
  })().catch((e) => setErr(e.message)); }, [folder, given]);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  // someone was paused or resumed in the Eligible list: new numbers, edits on the canvas stay
  const again = useRef(load); useEffect(() => { again.current = load; }, [load]);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; again.current(true).catch((e) => setErr(e.message)); } }, [stamp]);
  useEffect(() => { if (!dirty) return; const w = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', w); return () => removeEventListener('beforeunload', w); }, [dirty]);

  const act = async (what: string, f: () => Promise<string | void>) => {
    setBusy(what); setErr(''); setNote(''); setAsk(null);
    try { setNote((await f()) || ''); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  };
  const here = useMemo(() => { const o: Record<string, number> = {}; for (const p of d?.people || []) if (p.status === 'active' && p.step_id) o[p.step_id] = (o[p.step_id] || 0) + 1; return o; }, [d]);
  if (!d && folder) return <div className="card" style={{ margin: '0 0 16px' }}>{err ? <span role="alert">{err}</span> : <span className="mute"><span className="spinner" />Loading the workflow…</span>}</div>;
  if (!d) return <main className="view"><PageHead crumb={<Link href="/nurture">Nurture Sequence</Link>} title="Workflow" />{err ? <div className="alert warn" role="alert"><span>{err}</span></div> : <div className="mute"><span className="spinner" />Loading…</div>}</main>;

  const wf = d.workflow, inside = d.people.filter((p: any) => p.status === 'active').length, step = steps.find((s) => s.id === sel) || null;
  const edit = (x: Partial<WfStep>) => setSteps(steps.map((s) => (s.id === sel ? { ...s, ...x } : s)));
  const at = steps.findIndex((s) => s.id === sel);
  const move = (by: number) => { const n = [...steps]; const [s] = n.splice(at, 1); n.splice(at + by, 0, s); setSteps(n); };

  const doSave = () => act('save', async () => {
    let own = id;
    if (!own) { own = (await wfPost('create', { name, folder })).id; setId(own); }
    await wfPost('save', { id: own, version: wf.version, name, steps }); await load(false, own); return 'Saved.';
  });
  const save = () => (inside ? act('save', async () => {
    const { preview: p } = await wfPost('save', { id, version: wf.version, name, steps, preview: true });
    const lines = [`${people(p.people)} ${p.people === 1 ? 'is' : 'are'} in this workflow. Everyone keeps their place and nobody gets the same email twice.`,
      p.moved ? `${people(p.moved)}: their step was removed, so they move to the next step.` : '',
      p.dueNow ? `${people(p.dueNow)}: their wait ends with this change, so they go on ${wf.status === 'active' ? 'within about 15 minutes' : 'when the workflow is active'}.` : '',
      p.finished ? `${people(p.finished)}: no steps are left for them, so they finish.` : ''].filter(Boolean);
    setAsk({ title: 'Save these changes?', text: <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>, yes: 'Save', go: doSave });
  }) : doSave());
  const status = (s: string, done: string) => act(s, async () => { await wfPost('status', { id, status: s }); if (s === 'deleted') { if (!folder) { router.push(wf.campaign ? '/marketing' : '/nurture'); return; } setId(''); setSel(null); setTab('builder'); await load(false, ''); return 'Deleted. This folder starts again with the 7 template emails.'; } await load(true); return done; });
  const activate = () => act('check', async () => {
    if (folder) await wfPost('sync', { id }); // so the number below includes who joined the folder since
    const n = (await load(true)).people.filter((p: any) => p.status === 'active').length;
    setAsk({ title: n ? `Start emailing ${people(n)}?` : folder ? 'Approve this sequence?' : wf.campaign ? 'Approve this campaign?' : 'Activate this workflow?', yes: `${folder || wf.campaign ? 'Approve' : 'Activate'}${n ? ` for ${people(n)}` : ''}`, go: () => status('active', 'Active. Emails go out by themselves from now on.'),
      text: <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
        <li>{n ? <><b>{people(n)}</b> will get its emails, each when their step is due.</> : 'Nobody is in it yet. Anyone you add starts within about 15 minutes.'}</li>
        <li>Emails go out from info@ without asking again, up to 25 every 15 minutes.</li>
        {folder ? <li>New people in this folder join by themselves and get the emails too. To leave someone out, pause them in the Eligible list first.</li> : null}
      </ul> });
  });
  const remove = () => setAsk({ title: 'Delete this workflow?', yes: 'Delete', go: () => status('deleted', ''), text: <p style={{ margin: 0 }}>{inside ? `${people(inside)} will stop and get no more emails from it. ` : ''}The email history is kept in the database, but the workflow cannot be opened again.</p> });

  const info = <span className="row" style={{ gap: 8 }}><span className={'badge ' + STATUS[wf.status][1]}>{STATUS[wf.status][0]}</span><span>{inside} in workflow{dirty ? ' · Changes not saved yet' : ''}</span></span>;
  const buttons = <>
          <button className="btn" disabled={(!dirty && !!id) || !!busy} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
          {wf.status === 'active' ? <button className="btn" disabled={!!busy} onClick={() => status('paused', 'Paused. Nothing is sent until you activate it again.')}>Pause</button>
            : <button className="btn pri" disabled={!id || dirty || !!busy} title={!id || dirty ? 'Save your changes first' : undefined} onClick={activate}>{folder || wf.campaign ? 'Approve' : 'Activate'}</button>}
          {folder ? <button className="btn" disabled={!!busy} onClick={() => setAsk({ title: 'Load the 7 template emails?', yes: 'Load', text: <p style={{ margin: 0 }}>The steps on this page are replaced by the approved templates, on workdays 1, 3, 5, 7, 9, 11 and 14. Nothing changes for anyone until you press Save.</p>, go: () => { setAsk(null); setSel(null); setSteps(fromTemplates(folder)); } })}>Load templates</button> : null}
          {d.canDelete ? <button className="btn" style={{ color: 'var(--bad)' }} disabled={!!busy} onClick={remove}>Delete</button> : null}
  </>;
  const inner = (
    <>
      {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}
      {note ? <div className="alert good" role="status"><span>{note}</span></div> : null}
      {wf.campaign ? <NurtureFill seq={wf.campaign} fill={d.fill || {}} save={async (f) => { await saveFill(f); await load(true); }} /> : null}
      <div className="tabs">
        <button className={tab === 'builder' ? 'on' : ''} onClick={() => setTab('builder')}>Builder</button>
        <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>People · {d.people.length}</button>
      </div>

      {tab === 'builder' ? (
        <div className="wfb">
          <style>{'.wfb{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px;align-items:start}.wfb>.card{margin:0}@media(max-width:1000px){.wfb{grid-template-columns:minmax(0,1fr)}}'}</style>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <EmailWorkflowCanvas steps={steps} setSteps={setSteps} selected={sel} select={setSel} here={here} sent={d.sentByStep} inPage={!!folder} />
          </div>
          <div className="card">
            {!step ? (
              <div className="fg" style={{ gridTemplateColumns: '1fr' }}>
                <label>Workflow name<input value={name} maxLength={120} onChange={(e) => { setNameRaw(e.target.value); setDirty(true); }} /></label>
                <p className="mute" style={{ margin: 0, fontSize: 13 }}>Press <b>+</b> to add a step. Click a step to edit it, or drag it up or down to move it.</p>
              </div>
            ) : (
              <div className="fg" style={{ gridTemplateColumns: '1fr' }} key={step.id}>
                <h3 style={{ margin: 0, fontSize: 16 }}>{at + 1}. {step.kind === 'email' ? 'Send Email' : step.kind === 'wait' ? 'Wait' : 'Remove from Workflow'}</h3>
                {step.kind === 'email' ? <>
                  <label>Subject<input value={step.subject} maxLength={200} onChange={(e) => edit({ subject: e.target.value })} /></label>
                  <label>Text<textarea value={step.body} maxLength={10000} style={{ height: 240 }} onChange={(e) => edit({ body: e.target.value })} /></label>
                  <p className="mute" style={{ margin: 0, fontSize: 13 }}>{isExact(step.body) ? 'Goes out word for word. {FIRST-NAME}, {BUSINESS}, {LENDER} and the [brackets] are filled in for each person.' : '“Hi (first name),” and the Allstate signature are added by themselves.'}</p>
                </> : step.kind === 'wait' ? <WaitEdit minutes={step.wait_minutes} workdays={!!step.workdays} set={(m, w) => edit({ wait_minutes: m, workdays: w })} />
                  : <p style={{ margin: 0 }}>Anyone who reaches this step leaves the workflow. Steps after it are not run.</p>}
                <div className="row">
                  <button className="btn sm" disabled={at <= 0} onClick={() => move(-1)}>↑ Move up</button>
                  <button className="btn sm" disabled={at >= steps.length - 1} onClick={() => move(1)}>↓ Move down</button>
                  <button className="btn sm" style={{ color: 'var(--bad)' }} onClick={() => { setSteps(steps.filter((s) => s.id !== sel)); setSel(null); }}>Remove step</button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : <People d={d} busy={!!busy || !id} onAdd={() => setAdding(true)} onRemove={(ids) => setAsk({ title: `Remove ${people(ids.length)}?`, yes: 'Remove', text: <p style={{ margin: 0 }}>They get no more emails from this workflow. Their history stays here.</p>,
        go: () => act('remove', async () => { const r = await wfPost('remove', { people: ids }); await load(true); return `${people(r.removed)} removed.`; }) })} />}

      {adding ? <AddPeople campaign={wf.campaign || ''} inIt={new Set(d.people.filter((p: any) => ['active', 'paused', 'finished'].includes(p.status)).map((p: any) => p.email))} active={wf.status === 'active'} onClose={() => setAdding(false)}
        onAdd={(refs) => { setAdding(false); act('add', async () => {
          const r = await wfPost('add', { id, refs }); await load(true);
          return [`${people(r.added)} added`, r.back ? `${r.back} added back (they go on where they stopped)` : '', r.alreadyIn ? `${r.alreadyIn} already in it` : '', r.finished ? `${r.finished} already finished it` : '',
            r.blocked.length ? `not added: ${r.blocked.map((b: any) => `${b.email} (${b.why})`).join(', ')}` : ''].filter(Boolean).join(' · ') + '.';
        }); }} /> : null}
      {ask ? <WfModal title={ask.title} onClose={() => setAsk(null)}>{ask.text}<div className="mact"><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn pri" onClick={ask.go}>{ask.yes}</button></div></WfModal> : null}
    </>
  );
  if (folder) return (
    <section className="card" style={{ margin: '0 0 16px' }} aria-label="Email workflow">
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 200 }}><h2 style={{ fontSize: 18, margin: '0 0 4px', overflowWrap: 'anywhere' }}>{wf.name}</h2>{info}</div>
        <div className="row" style={{ gap: 8 }}>{buttons}</div>
      </div>
      {inner}
    </section>
  );
  return (
    <main className="view">
      <PageHead crumb={wf.campaign ? <><Link href="/marketing">Marketing</Link> / Campaign</> : <><Link href="/nurture">Nurture Sequence</Link> / Workflow</>} title={wf.name} sub={info} actions={buttons} />
      {inner}
    </main>
  );
}

const WORKDAY = -1; // the unit "workdays": days, Monday to Friday
function WaitEdit({ minutes, workdays, set }: { minutes: number; workdays: boolean; set: (m: number, workdays: boolean) => void }) {
  const [unit, setUnit] = useState(workdays ? WORKDAY : splitWait(minutes)[1]);
  const [n, setN] = useState(String(minutes / (workdays ? 1440 : unit) || ''));
  const put = (v: string, u: number) => { setN(v); setUnit(u); set(Math.min(525600, Math.max(0, u === WORKDAY ? Math.round(+v || 0) * 1440 : Math.round((+v || 0) * u))), u === WORKDAY); };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <label>Wait for<input type="number" min={1} value={n} onChange={(e) => put(e.target.value, unit)} /></label>
      <label>Unit<select value={unit} onChange={(e) => put(n, +e.target.value)}>{UNITS.map(([t, m]) => <option key={t} value={m}>{t}</option>)}<option value={WORKDAY}>workdays</option></select></label>
    </div>
  );
}

function People({ d, busy, onAdd, onRemove }: { d: any; busy: boolean; onAdd: () => void; onRemove: (ids: string[]) => void }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [max, setMax] = useState(100);
  const n = new Map<string, number>(d.steps.map((s: any, i: number) => [s.id, i + 1])), byId = new Map<string, any>(d.steps.map((s: any) => [s.id, s]));
  const rows = d.people.filter((p: any) => (p.name + ' ' + p.business + ' ' + p.email + ' ' + (p.deal_code || '')).toLowerCase().includes(q.toLowerCase()));
  const canGo = (p: any) => ['active', 'failed'].includes(p.status), sel = d.people.filter((p: any) => picked.has(p.id) && canGo(p)).map((p: any) => p.id);
  const stepText = (p: any) => { const s = byId.get(p.step_id); return !s ? '—' : `${n.get(s.id)}. ${s.kind === 'email' ? s.subject || 'Email' : s.kind === 'wait' ? waitText(s.wait_minutes, s.workdays) : 'Remove from Workflow'}`; };
  // what they get next and when: the end of a wait, or the next run
  const next = (p: any) => (p.status !== 'active' || !p.step_id ? p.note || '—' : d.workflow.status !== 'active' ? 'Not running' : Date.parse(p.due_at) > Date.now() ? when(p.due_at) : 'Next run (within 15 min)');
  return (
    <>
      <div className="filters">
        <button className="btn pri" disabled={busy} onClick={onAdd}>+ Add people</button>
        {sel.length ? <button className="btn" disabled={busy} style={{ color: 'var(--bad)' }} onClick={() => onRemove(sel)}>Remove {sel.length}</button> : null}
        <input placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
      </div>
      {!d.people.length ? <div className="card mute">{d.workflow.id ? 'Nobody is in this workflow yet.' : 'Save the workflow first, then add people here.'}</div> : (
        <div className="tw"><table>
          <thead><tr><th></th><th>Person</th><th>Status</th><th>Current step</th><th>Next</th><th>Emails sent</th><th></th></tr></thead>
          <tbody>{rows.slice(0, max).map((p: any) => (
            <Fragment key={p.id}>
              <tr>
                <td><input type="checkbox" disabled={!canGo(p)} checked={picked.has(p.id) && canGo(p)} aria-label={`Select ${p.business || p.email}`} onChange={() => { const s = new Set(picked); if (!s.delete(p.id)) s.add(p.id); setPicked(s); }} /></td>
                <td><b>{p.deal_code ? <Link href={'/deals/' + encodeURIComponent(p.deal_code)}>{p.business || p.name || p.email}</Link> : p.business || p.name || p.email}</b><div className="mute" style={{ fontSize: 13 }}>{[p.name, p.email].filter(Boolean).join(' · ')}</div></td>
                <td><span className={'badge ' + PERSON[p.status][1]}>{PERSON[p.status][0]}</span></td>
                <td>{stepText(p)}</td><td>{next(p)}</td><td>{p.sent}</td>
                <td><div style={{ display: 'grid', gap: 6, width: 84 }}><button className="btn sm" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>History</button>
                  {canGo(p) ? <button className="btn sm" disabled={busy} onClick={() => onRemove([p.id])}>Remove</button> : null}</div></td>
              </tr>
              {open === p.id ? <tr><td></td><td colSpan={6}><History id={p.id} stamp={p.updated_at} /></td></tr> : null}
            </Fragment>
          ))}</tbody>
        </table></div>
      )}
      {rows.length > max ? <button className="btn" style={{ marginTop: 10 }} onClick={() => setMax(max + 100)}>Show more ({rows.length - max} left)</button> : null}
    </>
  );
}

const WHAT: Record<string, string> = { added: 'Added to the workflow', waited: 'Wait finished', moved: 'Moved', finished: 'Finished the workflow', paused: 'Paused by hand', resumed: 'Resumed', removed: 'Removed from the workflow', replied: 'Replied: stopped', opted_out: 'Opted out: stopped', stopped: 'Stopped', failed: 'On hold' };
const MAIL: Record<string, string> = { sent: 'Email sent', sending: 'Email on its way', retry: 'Email not sent yet, will be tried again', failed: 'Email could not be sent' };
function History({ id, stamp }: { id: string; stamp: string }) {
  const [h, setH] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { let on = true; wfGet('?person=' + id).then((j) => on && setH(j.history), (e) => on && setErr(e.message)); return () => { on = false; }; }, [id, stamp]);
  if (err) return <span>{err}</span>;
  if (!h) return <span className="mute"><span className="spinner" />Loading…</span>;
  return (
    <div style={{ display: 'grid', gap: 8, whiteSpace: 'normal' }}>
      {h.map((x) => (
        <div key={x.id} style={{ display: 'flex', gap: 12 }}>
          <span className="mute" style={{ flex: '0 0 130px', fontSize: 13 }}>{when(x.at)}</span>
          <div style={{ minWidth: 0 }}>
            {x.kind === 'email' ? <details><summary style={{ cursor: 'pointer' }}><b>{MAIL[x.status]}:</b> {x.subject}</summary><div className="mute" style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 6 }}>{x.body}</div></details> : <b>{WHAT[x.kind]}</b>}
            {x.detail ? <div className="mute" style={{ fontSize: 13 }}>{x.detail}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function AddPeople({ campaign, inIt, active, onClose, onAdd }: { campaign: string; inIt: Set<string>; active: boolean; onClose: () => void; onAdd: (refs: string[]) => void }) {
  const [all, setAll] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [type, setType] = useState(campaign === 'lender_outreach' ? 'Lender' : 'Deal');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // email -> which record
  useEffect(() => { wfGet(campaign ? '?audience=' + campaign : '?contacts=1').then((j) => setAll(j.people || j.contacts), (e) => setErr(e.message)); }, [campaign]);
  const types = [...new Set([...(campaign === 'lender_outreach' ? [] : ['Deal']), ...(all || []).map((c) => c.type)])];
  const rows = (all || []).filter((c) => c.type === type && (c.name + ' ' + c.business + ' ' + c.email + ' ' + (c.code || '') + ' ' + (c.stage || '')).toLowerCase().includes(q.toLowerCase()));
  const free = rows.filter((c) => c.email && !inIt.has(c.email) && !c.why);
  const allOn = free.length > 0 && free.every((c) => picked.has(c.email));
  const toggle = (c: any) => { const m = new Map(picked); if (!m.delete(c.email)) m.set(c.email, c.ref); setPicked(m); };
  return (
    <WfModal title="Add people" onClose={onClose} wide>
      {err ? <div className="alert warn"><span>{err}</span></div> : null}
      <div className="filters">
        {types.map((t) => <button key={t} className={'chip' + (type === t ? ' on' : '')} onClick={() => setType(t)}>{t === 'Deal' ? 'Deals' : t === 'Lender' ? 'Lenders' : t === 'Lead' ? 'Leads' : t} · {(all || []).filter((c) => c.type === t).length}</button>)}
        <input autoFocus placeholder="Search name, business, email or stage" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
      </div>
      {!all && !err ? <div className="mute"><span className="spinner" />Loading…</div> : null}
      <label className="row" style={{ padding: '6px 10px', fontWeight: 600, cursor: 'pointer' }}><input type="checkbox" checked={allOn} disabled={!free.length} onChange={() => { const m = new Map(picked); for (const c of free) { if (allOn) m.delete(c.email); else m.set(c.email, c.ref); } setPicked(m); }} />Select all {free.length} shown</label>
      <div style={{ maxHeight: '42vh', overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
        {rows.map((c) => { const why = !c.email ? 'No email' : inIt.has(c.email) ? 'Already in this workflow' : c.why || ''; return (
          <label key={c.ref} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', borderBottom: '1px solid var(--line)', cursor: why ? 'default' : 'pointer', opacity: why ? .55 : 1 }}>
            <input type="checkbox" disabled={!!why} checked={!why && picked.has(c.email)} onChange={() => toggle(c)} />
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}><b>{c.business || c.name || c.email}</b> <span className="mute" style={{ fontSize: 13 }}>{[c.code, c.name, c.email].filter(Boolean).join(' · ')}</span></span>
            {why ? <span className="mute" style={{ fontSize: 13 }}>{why}</span> : c.stage ? <span className="badge">{c.stage}</span> : null}
          </label>); })}
        {all && !rows.length ? <div className="mute" style={{ padding: 14 }}>Nobody found.</div> : null}
      </div>
      <p className="mute" style={{ fontSize: 13, margin: '10px 0 0' }}>{active ? `This workflow is active: the ${picked.size ? people(picked.size) : 'people'} you add will start getting emails within about 15 minutes.` : 'This workflow is not active: nothing is sent until you activate it.'}</p>
      <div className="mact"><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={!picked.size} onClick={() => onAdd([...picked.values()])}>Add {picked.size ? people(picked.size) : ''}</button></div>
    </WfModal>
  );
}
