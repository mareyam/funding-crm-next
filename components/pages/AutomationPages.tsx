'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';

// Automations, Run log and Dead letters (original workflows(), runs(), dlq()). Switches, Run now, Retry,
// Dismiss and the plain-language builder keep the original actions and form id, so they run the original code.
const BADGE2 = (s: string) => ['Connected', 'Success', 'Active', 'Completed'].includes(s) ? 'b-good' : ['Failed', 'Bad number', 'Not interested'].includes(s) ? 'b-bad' : ['Paused', 'Callback requested', 'Left voicemail', 'Draft', 'Ready'].includes(s) ? 'b-warn' : '';
const StBadge2 = ({ s }: { s: string }) => <span className={'badge ' + BADGE2(s)}>{s}</span>;
const EXAMPLES = ['When a new lead arrives, create a call task due today', 'When an offer is received, remind the owner tomorrow', 'When a deal funds, text "Thanks {first}! Funds are on the way." to the merchant', 'When documents are pending, assign the deal by round robin'];

export function AutomationsPage() {
  const crm = useCrm();
  const pg = usePager();
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const builder = (
    <div className="card" style={{ marginBottom: 14 }}>
      <h2 style={{ marginBottom: 6 }}>✦ Describe it in plain language</h2>
      <p className="t2" style={{ margin: '0 0 10px' }}>Write what should happen. Allstate Fund Pros CRM turns it into a workflow you can review before it goes live.</p>
      <form id="wfdesc" className="row">
        <input name="text" className="inp" style={{ flex: 1, minWidth: 240 }} placeholder="When a deal funds, create a thank-you call task in 2 days" aria-label="Describe a workflow" required />
        <button className="btn pri">Build workflow</button>
      </form>
      <div className="row" style={{ marginTop: 8 }}>{EXAMPLES.map((x) => <button key={x} className="chip" data-act="wf-ex" data-v={x}>{x}</button>)}</div>
    </div>
  );
  return (
    <main className="view">
      <PageHead crumb="Workflows" title="Automations" sub="What happens automatically, and when. Every run is logged step by step." extra={builder}
        actions={<Link className="btn" href="/runs">Run log</Link>} />
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Workflow</th><th>Trigger</th><th>Steps</th><th className="num">Runs</th><th>Last run</th><th>Active</th><th></th></tr></thead>
          <tbody>
            {S.workflows.map((w: any) => {
              const d = crm.ui.wfDef(w.id);
              if (!d) return null;
              return (
                <tr key={w.id}>
                  <td><div className="t1">{d.name}</div><div className="t2">{d.desc}</div></td>
                  <td className="t2">{crm.ui.trig(d.trigger)}</td>
                  <td><div className="steps">{d.steps.map((s: string, i: number) => <span key={i}>{s}</span>)}</div></td>
                  <td className="num">{w.runs || 0}</td>
                  <td className="t2">{w.last ? crm.h.ago(w.last) : 'Never'}</td>
                  <td><button className={'toggle' + (w.active ? ' on' : '')} data-act="wf-on" data-id={w.id} aria-label="Toggle" aria-pressed={w.active ? 'true' : 'false'} /></td>
                  <td>{d.manual ? <button className="btn sm" data-act="wf-run" data-id={w.id}>Run now</button> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">Automations run inside this CRM: they assign owners and create tasks. Steps that send texts need Phone and SMS connected; until then they fail into Dead letters.</p>
    </main>
  );
}

const wfName = (crm: any, id: string) => (crm.ui.wfDef(id) || { name: id }).name;

export function RunsPage() {
  const crm = useCrm();
  const pg = usePager();
  if (!crm) return <Loading />;
  const S = crm.S as any, runF = crm.ui.getRunF();
  const rows = S.runs.filter((r: any) => !runF || r.status === runF);
  return (
    <main className="view">
      <PageHead crumb="Workflows" title="Run log" sub="Every automation run, newest first." />
      <div className="filters">
        {['', 'Success', 'Failed', 'Dismissed'].map((s) => (
          <button key={s || 'all'} className={'chip' + (runF === s ? ' on' : '')} data-act="run-f" data-v={s}>{s || 'All'} · {S.runs.filter((r: any) => !s || r.status === s).length}</button>
        ))}
      </div>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>When</th><th>Workflow</th><th>Target</th><th>Result</th><th>Detail</th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((r: any) => (
              <tr key={r.id}><td className="t2">{crm.h.ago(r.t)}</td><td className="t1">{wfName(crm, r.wf)}</td><td>{r.target}</td><td><StBadge2 s={r.status} /></td><td className="t2">{r.detail}</td></tr>
            )) : <tr><td colSpan={5} className="empty">No runs.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
    </main>
  );
}

export function DeadLettersPage() {
  const crm = useCrm();
  const pg = usePager();
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const rows = S.runs.filter((r: any) => r.status === 'Failed');
  return (
    <main className="view">
      <PageHead crumb="Workflows" title="Dead letters" sub="Automation runs that failed. Fix the cause, then retry or dismiss." />
      <div className="tw">
        <table className="stack">
          <thead><tr><th>When</th><th>Workflow</th><th>Target</th><th>Why it failed</th><th></th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((r: any) => (
              <tr key={r.id}>
                <td className="t2">{crm.h.ago(r.t)}</td><td className="t1">{wfName(crm, r.wf)}</td><td>{r.target}</td>
                <td style={{ color: 'var(--bad)' }}>{r.detail}</td>
                <td><div className="row" style={{ flexWrap: 'nowrap' }}><button className="btn sm pri" data-act="dlq-retry" data-id={r.id}>Retry</button><button className="btn sm" data-act="dlq-dismiss" data-id={r.id}>Dismiss</button></div></td>
              </tr>
            )) : <tr><td colSpan={5} className="empty">No failed runs. All clear.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
      {rows.some((r: any) => /Phone/.test(r.detail)) ? (
        <p className="note">Most failures here come from Phone and SMS not being connected. See <a href="#settings" data-act="set-go" data-v="integrations">Settings → Integrations</a>.</p>
      ) : null}
    </main>
  );
}
