/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Inbox news in #funding-doctors (user, 12/23): approval, documents in, merchant replied, merchant says stop. Short bullets, Slack only.
// "Lender needs" is in lib/google/stips.ts, "Missing documents" in docCheck.ts.
import { sendSlack } from './slack';
import { alertTitle, docBullet, markTold, slackBullets, toldList, unmarkTold } from './docCheck';
import { queueClient } from '@/lib/jobs/queue';
import { tellErrors } from './errors';

/** Only emails from after this went live are posted. */
export const INBOX_FROM = Date.parse('2026-12-23T18:00:00Z');
const PER: Record<string, string> = { Daily: 'daily', Weekly: 'weekly', 'Bi-weekly': 'bi-weekly', Monthly: 'monthly' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAMES: Record<string, string> = { dl: "driver's license", vc: 'voided check', tax: 'business tax return', eq: 'equipment quote', pl: 'profit and loss', ds: 'debt schedule', ar: 'accounts receivable', stips: 'stipulation documents' };
/** What a filed document is, in the words docBullet knows. */
function docName(d: { doc_key: string; file_name: string; extracted?: any }) {
  const x = d.extracted || {}, ym = String(x.month || '').match(/^(\d{4})-(\d{2})$/), acct = String(x.account || x.account_last4 || '');
  if (/^bs\d+$/.test(d.doc_key)) return ym ? `bank statement for ${MONTHS[+ym[2] - 1]} ${ym[1]}${acct && acct !== 'unknown' ? ` (Account ${acct})` : ''}` : 'bank statement (month not clear)';
  if (d.doc_key === 'app') return x.signed === true ? 'signed application' : 'application (signature not confirmed)';
  return NAMES[d.doc_key] || d.file_name;
}
type Mail = { id: string; subject: string; from: string; date: number };
type Deal = { id: string; code: string; business: string };
export type Offer = { amount: number; term: number | null; frequency: string | null } | null;

const lines = (x: unknown, max = 5) => (Array.isArray(x) ? x : []).map((l) => String(l || '').replace(/\s+/g, ' ').replace(/^[•*\-\s]+/, '').trim().slice(0, 160)).filter(Boolean).slice(0, max).map((l) => l.charAt(0).toUpperCase() + l.slice(1));
const sender = (from: string) => (/@([\w-]+\.)*jotform\.com/i.test(from) ? 'Jotform' : from.replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || (from.match(/[\w.+-]+@[\w.-]+/) || ['unknown'])[0]);

/** Marked first, so the same news is never posted twice; taken back (and Maryam told) when Slack did not accept it. */
async function post(sb: any, ws: string, deal: Deal, what: string, prefix: string, key: string, items: string[]) {
  const q = queueClient(sb);
  if (!(await markTold(q, ws, prefix, [key])).length) return false;
  const text = slackBullets(alertTitle(what, deal.business), items, deal.code, [], false);
  if (await sendSlack(sb, ws, text) || await sendSlack(sb, ws, text)) return true;
  await unmarkTold(q, ws, prefix, [key]);
  await tellErrors(sb, ws, `Slack message "${what}" was not sent`, ['Slack did not accept it'], deal);
  return false;
}

/** An approval or offer from the lender's own address: once per lender and terms. offer null = approved without an amount. */
export async function tellOffer(sb: any, ws: string, m: Mail, deal: Deal, lender: { id: string; name: string }, offer: Offer) {
  if (m.date < INBOX_FROM) return false;
  const prefix = `offer:${deal.id}:${lender.id}:`, was = await toldList(queueClient(sb), ws, prefix);
  if (!offer && was.length) return false;
  const key = offer ? [offer.amount, offer.term ?? '', offer.frequency ?? ''].join('|') : 'approved';
  // the same amount with a detail left out is the same offer
  const fits = (a: string, b: string) => !a || !b || a === b;
  if (offer && was.some((w) => { const [a, t, f] = w.split('|'); return +a === offer.amount && fits(t || '', String(offer.term ?? '')) && fits(f || '', offer.frequency ?? ''); })) return false;
  const pay = offer?.term ? `${offer.term} ${offer.frequency ? PER[offer.frequency] + ' ' : ''}payments` : offer?.frequency ? `${PER[offer.frequency]} payments` : '';
  return post(sb, ws, deal, 'Approval', prefix, key, [offer ? [`$${offer.amount.toLocaleString('en-US')}`, pay].filter(Boolean).join(', ') : 'Approved, no amount in the email', `Lender: ${lender.name}`]);
}

/** The deal's files as they are now; taken before an email is read, so only what that email brought is listed. */
export async function filesNow(sb: any, dealId?: string | null): Promise<Map<string, string>> {
  if (!dealId) return new Map();
  const { data, error } = await sb.from('documents').select('doc_key, updated_at').eq('deal_id', dealId).eq('received', true);
  if (error) throw new Error(`documents: ${error.message}`);
  return new Map(((data || []) as any[]).map((d) => [d.doc_key, String(d.updated_at)]));
}

/** Files from an email were filed on the deal: once per email. */
export async function tellDocs(sb: any, ws: string, m: Mail, deal: Deal, before: Map<string, string> | null) {
  if (m.date < INBOX_FROM || !before) return false;
  const { data, error } = await sb.from('documents').select('doc_key, file_name, extracted, updated_at').eq('deal_id', deal.id).eq('received', true).like('code', 'jf:%').order('doc_key');
  if (error) throw new Error(`documents: ${error.message}`);
  const all = [...new Set(((data || []) as any[]).filter((d) => before.get(d.doc_key) !== String(d.updated_at)).map((d) => docBullet(docName(d))))];
  if (!all.length) return false;
  return post(sb, ws, deal, 'Documents in', 'docs-in:', m.id, [...all.slice(0, 10), ...(all.length > 10 ? [`and ${all.length - 10} more`] : []), `From: ${sender(m.from)}`]);
}

/** The merchant wrote: asks to stop (stop) or anything else worth knowing. Once per email. */
export async function tellMerchant(sb: any, ws: string, m: Mail, deal: Deal, said: unknown, stop: boolean) {
  const items = lines(said);
  if (m.date < INBOX_FROM || (!stop && !items.length)) return false;
  return post(sb, ws, deal, stop ? 'Merchant says stop' : 'Merchant replied', 'merchant:', m.id, items.length ? items : ['Asked us to stop contacting them']);
}
