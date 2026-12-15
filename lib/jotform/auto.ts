/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { download, nyToIso, todayStart } from './api';
import { processJotform, type JotResult } from '@/lib/google/jotformProcess';

type Sb = SupabaseClient<any, any, any>;

/** Funding forms are processed: applications, bank statements, required documents. Surveys, contracts etc. are not. */
export const isFundingForm = (title: string) => /application|apply|statement|document/i.test(title) && !/survey|contract|addendum|template|disclosure/i.test(title);

/** Runs one stored submission through Claude → deal → lender match, and records the outcome on the row. */
export async function processRow(sb: Sb, ws: string, memberId: string, s: any, force = false, dealId?: string, fillOnly = false): Promise<JotResult> {
  const text = (s.answers as { label: string; value: string }[]).map((a) => `${a.label}: ${a.value}`).join('\n');
  const files = (s.files as { name: string; url: string }[]).map((f) => ({ name: f.name, mime: /\.pdf$/i.test(f.name) ? 'application/pdf' : '', size: 0, url: f.url }));
  let r: JotResult;
  try {
    r = await processJotform(sb, ws, memberId, async (f) => { try { return await download(f.url!); } catch (e) { return { error: (e as Error).message }; } },
      { id: s.submission_id, subject: `${s.form_title} (Jotform)`, from: s.email, date: Date.parse(s.submitted_at), text, files, submissionId: s.submission_id }, undefined, force, dealId, fillOnly);
  } catch (e) { r = { mail: s.submission_id, subject: s.form_title, status: 'failed', note: (e as Error).message }; }
  const { data: deal } = r.deal ? await sb.from('deals').select('id').eq('workspace_id', ws).eq('code', r.deal).maybeSingle() : { data: null };
  await sb.from('jotform_submissions').update({ status: r.status === 'failed' ? 'failed' : 'processed', deal_id: deal?.id ?? null, result: r }).eq('id', s.id);
  return r;
}

/** Claim and process up to `max` of today's new submissions. Older ones wait for Process now. Two callers at once never take the same one. */
export async function processNew(sb: Sb, ws: string, memberId: string, max = 2) {
  // a run that died part-way is retried after 10 minutes
  await sb.from('jotform_submissions').update({ status: 'new' }).eq('workspace_id', ws).eq('status', 'processing').lt('updated_at', new Date(Date.now() - 10 * 6e4).toISOString());
  const { data: fresh } = await sb.from('jotform_submissions').select('*').eq('workspace_id', ws).eq('status', 'new').gte('submitted_at', nyToIso(todayStart())).order('submitted_at').limit(50);
  const done: JotResult[] = [];
  for (const s of fresh || []) {
    if (done.length >= max) break;
    if (!isFundingForm(s.form_title)) { await sb.from('jotform_submissions').update({ status: 'skipped' }).eq('id', s.id).eq('status', 'new'); continue; }
    const { data: mine } = await sb.from('jotform_submissions').update({ status: 'processing' }).eq('id', s.id).eq('status', 'new').select('*').maybeSingle();
    if (!mine) continue; // someone else took it
    done.push(await processRow(sb, ws, memberId, mine));
  }
  return done;
}
