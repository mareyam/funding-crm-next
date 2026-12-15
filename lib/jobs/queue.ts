/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@supabase/supabase-js';

// Resumable background work. Every email / form is one row in job_items (see migration 033).
// A job claims a few rows, works them, and marks each row the moment it is finished. If Vercel stops the job,
// the rows it held go back to the queue when their 10-minute lock runs out, so the next run picks them up
// first. A row can only be finished once. Failed rows are retried (5 min, 15 min, 1 h, 4 h), then marked failed.

export type JobItem = { id: number; item_id: string; attempts: number; item_at: string; last_error: string | null };
export type Ctx = {
  ok: (i: JobItem) => Promise<void>;
  bad: (i: JobItem, err: string) => Promise<'pending' | 'failed' | null>;
  timeLeft: () => number;
};
export type DrainResult = { done: number; retrying: number; failed: number; leftForNextRun: number; batches: number; stoppedForTime: boolean };

/** The queue always uses the server's admin key (signed-in users only read the counts). */
export function queueClient(fallback?: any) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? (createClient(url, key, { auth: { persistSession: false } }) as any) : fallback;
}

/** Add items (already-known ones are left as they are). */
export async function enqueue(q: any, ws: string, source: string, items: { id: string; at?: number }[]) {
  for (let i = 0; i < items.length; i += 500) {
    const rows = items.slice(i, i + 500).map((x) => ({ workspace_id: ws, source, item_id: x.id, item_at: new Date(x.at ?? Date.now()).toISOString() }));
    const { error } = await q.from('job_items').upsert(rows, { onConflict: 'workspace_id,source,item_id', ignoreDuplicates: true });
    if (error) throw new Error(`queue: ${error.message}`);
  }
}

const rpc = async (q: any, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await q.rpc(fn, args);
  if (error) throw new Error(`queue ${fn}: ${error.message}`);
  return data;
};

/**
 * Work through the queue until it is empty, `max` items are handled, or time runs short.
 * `run` gets a batch and must call ctx.ok / ctx.bad for each item it handles. Items it leaves untouched
 * (no time, or it chose to wait) go back to the queue without counting as a try.
 */
export async function drain(q: any, ws: string, source: string, o: { stopAt: number; batch: number; needMs: number; max?: number },
  run: (items: JobItem[], ctx: Ctx) => Promise<void>): Promise<DrainResult> {
  const res: DrainResult = { done: 0, retrying: 0, failed: 0, leftForNextRun: 0, batches: 0, stoppedForTime: false };
  let handled = 0;
  for (;;) {
    if (o.max != null && handled >= o.max) break;
    if (o.stopAt - Date.now() < o.needMs) { res.stoppedForTime = true; break; }
    const items = ((await rpc(q, 'job_claim', { p_ws: ws, p_source: source, p_n: Math.min(o.batch, o.max != null ? o.max - handled : o.batch) })) || []) as JobItem[];
    if (!items.length) break;
    const settled = new Set<number>();
    const ctx: Ctx = {
      ok: async (i) => { if (settled.has(i.id)) return; settled.add(i.id); if (await rpc(q, 'job_done', { p_id: i.id })) res.done++; },
      bad: async (i, err) => {
        if (settled.has(i.id)) return null; settled.add(i.id);
        const s = (await rpc(q, 'job_fail', { p_id: i.id, p_err: err })) as 'pending' | 'failed' | null;
        if (s === 'failed') res.failed++; else if (s === 'pending') res.retrying++;
        return s;
      },
      timeLeft: () => o.stopAt - Date.now(),
    };
    let crashed = false;
    try { await run(items, ctx); }
    catch (e) { crashed = true; for (const i of items) if (!settled.has(i.id)) await ctx.bad(i, (e as Error).message); }
    let left = 0;
    for (const i of items) if (!settled.has(i.id)) { await rpc(q, 'job_release', { p_id: i.id }); left++; }
    res.leftForNextRun += left;
    handled += settled.size;
    res.batches++;
    // a whole batch failed (e.g. AI down), or some items had to wait (no time / file budget used): stop here,
    // so released items are not claimed again in the same run
    if (crashed || left > 0) break;
  }
  return res;
}

/** How many items are still waiting (to report "remaining"). */
export async function waiting(q: any, ws: string, source: string) {
  const { count } = await q.from('job_items').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('source', source).in('status', ['pending', 'working']);
  return count || 0;
}

/** Time budget for a job: stop starting new work this many ms from now. */
export const deadline = (ms: number) => Date.now() + ms;
