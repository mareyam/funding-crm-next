/* eslint-disable @typescript-eslint/no-explicit-any */
import { after } from 'next/server';
import { adminClient, connectedWorkspaces, gmailJob, markHook } from '@/lib/google/background';
import { writeFundingBook } from '@/lib/google/fundingBookWrite';

export const maxDuration = 300;

// Google Pub/Sub calls this the moment a new email lands in a connected inbox. The message only says
// "something changed in this mailbox"; the CRM then reads the new mail itself with the stored Google
// connection, so nothing in the request body is trusted. A fake call can at most start a normal Gmail
// read (each email is applied once, one run at a time), so it can never add or change data on its own.
// It must name a subscription in our Google project and a mailbox that is connected.
export async function POST(req: Request) {
  const project = (process.env.GMAIL_PUBSUB_TOPIC || '').split('/topics/')[0];
  const admin = adminClient();
  if (!project || !admin) return new Response('not set up', { status: 503 });
  let email = '', sub = '';
  try { const b: any = await req.json(); sub = String(b?.subscription || ''); email = String(JSON.parse(Buffer.from(b?.message?.data || '', 'base64').toString('utf8'))?.emailAddress || '').toLowerCase(); } catch { /* ignore */ }
  if (!sub.startsWith(`${project}/subscriptions/`) || !email) return new Response('not allowed', { status: 403 });
  const conns = (await connectedWorkspaces(admin)).filter((c) => c.google_email?.toLowerCase() === email);
  if (!conns.length) return new Response('ok'); // not our mailbox: acknowledge so Google stops resending
  after(async () => {
    for (const ws of [...new Set(conns.map((c) => c.workspace_id))]) await runOnce(admin, ws);
  });
  return new Response('ok'); // answer fast so Google does not resend
}

// Several emails can arrive together: one run at a time per workspace, and one more run if mail came in meanwhile.
async function runOnce(sb: any, ws: string) {
  await markHook(sb, ws, 'gmail');
  const now = Date.now();
  const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'gmail_push').maybeSingle();
  const c = (st?.config || {}) as any;
  if (c.running_until && Date.parse(c.running_until) > now) {
    await sb.from('integrations').upsert({ workspace_id: ws, key: 'gmail_push', connected: true, config: { ...c, again: true } }, { onConflict: 'workspace_id,key' });
    return;
  }
  for (let i = 0; i < 3; i++) {
    await sb.from('integrations').upsert({ workspace_id: ws, key: 'gmail_push', connected: true, config: { running_until: new Date(Date.now() + 4 * 6e4).toISOString(), again: false } }, { onConflict: 'workspace_id,key' });
    try { await gmailJob(sb, ws); } catch (e) { console.error('[gmail hook]', (e as Error).message); }
    const { data: after2 } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'gmail_push').maybeSingle();
    if (!(after2?.config as any)?.again) break;
  }
  await sb.from('integrations').upsert({ workspace_id: ws, key: 'gmail_push', connected: true, config: { running_until: null, again: false, last_run: new Date().toISOString() } }, { onConflict: 'workspace_id,key' });
  // new FUNDED entries in the submission tab reach the Funding Book within about 10 minutes on a busy day (hourly otherwise)
  try { await writeFundingBook(sb, ws, { minGapMs: 10 * 60_000 }); } catch (e) { console.error('[funding book]', (e as Error).message); }
}
