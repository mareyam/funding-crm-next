// Lender offers: read an offer out of free text (a sheet cell or an email), and save it so the newest
// offer from a lender always replaces the older one. Older offers are kept with status "Revised" (history).
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';

export type ParsedOffer = { amount: number; factor: number | null; payments: number | null; frequency: string | null; payment: number | null; date: number | null; text: string };

const money = (s: string) => { const n = parseFloat(s.replace(/[$,\s]/g, '')); return isFinite(n) ? n : null; };
const FQ: Record<string, string> = { daily: 'Daily', day: 'Daily', days: 'Daily', weekly: 'Weekly', week: 'Weekly', weeks: 'Weekly', 'bi-weekly': 'Bi-weekly', biweekly: 'Bi-weekly', monthly: 'Monthly', month: 'Monthly', months: 'Monthly' };
const DATE = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/;
const segDate = (s: string) => { const m = s.match(DATE); if (!m) return null; const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return new Date(y, +m[1] - 1, +m[2], 12).getTime(); };

/** Payment schedule in a piece of text: "93 daily x $399", "$1,750 weekly x 21", "$196.92/day x 60", "65 days", "12 weeks". */
export function schedule(t: string): { payments: number | null; frequency: string | null; payment: number | null } | null {
  let m = t.match(/(\d{1,3})\s*(daily|weekly|bi-?weekly|monthly)\s*(?:payments?\s*)?(?:x|of|@)\s*\$\s?([\d,]+(?:\.\d+)?)/i);
  if (m) return { payments: +m[1], frequency: FQ[m[2].toLowerCase().replace('biweekly', 'bi-weekly')] ?? null, payment: money(m[3]) };
  m = t.match(/\$\s?([\d,]+(?:\.\d+)?)\s*(?:\/\s*)?(daily|weekly|bi-?weekly|monthly|day|week|month)\s*x\s*(\d{1,3})/i);
  if (m) return { payments: +m[3], frequency: FQ[m[2].toLowerCase().replace('biweekly', 'bi-weekly')] ?? null, payment: money(m[1]) };
  // "$375 DAILY FOR 98D", "$289.80 DAILY 150D", "$199.06 daily for 40 days"
  m = t.match(/\$\s?([\d,]+(?:\.\d+)?)\s*(daily|weekly|bi-?weekly|monthly)\s*(?:for\s*|x\s*)?(\d{1,3})\s*(?:d|days?|w|wks?|weeks?|payments?)?\b/i);
  if (m) return { payments: +m[3], frequency: FQ[m[2].toLowerCase().replace('biweekly', 'bi-weekly')] ?? null, payment: money(m[1]) };
  // "DAILY 75D", "weekly 21W"
  m = t.match(/\b(daily|weekly)\s*(?:for\s*)?(\d{1,3})\s*(d|w|days|weeks)\b/i);
  if (m) return { payments: +m[2], frequency: FQ[m[1].toLowerCase()] ?? null, payment: null };
  // "50 weekday payments" = daily
  m = t.match(/\b(\d{1,3})\s*(weekday|business[- ]day)\s*payments?\b/i);
  if (m) return { payments: +m[1], frequency: 'Daily', payment: null };
  m = t.match(/\b(\d{1,3})\s*(days|weeks|months)\b/i);
  if (m) return { payments: +m[1], frequency: FQ[m[2].toLowerCase()] ?? null, payment: null };
  return null;
}

/** The funded amount: the first $ figure of $1,000 or more that is not a payback, fee, net or payment. */
function amountIn(t: string): number | null {
  const re = /\$\s?([\d,]+(?:\.\d+)?)\s*(k\b)?/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 14), m.index).toLowerCase(), after = t.slice(m.index + m[0].length, m.index + m[0].length + 12).toLowerCase();
    if (/payback|fee|net|payment|balance|max(imum)?|of\s*$/.test(before) || /^\s*(payback|daily|weekly|monthly|\/\s*(day|week|month)|x\b|fee|net)/.test(after)) continue;
    let n = money(m[1]); if (n === null) continue; if (m[2]) n *= 1000;
    if (n >= 1000) return n;
  }
  return null;
}

/** Offer text in a lender cell or email. Later dated lines (revisions) win over earlier ones.
 *  When a revision lists several options, the option that differs from the previous offer is used. */
export function parseOfferText(text: string): ParsedOffer | null {
  const raw = String(text || '').trim();
  if (!raw || !/\$\s?\d/.test(raw)) return null;
  // split into dated parts: a new part starts at a line that is not a bullet and has a date
  const parts: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!parts.length || (!/^\s*[•\-*]/.test(line) && DATE.test(line))) parts.push(line); else parts[parts.length - 1] += '\n' + line;
  }
  const offers: ParsedOffer[] = [];
  let last = null as ParsedOffer | null;
  for (const p of parts) {
    const prev: ParsedOffer | null = last;
    const amount: number | null = amountIn(p) ?? prev?.amount ?? null;
    if (amount === null || !/\$\s?\d/.test(p) || /^\s*(declin|denied|not accepted|killed)/i.test(p)) continue;
    const factor = (() => { const f = p.match(/(?:factor|@)\s*(\d\.\d{1,3})/i); return f ? +f[1] : null; })();
    const opts = p.split(/option\s*\d+\s*[:\-–—]?/i).slice(1);
    const scheds = (opts.length ? opts : [p]).map(schedule).filter(Boolean) as NonNullable<ReturnType<typeof schedule>>[];
    const pick: { payments: number | null; frequency: string | null; payment: number | null } = scheds.find((s) => !prev || s.payments !== prev.payments || s.frequency !== prev.frequency) ?? scheds[0] ?? { payments: null, frequency: null, payment: null };
    const cur: ParsedOffer = { amount, factor: factor ?? prev?.factor ?? null, ...pick, date: segDate(p) ?? prev?.date ?? null, text: p.trim() };
    last = cur;
    offers.push(cur);
  }
  return offers.length ? offers[offers.length - 1] : null;
}

