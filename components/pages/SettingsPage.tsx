'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Av, Loading, Options, PageHead, StageBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';
import { useSession } from '@/components/auth/SessionProvider';
import { canSettings, isGlobal } from '@/lib/crm/access';
import { SlackCard } from '@/components/crm/SlackCard';

// Settings (original settings(), settingsMain(), productsTab(), importTab(), modelTab(), trustTab()).
// The open tab and the audit search belong to the original code (so "Settings → Integrations" links still land on
// the right tab). Every switch, button and form keeps the original action or form id.
const Toggle = ({ act, id, on }: { act: string; id: string; on: boolean }) => (
  <button className={'toggle' + (on ? ' on' : '')} data-act={act} data-id={id} aria-label="Toggle" aria-pressed={on ? 'true' : 'false'} />
);
const time = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function Workspace({ crm }: { crm: any }) {
  const S = crm.S;
  return (
    <div className="grid g2">
      {S.settings ? <SlackCard /> : null}
      <div className="card"><h2 style={{ marginBottom: 12 }}>Workspace</h2>
        <form id="wsform" key={S.settings.company + S.settings.user + S.settings.defPoints} className="fg">
          <label className="">Company name<input name="company" type="text" defaultValue={S.settings.company} /></label>
          <label className="">You are<select name="user" defaultValue={S.settings.user}><Options items={S.team.map((u: any) => [u.id, u.name])} /></select></label>
          <label className="">Default commission points (%)<input name="defPoints" type="number" defaultValue={S.settings.defPoints} step="0.25" min="0" /></label>
          <div className="w" style={{ gridColumn: '1/-1' }}><button className="btn pri">Save workspace</button></div>
        </form>
      </div>
      <div className="card"><div className="hd"><h2>Team</h2><button className="btn sm" data-act="new-member">+ Add member</button></div>
        <div className="list">{S.team.map((u: any) => (
          <div key={u.id}><Av crm={crm} id={u.id} /><div style={{ flex: 1 }}><div className="t1">{u.name}</div><div className="t2">{S.deals.filter((d: any) => d.owner === u.id && C.isOpen(S, d)).length} open deals</div></div><button className="btn sm" data-act="edit-member" data-id={u.id}>Edit</button></div>
        ))}</div>
      </div>
      <div className="card"><h2 style={{ marginBottom: 6 }}>Pipeline stages</h2><p className="mute" style={{ margin: '0 0 10px' }}>Win probability drives the weighted pipeline and commission forecast.</p>
        <div className="list">{S.stages.map((s: any) => (
          <div key={s.id} style={{ alignItems: 'center' }}><span style={{ flex: 1 }}><StageBadge crm={crm} id={s.id} /></span>
            <label className="row t2">Probability <input key={s.prob} className="inp" style={{ width: 80 }} type="number" min="0" max="100" defaultValue={Math.round(s.prob * 100)} data-act="prob" data-id={s.id} aria-label={'Probability for ' + s.name} />%</label></div>
        ))}</div>
      </div>
      <div className="card"><h2 style={{ marginBottom: 6 }}>Data</h2><p className="mute" style={{ margin: '0 0 12px' }}>Everything is saved in this browser on this computer. Export a backup regularly; import it on another computer to move your data.</p>
        <div className="row"><button className="btn" data-act="export-json">Download backup</button><button className="btn" data-act="copy-json">Copy backup</button><button className="btn" data-act="import-json">Import backup</button></div>
        <p className="note">The deals, leads and lenders you see first are sample data.</p>
      </div>
    </div>
  );
}

