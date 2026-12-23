import { tellErrors, watched } from '@/lib/alerts/errors';
import 'server-only';
import { OUT_HEADERS, directOn, draftMime, sendMime } from './outbox';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { gmailFinders, recoverDrafting } from '@/lib/jobs/recover';
import { withLender } from './gmailProcess';
import { sendSlack } from '@/lib/alerts/slack';
import { alertTitle, emailTeam, markTold, slackBullets, toldList, unmarkTold } from '@/lib/alerts/docCheck';
import { queueClient } from '@/lib/jobs/queue';
import { createHash } from 'node:crypto';

// Lender document requests ("stips"). When a lender's reply on a submitted deal asks for documents or answers:
//   1. a task "Send <lender>: <items>" due today for the deal's agent
//   2. in-app alerts (bell) to the agent and the owners, and a note on the deal
//   3. after 2 hours with nothing uploaded: a reminder to the agent and Patrick
//   4. once documents are uploaded to the deal after the request: a reply in the lender's Gmail thread,
//      with the new files attached, and the task closes. Sent when 'mail_direct' is on, else a draft.
type Sb = SupabaseClient<any>;
export const STIP_ITEMS = ['bank statements', 'MTD statement', 'payoff letter', 'ID', 'voided check', 'tax returns', 'deposit question', 'NSF question', 'position question', 'other document'] as const;
const DOC_FOR: Record<string, string[]> = { 'bank statements': ['bs1', 'bs2', 'bs3'], 'MTD statement': ['bs1', 'bs2', 'bs3'], 'ID': ['dl'], 'voided check': ['vc'], 'tax returns': ['tax'] };
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

async function people(sb: Sb, ws: string, dealOwner: string | null, alsoPatrick = false) {
  const ms = must(await sb.from('members').select('id, name, role, user_id').eq('workspace_id', ws), 'members') as any[];
  const pick = ms.filter((m) => m.user_id && (m.id === dealOwner || m.role === 'owner' || (alsoPatrick && /^patrick/i.test(m.name))));
  return [...new Map(pick.map((m) => [m.user_id, m])).values()];
}
async function alert(sb: Sb, ws: string, users: any[], title: string, body: string, link: string) {
  if (users.length) await sb.from('notifications').insert(users.map((u) => ({ workspace_id: ws, user_id: u.user_id, title: title.slice(0, 200), body: body.slice(0, 300), link })));
}

/** Called for each lender email that asks for documents/answers. Safe to call twice for the same email. */
export async function recordStip(sb: Sb, ws: string, deal: any, lender: any, items: string[], question: string, m: { id: string; subject: string; from: string; date: number; threadId?: string; messageId?: string }, lines: string[] = []) {
  const list = [...new Set(items.filter((x) => (STIP_ITEMS as readonly string[]).includes(x)))];
  if (!list.length) return null;
  const { data: dup } = await sb.from('stip_requests').select('id').eq('workspace_id', ws).eq('gmail_message_id', m.id).maybeSingle();
  if (dup) return null;
  const { data: d } = await sb.from('deals').select('id, code, business, owner_id').eq('id', deal.id).single();
  const lname = lender?.name || 'Lender';
  const title = `Send ${lname}: ${list.join(', ')}`;
  // code: a stable tag (one per lender email), so the CRM page can recognise this task and never saves a copy of it
  const task = must(await sb.from('tasks').insert({ workspace_id: ws, code: `stip:${m.id}`, extra: { deal: (d as any).code }, title: `${title} (${(d as any).business})`.slice(0, 300), deal_id: deal.id, due_date: nyDay(), owner_id: (d as any).owner_id, created_by_workflow: 'stip' }).select('id').single(), 'task') as any;
  const ins = await sb.from('stip_requests').insert({ workspace_id: ws, deal_id: deal.id, lender_id: lender?.id ?? null, task_id: task.id, items: list, question: question.slice(0, 1000),
    gmail_message_id: m.id, gmail_thread_id: m.threadId ?? null, message_id_header: m.messageId ?? null, from_addr: m.from.slice(0, 300), subject: m.subject.slice(0, 300), asked_at: new Date(m.date).toISOString() });
  if (ins.error) { await sb.from('tasks').delete().eq('id', task.id); if (/duplicate/i.test(ins.error.message)) return null; throw new Error('stip: ' + ins.error.message); }
  await sb.from('activities').insert({ workspace_id: ws, deal_id: deal.id, kind: 'Note', body: `📄 ${lname} needs documents: ${list.join(', ')}${question ? `\n${question}` : ''}\nTask created (due today).`, occurred_at: new Date(m.date).toISOString() });
  await alert(sb, ws, await people(sb, ws, (d as any).owner_id), `📄 ${lname} needs documents for ${(d as any).business} (${(d as any).code})`, `Asked for: ${list.join(', ')}`, `/deals/${(d as any).code}`);
  if (lender?.id && withLender({ from: addr(m.from) }, [lender])) await tellNeeds(sb, ws, d, lender, lines, list, question).catch((e) => tellErrors(sb, ws, 'Lender needs message', [(e as Error).message], d as any));
  return { items: list, task: task.id };
}

