/* eslint-disable @typescript-eslint/no-explicit-any */
// The original Funding CRM's business rules, as typed functions. Formulas are copied exactly from the
// original index.html (see tests/calc.test.ts, which runs the original code side by side with these).
// Do not change a formula here without the owner's approval.

export const DAY = 864e5;

export type Fin = { revenue?: number | null; adb?: number | null; deposits?: number | null; nsf?: number | null; fico?: number | null; tib?: number | null; positions?: number | null };
export type Offer = { lender: string; amount: number; points: number; status: string; [k: string]: any };
export type Funding = { id?: string; lender: string; amount: number; date: number; points: number; commission: number; paid?: boolean; clawback?: any; rep?: string; repName?: string; [k: string]: any };
export type Deal = {
  id: string; business: string; product: string; amount: number; industry?: string; state?: string; stage: string; owner?: string;
  created: number; source?: string; fin?: Fin; docs: Record<string, any>; offers: Offer[]; funding?: Funding | null; fundings?: Funding[]; act: { t: number }[]; [k: string]: any;
};
export type Lender = {
  id: string; name: string; products: string[]; minAmt?: number | null; maxAmt?: number | null; minRev: number; minFico: number; minTib: number;
  maxPos: number; minPos?: number | null; noInd: string[]; noStates: string[]; maxNsf?: number | null | ''; minAdb?: number | null;
  minDeposits?: number | null; tiers?: string[]; points: number; stage?: number | null; active?: boolean; [k: string]: any;
};
export type Stage = { id: string; name: string; type: 'open' | 'won' | 'lost'; prob: number };
export type State = { deals: Deal[]; leads: { created: number }[]; lenders: Lender[]; stages: Stage[]; tasks: { done: boolean; due: string }[];
  team: { id: string }[]; settings: { defPoints?: number; partnerSplit?: number; clawDays?: number; [k: string]: any }; pdocs?: Record<string, string[]>; [k: string]: any };

// ---------- formatting used inside rule text ----------
export const money = (n: unknown) => { const v = Math.round((+(n as number) || 0) * 100) / 100; return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
export const short = (n: unknown) => { const v = +(n as number) || 0; return v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e4 ? '$' + (v / 1e3).toFixed(1) + 'k' : money(v); };
export const rng = (l: Lender) => (l.maxAmt ? short(l.minAmt) + ' to ' + short(l.maxAmt) : l.minAmt ? short(l.minAmt) + '+' : 'Any');
export const lstg = (l: Lender) => l.stage || 99;
export const posTxt = (l: Lender) => (l.maxPos >= 99 ? (l.minPos ? l.minPos + '+ open positions' : 'Any open positions')
  : (l.minPos ? l.minPos + ' to ' + l.maxPos + ' open positions' : 'Up to ' + l.maxPos + ' open positions'));

// ---------- dates ----------
export const startDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const parseDay = (s: string) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1, 12).getTime(); };
export const monthStart = (now: number) => { const n = new Date(now); return new Date(n.getFullYear(), n.getMonth(), 1).getTime(); };

// ---------- products ----------
/** The products every workspace has; a workspace can add its own (legacy_state.extraProducts). */
export const PRODUCTS = ['MCA', 'Line of Credit', 'Term Loan', 'Equipment Financing', 'SBA Loan', 'Invoice Factoring'];

