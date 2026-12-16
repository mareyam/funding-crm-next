/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';

type Sb = SupabaseClient<any, any, any>;
const DAY = 864e5;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const first = (n: string | null | undefined) => String(n || '').trim().split(/\s+/)[0] || 'the merchant';

/**
 * Offer alert and Renewal check-in, run on the server (every 15 minutes from the cron).
 * Before, they only ran when someone clicked in the browser, so offers read from Gmail or the
 * sheet never fired them. Each task has a fixed code (wf:offer:<offer>, wf:renew:<deal>), so a
 * task is made once and never copied, however often this runs.
 */
export async function runAutomations(sb: Sb, ws: string, now = Date.now()) {
  const out = { offerTasks: 0, renewalTasks: 0 };
  const { data: wfs } = await sb.from('workflows').select('key, active, run_count').eq('workspace_id', ws).in('key', ['offer', 'renew']);
  const wf = (k: string) => (wfs || []).find((w: any) => w.key === k);
  const { data: stages } = await sb.from('pipeline_stages').select('key, kind').eq('workspace_id', ws);
  const open = new Set((stages || []).filter((s: any) => s.kind === 'open').map((s: any) => s.key));

  const made = async (key: 'offer' | 'renew', code: string, task: Record<string, any>, deal: any, detail: string) => {
    const { data: has } = await sb.from('tasks').select('id').eq('workspace_id', ws).eq('code', code).maybeSingle();
    if (has) return false;
    const auto = key === 'offer' ? 'Offer alert' : 'Renewal check-in';
    const r = await sb.from('tasks').upsert({ workspace_id: ws, code, deal_id: deal.id, owner_id: deal.owner_id ?? null, created_by_workflow: key, done: false, extra: { deal: deal.code, auto }, ...task },
      { onConflict: 'workspace_id,code', ignoreDuplicates: true });
    if (r.error) throw new Error(`${auto}: ${r.error.message}`);
    await sb.from('automation_runs').upsert({ workspace_id: ws, code: `r-${code}`, workflow_key: key, target: deal.business, status: 'Success', detail, context: { d: deal.code }, ran_at: new Date(now).toISOString() },
      { onConflict: 'workspace_id,code', ignoreDuplicates: true });
    return true;
  };

  // Offer alert: a new Pending offer on a live deal → "Present new offer" task due today (offers from the last 3 days only)
  if (wf('offer')?.active) {
    const { data: offers } = await sb.from('offers').select('id, amount, deal_id, deals!inner(id, code, business, owner_id, stage, contact_name)')
      .eq('workspace_id', ws).eq('status', 'Pending').gte('created_at', new Date(now - 3 * DAY).toISOString());
    for (const o of offers || []) {
      const d = (o as any).deals;
      if (!d || !open.has(d.stage)) continue;
      if (await made('offer', `wf:offer:${o.id}`, { title: `Present new offer ($${Number(o.amount).toLocaleString('en-US')}) to ${first(d.contact_name)} (${d.business})`.slice(0, 300), due_date: day(now) }, d, 'Task due today')) out.offerTasks++;
    }
  }

  // Renewal check-in: every funded deal gets one renewal call task 120 days after funding
  if (wf('renew')?.active) {
    const { data: funds } = await sb.from('fundings').select('funded_at, deal_id, deals!inner(id, code, business, owner_id, contact_name)').eq('workspace_id', ws);
    for (const f of funds || []) {
      const d = (f as any).deals;
      if (!d) continue;
      const due = (Date.parse((f as any).funded_at) || now) + 120 * DAY;
      if (await made('renew', `wf:renew:${d.id}`, { title: `Renewal check-in with ${first(d.contact_name)} (${d.business})`.slice(0, 300), due_date: day(due) }, d, `Task due ${day(due)}`)) out.renewalTasks++;
    }
  }

  for (const [key, n] of [['offer', out.offerTasks], ['renew', out.renewalTasks]] as const) {
    if (!n) continue;
    await sb.from('workflows').update({ run_count: (wf(key)?.run_count || 0) + n, last_run_at: new Date(now).toISOString() }).eq('workspace_id', ws).eq('key', key);
  }
  return out;
}
