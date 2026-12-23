/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Slack alerts through an incoming webhook (Slack → Apps → Incoming Webhooks, "Post to" = your own name for a direct
// message). The webhook link works like a password: it is saved encrypted (integrations key 'slack') and never shown again.
import { encrypt, decrypt } from '@/lib/google/crypto';
import { googleConfig } from '@/lib/google/server';

export const SLACK_HOOK = /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]+$/;

/** 'slack' = #funding-doctors (missing documents). 'slack_errors' = Maryam's private messages (errors, unreadable files). */
export type SlackTo = 'slack' | 'slack_errors';

export async function slackHook(sb: any, ws: string, to: SlackTo = 'slack'): Promise<string | null> {
  const { data } = await sb.from('integrations').select('config, connected').eq('workspace_id', ws).eq('key', to).maybeSingle();
  const enc = (data?.config as any)?.hook_enc;
  if (!data?.connected || !enc) return null;
  try { return decrypt(enc, googleConfig().key!); } catch { return null; }
}

export async function saveSlackHook(sb: any, ws: string, url: string | null, to: SlackTo = 'slack') {
  const config = url ? { hook_enc: encrypt(url, googleConfig().key!), tail: url.slice(-4), saved_at: new Date().toISOString() } : {};
  const r = await sb.from('integrations').upsert({ workspace_id: ws, key: to, connected: !!url, config }, { onConflict: 'workspace_id,key' });
  if (r.error) throw new Error(r.error.message);
}

/** Sends one message. Returns false (never throws) when Slack is not set up or refuses it. */
export async function sendSlack(sb: any, ws: string, text: string, to: SlackTo = 'slack'): Promise<boolean> {
  const hook = await slackHook(sb, ws, to);
  if (!hook) return false;
  try {
    const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(10_000) });
    return r.ok;
  } catch { return false; }
}
