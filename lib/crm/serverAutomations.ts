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

  // Renewals. A funding saved with a term (Mark Funded) has a renewal date at 50% of the term: on that date
  // the deal moves Funded → Renewals and its owner gets one "renewal eligible" task. Older fundings without a
  // term keep the earlier rule: one renewal check-in task 120 days after funding. One task per funding
  // (fixed code), and a funding that already has an open renewal task gets that task updated, not a copy.
  // The funding itself and its history are never changed here, except the renewal_moved_at mark.
  if (wf('renew')?.active) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now));
    const { data: funds } = await sb.from('fundings').select('id, funded_at, renewal_date, renewal_moved_at, deal_id, lenders(name), deals!inner(id, code, business, owner_id, contact_name, stage)').eq('workspace_id', ws);
    for (const f of (funds || []) as any[]) {
      const d = f.deals;
      if (!d) continue;
      f.lname = f.lenders?.name || '';
      if (!f.renewal_date) {
        const due = (Date.parse(f.funded_at) || now) + 120 * DAY;
        if (await made('renew', `wf:renew:${d.id}`, { title: `Renewal check-in with ${first(d.contact_name)} (${d.business})`.slice(0, 300), due_date: day(due) }, d, `Task due ${day(due)}`)) out.renewalTasks++;
        continue;
      }
      if (f.renewal_date > today || f.renewal_moved_at) continue;
      if (d.stage === 'FND') {
        const r = await sb.from('deals').update({ stage: 'RNW' }).eq('id', d.id).eq('stage', 'FND');
        if (r.error) throw new Error(`Renewals: ${r.error.message}`);
        await sb.from('activities').insert({ workspace_id: ws, deal_id: d.id, kind: 'Stage', body: `Moved to Renewals: 50% of the funding term reached (${f.renewal_date})`, extra: { by: '' } });
      }
      const title = `Renewal eligible: call ${first(d.contact_name)} (${d.business}${f.lname ? ', ' + f.lname : ''})`.slice(0, 300);
      // one task per funding; an older open check-in task on the deal (code wf:renew:<deal>) is reused instead of copied
      const { data: open } = await sb.from('tasks').select('id').eq('workspace_id', ws).eq('deal_id', d.id).eq('done', false).eq('code', `wf:renew:${d.id}`).limit(1);
      if (open?.length) await sb.from('tasks').update({ title, due_date: today, code: `wf:renew:${d.id}:${f.id}` }).eq('id', open[0].id);
      else if (await made('renew', `wf:renew:${d.id}:${f.id}`, { title, due_date: today }, d, 'Renewal eligible today')) out.renewalTasks++;
      await sb.from('fundings').update({ renewal_moved_at: new Date(now).toISOString() }).eq('id', f.id);
    }
  }

  for (const [key, n] of [['offer', out.offerTasks], ['renew', out.renewalTasks]] as const) {
    if (!n) continue;
    await sb.from('workflows').update({ run_count: (wf(key)?.run_count || 0) + n, last_run_at: new Date(now).toISOString() }).eq('workspace_id', ws).eq('key', key);
  }
  return out;
}