function Products({ crm }: { crm: any }) {
  const S = crm.S;
  return (
    <>
      <div className="card list">{crm.c.PRODUCTS.map((p: string) => {
        const ps = S.prodSet[p] || {}, dk = C.docsFor(S, p);
        return (
          <div key={p} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><h3>{p}</h3>
              <div className="row"><label className="t2">Default points <input key={String(ps.points ?? S.settings.defPoints)} className="inp" type="number" step="0.25" min="0" style={{ width: 80 }} defaultValue={ps.points ?? S.settings.defPoints} data-act="prod-pts" data-v={p} aria-label={'Default points for ' + p} />%</label>
                {S.extraProducts.includes(p) ? <button className="btn sm ghost" data-act="prod-del" data-v={p}>Remove</button> : null}</div>
            </div>
            <div className="row" style={{ gap: 4 }}>{Object.entries(crm.c.DOCS).map(([k, n]) => <button key={k} className={'chip' + (dk.includes(k) ? ' on' : '')} data-act="prod-doc" data-v={p} data-k={k}>{n as string}</button>)}</div>
          </div>
        );
      })}</div>
      <form id="prodform" className="row" style={{ marginTop: 12 }}>
        <input name="name" className="inp" placeholder="New product name, e.g. Revenue-based loan" required aria-label="New product" style={{ flex: 1, maxWidth: 360 }} />
        <button className="btn pri">Add product</button>
      </form>
      <p className="note">Highlighted documents are on that product&apos;s checklist. Changes apply to every deal of that product.</p>
    </>
  );
}

function ImportExport({ crm }: { crm: any }) {
  const S = crm.S;
  return (
    <div className="grid g2">
      <div className="card"><h2 style={{ marginBottom: 8 }}>Import leads from a spreadsheet</h2><p className="t2" style={{ margin: '0 0 10px' }}>Save your sheet as CSV with a header row. Recognised columns: name, business, phone, email, amount, source, city, state, product.</p>
        <button className="btn pri" data-act="imp-leads">Choose CSV file</button><p className="note">Example header: name,business,phone,email,amount,source</p></div>
      <div className="card"><h2 style={{ marginBottom: 8 }}>Export</h2>
        <div className="row">{[['deals', 'Deals'], ['leads', 'Leads'], ['lenders', 'Lenders'], ['contacts', 'Contacts'], ['tasks', 'Tasks'], ['calls', 'Call history']].map(([k, l]) => <button key={k} className="btn" data-act="exp" data-v={k}>{l} CSV</button>)}</div></div>
      <div className="card"><h2 style={{ marginBottom: 8 }}>Full backup</h2><p className="t2" style={{ margin: '0 0 10px' }}>{S.lastBackup ? 'Last backup ' + crm.h.ago(S.lastBackup) + '.' : 'No backup yet.'}</p>
        <div className="row"><button className="btn pri" data-act="export-json">Download backup</button><button className="btn" data-act="copy-json">Copy backup</button><button className="btn" data-act="import-json">Restore a backup</button></div></div>
    </div>
  );
}

function DataModel({ crm }: { crm: any }) {
  const S = crm.S, sum = (f: (d: any) => number) => S.deals.reduce((a: number, d: any) => a + f(d), 0);
  const M: [string, number, string][] = [['Deal', S.deals.length, 'id, business, industry, city, state, product, amount, use of funds, source, owner, stage, contact, financials, document checklist, files'],
    ['Submission', sum((d) => d.subs.length), 'deal, lender, date sent, status, note'], ['Offer', sum((d) => d.offers.length), 'deal, lender, amount, factor, term, payment frequency, points, status'],
    ['Funding', C.fundingRows(S).length, 'deal, lender, amount, date, points, commission, paid, at risk, clawed back'], ['Activity', sum((d) => d.act.length), 'deal, time, type, who, text'],
    ['Lead', S.leads.length, 'id, name, business, phone, email, city, state, product, amount, source, status, owner'],
    ['Lender', S.lenders.length, 'name, contact, products, size range, min revenue, min FICO, min time in business, max positions, restricted industries and states, points, reply time'],
    ['Contact', S.contacts.length, 'name, company, type, phone, email, notes'], ['Task', S.tasks.length, 'title, deal, due date, owner, done'],
    ['Intake item', S.intake.length, 'from, subject, kind, files, deal, checklist item, status'], ['Call', S.calls.length, 'contact, phone, outcome, duration, notes, who'],
    ['Conversation', S.convos.length, 'contact, phone, deal, messages'], ['Campaign', S.campaigns.length, 'name, channel, audience, message, status, sent, replies, applications'],
    ['Workflow', S.workflows.length, 'trigger, steps, active, runs'], ['Automation run', S.runs.length, 'workflow, target, result, detail'],
    ['Eligibility rule', S.rules.length, 'applies to, field, operator, value, result'], ['Audit entry', S.audit.length, 'time, who, what']];
  return (
    <div className="tw"><table className="stack">
      <thead><tr><th>Record</th><th className="num">Count</th><th>Fields</th></tr></thead>
      <tbody>{M.map(([n, c, f]) => <tr key={n}><td className="t1">{n}</td><td className="num">{c}</td><td className="t2">{f}</td></tr>)}</tbody>
    </table></div>
  );
}

