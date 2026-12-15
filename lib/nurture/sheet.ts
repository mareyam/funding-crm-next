import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { google } from '@/lib/google/server';

// Source: SUBMISSION PAGE 2026 → "ALL OFFER DECLINED DEALS 2026" (merchants who had lender offers and did not
// take them). Read only. Nothing here is guessed: a value the sheet does not have stays empty.
export const NURTURE_SHEET = {
  id: '1xi2AsqbsDSPMYXtz-cB-_ISttGdTE3oriMby0F4MCB4',
  tab: 'ALL OFFER DECLINED DEALS 2026',
  url: 'https://docs.google.com/spreadsheets/d/1xi2AsqbsDSPMYXtz-cB-_ISttGdTE3oriMby0F4MCB4/edit?gid=1605108566',
};

export type SheetMerchant = {
  row: number; dealDate: string; business: string; contact: string; email: string; phone: string; agent: string; status: string;
  offerText: string; notes: string; declineType: string; recovery: string; lastContact: string; nextFollowUp: string; restriction: string;
  lender: string; amount: number | null; offerDate: string | null; excluded: string | null;
};

const money = (s: string) => { const m = s.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([kK])?/); return m ? Math.round(+m[1] * (m[2] ? 1000 : 1)) : null; };

/** Offers written like "GARDEN: $15,000 100DAYS" or "LCF $7,000 / 102 payments" (one per line or ";").
 *  Returns the largest offer and its lender; a line that starts with "$" belongs to the lender above it. */
export function parseOffers(text: string) {
  const offers: { lender: string; amount: number; date: string | null }[] = [];
  let last = '';
  for (const raw of String(text || '').split(/\n|;/)) {
    const line = raw.replace(/^[\s•\-*]+/, '').trim();
    if (!line) continue;
    const named = line.match(/^([A-Za-z][A-Za-z0-9 &'./+-]{0,40}?)\s*(?::|\s(?=\$))\s*(?:(?:PRE-?)?APPROVED|APPROVAL|OFFER)?\s*([0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4})?[^$\n]{0,40}?\$\s?([\d,]+(?:\.\d+)?\s*[kK]?)/);
    const bare = !named && line.match(/^\$\s?([\d,]+(?:\.\d+)?\s*[kK]?)/);
    const header = !named && !bare && line.match(/^([A-Za-z][A-Za-z0-9 &'./+-]{1,40}?):\s*(?:(?:PRE-?)?APPROVED|APPROVAL)\b[^\n]*?([0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4})?/i);
    const okName = (n: string) => n.split(/\s+/).length <= 4 && !/\?/.test(n) && !/^(what|how|please|can|the|if|when|why|is|are|do|does|send|need)\b/i.test(n);
    if (named && !okName(named[1].trim())) continue;
    if (named) { last = named[1].trim(); const a = money(named[3]); if (a && a >= 1000) offers.push({ lender: last, amount: a, date: named[2] || null }); }
    else if (bare && last) { const a = money(bare[1]); if (a && a >= 1000) offers.push({ lender: last, amount: a, date: null }); }
    else if (header) last = header[1].trim();
  }
  const best = offers.sort((a, b) => b.amount - a.amount)[0];
  return { best: best || null, all: offers };
}

const isoDay = (s: string) => {
  const t = String(s || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};

/** Why a merchant must not get nurture emails (null = can be emailed). */
export function exclusion(r: Pick<SheetMerchant, 'email' | 'status' | 'declineType' | 'recovery' | 'restriction' | 'notes'>): string | null {
  const all = `${r.recovery} ${r.restriction} ${r.declineType}`.toLowerCase();
  if (!/@/.test(r.email)) return 'No email address';
  if (r.restriction.trim() || /do not contact|\bdnc\b|opt-?out|opted out|unsubscribe|take me off|stop\b/.test(all)) return 'Opted out / do not contact';
  if (/funded|renewal watchman/.test(all)) return 'Already funded';
  if (/contract|signed/.test(r.recovery.toLowerCase())) return 'Contract signed';
  if (/bounce/.test(all)) return 'Email bounced';
  if (/no email/.test(all)) return 'No email address';
  if (/duplicate/.test(all)) return 'Duplicate row (tracked on a newer row)';
  if (/not interested|not financeable|hostile/.test(all) && !/soft no|lighter touch/.test(all)) return 'Said not interested';
  return null;
}

export async function readNurtureSheet(token: string): Promise<SheetMerchant[]> {
  const j = await google<any>(token, `https://sheets.googleapis.com/v4/spreadsheets/${NURTURE_SHEET.id}/values/${encodeURIComponent(`'${NURTURE_SHEET.tab}'!A1:P3000`)}`);
  const rows: string[][] = j.values || [];
  const H = (rows[0] || []).map((h) => String(h).trim());
  const col = (name: string) => H.indexOf(name);
  const get = (r: string[], name: string) => { const i = col(name); return i < 0 ? '' : String(r[i] ?? '').trim(); };
  const out: SheetMerchant[] = [];
  rows.slice(1).forEach((r, i) => {
    const business = get(r, 'Business Name');
    if (!business) return;
    const m: SheetMerchant = {
      row: i + 2, dealDate: get(r, 'Deal Date'), business, contact: get(r, 'Owner'), email: get(r, 'Email').toLowerCase().split(/[\s,;]+/)[0] || '', phone: get(r, 'Phone'),
      agent: get(r, 'Agent'), status: get(r, 'Status'), offerText: get(r, 'Offer Details'), notes: get(r, 'Status / Notes'), declineType: get(r, 'Decline Type'),
      recovery: get(r, 'Recovery Status'), lastContact: get(r, 'Last Contact'), nextFollowUp: get(r, 'Next Follow-up'), restriction: get(r, 'Contact Restriction'),
      lender: '', amount: null, offerDate: null, excluded: null,
    };
    const { best } = parseOffers(m.offerText);
    m.lender = best?.lender || '';
    m.amount = best?.amount ?? null;
    m.offerDate = (best?.date && isoDay(best.date)) || isoDay(m.dealDate);
    m.excluded = exclusion(m);
    out.push(m);
  });
  return out;
}
