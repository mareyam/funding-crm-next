/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Application documents check (user, 12/18): every deal needs 3 bank statements and 1 SIGNED application.
// Runs each time an application email (Gmail or Jotform) is read for a deal. The result is kept on the deal
// (extra.docCheck) and, while anything is missing, a Slack alert goes out for that email (once per email).
// When everything has arrived the check is marked complete and no more alerts are sent.
import { sendSlack } from './slack';
import { MAIL_FROM, sendMime } from '@/lib/google/outbox';
import { workspaceToken } from '@/lib/google/server';

// Missing-documents email: goes to Jean, Mae, Vanessa, Judy and Christine (BCC Maryam) whenever something is missing;
// once per deal per missing list. Patrick removed (user, 12/21).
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
const APP_URL = process.env.APP_URL || 'https://funding-crm-next.vercel.app';

export type DocCheck = { at: string; statements: number; signedApp: boolean; appUnsigned: boolean; missing: string[]; complete: boolean; lastEmail?: { id: string; subject: string; from: string }; alerted?: string[]; alertedAt?: string };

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

/** Check the deal after an application email; alert on Slack if anything is missing. */
export async function checkAndAlert(sb: any, ws: string, dealId: string, mail: { id: string; subject: string; from: string }) {
  const { data: deal } = await sb.from('deals').select('id, code, business, extra').eq('id', dealId).single();
  if (!deal) return null;
  const st = await docStatus(sb, dealId);
  const prev: DocCheck | undefined = deal.extra?.docCheck;
  const alerted = [...(prev?.alerted || [])];
  const check: DocCheck = { at: new Date().toISOString(), ...st, lastEmail: { id: mail.id, subject: String(mail.subject).slice(0, 200), from: String(mail.from).slice(0, 200) }, alerted, alertedAt: prev?.alertedAt };
  let sent = false;
  if (!st.complete && !alerted.includes(mail.id)) {
    sent = await sendSlack(sb, ws, `:page_facing_up: *Missing documents: ${deal.business}* (${deal.code})\nMissing: ${st.missing.join('; ')}\nFrom the email "${check.lastEmail!.subject}" (${check.lastEmail!.from})\n${APP_URL}/deals/${encodeURIComponent(deal.code)}`);
    if (sent) { check.alerted = [...alerted, mail.id].slice(-30); check.alertedAt = check.at; }
  }
  // email the team list (ALERT_TO, BCC Maryam): once per deal for each different missing list (a new email only when the list changes)
  const key = st.missing.join('|');
  if (!st.complete && (prev as any)?.emailedKey !== key) {
    try {
      const { token } = await workspaceToken(sb, ws);
      const b64 = (t: string) => Buffer.from(t).toString('base64');
      const link = `${APP_URL}/deals/${encodeURIComponent(deal.code)}`;
      const to = [...new Set(ALERT_TO)];
      const body = `❌ Missing documents: ${st.missing.join('; ')}\n\n`
        + `Deal: ${deal.business} (${deal.code})\n`
        + `Statements needed: ${st.months.map(monthName).join(', ')} (the 3 months before the deal came in).\n`
        + `Open the deal: ${link}\n`;
      const raw = `From: Allstate Fund Pros <${MAIL_FROM}>\r\nTo: ${to.join(', ')}\r\nBcc: ${ALERT_BCC}\r\nSubject: =?UTF-8?B?${b64(`❌ Missing documents: ${deal.business} (${deal.code})`)}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body)}`;
      await sendMime(token, raw);
      (check as any).emailedKey = key; (check as any).emailedAt = check.at;
    } catch (e) { console.error('[missing docs email]', (e as Error).message); (check as any).emailedKey = (prev as any)?.emailedKey; }
  } else (check as any).emailedKey = st.complete ? undefined : (prev as any)?.emailedKey;
  // fresh read so nothing written to extra in the meantime is lost
  const { data: cur } = await sb.from('deals').select('extra').eq('id', dealId).single();
  await sb.from('deals').update({ extra: { ...(cur?.extra || {}), docCheck: check } }).eq('id', dealId);
  return { ...check, sent };
}
