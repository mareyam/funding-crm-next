/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Application documents check (user, 12/18): every deal needs 3 bank statements and 1 SIGNED application.
// Runs each time an application email (Gmail or Jotform) is read for a deal. The result is kept on the deal
// (extra.docCheck) and, while anything is missing, one Slack alert goes out for the deal (user, 12/23: per deal, not per email).
// When everything has arrived the check is marked complete and no more alerts are sent.
import { sendSlack } from './slack';
import { dealLink, esc, tellErrors } from './errors';
import { MAIL_FROM, sendMime } from '@/lib/google/outbox';
import { workspaceToken } from '@/lib/google/server';
import { changeExtra } from '@/lib/google/stamp';
import { queueClient } from '@/lib/jobs/queue';
import type { Problem } from '@/lib/google/fileTypes';

// Missing-documents email: goes to Jean, Mae, Vanessa, Judy and Christine (BCC Maryam) whenever something is missing;
// once per deal. Patrick removed (user, 12/21).
// Missing-documents email recipients (user, 12/21). Maryam gets a BCC copy (all CRM email BCCs maryam@).
const ALERT_TO = ['jean@allstatefundpros.com', 'mae@allstatefundpros.com', 'vanessa@allstatefundpros.com', 'judy@allstatefundpros.com', 'christine@allstatefundpros.com'];
const ALERT_BCC = 'maryam@allstatefundpros.com';
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string) => MON[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
/** The 3 full months before the month the deal came in (New York time), oldest first. */
export function neededMonths(created: string | number | Date) {
  const ny = new Date(new Date(created).toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const out: string[] = [];
  for (let i = 3; i >= 1; i--) { const d = new Date(ny.getFullYear(), ny.getMonth() - i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
  return out;
}

export const NEED_STATEMENTS = 3;

export type DocCheck = { at: string; statements: number; signedApp: boolean; appUnsigned: boolean; missing: string[]; complete: boolean; lastEmail?: { id: string; subject: string; from: string }; alerted?: string[]; alertedAt?: string; filesTold?: string[] };

export async function docStatus(sb: any, dealId: string) {
  const [{ data }, { data: dl }] = await Promise.all([
    sb.from('documents').select('doc_key, extracted').eq('deal_id', dealId).eq('received', true),
    sb.from('deals').select('created_at').eq('id', dealId).single(),
  ]);
  const rows = (data || []) as any[];
  const need = neededMonths(dl?.created_at || Date.now());
  const bs = rows.filter((r) => /^bs\d+$/.test(r.doc_key));
  const accounts = new Map<string, typeof bs>();
  for (const r of bs) {
    const acct = String(r.extracted?.account || r.extracted?.account_last4 || 'unknown');
    if (!accounts.has(acct)) accounts.set(acct, []);
    accounts.get(acct)!.push(r);
  }
  const missing: string[] = [];
  let totalStatements = 0;
  if (accounts.size === 0) {
    for (const m of need) missing.push(`bank statement for ${monthName(m)}`);
  } else {
    for (const [acct, stmts] of accounts) {
      const have = new Set(stmts.map((r: any) => String(r.extracted?.month || '')).filter((m: string) => need.includes(m)));
      const partial = new Set(stmts.filter((r: any) => r.extracted?.partial === true).map((r: any) => String(r.extracted?.month || '')));
      let undated = stmts.filter((r: any) => !/^\d{4}-\d{2}$/.test(String(r.extracted?.month || ''))).length;
      for (const m of need) {
        if (have.has(m) && !partial.has(m)) { totalStatements++; continue; }
        if (undated > 0) { undated--; totalStatements++; continue; }
        const label = acct === 'unknown' ? '' : ` (Account ${acct})`;
        missing.push(`bank statement for ${monthName(m)}${label}`);
      }
    }
  }
  const statements = (accounts.size || 1) * need.length - missing.filter((m) => m.startsWith('bank')).length;
  const app = rows.find((r) => r.doc_key === 'app');
  const signedApp = app?.extracted?.signed === true;
  if (!app) missing.push('signed application');
  else if (!signedApp) missing.push(app.extracted?.signed === false ? 'signed application (the application received is not signed)' : 'signed application (could not confirm a signature)');
  return { months: need, missingMonths: missing.filter((m) => m.startsWith('bank')).map((m) => m.replace(/bank statement for /, '').replace(/ \(Account.*/, '')), statements, signedApp, appUnsigned: !!app && !signedApp, missing, complete: missing.length === 0 };
}

export type FileReport = { total: number; read: number; problems: Problem[] };

/** Private Slack message for files that were not processed: every problem file and the deal link. */
export function filesText(deal: { business: string; code: string }, subject: string, f: FileReport) {
  const by = new Map<string, string[]>();
  for (const p of f.problems) by.set(p.why, [...(by.get(p.why) || []), p.file]);
  const lines = [...by].map(([why, files]) => `${files.map((x) => `\`${esc(x).replace(/`/g, "'").slice(0, 120)}\``).join(', ')}: ${esc(why)}`);
  return [`:warning: *Files not processed: ${esc(deal.business)}* (${deal.code})`,
    lines.length === 1 ? `*Problem:* ${lines[0]}` : `*Problems:*\n${lines.map((l) => `• ${l}`).join('\n')}`,
    `*Read:* ${f.read} of ${f.total} files`, `*From the email:* "${esc(subject)}"`, `*Open the deal:* ${dealLink(deal.code)}`].join('\n');
}

/** Emails that failed all 5 tries: one private Slack message each. Marked first, so two runs at the same moment never send it twice. */
const TOLD = 'Slack told: ';
export async function alertFailedMails(sb: any, q: any, ws: string, open: (id: string) => Promise<{ subject: string; from: string } | null>) {
  const { data } = await q.from('job_items').select('id, item_id, last_error').eq('workspace_id', ws).eq('source', 'gmail').eq('status', 'failed')
    .gte('updated_at', new Date(Date.now() - 864e5).toISOString()).limit(20);
  for (const it of (data || []) as any[]) {
    const err = String(it.last_error || '');
    if (!err || err.startsWith(TOLD)) continue;
    const mine = await q.from('job_items').update({ last_error: TOLD + err }).eq('id', it.id).eq('status', 'failed').eq('last_error', err).select('id');
    if (!mine.data?.length) continue;
    const m = await open(it.item_id).catch(() => null);
    const from = (String(m?.from || '').match(/[\w.+-]+@[\w.-]+/) || [])[0];
    let deal: any = null;
    const { data: act } = await sb.from('activities').select('deal_id').eq('workspace_id', ws).eq('code', `jf:${it.item_id}`).limit(1).maybeSingle();
    if (act?.deal_id) deal = (await sb.from('deals').select('code, business').eq('id', act.deal_id).maybeSingle()).data;
    if (!deal && m) {
      const { data: all } = await sb.from('deals').select('code, business, contact_email').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(2000);
      const flat = (x: string) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''), subject = flat(m.subject);
      deal = (all || []).find((d: any) => flat(d.business).length >= 6 && subject.includes(flat(d.business)))
        || (from && (all || []).find((d: any) => String(d.contact_email || '').toLowerCase() === from.toLowerCase())) || null;
    }
    const sent = await sendSlack(sb, ws, [`:warning: *Email not processed* (tried 5 times)`, `*Problem:* ${esc(err)}`,
      `*Email:* ${m ? `"${esc(m.subject)}" from ${esc(m.from)}` : 'it could not be opened in Gmail'}`,
      deal ? `*Open the deal:* ${dealLink(deal.code)} (${esc(deal.business)})` : '*Deal:* none found for this email'].join('\n'), 'slack_errors');
    if (!sent) await q.from('job_items').update({ last_error: err }).eq('id', it.id).eq('status', 'failed'); // tried again on the next run
  }
}

// Slack and email format (user, 12/23): a title and short bullets.
const SEND_TO = 'Send to christine@ (cc info@, patrick@)';
const SHORT: Record<string, string> = { January: 'Jan', February: 'Feb', August: 'Aug', September: 'Sept', October: 'Oct', November: 'Nov', December: 'Dec' };
/** "bank statement for September 2026 (Account 2601)" → "Sept 2026 bank statement (Account 2601)" */
export const docBullet = (m: string) => {
  const b = m.match(/^bank statement for (\w+) (\d{4})(.*)$/);
  return b ? `${SHORT[b[1]] || b[1]} ${b[2]} bank statement${b[3]}` : m.charAt(0).toUpperCase() + m.slice(1);
};
const ALERT_EMOJI: Record<string, string> = { 'Approval': '💵', 'Lender needs': '💼', 'Missing documents': '🚨' };
export const alertTitle = (what: string, business: string) => `${ALERT_EMOJI[what] || '🚨'} ${what}: ${String(business || '').toUpperCase()}`;
export const slackBullets = (title: string, items: string[], code: string, more: string[] = [], sendTo = true) =>
  [`*${esc(title)}*`, ...[...items, ...(sendTo ? [SEND_TO] : []), ...more].map((x) => `• ${esc(x)}`), `• Open deal: <${dealLink(code)}|${esc(code)}>`].join('\n');

/** The same bullets by email to the team list (ALERT_TO, BCC Maryam). */
export async function emailTeam(sb: any, ws: string, title: string, items: string[], code: string, more: string[] = []) {
  const { token } = await workspaceToken(sb, ws);
  const b64 = (t: string) => Buffer.from(t).toString('base64');
  const body = [title, '', ...[...items, SEND_TO, ...more, `Open deal: ${dealLink(code)}`].map((x) => `• ${x}`), ''].join('\n');
  await sendMime(token, `From: Allstate Fund Pros <${MAIL_FROM}>\r\nTo: ${[...new Set(ALERT_TO)].join(', ')}\r\nBcc: ${ALERT_BCC}\r\nSubject: =?UTF-8?B?${b64(`${title} (${code})`)}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body)}`);
}

/** The document itself, without the account number or the reason, so a small wording change is never a "new" document. */
const docKey = (m: string) => m.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();

/** What was already told, on the job list (source 'told'): only the server writes there, so an old CRM tab that saves the deal
 *  can never bring a message back, and one id can be added only once, so two runs at the same moment never both send. */
const TOLD_SRC = 'told';
export async function toldList(q: any, ws: string, prefix: string): Promise<string[]> {
  const { data, error } = await q.from('job_items').select('item_id').eq('workspace_id', ws).eq('source', TOLD_SRC).like('item_id', `${prefix}%`).limit(500);
  if (error) throw new Error(`alerts: ${error.message}`);
  return (data || []).map((x: any) => String(x.item_id).slice(prefix.length));
}
/** Marks them as told; returns the ones this run marked. */
export async function markTold(q: any, ws: string, prefix: string, keys: string[]): Promise<string[]> {
  if (!keys.length) return [];
  const { data, error } = await q.from('job_items').upsert(keys.map((k) => ({ workspace_id: ws, source: TOLD_SRC, item_id: prefix + k, status: 'done', done_at: new Date().toISOString() })), { onConflict: 'workspace_id,source,item_id', ignoreDuplicates: true }).select('item_id');
  if (error) throw new Error(`alerts: ${error.message}`);
  return (data || []).map((x: any) => String(x.item_id).slice(prefix.length));
}
/** The message did not go out: told again on the next read. */
export const unmarkTold = (q: any, ws: string, prefix: string, keys: string[]) => q.from('job_items').delete().eq('workspace_id', ws).eq('source', TOLD_SRC).in('item_id', keys.map((k) => prefix + k));

/** Check the deal after an application email. One message per deal in #funding-doctors and one email to the team, whatever the
 *  number of emails or reads; again only when a document that was not on the list before is missing. Unreadable files go to Maryam. */
export async function checkAndAlert(sb: any, ws: string, dealId: string, mail: { id: string; subject: string; from: string }, files?: FileReport) {
  const { data: deal } = await sb.from('deals').select('id, code, business, extra').eq('id', dealId).single();
  if (!deal) return null;
  const st = await docStatus(sb, dealId);
  const prev: DocCheck | undefined = deal.extra?.docCheck;
  const alerted = [...(prev?.alerted || [])];
  const check: DocCheck = { at: new Date().toISOString(), ...st, lastEmail: { id: mail.id, subject: String(mail.subject).slice(0, 200), from: String(mail.from).slice(0, 200) }, alerted, alertedAt: prev?.alertedAt };
  let sent = false;
  const told = [...(prev?.filesTold || [])];
  if (files?.problems.length && !told.includes(mail.id) && await sendSlack(sb, ws, filesText(deal, check.lastEmail!.subject, files), 'slack_errors')) told.push(mail.id);
  check.filesTold = told;

  const keys = [...new Set(st.missing.map(docKey))];
  const q = queueClient(sb);
  // before: what a deal from before this rule was last told (its last message / email)
  const once = async (kind: 'slack' | 'email', before: string[], send: () => Promise<boolean>) => {
    const prefix = `missing-${kind}:${dealId}:`;
    let was = await toldList(q, ws, prefix);
    if (!was.length && before.length) { was = [...new Set(before.map(docKey))]; await markTold(q, ws, prefix, was); }
    const mine = await markTold(q, ws, prefix, keys.filter((k) => !was.includes(k)));
    if (!mine.length) return false;
    const ok = await send();
    if (!ok) await unmarkTold(q, ws, prefix, mine);
    return ok;
  };
  const title = alertTitle('Missing documents', deal.business), bullets = st.missing.map(docBullet);
  sent = await once('slack', prev?.alerted?.length ? prev.missing || [] : [], () => sendSlack(sb, ws, slackBullets(title, bullets, deal.code)));
  if (sent) { check.alerted = [...alerted, mail.id].slice(-30); check.alertedAt = check.at; }
  // email the team list (ALERT_TO, BCC Maryam)
  await once('email', String((prev as any)?.emailedKey || '').split('|').filter(Boolean), async () => {
    try { await emailTeam(sb, ws, title, bullets, deal.code); (check as any).emailedAt = check.at; return true; }
    catch (e) { console.error('[missing docs email]', (e as Error).message); await tellErrors(sb, ws, 'Missing-documents email was not sent', [(e as Error).message], deal); return false; }
  });
  // fresh read so nothing written to extra in the meantime is lost
  await changeExtra(sb, dealId, (extra) => ({ ...extra, docCheck: { ...check, alerted: [...new Set([...(extra.docCheck?.alerted || []), ...(check.alerted || [])])].slice(-30), filesTold: [...new Set([...(extra.docCheck?.filesTold || []), ...told])].slice(-30) } }));
  return { ...check, sent };
}