// ---------- stages and documents ----------
const DOC_NAMES: Record<string, string> = { app: 'Signed application', dl: "Driver's license", vc: 'Voided check', stips: 'Required stipulations', eq: 'Equipment quote or invoice', tax: 'Business tax return', pl: "Year-to-date P'&L", ds: 'Debt schedule', ar: 'A/R aging report' };
/** The name of a document, as in crm-engine.js; statements are numbered. */
export const DOCS: Record<string, string> = new Proxy(DOC_NAMES, { get: (o, k) => (typeof k === 'symbol' || k in o ? Reflect.get(o, k) : /^bs\d+$/.test(k) ? 'Bank statement, month ' + k.slice(2) : k) });
const BASE_DOCS = ['app', 'bs1', 'bs2', 'bs3', 'bs4', 'dl', 'vc', 'stips'];
/** Required documents for a product (custom list in settings wins). */
export function docsFor(S: Pick<State, 'pdocs'> | null, p: string): string[] {
  if (S && S.pdocs && S.pdocs[p]) return S.pdocs[p];
  return p === 'Equipment Financing' ? [...BASE_DOCS, 'eq'] : p === 'SBA Loan' ? [...BASE_DOCS, 'tax', 'pl', 'ds']
    : (p === 'Term Loan' || p === 'Line of Credit') ? [...BASE_DOCS, 'tax'] : p === 'Invoice Factoring' ? [...BASE_DOCS, 'ar'] : BASE_DOCS;
}
/** All doc keys on a deal: required ones + any extra bsN slots the deal already has. */
export function allDocKeys(S: Pick<State, 'pdocs'> | null, d: { product: string; docs: Record<string, any>; files?: Record<string, any> }): string[] {
  const base = docsFor(S, d.product);
  const extra = [...new Set([...Object.keys(d.docs || {}), ...Object.keys(d.files || {})])].filter((k) => /^bs[0-9]+$/.test(k) && !base.includes(k)).sort((a, b) => +a.slice(2) - +b.slice(2));
  return [...base, ...extra];
}
/** Next available bsN slot for a new statement upload. */
export function nextBsSlot(d: { docs: Record<string, any>; files?: Record<string, any> }): string {
  const used = new Set([...Object.keys(d.docs || {}), ...Object.keys(d.files || {})].filter((k) => /^bs[0-9]+$/.test(k)));
  for (let i = 1; ; i++) if (!used.has('bs' + i)) return 'bs' + i;
}
/** Label for a bank statement key, using the AI-extracted account+month if available. */
export function bsLabel(d: any, k: string): string {
  const b = (d.blobs || {})[k];
  const ai = b?.ai || {};
  const acct = ai.account ? 'Account ' + ai.account : '';
  const mo = ai.month && /^\d{4}-\d{2}$/.test(ai.month) ? fmtMonth(ai.month) : '';
  if (acct && mo) return acct + ' · ' + mo;
  if (acct) return acct;
  if (mo) return 'Bank statement · ' + mo;
  const n = +k.slice(2);
  return 'Bank statement, month ' + n;
}
const fmtMonth = (ym: string) => { const [y, m] = String(ym).split('-').map(Number); const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return y && m ? MON[m - 1] + ' ' + y : String(ym); };
export const stage = (S: State, id: string): Stage => S.stages.find((s) => s.id === id) || { id, name: id, type: 'open', prob: 0 };
export const sIdx = (S: State, id: string) => S.stages.findIndex((s) => s.id === id);
export const isOpen = (S: State, d: Deal) => stage(S, d.stage).type === 'open';
export const need = (S: State, d: Deal) => allDocKeys(S, d);
/** ID and voided check are asked for at contract time, so they only count as missing from Offer Accepted on. */
export const LATE_DOCS = ['dl', 'vc'];
const lateStage = (S: State, d: Deal) => { const a = sIdx(S, 'ACC'); return a >= 0 && sIdx(S, d.stage) >= a; };
export const missing = (S: State, d: Deal) => {
  const base = new Set(docsFor(S, d.product));
  return need(S, d).filter((k) => !d.docs[k] && base.has(k) && (!LATE_DOCS.includes(k) || lateStage(S, d)));
};
// ---------- fundings: a deal can have several (e.g. two lenders on the same merchant) ----------
export const fundsOf = (d: Deal): Funding[] => (d.fundings?.length ? d.fundings : d.funding ? [d.funding] : []);
/** The deal's next renewal: the newest funding that has a renewal date (date, whole days left, the funder's lender id, funding code). */
export const renewalOf = (d: Deal): { date: number; days: number; lender: string; fundingCode: string; nextCheckDate?: number; nextCheckDays?: number; nextCheckReason?: string } | null => {
  const f = fundsOf(d).filter((x: any) => x.renewalDate).sort((a: any, b: any) => (+b.date || 0) - (+a.date || 0))[0] as any;
  if (!f) return null;
  const date = Date.parse(String(f.renewalDate).slice(0, 10) + 'T12:00:00');
  if (!Number.isFinite(date)) return null;
  const t = new Date(); t.setHours(12, 0, 0, 0);
  const now = t.getTime();
  const r: any = { date, days: Math.round((date - now) / 86400e3), lender: f.lender, fundingCode: f.id || '' };
  if (f.nextCheckDate) {
    const ncd = Date.parse(String(f.nextCheckDate).slice(0, 10) + 'T12:00:00');
    if (Number.isFinite(ncd)) { r.nextCheckDate = ncd; r.nextCheckDays = Math.round((ncd - now) / 86400e3); r.nextCheckReason = f.nextCheckReason || ''; }
  }
  return r;
};
export const fundedTotal = (d: Deal) => fundsOf(d).reduce((a, f) => a + (+f.amount || 0), 0);
export const commTotal = (d: Deal) => fundsOf(d).reduce((a, f) => a + (+f.commission || 0), 0);
/** One row per funding, shaped like its deal so per-deal code keeps working: funding = this funding, owner = its rep. */
export const fundingRowsOf = (deals: Deal[]): Deal[] => deals.flatMap((d) => fundsOf(d).map((f) => ({ ...d, funding: f, fid: f.id || d.id,
  owner: f.rep || (f.repName ? 'name:' + f.repName : d.owner) })));
