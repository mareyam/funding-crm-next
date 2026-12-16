import { dailyBackup } from '@/lib/backup';
import { runAutomations } from '@/lib/crm/serverAutomations';
import { adminClient, connectedWorkspaces, gmailJob, jotformJob, sheetsJob, watchJob } from '@/lib/google/background';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Vercel's daily timer: renews the Gmail new-mail alerts (they expire after 7 days) and runs one
// catch-up pass in case an alert was missed. New mail and Jotform forms arrive through webhooks.
export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (want && req.headers.get('authorization') !== `Bearer ${want}`) return new Response('not allowed', { status: 403 });
  const sb = adminClient();
  if (!sb) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' }, { status: 503 });
  const out = [];
  for (const ws of [...new Set((await connectedWorkspaces(sb)).map((c) => c.workspace_id))]) {
    const r: Record<string, unknown> = { ws };
    for (const [k, job] of [['watch', watchJob], ['gmail', gmailJob], ['jotform', jotformJob], ['sheets', sheetsJob]] as const) {
      try { r[k] = await job(sb, ws); } catch (e) { r[k] = { error: (e as Error).message }; }
    }
    // offer alerts + renewals (Funded → Renewals at 50% of the term). Also in the 15-minute job where that timer exists.
    try { r.automations = await runAutomations(sb, ws); } catch (e) { r.automations = { error: (e as Error).message }; }
    try { r.backup = await dailyBackup(sb, ws); } catch (e) { r.backup = { error: (e as Error).message }; }
    out.push(r);
  }
  return Response.json({ ok: true, ran: out });
}
