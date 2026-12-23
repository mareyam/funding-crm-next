import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Manual email workflows (user, 12/23): sends what is due, for every active workflow. Called by the 15-minute timer, so it
// runs with the CRM closed. Who is due, who moves on and "never twice" are decided in the database
// (supabase/migrations/20261224000047_email_workflows.sql); this file only talks to Gmail.
import { watched } from '@/lib/alerts/errors';
import { exactEmail, mimeBody, type EmailSpec } from '@/lib/email/template';
import { OUT_HEADERS, sendMime } from '@/lib/google/outbox';
import { gmailFinders, STUCK_MS } from '@/lib/jobs/recover';
import { isExact } from '@/lib/nurture/templates';
import { leaveFolders } from './leave';
import { savedFill, textFor } from './personal';

export const PER_RUN = 25;
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
/** The tables are not in the database yet (the SQL file was not run). */
export const noTables = (e: any) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /relation .* does not exist|schema cache/i.test(e.message || ''));

/** Every row of a query (Supabase gives at most 1,000 at a time). */
export async function allRows(q: () => any, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await q().range(from, from + 999), what) as any[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/** The Allstate card with the text exactly as written. "Hi NAME," and the signature are added; ones typed in the text are dropped. */
export function workflowEmail(name: string, subject: string, body: string): EmailSpec {
  const first = String(name || '').trim().split(/\s+/)[0];
  let text = String(body || '').replace(/\r/g, '').trim();
  text = text.replace(/^(hi|hello|hey|dear)\b[^\n]{0,60}\n+/i, '');
  const lines = text.split('\n');
  while (lines.length > 1 && /^(thanks,?|thank you,?|best,?|patrick( stuart)?|allstatefundpros|allstate fund pros|)$/i.test(lines[lines.length - 1].trim())) lines.pop();
  return { kicker: 'Follow-up', title: subject, greeting: `Hi ${first || 'there'},`, paragraphs: lines.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) };
}
const mail = (to: string, name: string, subject: string, body: string, exact: boolean) =>
  `${OUT_HEADERS}To: ${to}\r\nSubject: =?UTF-8?B?${Buffer.from(subject.replace(/\s+/g, ' ').trim()).toString('base64')}?=\r\n` + mimeBody(exact ? exactEmail(subject, body) : workflowEmail(name, subject, body));