export const fundingRows = (S: State): Deal[] => fundingRowsOf(S.deals);
/** Team members plus reps named on fundings who have no CRM login (e.g. from the Funding Book). */
export const repList = (S: State): { id: string; name: string; [k: string]: any }[] => {
  const extra = [...new Set(S.deals.flatMap((d) => fundsOf(d)).filter((f) => !f.rep && f.repName).map((f) => f.repName as string))];
  return [...(S.team as any[]), ...extra.map((n) => ({ id: 'name:' + n, name: n, color: '#888' }))];
};
/** Merchants (deals) behind a list of funding rows. */
export const merchantCount = (rows: Deal[]) => new Set(rows.map((r) => r.id)).size;
/** Requested amount; when the application/sheet gave none, the funded amount or the best offer (never a made-up number). */
export const dealAmount = (d: Deal): { v: number; from: '' | 'funded' | 'offer' } => {
  if (d.amount > 0) return { v: d.amount, from: '' };
  if (fundedTotal(d)) return { v: fundedTotal(d), from: 'funded' };
  const o = d.offers.find((x) => x.status === 'Accepted') || [...d.offers].filter((x) => x.status === 'Pending').sort((a, b) => b.amount - a.amount)[0];
  return o?.amount ? { v: o.amount, from: 'offer' } : { v: 0, from: '' };
};
export const amountText = (d: Deal) => { const a = dealAmount(d); return a.v ? money(a.v) + (a.from ? ` (${a.from})` : '') : 'Not given'; };
// ---------- months (like the sheet's monthly tabs) ----------
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' });
/** "2026-12" for a time, New York time */
export const monthKey = (ms: number) => (ms ? NY.format(new Date(ms)).slice(0, 7) : '');
export const monthLabel = (k: string) => { const [y, m] = k.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); };
/** Submission date: the sheet's date for imported deals (first lender line), else the day the deal was created. */
export const dealDate = (d: Deal) => { const subs = ((d as any).subs || []).map((s: any) => s.date).filter((t: number) => t > 0); return subs.length ? Math.min(...subs) : d.created; };
/** Every date a deal was worked: submitted, lender lines, offers, stage changes, funding. */
export const workDates = (d: Deal): number[] => [dealDate(d), ...((d as any).subs || []).map((s: any) => s.date), ...d.offers.map((o: any) => o.date), ...fundsOf(d).map((f) => f.date || 0),
  ...Object.values(((d as any).stageDates || {}) as Record<string, string>).map((v) => Date.parse(v))].filter((t) => t > 0);
