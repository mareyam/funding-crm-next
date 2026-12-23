import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
// People who came into a workflow from their Nurture folder leave it when the folder's own rules say so (user, 12/23).
// These are the rules the old nurture emails checked before every send (lib/nurture/engine.ts sendDue).
import { renewalStop } from '@/lib/crm/renewalSequence';
import { isStageSeq, stageStop } from '@/lib/nurture/stages';
import { statementsArrived } from '@/lib/nurture/statements';
import { allRows } from './engine';

const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
export const FROM_FOLDER = 'From the folder'; // written by email_workflow_sync

/** Why this merchant no longer belongs in their folder (null = they stay). */
async function whyLeave(sb: any, ws: string, m: any): Promise<string | null> {
  if (m.excluded_reason) return m.excluded_reason;
  if (['excluded', 'completed', 'stopped', 'opted_out'].includes(m.status)) return m.next_action || 'Not in this folder any more';
  if (isStageSeq(m.sequence)) return stageStop(sb, ws, m);
  if (m.sequence === 'renewal') return renewalStop(sb, ws, m);
  if (!m.deal_id) return null;
  const d = must(await sb.from('deals').select('stage').eq('id', m.deal_id).maybeSingle(), 'deal') as any;
  if (m.sequence === 'statements') {
    if (await statementsArrived(sb, m)) return 'Bank statements received: sequence done';
    return d && d.stage !== (m.extra?.stageAtStart ?? d.stage) ? `Deal moved to ${d.stage}: a person handles it now` : null;
  }
  if (m.sequence !== 'offer' || !d) return null;
  // the stage they were in when their first email was due; any other stage later means the deal moved on
  if (!m.extra?.stageAtStart) must(await sb.from('nurture_merchants').update({ extra: { ...(m.extra || {}), stageAtStart: d.stage } }).eq('id', m.id), 'stage at start');
  else if (d.stage !== m.extra.stageAtStart) return `Deal moved to ${d.stage}: a person handles it now`;
  const st = must(await sb.from('pipeline_stages').select('kind').eq('workspace_id', ws).eq('key', d.stage).maybeSingle(), 'stage') as any;
  return ['FND', 'ACC'].includes(d.stage) || st?.kind === 'won' ? `Deal is ${d.stage}: no more nurture emails` : null;
}

/** Stops everyone who is about to get something but does not belong in their folder any more. Runs right before sending. */
export async function leaveFolders(sb: any, ws: string): Promise<number> {
  const flows = new Map((must(await sb.from('email_workflows').select('id, folder').eq('workspace_id', ws).eq('status', 'active').not('folder', 'is', null), 'workflows') as any[]).map((w) => [w.id, w.folder]));
  if (!flows.size) return 0;
  // also who becomes due while this run is sending
  const soon = new Date(Date.now() + 10 * 60_000).toISOString();
  const due = (await allRows(() => sb.from('email_workflow_people').select('id, workflow_id, email, created_at').eq('workspace_id', ws).eq('status', 'active').lte('due_at', soon).order('id'), 'due people')).filter((p) => flows.has(p.workflow_id));
  if (!due.length) return 0;
  const how = new Map<string, string>(); // the last time they were added: by the folder or by hand
  for (let i = 0; i < due.length; i += 100) {
    for (const h of await allRows(() => sb.from('email_workflow_history').select('person_id, detail, at').in('person_id', due.slice(i, i + 100).map((p) => p.id)).eq('kind', 'added').order('at').order('id'), 'added')) how.set(h.person_id, h.detail);
  }
  const byKey = new Map<string, any[]>();
  for (const m of await allRows(() => sb.from('nurture_merchants').select('id, sequence, status, email, phone, deal_id, offer_date, started_at, excluded_reason, next_action, extra').eq('workspace_id', ws).order('id'), 'merchants')) {
    const k = `${m.sequence || 'offer'}|${String(m.email).trim().toLowerCase()}`; byKey.set(k, [...(byKey.get(k) || []), m]);
  }
  let left = 0;
  const check = async (p: any) => {
    if (how.get(p.id) !== FROM_FOLDER) return; // added by hand: stays until someone removes them
    const mine = byKey.get(`${flows.get(p.workflow_id)}|${p.email}`) || [];
    const why: string[] = [];
    // someone with two deals here stays while one of them still belongs
    for (const m of mine) { const w = await whyLeave(sb, ws, { ...m, started_at: m.started_at || p.created_at }); if (!w) return; why.push(w); }
    left += must(await sb.rpc('email_workflow_stop', { p_ws: ws, p_people: [p.id], p_status: 'stopped', p_note: (why[0] || 'Not in this folder any more').slice(0, 300), p_actor: null }), 'stop') as number;
  };
  for (let i = 0; i < due.length; i += 10) await Promise.all(due.slice(i, i + 10).map(check));
  return left;
}
