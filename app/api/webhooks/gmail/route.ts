/* eslint-disable @typescript-eslint/no-explicit-any */
import { after } from 'next/server';
import { adminClient, connectedWorkspaces, gmailJob } from '@/lib/google/background';

export const maxDuration = 300;

const pushSecret = () => process.env.GMAIL_PUSH_SECRET || process.env.JOTFORM_WEBHOOK_SECRET || '';

// Google Pub/Sub calls this the moment a new email lands in a connected inbox. The secret in the URL
// proves the call is ours. The message only says "something changed"; the CRM then reads the new mail
// itself with the stored Google connection, so nothing in the request body is trusted.
export async function POST(req: Request) {
  if (!pushSecret() || new URL(req.url).searchParams.get('secret') !== pushSecret()) return new Response('not allowed', { status: 403 });
  const admin = adminClient();
  if (!admin) return new Response('SUPABASE_SERVICE_ROLE_KEY is not set', { status: 503 });
  let email = '';
  try { const b: any = await req.json(); email = String(JSON.parse(Buffer.from(b?.message?.data || '', 'base64').toString('utf8'))?.emailAddress || '').toLowerCase(); } catch { /* ignore */ }
  const conns = (await connectedWorkspaces(admin)).filter((c) => !email || c.google_email?.toLowerCase() === email);
  after(async () => {
    for (const ws of [...new Set(conns.map((c) => c.workspace_id))]) await runOnce(admin, ws);
  });
  return new Response('ok'); // answer fast so Google does not resend
}

// Several emails can arrive together: one run at a time per workspace, and one more run if mail came in meanwhile.
async function runOnce(sb: any, ws: string) {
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
}