/** Was the file worked in month k (e.g. "2026-12")? */
export const inMonth = (d: Deal, k: string) => !k || workDates(d).some((t) => monthKey(t) === k);
export const monthsOf = (S: Pick<State, 'deals'>) => [...new Set(S.deals.flatMap((d) => workDates(d).map(monthKey)))].filter(Boolean).sort().reverse();
export const isArchived = (d: Deal) => d.stage === 'ARC';
/** Other deals for the same client (renewals, earlier rounds), by business name or contact email. */
export const clientDeals = (S: Pick<State, 'deals'>, d: Deal) => {
  const k = (s: string) => String(s || '').toLowerCase().replace(/\b(llc|inc|corp|co|ltd|dba)\b/g, '').replace(/[^a-z0-9]/g, '');
  const kb = k(d.business), em = String((d as any).contact?.email || '').toLowerCase();
  return S.deals.filter((x) => x !== d && ((kb && k(x.business) === kb) || (em && String((x as any).contact?.email || '').toLowerCase() === em) || (x as any).renewalOf === d.id || (d as any).renewalOf === x.id));
};
/** CSV text from rows (first row = headings). */
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(',')).join('\n');
export const downloadCsv = (name: string, rows: (string | number)[][]) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' })); a.download = name; a.click(); };
export const lastTouch = (d: Deal) => Math.max(d.created || 0, (d as any).touched || 0, ...d.act.map((a) => a.t || 0));
/** Open and no activity for more than 3 days. */
export const stalled = (S: State, d: Deal, now = Date.now()) => isOpen(S, d) && now - lastTouch(d) > 3 * DAY;

// ---------- paper grade (A best .. D) ----------
type PaperRule = [keyof Fin, string, (v: number) => number, string];
export const PAPER: PaperRule[] = [
  ['fico', 'FICO', (v) => (v >= 680 ? 0 : v >= 620 ? 1 : v >= 550 ? 2 : 3), '680+ A, 620+ B, 550+ C'],
  ['tib', 'Time in business', (v) => (v >= 36 ? 0 : v >= 24 ? 1 : v >= 12 ? 2 : 3), '36+ mo A, 24+ B, 12+ C'],
  ['revenue', 'Monthly revenue', (v) => (v >= 50000 ? 0 : v >= 25000 ? 1 : v >= 15000 ? 2 : 3), '$50k+ A, $25k+ B, $15k+ C'],
  ['positions', 'Open positions', (v) => (v <= 1 ? 0 : v === 2 ? 1 : v === 3 ? 2 : 3), '0-1 A, 2 B, 3 C, 4+ D'],
  ['nsf', 'NSF / negative days', (v) => (v <= 1 ? 0 : v <= 3 ? 1 : v <= 6 ? 2 : 3), '0-1 A, 2-3 B, 4-6 C, 7+ D'],
];
/** The worst mark across the five checks sets the grade; FICO is skipped when missing. */
export function paper(d: Pick<Deal, 'fin'>): { g: 'A' | 'B' | 'C' | 'D' | null; why: string } {
  const f = d.fin || {};
  if (!f.revenue || !f.tib) return { g: null, why: 'Needs monthly revenue and time in business' };
  let w = 0, by: string[] = [];
  PAPER.forEach(([k, l, fn]) => {
    if (k === 'fico' && !f.fico) return;
    const t = fn(+(f[k] as number) || 0);
    if (t > w) { w = t; by = [l]; } else if (t === w && t > 0) by.push(l);
  });
  const g = 'ABCD'[w] as 'A' | 'B' | 'C' | 'D';
  return { g, why: (w ? 'Graded ' + g + ' by ' + by.join(', ') : 'Meets every A-paper mark') + (f.fico ? '' : ' (no FICO on file)') };
}

