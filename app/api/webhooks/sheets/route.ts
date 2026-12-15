/* eslint-disable @typescript-eslint/no-explicit-any */
import { after } from 'next/server';
import { adminClient, markHook, sheetsJob } from '@/lib/google/background';

export const maxDuration = 300;

// Google Drive calls this whenever a synced submission sheet changes. The call carries no data: it only
// says "this file changed", with the channel id and secret token we gave Drive. The CRM then reads the
// sheet itself. One run at a time per workspace, plus one more if the sheet changed again meanwhile.
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return new Response('not set up', { status: 503 });
  const id = req.headers.get('x-goog-channel-id') || '', token = req.headers.get('x-goog-channel-token') || '', state = req.headers.get('x-goog-resource-state') || '';
  if (!id || !token) return new Response('not allowed', { status: 403 });
  const { data } = await admin.from('integrations').select('workspace_id, config').eq('key', 'sheet_watch');
  const hit = (data || []).find((r: any) => (r.config?.channels || []).some((c: any) => c.id === id && c.token === token));
  if (!hit) return new Response('ok'); // unknown or old alert: acknowledge so Drive stops resending
  if (state === 'sync') return new Response('ok'); // Drive's "alert is on" hello, nothing changed yet
  after(() => runOnce(admin, hit.workspace_id));
  return new Response('ok');
}

async function runOnce(sb: any, ws: string) {
  await markHook(sb, ws, 'sheets');
  const key = 'sheet_push', now = Date.now();
  const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', key).maybeSingle();
  const c = (st?.config || {}) as any;
  if (c.running_until && Date.parse(c.running_until) > now) {
    await sb.from('integrations').upsert({ workspace_id: ws, key, connected: true, config: { ...c, again: true } }, { onConflict: 'workspace_id,key' });
    return;
  }
  let result: unknown = null;
  for (let i = 0; i < 3; i++) {
    await sb.from('integrations').upsert({ workspace_id: ws, key, connected: true, config: { running_until: new Date(Date.now() + 4 * 6e4).toISOString(), again: false } }, { onConflict: 'workspace_id,key' });
    try { result = await sheetsJob(sb, ws); } catch (e) { result = { error: (e as Error).message }; console.error('[sheet hook]', (e as Error).message); }
    const { data: a } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', key).maybeSingle();
    if (!(a?.config as any)?.again) break;
  }
  await sb.from('integrations').upsert({ workspace_id: ws, key, connected: true, config: { running_until: null, again: false, last_run: new Date().toISOString(), result } }, { onConflict: 'workspace_id,key' });
}
