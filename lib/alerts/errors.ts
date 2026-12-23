/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Error alerts (user, 12/23): anything in the CRM that fails goes to Maryam in a private Slack message (integrations key
// 'slack_errors'). #funding-doctors only gets missing documents. Never throws: an alert must not break the job it reports on.
import { createHash } from 'node:crypto';
import { queueClient } from '@/lib/jobs/queue';
import { sendSlack, slackHook } from './slack';

const APP_URL = process.env.APP_URL || 'https://funding-crm-next.vercel.app';
const SEEN = 'slack_errors_seen', DAY = 864e5;
export const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const dealLink = (code: string) => `${APP_URL}/deals/${encodeURIComponent(code)}`;
/** No money amounts (PSF and commissions stay private) and no keys in an alert. */
const clean = (t: string) => t.replace(/\$\s?\d[\d,]*(\.\d+)?/g, '$…').replace(/(api_?key|token|secret|key)=[^\s&"']+/gi, '$1=…').replace(/https:\/\/hooks\.slack\.com\S+/g, '(Slack link)').slice(0, 400);
const GOOGLE = /connect your google|google is not set up|could not reach google|invalid_grant|expired or revoked|saved google connection|google sign-in failed/i;
export type Deal = { code: string; business: string } | null;

/** The problems not reported in the last 24 hours; they are marked as reported (checked and saved in one step, so two runs never both report one). */
async function claim(q: any, ws: string, keys: string[]): Promise<Set<string>> {
  for (let i = 0; i < 6; i++) {
    const { data: cur } = await q.from('integrations').select('config, updated_at').eq('workspace_id', ws).eq('key', SEEN).maybeSingle();
    const now = Date.now(), old = Object.fromEntries(Object.entries((cur?.config?.at || {}) as Record<string, number>).filter(([, t]) => now - t < DAY));
    const fresh = keys.filter((k) => !old[k]);
    if (!fresh.length) return new Set();
    const config = { at: { ...old, ...Object.fromEntries(fresh.map((k) => [k, now])) } };
    const r = cur ? await q.from('integrations').update({ config }).eq('workspace_id', ws).eq('key', SEEN).eq('updated_at', cur.updated_at).select('key')
      : await q.from('integrations').insert({ workspace_id: ws, key: SEEN, connected: true, config }).select('key');
    if (!r.error && r.data?.length) return new Set(fresh);
    await new Promise((z) => setTimeout(z, 30 + Math.random() * 120));
  }
  return new Set(keys); // could not check: better twice than never
}
async function release(q: any, ws: string, keys: Set<string>) {
  const { data: cur } = await q.from('integrations').select('config').eq('workspace_id', ws).eq('key', SEEN).maybeSingle();
  const at = { ...(cur?.config?.at || {}) }; for (const k of keys) delete at[k];
  await q.from('integrations').update({ config: { at } }).eq('workspace_id', ws).eq('key', SEEN);
}

/** One private Slack message for what failed. The same problem is sent at most once a day. */
export async function tellErrors(sb: any, ws: string, what: string, problems: (string | null | undefined)[], deal?: Deal): Promise<boolean> {
  try {
    const q = queueClient(sb);
    let list = [...new Set(problems.filter(Boolean).map((p) => clean(String(p))))];
    if (!list.length || !(await slackHook(q, ws, 'slack_errors'))) return false;
    // one broken Google connection stops every job: that is one message, not one per job
    if (list.some((p) => GOOGLE.test(p))) { what = 'Google connection'; list = [list.find((p) => GOOGLE.test(p))!]; }
    const id = (p: string) => createHash('sha256').update(`${what}|${deal?.code || ''}|${what === 'Google connection' ? '' : p}`).digest('hex').slice(0, 16);
    const fresh = await claim(q, ws, list.map(id));
    const show = list.filter((p) => fresh.has(id(p)));
    if (!show.length) return false;
    const more = show.length > 10 ? `\n• and ${show.length - 10} more` : '';
    const ok = await sendSlack(q, ws, [`:rotating_light: *CRM error: ${esc(what)}*`,
      show.length === 1 ? `*Problem:* ${esc(show[0])}` : `*Problems:*\n${show.slice(0, 10).map((p) => `• ${esc(p)}`).join('\n')}${more}`,
      ...(deal ? [`*Open the deal:* ${dealLink(deal.code)} (${esc(deal.business)})`] : [])].join('\n'), 'slack_errors');
    if (!ok) await release(q, ws, fresh);
    return ok;
  } catch (e) { console.error('[error alert]', (e as Error).message); return false; }
}

/** The errors inside a job's result: {error}, {errors: []} and lists of those. */
export function errorsOf(r: any): string[] {
  if (!r || typeof r !== 'object') return [];
  if (Array.isArray(r)) return r.flatMap(errorsOf);
  return [r.error, ...(Array.isArray(r.errors) ? r.errors : [])].filter(Boolean).map((e: any) => (typeof e === 'string' ? e : e.row ? `Row ${e.row}: ${e.error}` : e.error || e.message || '')).filter(Boolean);
}

/** Runs a job and reports whatever failed in it. The result, or the error, is passed on unchanged. */
export async function watched<T>(sb: any, ws: string, what: string, job: () => Promise<T>, pick: (r: T) => (string | null | undefined)[] = errorsOf): Promise<T> {
  let r: T;
  try { r = await job(); } catch (e) { await tellErrors(sb, ws, what, [(e as Error).message || 'unknown error']); throw e; }
  await tellErrors(sb, ws, what, pick(r));
  return r;
}