// ---------- lender fit ----------
export type Fit = { checks: [boolean, string][]; score: number; ok: boolean };
/** Each lender rule is a pass/fail check; score = share of checks passed (rounded %), ok = all pass. */
export function fit(d: Deal, l: Lender): Fit {
  const f = d.fin || {}, pg = paper(d).g;
  const c: [boolean, string][] = [
    [l.products.includes(d.product), 'Offers ' + d.product],
    [d.amount >= (l.minAmt || 0) && (!l.maxAmt || d.amount <= l.maxAmt), 'Size ' + rng(l)],
    [(f.revenue || 0) >= l.minRev, 'Revenue at least ' + short(l.minRev) + '/mo'],
    [(f.fico || 0) >= l.minFico, 'FICO at least ' + l.minFico],
    [(f.tib || 0) >= l.minTib, l.minTib + '+ months in business'],
    [(f.positions || 0) <= l.maxPos && (f.positions || 0) >= (l.minPos || 0), posTxt(l)],
    [!l.noInd.includes(d.industry as string), l.noInd.includes(d.industry as string) ? 'Restricts ' + d.industry : 'Industry accepted'],
    [!l.noStates.includes(d.state as string), l.noStates.includes(d.state as string) ? 'Does not fund ' + d.state : 'State accepted'],
    ...(l.maxNsf != null && l.maxNsf !== '' ? [[(f.nsf || 0) <= (l.maxNsf as number), 'At most ' + l.maxNsf + ' NSFs'] as [boolean, string]] : []),
    ...(l.minAdb ? [[(f.adb || 0) >= l.minAdb, 'Avg daily balance ' + short(l.minAdb) + '+'] as [boolean, string]] : []),
    ...(l.minDeposits ? [[(f.deposits || 0) >= l.minDeposits, l.minDeposits + '+ deposits a month'] as [boolean, string]] : []),
    ...(l.tiers && l.tiers.length && pg ? [[l.tiers.includes(pg), 'Funds ' + l.tiers.join(', ') + ' paper'] as [boolean, string]] : []),
  ];
  const pass = c.filter((x) => x[0]).length;
  return { checks: c, score: Math.round((pass / c.length) * 100), ok: pass === c.length };
}
/** B2 lenders (lenders in the B2 system, tagged b2), active or not, ranked by fit. Shown in their own column/table,
 *  apart from the normal match list, which stays active lenders only. */
export const groupMatches = (S: State, d: Deal, key: string) => S.lenders.filter((l) => l[key] === true).map((l) => ({ l, f: fit(d, l) }))
  .sort((a, b) => b.f.score - a.f.score || a.l.name.localeCompare(b.l.name));
export const b2Matches = (S: State, d: Deal) => groupMatches(S, d, 'b2');
/** Lender groups shown under their own heading (flag on the lender, heading, short badge). */
export const LENDER_GROUPS: { key: string; title: string; badge: string }[] = [
  { key: 'b2', title: 'B2 lenders', badge: 'B2' },
];
/** Active lenders ranked: best score, then lender stage (lower first), then higher points. */
export const matches = (S: State, d: Deal) => S.lenders.filter((l) => l.active !== false).map((l) => ({ l, f: fit(d, l) }))
  .sort((a, b) => b.f.score - a.f.score || lstg(a.l) - lstg(b.l) || b.l.points - a.l.points);

// ---------- offers and commission ----------
/** The accepted offer, else the pending offer with the highest amount x points. */
export const bestOffer = (d: Deal) => d.offers.find((o) => o.status === 'Accepted')
  || [...d.offers].filter((o) => o.status === 'Pending').sort((a, b) => b.amount * b.points - a.amount * a.points)[0];
