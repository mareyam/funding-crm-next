/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Application documents check (user, 12/18): every deal needs 3 bank statements and 1 SIGNED application.
// Runs each time an application email (Gmail or Jotform) is read for a deal. The result is kept on the deal
// (extra.docCheck) and, while anything is missing, a Slack alert goes out for that email (once per email).
// When everything has arrived the check is marked complete and no more alerts are sent.
import { sendSlack } from './slack';

export const NEED_STATEMENTS = 3;
const APP_URL = process.env.APP_URL || 'https://funding-crm-next.vercel.app';

export type DocCheck = { at: string; statements: number; signedApp: boolean; appUnsigned: boolean; missing: string[]; complete: boolean; lastEmail?: { id: string; subject: string; from: string }; alerted?: string[]; alertedAt?: string };

export async function docStatus(sb: any, dealId: string) {
  const { data } = await sb.from('documents').select('doc_key, extracted').eq('deal_id', dealId).eq('received', true);
  const rows = (data || []) as any[];
  const statements = rows.filter((r) => /^bs\d$/.test(r.doc_key)).length;
  const app = rows.find((r) => r.doc_key === 'app');
  const signedApp = app?.extracted?.signed === true;
  const missing: string[] = [];
  if (statements < NEED_STATEMENTS) missing.push(`${NEED_STATEMENTS - statements} bank statement${NEED_STATEMENTS - statements === 1 ? '' : 's'} (has ${statements} of ${NEED_STATEMENTS})`);
  if (!app) missing.push('signed application');
  else if (!signedApp) missing.push(app.extracted?.signed === false ? 'signed application (the application received is not signed)' : 'signed application (could not confirm a signature)');
  return { statements, signedApp, appUnsigned: !!app && !signedApp, missing, complete: missing.length === 0 };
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
  // fresh read so nothing written to extra in the meantime is lost
  const { data: cur } = await sb.from('deals').select('extra').eq('id', dealId).single();
  await sb.from('deals').update({ extra: { ...(cur?.extra || {}), docCheck: check } }).eq('id', dealId);
  return { ...check, sent };
}
