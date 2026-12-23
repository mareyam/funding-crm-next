/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { download, nyToIso, todayStart } from './api';
import { processJotform, type IntakeOpts, type JotResult } from '@/lib/google/jotformProcess';
import { deadline, drain, enqueue, queueClient } from '@/lib/jobs/queue';

type Sb = SupabaseClient<any, any, any>;

// PAUSED (user, 12/23): the notification email is the only thing that starts or fills a deal, so one form is never read
// twice. Forms are still saved and shown on the Jotform page, and its Process button still works.
// Before turning this on again: forms from the last 3 days still marked 'new' would be read a second time.
export const JOTFORM_AUTO: boolean = false;

/** Funding forms are processed: applications, bank statements, required documents. Surveys, contracts etc. are not. */
export const isFundingForm = (title: string) => /application|apply|statement|document/i.test(title) && !/survey|contract|addendum|template|disclosure/i.test(title);

/** Runs one stored submission through Claude → deal → lender match, and records the outcome on the row. */
export async function processRow(sb: Sb, ws: string, memberId: string, s: any, force = false, dealId?: string, fillOnly = false, o: IntakeOpts = {}): Promise<JotResult> {
  const text = (s.answers as { label: string; value: string }[]).map((a) => `${a.label}: ${a.value}`).join('\n');
  const files = (s.files as { name: string; url: string }[]).map((f) => ({ name: f.name, mime: /\.pdf$/i.test(f.name) ? 'application/pdf' : '', size: 0, url: f.url }));
  let r: JotResult;
  try {
    r = await processJotform(sb, ws, memberId, async (f) => { try { return await download(f.url!); } catch (e) { return { error: (e as Error).message }; } },
      { id: s.submission_id, subject: `${s.form_title} (Jotform)`, from: s.email, date: Date.parse(s.submitted_at), text, files, submissionId: s.submission_id }, undefined, force, dealId, fillOnly, false, o);
  } catch (e) { r = { mail: s.submission_id, subject: s.form_title, status: 'failed', note: (e as Error).message }; }
  const { data: deal } = r.deal ? await sb.from('deals').select('id').eq('workspace_id', ws).eq('code', r.deal).maybeSingle() : { data: null };
  await sb.from('jotform_submissions').update({ status: r.status === 'failed' ? 'failed' : 'processed', deal_id: deal?.id ?? null, result: r }).eq('id', s.id);
  return r;
}

/** Process new submissions from the last 3 days, oldest first, up to `max` per run.
 *  Resumable: each submission is one item on the job list (job_items, source jotform). A run stopped part-way
 *  leaves the rest for the next run; a failed one is retried (5 min, 15 min, 1 h, 4 h) and stays "failed" after 5 tries. */
export async function processNew(sb: Sb, ws: string, memberId: string, max = 2, stopAt = deadline(240_000)): Promise<JotResult[]> {
  if (!JOTFORM_AUTO) return [];
  const q = queueClient(sb);
  // a run that died part-way: the form goes back to "new" after 10 minutes
  await sb.from('jotform_submissions').update({ status: 'new' }).eq('workspace_id', ws).eq('status', 'processing').lt('updated_at', new Date(Date.now() - 10 * 6e4).toISOString());
  const since = new Date(Math.min(Date.parse(nyToIso(todayStart())), Date.now() - 3 * 86400e3)).toISOString();
  const { data: fresh } = await sb.from('jotform_submissions').select('id, submitted_at').eq('workspace_id', ws).eq('status', 'new').gte('submitted_at', since).order('submitted_at').limit(500);
  await enqueue(q, ws, 'jotform', ((fresh || []) as any[]).map((x) => ({ id: String(x.id), at: Date.parse(x.submitted_at) })));
  const done: JotResult[] = [];
  // one form at a time (statements can take a minute or more each); no new form is started with under 90 seconds left
  await drain(q, ws, 'jotform', { stopAt, batch: 1, needMs: 90_000, max }, async ([it], ctx) => {
    const { data: s } = await sb.from('jotform_submissions').select('*').eq('id', it.item_id).maybeSingle();
    if (!s || ['processed', 'skipped'].includes((s as any).status)) return ctx.ok(it); // gone, or finished another way
    if (!isFundingForm((s as any).form_title)) { await sb.from('jotform_submissions').update({ status: 'skipped' }).eq('id', (s as any).id); return ctx.ok(it); }
    const { data: mine } = await sb.from('jotform_submissions').update({ status: 'processing' }).eq('id', (s as any).id).in('status', ['new', 'failed']).select('*').maybeSingle();
    if (!mine) { await ctx.bad(it, 'Busy: another run is processing this form'); return; }
    const r = await processRow(sb, ws, memberId, mine, false, undefined, false, { stopAt, split: /too long/i.test(it.last_error || '') });
    done.push(r);
    if (r.status !== 'failed') return ctx.ok(it);
    const next = await ctx.bad(it, r.note || 'failed');
    // will be retried: show it as waiting, not failed
    if (next === 'pending') await sb.from('jotform_submissions').update({ status: 'new' }).eq('id', (s as any).id).eq('status', 'failed');
  });
  return done;
}