/** Automatic daily backups (made every day by the server; last 30 kept). Owners can download any of them. */
function AutoBackups() {
  const [b, setB] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/backups', { cache: 'no-store' }).then(async (r) => { const j = await r.json().catch(() => ({})); if (r.ok) setB(j.backups || []); else setErr(j?.error || `Error ${r.status}`); }); }, []);
  return (
    <div className="card"><h2 style={{ marginBottom: 8 }}>Automatic daily backups</h2>
      <p className="t2" style={{ margin: '0 0 10px' }}>A full copy of every deal, lead, offer, task and note is saved once a day. The last 30 days are kept.</p>
      {err ? <p className="t2">{err}</p> : !b ? <div className="row" style={{ alignItems: 'center' }}><span className="spinner" /><span className="mute">Loading backups…</span></div>
        : !b.length ? <p className="t2">The first backup is made within the hour.</p>
        : <div className="list">{b.slice(0, 7).map((x) => <div key={x.day} style={{ alignItems: 'center' }}><span style={{ flex: 1 }}>{x.day}{x.size ? ` · ${Math.round(x.size / 1024)} KB` : ''}</span>{x.url ? <a className="btn sm" href={x.url}>Download</a> : null}</div>)}</div>}
    </div>
  );
}

function JobProgress() {
  const [d, setD] = useState<any | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/jobs', { cache: 'no-store' }).then(async (r) => { const j = await r.json().catch(() => ({})); if (r.ok) { setD(j); setErr(''); } else setErr(j?.error || `Error ${r.status}`); });
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);
  const retry = async () => { setBusy(true); await fetch('/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'retry' }) }); setBusy(false); load(); };
  const ago = (t?: string | null) => { if (!t) return 'never'; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const rows = d ? [
    { name: 'Gmail emails', ...d.gmail },
    { name: 'Jotform forms', ...d.jotform },
    { name: 'Nurture emails', ...d.nurture, last: null },
    { name: 'Lender document replies', ...d.stips, failed: 0, last: null },
  ] : [];
  const failed = d ? (d.gmail.failed + d.jotform.failed) : 0;
  return (
    <div className="card" style={{ gridColumn: '1 / -1' }}><h2 style={{ marginBottom: 8 }}>Background jobs</h2>
      <p className="t2" style={{ margin: '0 0 10px' }}>Every email and form is saved on a to-do list. If a job is stopped, the next run picks up exactly where it stopped. Failed items are retried automatically (5 tries). Updates every 30 seconds.</p>
      {err ? <p className="t2">{err}</p> : !d ? <div className="row" style={{ alignItems: 'center' }}><span className="spinner" /><span className="mute">Loading job progress…</span></div> : <>
        <table className="stack" style={{ width: "100%" }}>
          <thead><tr><th style={{ textAlign: 'left' }}>Job</th><th>Done</th><th>Waiting</th><th>Failed</th><th style={{ textAlign: 'left' }}>Last activity</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td style={{ textAlign: 'center' }}>{r.done}</td><td style={{ textAlign: 'center' }}>{r.waiting}</td>
            <td style={{ textAlign: 'center', color: r.failed ? 'var(--bad)' : undefined, fontWeight: r.failed ? 700 : undefined }}>{r.failed}</td><td>{r.last === null ? '' : ago(r.last)}</td></tr>)}
            {(d.sheets || []).map((s: any) => <tr key={s.sheet}><td>Sheet: {s.sheet}</td><td style={{ textAlign: 'center' }}>{s.updated + s.created}</td><td style={{ textAlign: 'center' }}>0</td>
              <td style={{ textAlign: 'center', color: s.errors ? 'var(--bad)' : undefined }}>{s.errors}</td><td>{ago(s.last)}</td></tr>)}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 10, alignItems: 'center' }}>
          <button className="btn" disabled={!failed || busy} onClick={retry}>{busy ? 'Retrying…' : `Retry failed (${failed})`}</button>
          <span className="mute">Gmail and Jotform failed items start again from try 1.</span>
        </div>
        {d.failedList?.length ? <details style={{ marginTop: 8 }}><summary className="t2">Why they failed</summary>
          <div className="list">{d.failedList.map((f: any) => <div key={f.source + f.item_id}><span style={{ flex: 1 }}>{f.source} · {String(f.last_error || '').slice(0, 160)}</span><span className="mute">{ago(f.updated_at)}</span></div>)}</div></details> : null}
      </>}
    </div>
  );
}