/** Commission on a funding: amount x points / 100, rounded to the dollar. */
export const commission = (amount: number, points: number) => Math.round((amount * points) / 100);
/** Earned commission if funded; else from the best offer; else the deal amount at the default points (5). */
export function estComm(S: State, d: Deal) {
  if (fundsOf(d).length) return commTotal(d);
  const o = bestOffer(d);
  return o ? commission(o.amount, o.points) : Math.round((d.amount * (S.settings.defPoints || 5)) / 100);
}
/** Commission weighted by the stage's chance of funding. */
export const weightedComm = (S: State, d: Deal) => estComm(S, d) * stage(S, d.stage).prob;
/** Funding record created when a deal is moved to Funded without one (original setStage). */
export function fundingFor(S: State, d: Deal, now = Date.now()): Funding {
  const o = d.offers.find((x) => x.status === 'Accepted') || d.offers.filter((x) => x.status === 'Pending').sort((x, y) => y.amount - x.amount)[0];
  const pts = o ? o.points : (S.settings.defPoints as number), amt = o ? o.amount : d.amount;
  return { lender: o ? o.lender : ((d.subs || [])[0] || {}).lender || '', amount: amt, date: now, points: pts, commission: commission(amt, pts), paid: false };
}

// ---------- dashboard figures ----------
export function homeFigures(S: State, now = Date.now()) {
  const od = S.deals.filter((d) => isOpen(S, d)), today = startDay(now), ms = monthStart(now);
  const fundedM = fundingRows(S).filter((d) => d.funding!.date >= ms);
  const offersWaiting = od.filter((d) => d.stage === 'OFR');
  const missingDocs = od.filter((d) => missing(S, d).length && sIdx(S, d.stage) >= sIdx(S, 'APP'));
  return {
    openDeals: od.length,
    pipeline: od.reduce((a, d) => a + d.amount, 0),
    weightedCommission: od.reduce((a, d) => a + weightedComm(S, d), 0),
    newToday: S.deals.filter((d) => d.created >= today).length + S.leads.filter((l) => l.created >= today).length,
    fundedThisMonth: fundedM.length, fundedMerchantsThisMonth: merchantCount(fundedM),
    fundedAmountThisMonth: fundedM.reduce((a, d) => a + d.funding!.amount, 0),
    commissionThisMonth: fundedM.reduce((a, d) => a + d.funding!.commission, 0),
    offersWaiting: offersWaiting.length,
    offersWaitingCommission: offersWaiting.reduce((a, d) => a + estComm(S, d), 0),
    missingDocsDeals: missingDocs.length,
    missingDocsItems: missingDocs.reduce((a, d) => a + missing(S, d).length, 0),
    ready: od.filter((d) => d.stage === 'RDY').length,
    stalled: od.filter((d) => stalled(S, d, now)).length,
    overdueTasks: S.tasks.filter((t) => !t.done && parseDay(t.due) < today).length,
  };
}

