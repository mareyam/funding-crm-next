import { unreadDocsJob } from '@/lib/google/readDocs';
import { adminClient, connectedWorkspaces, gmailJob, hookFresh, jotformJob, sheetWatchJob, sheetsJob, type HookSource } from '@/lib/google/background';
import { workspaceToken } from '@/lib/google/server';
import { writeFundingBook } from '@/lib/google/fundingBookWrite';
import { tick } from '@/lib/nurture/engine';
import { runWorkflows } from '@/lib/workflows/engine';
import { dailyBackup } from '@/lib/backup';
import { stipFollowup } from '@/lib/google/stips';
import { tellErrors } from '@/lib/alerts/errors';
import { runAutomations } from '@/lib/crm/serverAutomations';
// OFF (user, 12/24): agent lookup Slack messages disabled — too many at once
// import { checkAgentless } from '@/lib/alerts/agentLookup';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Hourly: renew the "sheet changed" alert and pull the monthly submission sheet so stages, lender lines and offers stay current while the
// sheet is still the source of truth. Called every hour by a Supabase timer (pg_cron), since Vercel's
// free plan only allows a daily timer. New mail and Jotform forms already arrive instantly by webhook.
export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (want && req.headers.get('authorization') !== `Bearer ${want}`) return new Response('not allowed', { status: 403 });
  const sb = adminClient();
  if (!sb) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' }, { status: 503 });
  const out = [];
  // time budget inside Vercel's 5 minutes: sheet/Gmail/Jotform stop starting new work at 2m50s, document
  // replies run only before 4m10s, Nurture sends stop at 4m40s. Unfinished items wait on the job list.
  const t0 = Date.now(), until = t0 + 170_000;
  for (const ws of [...new Set((await connectedWorkspaces(sb)).map((c) => c.workspace_id))]) {
    const r: Record<string, unknown> = { ws };
    // keep the "sheet changed" alert alive, then a catch-up pull in case an alert was missed
    try { r.alert = await sheetWatchJob(sb, ws, new URL(req.url).origin); } catch (e) { r.alert = { error: (e as Error).message }; }
    // sheet, Gmail and Jotform at the same time, so one slow source never pushes the rest past Vercel's 5-minute limit
    const job = (f: () => Promise<unknown>) => f().catch((e) => ({ error: (e as Error).message }));
    // a source whose instant alert arrived in the last 15 minutes is skipped; otherwise it is checked here
    const run = async (src: HookSource, f: () => Promise<unknown>) => { const seen = await hookFresh(sb, ws, src).catch(() => null); return seen ? { skipped: `instant alert received ${seen}` } : job(f); };
    [r.sheets, r.gmail, r.jotform] = await Promise.all([run('sheets', () => sheetsJob(sb, ws, until)), run('gmail', () => gmailJob(sb, ws, until)), run('jotform', () => jotformJob(sb, ws, until))]);
    // every CRM funding and every FUNDED entry in the monthly submission tab has a row in the Funding Book
    r.fundingBook = await job(() => writeFundingBook(sb, ws));
    // lender document requests: 2-hour reminders; uploads → reply draft in the lender's thread + task closed
    if (Date.now() - t0 < 250_000) { try { const { token } = await workspaceToken(sb, ws); r.stips = await stipFollowup(sb, ws, token); } catch (e) { r.stips = { error: (e as Error).message }; await tellErrors(sb, ws, 'Lender document requests', [(e as Error).message]); } }
    else r.stips = { waiting: 'next run (out of time)' };
    // files Claude has not read yet / deals with no underwriting verdict (2 per run)
    // OFF (user, 12/19): the AI only runs when someone presses Process with AI
    if (false as boolean) { try { const { data: o } = await sb.from('members').select('id').eq('workspace_id', ws).eq('role', 'owner').eq('active', true).limit(1).maybeSingle(); r.readDocs = o ? await unreadDocsJob(sb, ws, o.id) : { error: 'no owner' }; } catch (e) { r.readDocs = { error: (e as Error).message }; } }
    // Offer alert + Renewal check-in tasks (once per offer / funded deal)
    try { r.automations = await runAutomations(sb, ws); } catch (e) { r.automations = { error: (e as Error).message }; }
    // manual email workflows: waits that ended and emails that are due
    try { r.workflows = await runWorkflows(sb, ws, async () => (await workspaceToken(sb, ws)).token, t0 + 260_000); } catch (e) { r.workflows = { error: (e as Error).message }; }
    // OFF (user, 12/24): agent lookup disabled — sent too many Slack messages at once
    // try { r.agents = await checkAgentless(sb, ws); } catch (e) { r.agents = { error: (e as Error).message }; }
    // automatic daily backup (the first run of each New York day makes it)
    try { r.backup = await dailyBackup(sb, ws); } catch (e) { r.backup = { error: (e as Error).message }; }
    // Nurture Sequences: daily list refresh, read replies, send emails you already approved that are due (weekdays for sequence 2)
    try {
      const { data: ns } = await sb.from('nurture_settings').select('workspace_id').eq('workspace_id', ws).maybeSingle();
      if (ns) { const { token, row } = await workspaceToken(sb, ws); const t: any = await tick(sb, ws, token, row.google_email, t0 + 280_000); r.nurture = { sent: t.send?.sent, replies: t.replies?.replies, statements: t.statements, error: t.error || t.statementsError }; }
    } catch (e) { r.nurture = { error: (e as Error).message }; await tellErrors(sb, ws, 'Nurture', [(e as Error).message]); }
    out.push(r);
  }
  return Response.json({ ok: true, at: new Date().toISOString(), ran: out });
}