function Continuity({ crm }: { crm: any }) {
  const ses = useSession();
  const S = crm.S;
  return (
    <div className="grid g2">
      <div className="card"><h2 style={{ marginBottom: 8 }}>Where your data lives</h2><p style={{ margin: '0 0 8px' }}>All records are saved in your workspace database (Supabase). Every change is saved automatically, and everyone on the team sees the same data from any browser or computer.</p><p className="t2" style={{ margin: 0 }}>Agents only see their own leads and deals. Backups are still useful before big imports.</p></div>
      <JobProgress />
      {isGlobal(ses) ? <AutoBackups /> : null}
      <div className="card"><h2 style={{ marginBottom: 8 }}>Manual backup</h2><p style={{ margin: '0 0 10px' }}>{S.lastBackup ? 'Last backup ' + crm.h.ago(S.lastBackup) + '.' : <b style={{ color: 'var(--bad)' }}>No backup yet.</b>}</p>
        <div className="row"><button className="btn pri" data-act="export-json">Download backup</button><button className="btn" data-act="import-json">Restore</button></div></div>
      <div className="card"><h2 style={{ marginBottom: 8 }}>What works on its own</h2><p className="t2" style={{ margin: 0 }}>Pipeline, deals, documents checklist, lender matching, submissions, offers, commissions, tasks, calendar, contacts, rules, automations that create tasks, reports, audit log.</p></div>
      <div className="card"><h2 style={{ marginBottom: 8 }}>What needs an outside service</h2><p className="t2" style={{ margin: 0 }}>Delivering texts and emails, placing calls from the dialer, reading bank statements automatically, sending upload and lender links to people outside this computer, e-signatures, and webhooks. Those switches live in Integrations.</p></div>
    </div>
  );
}