export function commissionFigures(S: State, now = Date.now()) {
  const n = new Date(now);
  const fd = fundingRows(S).sort((a, b) => b.funding!.date - a.funding!.date);
  const mStart = new Date(n.getFullYear(), n.getMonth(), 1).getTime(), qStart = new Date(n.getFullYear(), Math.floor(n.getMonth() / 3) * 3, 1).getTime(), yStart = new Date(n.getFullYear(), 0, 1).getTime();
  const sum = <T,>(arr: T[], f: (x: T) => number) => arr.reduce((a, d) => a + f(d), 0), cm = (d: Deal) => d.funding!.commission;
  const ps = (S.settings.partnerSplit as number) / 100, part = (d: Deal) => d.source === 'Referral partner';
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const s = new Date(n.getFullYear(), n.getMonth() - i, 1).getTime(), e = new Date(n.getFullYear(), n.getMonth() - i + 1, 1).getTime();
    const ds = fd.filter((d) => d.funding!.date >= s && d.funding!.date < e);
    months.push({ start: s, commission: sum(ds, cm), volume: sum(ds, (d) => d.funding!.amount) });
  }
  return {
    month: sum(fd.filter((d) => d.funding!.date >= mStart), cm),
    quarter: sum(fd.filter((d) => d.funding!.date >= qStart), cm),
    year: sum(fd.filter((d) => d.funding!.date >= yStart), cm),
    inOffers: S.deals.filter((d) => d.stage === 'OFR').reduce((a, d) => a + estComm(S, d), 0),
    pipelineEstimate: S.deals.filter((d) => isOpen(S, d)).reduce((a, d) => a + weightedComm(S, d), 0),
    months,
    reps: S.team.map((u) => ({ id: u.id, earnedYear: sum(fd.filter((d) => d.owner === u.id && d.funding!.date >= yStart), cm), pipeline: sum(S.deals.filter((d) => isOpen(S, d) && d.owner === u.id), (d) => weightedComm(S, d)) }))
      .sort((a, b) => b.earnedYear - a.earnedYear),
    lenders: S.lenders.map((l) => ({ id: l.id, commission: sum(fd.filter((d) => d.funding!.lender === l.id), cm) })).filter((x) => x.commission).sort((a, b) => b.commission - a.commission),
    /** Gross, partner split (referral-partner deals) and net per non-lost deal, like the By deal tab. */
    byDeal: S.deals.filter((d) => stage(S, d.stage).type !== 'lost').sort((a, b) => estComm(S, b) - estComm(S, a)).map((d) => {
      const g = estComm(S, d), sp = part(d) ? Math.round(g * ps) : 0;
      return { id: d.id, gross: g, split: sp, net: g - sp };
    }),
    clawbackWatch: fundingRows(S).filter((d) => !d.funding!.clawback && now - d.funding!.date < (S.settings.clawDays as number) * DAY).length,
  };
}

/* ---------- eligibility pre-screen (original rval / ruleHit / preScreen) ---------- */
export const RFIELDS: Record<string, string> = { revenue: 'Monthly revenue', fico: 'FICO', tib: 'Time in business (months)', nsf: 'NSF count / month', positions: 'Open positions', ratio: 'Request ÷ monthly revenue', amount: 'Requested amount', bank: 'Bank statements', industry: 'Industry', state: 'State' };
export const OPS = ['<', '<=', '>', '>=', '=', 'is missing', 'is one of'];
export const THEN = ['Needs information', 'Manual review', 'Not eligible'];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rval(f: string, d: any): any {
  const x = d.fin || {};
  return f === 'ratio' ? (x.revenue ? d.amount / x.revenue : Infinity) : f === 'amount' ? d.amount : f === 'bank' ? (Object.keys(d.docs || {}).filter((k: string) => /^bs\d+$/.test(k) && d.docs[k]).length >= 3 ? 1 : 0) : f === 'industry' ? d.industry : f === 'state' ? d.state : +x[f] || 0;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ruleHit(r: any, d: any): boolean {
  if (!r.on || (r.product !== 'All products' && r.product !== d.product)) return false;
  const v = rval(r.field, d), n = +r.value;
  switch (r.op) {
    case '<': return v < n;
    case '<=': return v <= n;
    case '>': return v > n;
    case '>=': return v >= n;
    case '=': return String(v).toLowerCase() === String(r.value).toLowerCase();
    case 'is missing': return !v;
    case 'is one of': return String(r.value).split(',').map((s) => s.trim().toLowerCase()).includes(String(v).toLowerCase());
  }
  return false;
}
const VERDICT: Record<string, string> = { Qualified: 'Qualified for submission', 'Needs information': 'Requires additional information', 'Manual review': 'Requires manual review', 'Not eligible': 'Does not match lender requirements' };
const VCLS: Record<string, string> = { Qualified: 'b-good', 'Needs information': 'b-acc', 'Manual review': 'b-warn', 'Not eligible': 'b-bad' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function preScreen(S: any, d: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hits = (S.rules || []).filter((r: any) => ruleHit(r, d));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v = ['Not eligible', 'Manual review', 'Needs information'].find((o) => hits.some((h: any) => h.then === o)) || 'Qualified';
  return { hits, key: v, verdict: VERDICT[v], cls: VCLS[v] };
}

/** Original fdate: "Dec 13, 2026". */
export const fdate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