const addrOf = (h: string) => (String(h || '').match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/) || [''])[0].toLowerCase();
const STOP_WORDS = /^\W*(stop|unsubscribe)\b|\bunsubscribe\b|\bopt(ing)?[ -]?out\b|\b(take|remove) (me|us) (off|from)\b|\bremove me\b|\b(do not|don'?t|stop) (contact|email|e-mail|message|messag|call)\w*\b/i;

/** Anyone who replied since their first email stops in that workflow. "Stop" / "unsubscribe" also blocks them from every workflow. */
async function checkReplies(sb: any, ws: string, token: string) {
  const people = await allRows(() => sb.from('email_workflow_people').select('id, email, joined_at').eq('workspace_id', ws).eq('status', 'active').order('id'), 'people');
  if (!people.length) return { replied: 0, optedOut: 0 };
  const firstSent = new Map<string, number>();
  for (const h of await allRows(() => sb.from('email_workflow_history').select('person_id, at').eq('workspace_id', ws).eq('kind', 'email').eq('status', 'sent').order('id'), 'history')) {
    const t = Date.parse(h.at); if (t < (firstSent.get(h.person_id) ?? Infinity)) firstSent.set(h.person_id, t);
  }
  // a reply counts from the first email on; for someone added back, from the moment they were added back
  const since = new Map<string, { id: string; from: number }[]>();
  for (const p of people) if (firstSent.has(p.id)) since.set(p.email, [...(since.get(p.email) || []), { id: p.id, from: Math.max(firstSent.get(p.id)!, Date.parse(p.joined_at)) }]);
  const get = async (path: string) => {
    const r = await fetch(`${API}/${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gmail said: ${j?.error?.message || r.statusText}`);
    return j;
  };
  const addrs = [...since.keys()], replied: string[] = [], out: string[] = [];
  for (let i = 0; i < addrs.length; i += 30) {
    const part = addrs.slice(i, i + 30), after = Math.min(...part.flatMap((a) => since.get(a)!.map((x) => x.from)));
    let page = '';
    do {
      const q = `from:(${part.join(' OR ')}) -in:chats after:${Math.floor(after / 1000)}`;
      const j = await get(`messages?maxResults=100&includeSpamTrash=true&q=${encodeURIComponent(q)}${page ? `&pageToken=${page}` : ''}`);
      const ids = (j.messages || []).map((m: any) => m.id);
      for (let k = 0; k < ids.length; k += 5) for (const m of await Promise.all(ids.slice(k, k + 5).map((id: string) => get(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Auto-Submitted`)))) {
        const h = (n: string) => String((m.payload?.headers || []).find((x: any) => x.name.toLowerCase() === n)?.value || '');
        if (/^auto/i.test(h('auto-submitted'))) continue; // out of office
        for (const x of since.get(addrOf(h('from'))) || []) if (+m.internalDate > x.from) (STOP_WORDS.test(String(m.snippet || '').split(/On .{5,80} wrote:|From:/)[0]) ? out : replied).push(x.id);
      }
      page = j.nextPageToken || '';
    } while (page);
  }
  const stop = async (ids: string[], status: string, note: string) => (ids.length ? must(await sb.rpc('email_workflow_stop', { p_ws: ws, p_people: [...new Set(ids)], p_status: status, p_note: note, p_actor: null }), 'reply') as number : 0);
  const optedOut = await stop(out, 'opted_out', 'Asked us to stop emailing');
  return { optedOut, replied: await stop(replied, 'replied', 'They replied') };
}

/** Emails left "sending" by a run that died: Gmail Sent decides. Found = sent. Not there = it is tried again. */
async function recover(sb: any, ws: string, token: string) {
  const stuck = must(await sb.from('email_workflow_history').select('id, person_id, subject, updated_at').eq('workspace_id', ws).eq('status', 'sending')
    .lt('updated_at', new Date(Date.now() - STUCK_MS).toISOString()).limit(50), 'recover') as any[];
  const errors: string[] = [];
  for (const h of stuck) {
    try {
      const p = must(await sb.from('email_workflow_people').select('email').eq('id', h.person_id).single(), 'person') as any;
      const hit = await gmailFinders(token).findSent(p.email, h.subject, Date.parse(h.updated_at) - 2 * 60_000);
      must(await sb.rpc('email_workflow_result', { p_history: h.id, p_result: hit ? 'sent' : 'retry', p_message: hit?.id ?? null, p_thread: hit?.threadId ?? null, p_error: 'The run stopped while sending; it is not in Gmail Sent' }), 'recover');
    } catch (e) { errors.push(`${h.subject}: ${(e as Error).message}`); } // Gmail cannot be asked: stays "sending", checked next run
  }
  return errors;
}

/** Everyone in a Nurture folder is in its workflow by default: adds who is new. wf = only that workflow. Sends nothing. */
export async function syncFolders(sb: any, ws: string, wf: string | null = null): Promise<number> {
  const r = await sb.rpc('email_workflow_sync', { p_ws: ws, p_workflow: wf });
  if (r.error && ['PGRST202', '42883'].includes(r.error.code)) return 0; // 20261224000049 was not run yet
  return must(r, 'folder people') as number;
}

/** One pass for a workspace. Safe to run any number of times, also twice at once. */
export const runWorkflows = (sb: any, ws: string, getToken: () => Promise<string>, stopAt = Date.now() + 120_000): Promise<any> =>
  watched(sb, ws, 'Email workflows', () => pass(sb, ws, getToken, stopAt));
async function pass(sb: any, ws: string, getToken: () => Promise<string>, stopAt: number) {
  const on = await sb.from('email_workflows').select('id').eq('workspace_id', ws).eq('status', 'active').limit(1);
  if (noTables(on.error)) return { skipped: 'tables not there yet' };
  const joined = await syncFolders(sb, ws);
  const stuck = await sb.from('email_workflow_history').select('id').eq('workspace_id', ws).eq('status', 'sending').limit(1);
  if (!(must(on, 'workflows') as any[]).length && !(must(stuck, 'history') as any[]).length) return { skipped: 'no active workflow' };
  const token = await getToken();
  const errors = await recover(sb, ws, token);
  // replies first: if they cannot be read, nothing is sent this time
  const replies = await checkReplies(sb, ws, token);
  const left = await leaveFolders(sb, ws);
  const fill = await savedFill(sb, ws);
  let sent = 0, tried = 0;
  while (tried < PER_RUN && stopAt - Date.now() > 30_000) {
    // a few at a time, so a run that is cut off leaves little behind
    const jobs = must(await sb.rpc('email_workflow_claim', { p_ws: ws, p_limit: Math.min(5, PER_RUN - tried) }), 'claim') as any[];
    if (!jobs.length) break;
    for (const j of jobs) {
      tried++;
      let r: { id: string; threadId: string };
      const t = await textFor(sb, ws, j, fill).catch((e) => ({ subject: j.subject, body: j.body, open: [(e as Error).message] }));
      if (t.open.length) { // never sent with a gap in it: tried again next run, on hold after 3
        const why = `Not sent. Missing: ${t.open.join(', ')}`;
        if (must(await sb.rpc('email_workflow_result', { p_history: j.history_id, p_result: 'retry', p_message: null, p_thread: null, p_error: why }), 'result') === 'failed') errors.push(`${j.email}: "${j.subject}": ${why}. This person is on hold.`);
        continue;
      }
      // the history shows what this person got, and a run that dies is looked up in Gmail by this subject
      if (t.subject !== j.subject || t.body !== j.body) must(await sb.from('email_workflow_history').update({ subject: t.subject, body: t.body }).eq('id', j.history_id), 'history');
      try { r = await sendMime(token, mail(j.email, j.name, t.subject, t.body, isExact(j.body))); }
      catch (e: any) {
        // Gmail answered no: not sent, tried again next run (held after 3). No answer: it may have gone out, so it stays
        // "sending" and Gmail Sent is checked 10 minutes later.
        if (e.status) {
          const now = must(await sb.rpc('email_workflow_result', { p_history: j.history_id, p_result: 'retry', p_message: null, p_thread: null, p_error: e.message }), 'result');
          if (now === 'failed') errors.push(`${j.email}: "${j.subject}" could not be sent after 3 tries (${e.message}). This person is on hold.`);
        }
        continue;
      }
      must(await sb.rpc('email_workflow_result', { p_history: j.history_id, p_result: 'sent', p_message: r.id, p_thread: r.threadId, p_error: '' }), 'result');
      sent++;
    }
  }
  return { sent, joined, left, ...replies, errors };
}