/** Save an offer for a deal and lender. The same terms are never added twice; a newer offer marks the
 *  lender's older pending offers "Revised"; an older one is kept as "Revised" history. */
export async function saveOffer(sb: SupabaseClient<any, any, any>, ws: string, dealId: string, lenderId: string, o: Omit<ParsedOffer, 'text'> & { text?: string }, code: string, at?: number | null) {
  // a factor outside 1–3 is a misread (e.g. "75" from "DAILY 75D"): keep it empty instead
  if (o.factor != null && !(o.factor >= 1 && o.factor <= 3)) o = { ...o, factor: null };
  const { data: ex } = await sb.from('offers').select('id,code,lender_id,amount,term,frequency,status,offered_at,extra').eq('deal_id', dealId);
  const onDeal = ex || [];
  const list = onDeal.filter((x: any) => x.lender_id === lenderId);
  // sheet offers: the same offer text for this deal + lender is the same offer, whatever row it sits on now
  const tail = code.startsWith('gs:') ? code.split(':').pop() : null;
  // the same sheet/Gmail offer already on this deal, even if it was moved to the right lender by hand
  const same = onDeal.find((x: any) => x.code === code || (tail && String(x.code || '').startsWith('gs:') && String(x.code).split(':').pop() === tail))
    // an accepted / funded offer for the same amount is this offer: never add a Pending copy next to it
    || list.find((x: any) => ['Accepted', 'Funded'].includes(x.status) && +x.amount === +o.amount)
    || list.find((x: any) => x.status !== 'Revised' && +x.amount === +o.amount && (x.term ?? null) === (o.payments ?? null) && (x.frequency ?? null) === (o.frequency ?? null));
  const when = at ?? (same ? Date.parse(same.offered_at) : null) ?? o.date ?? Date.now();
  // the same offer often arrives twice (sheet + lender email), one copy with fewer details:
  // same amount within a day and no clashing terms = one offer, so fill in the missing details
  const fits = (a: any, b: any) => a == null || b == null || a === b;
  const twin = list.find((x: any) => x.status === 'Pending' && x.id !== same?.id && +x.amount === +o.amount
    && Math.abs((Date.parse(x.offered_at) || 0) - when) < 36 * 3600e3
    && fits(x.term ?? null, o.payments && o.payments > 0 ? o.payments : null) && fits(x.frequency ?? null, o.frequency ?? null));
  if (twin) {
    const ext = twin.extra || {};
    const patch: Record<string, any> = {
      term: twin.term ?? (o.payments && o.payments > 0 ? o.payments : null),
      frequency: twin.frequency ?? o.frequency ?? null,
      extra: { ...ext, payments: ext.payments ?? o.payments ?? null, payment: ext.payment ?? o.payment ?? null, note: ext.note || (o.text || '').slice(0, 600) || undefined },
    };
    if (o.factor && o.factor > 0) patch.factor = o.factor;
    if (patch.term === twin.term && patch.frequency === twin.frequency && !patch.factor && JSON.stringify(patch.extra) === JSON.stringify({ ...ext, ...patch.extra }) && ext.note) return { added: false, id: twin.id };
    const r = await sb.from('offers').update(patch).eq('id', twin.id);
    if (r.error) throw new Error('offer: ' + r.error.message);
    return { added: false, merged: true, id: twin.id };
  }
  if (same) {
    // fill in a missing schedule, never overwrite one that is there
    const patch: Record<string, any> = {};
    if (!(same.term > 0) && o.payments && o.payments > 0) patch.term = o.payments;
    if (!same.frequency && o.frequency) patch.frequency = o.frequency;
    if (o.payment && !(same.extra || {}).payment) patch.extra = { ...(same.extra || {}), payment: o.payment, payments: o.payments ?? null };
    if (Object.keys(patch).length) { const r = await sb.from('offers').update(patch).eq('id', same.id); if (r.error) throw new Error('offer: ' + r.error.message); }
    return { added: false, id: same.id };
  }
  const newest = list.filter((x: any) => x.status === 'Pending').reduce((m: number, x: any) => Math.max(m, Date.parse(x.offered_at) || 0), 0);
  const isNewer = when >= newest;
  if (isNewer) {
    const old = list.filter((x: any) => x.status === 'Pending').map((x: any) => x.id);
    if (old.length) { const r = await sb.from('offers').update({ status: 'Revised' }).in('id', old); if (r.error) throw new Error('offer: ' + r.error.message); }
  }
  const r = await sb.from('offers').insert({ workspace_id: ws, deal_id: dealId, lender_id: lenderId, code, amount: o.amount, factor: o.factor && o.factor > 0 ? o.factor : null,
    term: o.payments && o.payments > 0 ? o.payments : null, frequency: o.frequency, status: isNewer ? 'Pending' : 'Revised', offered_at: new Date(when).toISOString(),
    extra: { payments: o.payments, payment: o.payment, note: (o.text || '').slice(0, 600) } }).select('id').single();
  if (r.error) throw new Error('offer: ' + r.error.message);
  return { added: true, revised: isNewer && list.some((x: any) => x.status === 'Pending'), id: r.data.id };
}