export function SettingsPage() {
  const ses = useSession();
  const crm = useCrm();
  if (!crm) return <Loading />;
  if (!canSettings(ses)) return <main className="view"><PageHead crumb="Work" title="Settings" sub="Your role cannot open settings." /></main>;
  const S = crm.S as any, tab = crm.ui.getSetTab();
  const tabs = (
    <div className="tabs">
      {([['workspace', 'Workspace'], ['integrations', 'Integrations'], ['webhooks', 'Webhooks', S.webhooks.length], ['audit', 'Audit log'], ['products', 'Products'], ['import', 'Import & export'], ['model', 'Data model'], ['trust', 'Continuity & control']] as [string, string, number?][]).map(([k, l, c]) => (
        <button key={k} className={tab === k ? 'on' : ''} data-act="set-tab" data-v={k}>{l}{c !== undefined ? <span className="c">{c}</span> : null}</button>
      ))}
    </div>
  );
  let body: React.ReactNode;
  if (tab === 'products') body = <Products crm={crm} />;
  else if (tab === 'import') body = <ImportExport crm={crm} />;
  else if (tab === 'model') body = <DataModel crm={crm} />;
  else if (tab === 'trust') body = <Continuity crm={crm} />;
  else if (tab === 'integrations') {
    body = (
      <>
        <div className="alert acc"><div>These switches record which services you use and drive the CRM&apos;s behaviour (for example, automations that text only run when Phone and SMS is on). This file can&apos;t log in to outside services by itself; a developer can wire each one up later.</div></div>
        <div className="grid g2">{crm.ui.integrations().map(([k, n, dsc]) => (
          <div key={k} className="card row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}><h3>{n}</h3><div className="t2">{dsc}</div><div className="t2" style={{ marginTop: 4, color: crm.h.conn(k) ? 'var(--good)' : 'var(--mute)' }}>{crm.h.conn(k) ? 'Marked as connected' : 'Not connected'}</div></div>
            <Toggle act="int" id={k} on={crm.h.conn(k)} />
          </div>
        ))}</div>
      </>
    );
  } else if (tab === 'webhooks') {
    body = (
      <>
        <div className="row" style={{ marginBottom: 12 }}><button className="btn pri" data-act="wh-add">+ Add webhook</button></div>
        <div className="tw"><table className="stack">
          <thead><tr><th>URL</th><th>Events</th><th>Active</th><th></th></tr></thead>
          <tbody>{S.webhooks.length ? S.webhooks.map((w: any) => (
            <tr key={w.id}>
              <td className="t1" style={{ wordBreak: 'break-all' }}>{w.url}</td>
              <td>{w.events.map((e: string) => <span key={e} className="badge" style={{ margin: 1 }}>{e}</span>)}</td>
              <td><Toggle act="wh-on" id={w.id} on={w.active} /></td>
              <td><div className="row" style={{ flexWrap: 'nowrap' }}><button className="btn sm" data-act="wh-test" data-id={w.id}>Copy test payload</button><button className="btn sm ghost" data-act="wh-del" data-id={w.id} aria-label="Delete">✕</button></div></td>
            </tr>
          )) : <tr><td colSpan={4} className="empty">No webhooks.</td></tr>}</tbody>
        </table></div>
        <p className="note">This file can&apos;t post to outside URLs, so &quot;Copy test payload&quot; copies the JSON a webhook would receive.</p>
      </>
    );
  } else if (tab === 'audit') {
    const q = crm.ui.getAuditQ().toLowerCase(), rows = S.audit.filter((a: any) => !q || a.text.toLowerCase().includes(q)).slice(0, 300);
    body = (
      <>
        <div className="filters"><input data-act="audit-q" placeholder="Search the audit log" defaultValue={crm.ui.getAuditQ()} aria-label="Search audit log" /><span className="t2">{S.audit.length} entries</span></div>
        <div className="tw"><table className="stack">
          <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>{rows.map((a: any, i: number) => (
            <tr key={i}><td className="t2" style={{ whiteSpace: 'nowrap' }}>{C.fdate(a.t)} {time(a.t)}</td><td>{a.by ? crm.h.user(a.by).name : 'System'}</td><td>{a.text}</td></tr>
          ))}</tbody>
        </table></div>
      </>
    );
  } else body = <Workspace crm={crm} />;

  return (
    <main className="view">
      <PageHead crumb="Work" title="Settings" sub="Your workspace, team, integrations and data." extra={tabs} />
      {body}
    </main>
  );
}
