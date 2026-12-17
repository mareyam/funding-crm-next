/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Slack alerts through an incoming webhook (Slack → Apps → Incoming Webhooks, "Post to" = your own name for a direct
// message). The webhook link works like a password: it is saved encrypted (integrations key 'slack') and never shown again.
import { encrypt, decrypt } from '@/lib/google/crypto';
import { googleConfig } from '@/lib/google/server';

export const SLACK_HOOK = /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]+$/;

export async function slackHook(sb: any, ws: string): Promise<string | null> {
  const { data } = await sb.from('integrations').select('config, connected').eq('workspace_id', ws).eq('key', 'slack').maybeSingle();
  const enc = (data?.config as any)?.hook_enc;
  if (!data?.connected || !enc) return null;
  try { return decrypt(enc, googleConfig().key!); } catch { return null; }
}

export async function saveSlackHook(sb: any, ws: string, url: string | null) {
  const config = url ? { hook_enc: encrypt(url, googleConfig().key!), tail: url.slice(-4), saved_at: new Date().toISOString() } : {};
  const r = await sb.from('integrations').upsert({ workspace_id: ws, key: 'slack', connected: !!url, config }, { onConflict: 'workspace_id,key' });
  if (r.error) throw new Error(r.error.message);
}

/** Sends one message. Returns false (never throws) when Slack is not set up or refuses it. */
export async function sendSlack(sb: any, ws: string, text: string): Promise<boolean> {
  const hook = await slackHook(sb, ws);
  if (!hook) return false;
  try {
    const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    return r.ok;
  } catch { return false; }
}
