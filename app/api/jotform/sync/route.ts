import { fail } from '@/lib/google/server';
import { ownerOnly } from '@/lib/jotform/context';
import { submissionsSince } from '@/lib/jotform/api';
import { JOTFORM_SHEET, JOTFORM_SINCE } from '@/lib/jotform/range';
import { accessToken } from '@/lib/google/server';
import { canWriteSheets, writeTab } from '@/lib/google/sheetOut';
import { processNew } from '@/lib/jotform/auto';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// Pull every Jotform submission since JOTFORM_SINCE (all forms), then process today's new funding-form submissions on their own:
// statements downloaded, Claude reads them, the deal is filled and lenders are matched.
export async function POST() {
  try {
    const ctx = await ownerOnly();
    const since = `${JOTFORM_SINCE} 00:00:00`;
    const rows = await submissionsSince(since);
    if (rows.length) {
      const { error } = await ctx.sb.from('jotform_submissions').upsert(rows.map((r) => ({ ...r, workspace_id: ctx.ws })), { onConflict: 'workspace_id,submission_id' });
      if (error) throw new Error(error.message);
    }
    const processed = claudeConfigured() ? await processNew(ctx.sb, ctx.ws, ctx.memberId, 2) : [];
    const sheet = await copyToSheet(ctx).catch((e) => ({ error: (e as Error).message }));
    return Response.json({ since, fetched: rows.length, processed, sheet });
  } catch (e) { return fail(e); }
}

const at = (t: string) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' });

/** Keep the Google Sheets copy (JOTFORM_SHEET) in step with the stored submissions. Skipped until Google has write access. */
async function copyToSheet(ctx: Awaited<ReturnType<typeof ownerOnly>>) {
  const { data: conn } = await ctx.sb.from('google_connections').select('scopes').eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id).maybeSingle();
  if (!conn) return { skipped: 'Google is not connected' };
  if (!canWriteSheets(conn.scopes)) return { skipped: 'Google is connected read-only. Reconnect Google to allow writing to the sheet.' };
  const { token } = await accessToken(ctx);
  const { data: subs, error } = await ctx.sb.from('jotform_submissions').select('submission_id,form_title,submitted_at,business,contact_name,email,phone,files,status,deal_id,result')
    .eq('workspace_id', ctx.ws).gte('submitted_at', new Date(`${JOTFORM_SINCE}T05:00:00Z`).toISOString()).order('submitted_at', { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  const ids = [...new Set((subs || []).map((s) => s.deal_id).filter((x): x is string => !!x))];
  const { data: deals } = ids.length ? await ctx.sb.from('deals').select('id,code').in('id', ids) : { data: [] };
  const code = new Map((deals || []).map((d) => [d.id, d.code]));
  const label = (s: { status: string; deal_id: string | null; result: unknown }) =>
    s.status === 'processed' && s.deal_id ? ((s.result as { note?: string } | null)?.note === 'waiting for bank statements' ? 'Waiting for statements' : 'Matched') : s.status === 'processing' ? 'Processing' : s.status === 'new' ? 'Waiting' : s.status === 'skipped' ? 'Not a funding form' : 'Failed';
  const rows: (string | number)[][] = [['Submitted (New York)', 'Form', 'Business', 'Contact', 'Email', 'Phone', 'Files', 'Status', 'Deal', 'Best lenders', 'Note', 'Times submitted', 'Jotform submission ID']];
  // one row per merchant and form: the newest submission (subs are newest first), with how many times it came in
  const norm = (x: string) => String(x || '').toLowerCase().replace(/\b(llc|inc|corp|co|ltd|company|the|dba)\b|[^a-z0-9]/g, '');
  const times = new Map<string, number>();
  const keyOf = (s: { form_title: string; business: string; email: string; submission_id: string }) => `${s.form_title}|${norm(s.business) || s.email.toLowerCase() || s.submission_id}`;
  for (const s of subs || []) times.set(keyOf(s), (times.get(keyOf(s)) || 0) + 1);
  const done = new Set<string>();
  for (const s of subs || []) {
    if (done.has(keyOf(s))) continue;
    done.add(keyOf(s));
    const r = (s.result || {}) as { topLenders?: string[]; note?: string };
    rows.push([at(s.submitted_at), s.form_title, s.business, s.contact_name, s.email, s.phone, Array.isArray(s.files) ? s.files.length : 0, label(s), (s.deal_id && code.get(s.deal_id)) || '', (r.topLenders || []).slice(0, 3).join(' · '), r.note || '', times.get(keyOf(s)) || 1, s.submission_id]);
  }
  return { written: await writeTab(token, JOTFORM_SHEET.id, JOTFORM_SHEET.tab, rows) };
}