/** "Lender needs" in #funding-doctors and by email to the team: each request of a lender on a deal is posted once (kept on the job list, see toldList). */
const words = (x: string) => new Set((x.toLowerCase().replace(/\bmtd\b/g, 'month to date').match(/[a-z0-9]+/g) || []).map((w) => (/^(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/.test(w) ? w.slice(0, 3) : w.replace(/s$/, '')))
  .filter((w) => !['the', 'a', 'an', 'and', 'for', 'of', 'to', 'please', 'send', 'need', 'we'].includes(w)));
/** The words of a request, scrambled: the list can be read by the whole team, the request itself only on the deal. */
const askKey = (x: string) => [...words(x)].sort().map((w) => createHash('sha256').update(w).digest('hex').slice(0, 8)).join('.');
/** Already asked: every word was in one earlier request. A different month or name is a new request. */
const asked = (now: string, before: string[]) => before.some((b) => { const had = b.split('.'); return now.split('.').every((w) => had.includes(w)); });
async function tellNeeds(sb: Sb, ws: string, d: any, lender: any, lines: string[], items: string[], question: string) {
  const clean = (Array.isArray(lines) ? lines : []).map((x) => String(x || '').replace(/\s+/g, ' ').replace(/^[•*\-\s]+/, '').trim().slice(0, 140)).filter(Boolean).slice(0, 10);
  const asks = clean.length ? clean : question.trim() ? [question.replace(/\s+/g, ' ').trim().slice(0, 300)] : items;
  const q = queueClient(sb), title = alertTitle('Lender needs', d.business), more = [`Lender: ${lender.name}`];
  // Slack and email each keep their own list, so one failing never repeats the other
  const once = async (prefix: string, send: (items: string[]) => Promise<boolean>) => {
    const was = await toldList(q, ws, prefix), byKey = new Map(asks.map((a) => [askKey(a), a] as const).filter(([k]) => k && !asked(k, was)));
    const mine = await markTold(q, ws, prefix, [...byKey.keys()]);
    if (mine.length && !(await send([...byKey].filter(([k]) => mine.includes(k)).map(([, x]) => x.charAt(0).toUpperCase() + x.slice(1))))) await unmarkTold(q, ws, prefix, mine);
  };
  await once(`needs:${d.id}:${lender.id}:`, (items) => sendSlack(sb, ws, slackBullets(title, items, d.code, more)));
  await once(`needs-email:${d.id}:${lender.id}:`, async (items) => {
    try { await emailTeam(sb, ws, title, items, d.code, more); return true; }
    catch (e) { await tellErrors(sb, ws, 'Lender needs email was not sent', [(e as Error).message], d); return false; }
  });
}

// ---------- follow-up: reminders, uploads → reply draft + close ----------
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const addr = (h: string) => (String(h || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [''])[0];
function mime(to: string, subject: string, body: string, inReplyTo: string | null, files: { name: string; mime: string; data: Buffer }[]) {
  const bnd = 'crm' + Math.random().toString(36).slice(2);
  const head = [...OUT_HEADERS.trim().split('\r\n'), `To: ${to}`, `Subject: =?UTF-8?B?${b64(/^re:/i.test(subject) ? subject : 'Re: ' + subject)}?=`, 'MIME-Version: 1.0',
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : []), `Content-Type: multipart/mixed; boundary="${bnd}"`].join('\r\n');
  const parts = [`--${bnd}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body).replace(/.{76}/g, '$&\r\n')}`,
    ...files.map((f) => `--${bnd}\r\nContent-Type: ${f.mime || 'application/octet-stream'}; name="${f.name.replace(/"/g, '')}"\r\nContent-Disposition: attachment; filename="${f.name.replace(/"/g, '')}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(f.data).replace(/.{76}/g, '$&\r\n')}`)];
  return `${head}\r\n\r\n${parts.join('\r\n')}\r\n--${bnd}--`;
}

/** Every few minutes / hourly: remind after 2 hours, and turn uploads into a reply draft + closed task. */
// Requests from before error alerts existed (35 old ones that keep failing, left alone by the user on 12/23) are not reported.
const TELL_FROM = Date.parse('2026-12-23T15:00:00Z');
// Only requests from after the reply fix went live are answered automatically. The 89 older ones are held (user, 12/23): the team sends those by hand.
export const REPLY_FROM = Date.parse('2026-12-23T17:45:00Z');
export const stipFollowup = (sb: Sb, ws: string, token: string | null) => watched(sb, ws, 'Lender document requests', () => followup(sb, ws, token), (r) => r.tell);
async function followup(sb: Sb, ws: string, token: string | null) {
  const out = { reminded: 0, drafted: 0, closedByHand: 0, errors: [] as string[], tell: [] as string[], recovered: null as unknown };
  // a run that stopped while writing a reply draft: the lender's thread decides (never two drafts)
  if (token) { try { out.recovered = await recoverDrafting(sb, ws, gmailFinders(token).findDraft); } catch (e) { out.errors.push('recover: ' + (e as Error).message); out.tell.push((e as Error).message); } }
  const open = must(await sb.from('stip_requests').select('*').eq('workspace_id', ws).eq('status', 'open').limit(200), 'stips') as any[];
  for (const s of open) {
    try {
      const { data: d } = await sb.from('deals').select('id, code, business, owner_id').eq('id', s.deal_id).single();
      const { data: t } = s.task_id ? await sb.from('tasks').select('done').eq('id', s.task_id).maybeSingle() : { data: null };
      const { data: l } = s.lender_id ? await sb.from('lenders').select('name, email').eq('id', s.lender_id).maybeSingle() : { data: null };
      const lname = (l as any)?.name || 'the lender';
      // documents uploaded to the deal after the request
      const docs = must(await sb.from('documents').select('doc_key, file_name, storage_path, mime_type, updated_at').eq('deal_id', s.deal_id).eq('received', true).gt('updated_at', s.asked_at), 'docs') as any[];
      const wantsBs = (s.items as string[]).some((i) => i.toLowerCase().includes('bank') || i.toLowerCase().includes('statement'));
      const wanted = new Set((s.items as string[]).flatMap((i) => DOC_FOR[i] || []));
      const fresh = wanted.size || wantsBs ? docs.filter((x) => wanted.has(x.doc_key) || (wantsBs && /^bs\d+$/.test(x.doc_key))) : docs;
      const ready = !!fresh.length && !!token, held = Date.parse(s.asked_at) < REPLY_FROM;
      // customer documents only go to an address (or company domain) on that lender's card
      const to = addr(s.from_addr), known = !!l && !!to && withLender({ from: to }, [l as any]);
      if (ready && !held && known) {
        // claim it: only one run writes this reply
        const { data: mine } = await sb.from('stip_requests').update({ status: 'drafting', drafting_at: new Date().toISOString() }).eq('id', s.id).eq('status', 'open').select('id').maybeSingle();
        if (!mine) continue;
        const files: { name: string; mime: string; data: Buffer }[] = [];
        for (const f of fresh.slice(0, 6)) {
          if (!f.storage_path) continue;
          const { data: blob } = await sb.storage.from('deal-documents').download(f.storage_path);
          if (blob) files.push({ name: f.file_name || f.doc_key, mime: f.mime_type || 'application/pdf', data: Buffer.from(await blob.arrayBuffer()) });
        }
        const body = `Hi,\n\nPlease find attached the ${s.items.join(', ')} for ${(d as any).business}.\n\nLet me know if you need anything else.\n\nThanks,\nAllStateFundPros`;
        const raw = mime(to, s.subject, body, s.message_id_header, files); // sendMime / draftMime encode it
        // in the lender's thread, from info@ with Maryam in BCC: sent when the 'mail_direct' switch is on, else a draft
        const direct = await directOn(sb, ws);
        let j: { id: string };
        try { j = direct ? await sendMime(token, raw, s.gmail_thread_id) : await draftMime(token, raw, s.gmail_thread_id); }
        catch (e: any) {
          // Gmail answered with an error: nothing went out, so it goes back to open. No answer at all: it may have gone
          // out, so it stays 'drafting' and the next run checks the thread before trying again (never two copies)
          if (e.status) await sb.from('stip_requests').update({ status: 'open', drafting_at: null }).eq('id', s.id);
          throw new Error(`Gmail ${direct ? 'send' : 'draft'}: ${e.message}`);
        }
        await sb.from('stip_requests').update({ status: 'replied', draft_id: j.id, closed_at: new Date().toISOString() }).eq('id', s.id);
        if (s.task_id) await sb.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', s.task_id);
        await sb.from('activities').insert({ workspace_id: ws, deal_id: s.deal_id, kind: 'Email', body: `Documents uploaded (${fresh.map((x) => x.file_name || x.doc_key).join(', ')}). ${direct ? `Reply sent to ${lname}` : `Reply to ${lname} saved as a Gmail draft`} in the same thread (BCC Maryam + Christine), files attached. Task closed.` });
        await alert(sb, ws, await people(sb, ws, (d as any).owner_id), direct ? `✅ Reply sent to ${lname}: ${(d as any).business}` : `✅ Reply to ${lname} ready in Gmail Drafts: ${(d as any).business}`, `Files attached: ${files.map((f) => f.name).join(', ') || 'none'}.${direct ? '' : ' Review and send.'}`, `/deals/${(d as any).code}`);
        out.drafted++; continue;
      }
      if ((t as any)?.done) { await sb.from('stip_requests').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', s.id); out.closedByHand++; continue; }
      if (ready && held) continue;
      if (ready && !known) throw new Error(`the documents are ready but were NOT sent: ${to || 'the sender'} is not on ${lname}'s card. Add the address to the lender or send them by hand (${(d as any).code})`);
      if (!s.reminded_at && Date.now() - Date.parse(s.asked_at) > 2 * 3600e3) {
        await alert(sb, ws, await people(sb, ws, (d as any).owner_id, true), `⏰ Still waiting: ${lname} asked for documents for ${(d as any).business} 2+ hours ago`, `Asked for: ${s.items.join(', ')}. Nothing uploaded yet.`, `/deals/${(d as any).code}`);
        await sb.from('stip_requests').update({ reminded_at: new Date().toISOString() }).eq('id', s.id);
        out.reminded++;
      }
    } catch (e) { const why = `${s.subject}: ${(e as Error).message}`; out.errors.push(why); if (Date.parse(s.asked_at) >= TELL_FROM) out.tell.push(why); }
  }
  return out;
}
