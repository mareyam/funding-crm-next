// Google Sheets → CRM: column mapping and row conversion. Pure functions (no I/O), unit tested.
//
// Two kinds of sheet, matching the sheets the original CRM was built from:
//   submissions: one row per deal sent to one lender (like "SUBMISSION PAGE 2026").
//                Rows are grouped into deals by business name.
//   lenders:     one row per lender with its criteria (like "LENDER CRITERIA 2.0").
// Field names are the original app's own (minFico, noStates, ...), so imported data behaves the same.

export type Kind = 'submissions' | 'lenders';
export type Mapping = Record<string, string>;          // CRM field -> sheet header (exact text)
type Field = { key: string; label: string; aliases: string[] };

export const FIELDS: Record<Kind, Field[]> = {
  submissions: [
    { key: 'business', label: 'Business name', aliases: ['business', 'business name', 'merchant', 'company', 'legal name', 'dba', 'client'] },
    { key: 'lender', label: 'Lender', aliases: ['lender', 'funder', 'submitted to', 'lender name'] },
    { key: 'status', label: 'Lender answer', aliases: ['status', 'decision', 'lender status', 'answer', 'result'] },
    { key: 'note', label: 'Notes', aliases: ['notes', 'note', 'comments', 'details', 'update'] },
    { key: 'date', label: 'Date submitted', aliases: ['date', 'submitted', 'date submitted', 'sub date', 'submission date'] },
    { key: 'amount', label: 'Amount requested', aliases: ['amount', 'requested', 'amount requested', 'funding amount', 'ask'] },
    { key: 'agent', label: 'Agent / rep', aliases: ['agent', 'rep', 'iso rep', 'broker', 'owner', 'sales rep'] },
    { key: 'source', label: 'Lead source', aliases: ['source', 'lead source', 'from'] },
    { key: 'industry', label: 'Industry', aliases: ['industry', 'business type', 'type of business'] },
    { key: 'state', label: 'State', aliases: ['state', 'st'] },
    { key: 'city', label: 'City', aliases: ['city'] },
    { key: 'contactName', label: 'Contact name', aliases: ['contact', 'contact name', 'owner name', 'merchant name', 'name'] },
    { key: 'contactPhone', label: 'Contact phone', aliases: ['phone', 'contact phone', 'cell', 'mobile', 'phone number'] },
    { key: 'contactEmail', label: 'Contact email', aliases: ['email', 'contact email', 'e-mail', 'email address'] },
    { key: 'revenue', label: 'Monthly revenue', aliases: ['revenue', 'monthly revenue', 'avg revenue', 'monthly deposits $', 'gross'] },
    { key: 'fico', label: 'FICO', aliases: ['fico', 'credit', 'credit score', 'score'] },
    { key: 'tib', label: 'Time in business (months)', aliases: ['tib', 'time in business', 'months in business'] },
    { key: 'positions', label: 'Open positions', aliases: ['positions', 'open positions', 'position'] },
    { key: 'product', label: 'Product', aliases: ['product', 'loan type', 'funding type'] },
  ],
  lenders: [
    { key: 'name', label: 'Lender name', aliases: ['lender', 'lender name', 'name', 'funder', 'company'] },
    { key: 'products', label: 'Products', aliases: ['products', 'product', 'programs', 'types'] },
    { key: 'minAmt', label: 'Minimum amount', aliases: ['min amount', 'minimum amount', 'min funding', 'min'] },
    { key: 'maxAmt', label: 'Maximum amount', aliases: ['max amount', 'maximum amount', 'max funding', 'max'] },
    { key: 'minRev', label: 'Minimum monthly revenue', aliases: ['min revenue', 'minimum revenue', 'min monthly revenue', 'revenue'] },
    { key: 'minFico', label: 'Minimum FICO', aliases: ['min fico', 'fico', 'minimum fico', 'credit', 'min credit'] },
    { key: 'minTib', label: 'Minimum time in business (months)', aliases: ['min tib', 'tib', 'time in business', 'min time in business'] },
    { key: 'maxNsf', label: 'Maximum NSFs', aliases: ['max nsf', 'nsf', 'nsfs', 'max nsfs'] },
    { key: 'minPos', label: 'Minimum positions', aliases: ['min positions', 'min position'] },
    { key: 'maxPos', label: 'Maximum positions', aliases: ['max positions', 'positions', 'max position', 'max pos'] },
    { key: 'minAdb', label: 'Minimum average daily balance', aliases: ['min adb', 'adb', 'average daily balance', 'min daily balance'] },
    { key: 'minDeposits', label: 'Minimum deposits per month', aliases: ['min deposits', 'deposits', 'number of deposits'] },
    { key: 'noInd', label: 'Industries they do not fund', aliases: ['restricted industries', 'excluded industries', 'no industries', 'industries excluded'] },
    { key: 'noStates', label: 'States they do not fund', aliases: ['restricted states', 'excluded states', 'no states', 'states excluded'] },
    { key: 'restricted', label: 'Restrictions (text)', aliases: ['restrictions', 'restricted', 'prohibited', 'notes on restrictions'] },
    { key: 'contact', label: 'Contact name', aliases: ['contact', 'rep', 'iso rep', 'account manager'] },
    { key: 'email', label: 'Email', aliases: ['email', 'submission email', 'submit to', 'e-mail'] },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number'] },
    { key: 'portal', label: 'Portal link', aliases: ['portal', 'portal link', 'website', 'link', 'url'] },
    { key: 'active', label: 'Active?', aliases: ['active', 'status'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments'] },
  ],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();

/** Guess which header holds each field: exact alias first, then "header starts with alias". */
export function autoMap(kind: Kind, headers: string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<string>();
  const hs = headers.map((h) => ({ raw: h, n: norm(h) })).filter((h) => h.n);
  for (const pass of [0, 1]) {
    for (const f of FIELDS[kind]) {
      if (m[f.key]) continue;
      for (const a of f.aliases) {
        const hit = hs.find((h) => !used.has(h.raw) && (pass === 0 ? h.n === a : h.n.startsWith(a + ' ') || h.n.endsWith(' ' + a)));
        if (hit) { m[f.key] = hit.raw; used.add(hit.raw); break; }
      }
    }
  }
  return m;
}

// ---------- value parsing ----------
export function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().toLowerCase();
  if (!s || s === '-' || s === 'n/a' || s === 'na') return null;
  let mult = 1;
  if (/\d\s*k$/.test(s)) { mult = 1000; s = s.replace(/k$/, ''); }
  else if (/\d\s*m$/.test(s)) { mult = 1e6; s = s.replace(/m$/, ''); }
  const n = parseFloat(s.replace(/[$,\s]/g, ''));
  return isFinite(n) ? n * mult : null;
}
export const int = (v: unknown) => { const n = num(v); return n === null ? null : Math.round(n); };
export function list(v: unknown): string[] {
  return String(v ?? '').split(/[,;\n•]+/).map((x) => x.trim()).filter(Boolean);
}
export function bool(v: unknown): boolean | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^(y|yes|true|active|on|1|open)$/.test(s)) return true;
  if (/^(n|no|false|inactive|off|0|closed|paused)$/.test(s)) return false;
  return null;
}
/** Dates as the sheet shows them (12/03/2026, 12-03-26, 2026-12-03, Dec 3 2026) → ms at noon local, or null. */
export function date(v: unknown): number | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return new Date(y, +m[1] - 1, +m[2], 12).getTime(); }
  const t = Date.parse(s);
  return isFinite(t) ? t : null;
}
/** The four lender answers the CRM uses. */
export function subStatus(v: unknown): 'Submitted' | 'In review' | 'Approved' | 'Declined' {
  const s = String(v ?? '').toLowerCase();
  if (/declin|denied|reject|no go|not approved|ineligible|dead/.test(s)) return 'Declined';
  if (/approv|offer|funded|pre-approv|accepted|counter/.test(s)) return 'Approved';
  if (/review|pending|processing|underwrit|uw|stips|in progress/.test(s)) return 'In review';
  return 'Submitted';
}
/** How far along a lender submission is. A status may only move forward (Declined and Approved are both final). */
export const statusRank = (s: string) => (s === 'Approved' || s === 'Declined' ? 2 : s === 'In review' ? 1 : 0);
/** Would changing `from` to `to` move the submission backwards? (Submitted never replaces In review, Approved or Declined.) */
export const isRegression = (from: string, to: string) => statusRank(to) < statusRank(from);
/** Lines the Gmail reader added to a submission note ("… (Gmail)"), kept when the sheet's note is refreshed. */
export const gmailLines = (note: string) => String(note || '').split('\n').filter((l) => /\(Gmail\)\s*$/.test(l));
/** Automatic emails (out of office, auto-acknowledgement, no-reply) never change a submission's status. */
export const isAutoReply = (from: string, subject: string, text: string) =>
  /no-?reply|do-?not-?reply|mailer-daemon|postmaster/i.test(from)
  || /\b(auto(matic)?[- ]?(reply|response|acknowledg)|out of (the )?office|away from|we (have )?received your|thank you for (your )?(submission|email)|ticket #?\d+ (has been )?(created|received)|delivery status notification|undeliverable)\b/i.test(subject + ' ' + String(text || '').slice(0, 600));
const US_STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
const PRODUCTS = ['MCA', 'Line of Credit', 'Term Loan', 'Equipment Financing', 'SBA Loan', 'Invoice Factoring'];
export function product(v: unknown): string | null {
  const s = String(v ?? '').toLowerCase();
  if (!s.trim()) return null;
  if (/loc|line of credit/.test(s)) return 'Line of Credit';
  if (/term/.test(s)) return 'Term Loan';
  if (/equip/.test(s)) return 'Equipment Financing';
  if (/sba/.test(s)) return 'SBA Loan';
  if (/factor|invoice|a\/r|receivable/.test(s)) return 'Invoice Factoring';
  if (/mca|advance|cash/.test(s)) return 'MCA';
  return PRODUCTS.find((p) => p.toLowerCase() === s.trim()) ?? null;
}
export function products(v: unknown): string[] {
  return [...new Set(list(v).map(product).filter((x): x is string => !!x))];
}

/** Same business-name key the original importer used to match rows to deals. */
export const businessKey = (n: string) =>
  String(n || '').toUpperCase().replace(/\b(LLC|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|PC|THE)\b/g, '').replace(/[^A-Z0-9]/g, '');

export function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// ---------- rows ----------
export type SheetRow = { row: number; cells: Record<string, string> };


/** The lender criteria sheet is sideways: row 1 has lender names across, column A has the criteria labels down
 *  (unlabeled rows continue the label above). Turn it into one row per lender with plain headers the mapping knows. */
export function isTransposedLenders(values: string[][]) {
  const a = values.map((r) => String(r?.[0] ?? ''));
  return (a[0]?.trim().length ?? 0) <= 3 && (values[0]?.length ?? 0) > 3 && a.some((x) => /credit score/i.test(x)) && a.some((x) => /time in business/i.test(x));
}
export function transposeLenders(values: string[][]): string[][] {
  if (!isTransposedLenders(values)) return values;
  const labels: string[] = []; let last = '';
  for (let i = 1; i < values.length; i++) { const l = String(values[i]?.[0] ?? '').trim(); if (l) last = l.toUpperCase(); labels[i] = last; }
  const head = ['Lender', 'Email', 'Portal', 'Contact', 'Phone', 'Min revenue', 'Time in business', 'Min FICO', 'Max NSF', 'Min positions', 'Max positions', 'ADB', 'Deposits', 'Restrictions', 'Notes'];
  const out: string[][] = [head];
  const width = Math.max(...values.map((r) => r?.length ?? 0));
  for (let j = 1; j < width; j++) {
    const name = String(values[0]?.[j] ?? '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const by: Record<string, string[]> = {};
    for (let i = 1; i < values.length; i++) { const v = String(values[i]?.[j] ?? '').trim(); if (v && labels[i]) (by[labels[i]] ||= []).push(v); }
    const get = (re: RegExp) => Object.entries(by).filter(([k]) => re.test(k)).flatMap(([, v]) => v).join('\n');
    const submit = get(/APPLICATION SUBMISSION/), contacts = get(/CONTACT NUMBER/), contracts = get(/CONTRACT/), restricted = get(/RESTRICTED/), notes = get(/ADDITIONAL NOTES|FUND PRIOR DEFAULTS/);
    const email = (submit.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [''])[0];
    const portal = (submit.match(/https?:\/\/\S+|\b[a-z0-9-]+(\.[a-z0-9-]+)+\.(com|net|io|online|co)\b(?!@)/i) || [''])[0];
    const contact = (contacts.match(/(?:ISO Rep:\s*)?([A-Z][a-z]+(?: [A-Z][a-z]+)+)/) || ['', ''])[1];
    const phone = (contacts.match(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/) || [''])[0];
    // years in the sheet (0.5 = 6 months); a value that says "months" is kept as is
    const tibRaw = get(/TIME IN BUSINESS/).split('\n')[0], tibN = num(tibRaw);
    const tib = tibN === null ? '' : String(tibN <= 20 && !/month/i.test(tibRaw) ? Math.round(tibN * 12) : Math.round(tibN));
    const first = (re: RegExp) => get(re).split('\n')[0];
    const note = [submit && `SUBMIT\n${submit}`, contacts && `CONTACTS\n${contacts}`, contracts && `CONTRACTS / OTHER CONTACTS\n${contracts}`, restricted && `RESTRICTED INDUSTRIES\n${restricted}`, notes && `NOTES\n${notes}`].filter(Boolean).join('\n\n');
    out.push([name, email, portal, contact, phone, first(/MONTHLY GROSS REVENUE/), tib, first(/CREDIT SCORE/), first(/NSF/), first(/POSITIONS \(MIN/), first(/POSITIONS \(MAX/), first(/DAILY BALANCE/), first(/TRANSACTIONS/), restricted, note]);
  }
  return out;
}

const colLetter = (j: number): string => (j >= 26 ? colLetter(Math.floor(j / 26) - 1) : '') + String.fromCharCode(65 + (j % 26));
/** Turn the raw grid into rows keyed by header, skipping blank rows. Row numbers are the sheet's own. */
export function toRows(values: string[][], headerRow: number): { headers: string[]; rows: SheetRow[] } {
  const headers = (values[headerRow - 1] || []).map((h) => String(h ?? '').trim());
  const rows: SheetRow[] = [];
  for (let i = headerRow; i < values.length; i++) {
    const r = values[i] || [];
    if (!r.some((c) => String(c ?? '').trim())) continue;
    const cells: Record<string, string> = {};
    headers.forEach((h, j) => { cells[h || `Column ${colLetter(j)}`] = String(r[j] ?? '').trim(); });
    for (let j = headers.length; j < r.length; j++) if (String(r[j] ?? '').trim()) cells[`Column ${colLetter(j)}`] = String(r[j]).trim();
    rows.push({ row: i + 1, cells });
  }
  return { headers, rows };
}

const pick = (r: SheetRow, m: Mapping, k: string) => (m[k] ? r.cells[m[k]] ?? '' : '');

export type SubRow = {
  row: number; hash: string; business: string; key: string; lender: string; status: ReturnType<typeof subStatus>; note: string;
  date: number | null; amount: number | null; agent: string; source: string; industry: string; state: string; city: string;
  contact: { name: string; phone: string; email: string }; revenue: number | null; fico: number | null; tib: number | null;
  positions: number | null; product: string | null;
  /** Which part of the sheet the deal sits in: active, or one of the closed sections at the bottom. */
  section?: Section; offerText?: string;
  /** Block layout: the deal's free-text columns (STATUS, FUNDED, …) and every value in its block, for the deal page and ownership checks. */
  sheetNotes?: string; blockValues?: string[];
};
export type Section = 'ACTIVE' | 'KIF' | 'ONA' | 'NAP';
/** Closed sections of the submission sheet (a row with only this heading) and the CRM stage each one means. */
export const SECTIONS: [RegExp, Section][] = [[/^KILLED IN FINALS$/i, 'KIF'], [/^OFFER(S)? NOT ACCEPTED$/i, 'ONA'], [/^NOT APPROVED$/i, 'NAP'], [/^(ACTIVE|ACTIVE (DEALS|FILES))$/i, 'ACTIVE']];
export function sectionOf(r: SheetRow): Section | null {
  const f = Object.values(r.cells).map((v) => String(v ?? '').trim()).filter(Boolean);
  if (f.length !== 1) return null;
  const hit = SECTIONS.find(([re]) => re.test(f[0]));
  return hit ? hit[1] : null;
}
export type RowError = { row: number; error: string };

/** The brokerage's submission sheets keep one deal per block of rows: the first row has the date and business name,
 *  the rows under it carry the agent and contact name, email, phone and lead source in the first two columns, and every
 *  row with a lender is one submission (answer in APPROVED or DECLINED). Detected by those column names. */
export function isBlockLayout(rows: SheetRow[]) {
  const h = Object.keys(rows[0]?.cells || {}).map((k) => k.toUpperCase());
  const di = h.findIndex((k) => /^DEAL/.test(k));
  return h.includes('APPROVED') && h.includes('DECLINED') && di >= 0 && h.includes('DATE') && (h.includes('LENDER') || /^COLUMN /.test(h[di + 1] || ''));
}
const field = (text: string, label: RegExp) => { const m = text.match(new RegExp(label.source + String.raw`\s*:\s*([^\n\r]+)`, 'i')); return m ? m[1].trim() : ''; };
/** The APPROVED column of a block row holds either an offer ($25,000 … DAILY) or a status note (SUBMITTED, OUT, DECLINED…). */
export function blockStatus(ap: string, de: string): SubRow['status'] {
  const t = ap.trim();
  if (!t) {
    const d = de.trim();
    if (!d) return 'Submitted';
    if (/declin|denied/i.test(d)) return 'Declined';
    if (/awaiting|pending|processing|review|in progress/i.test(d)) return 'In review';
    if (/low|pass|no room|collect|\bnot\b|\bbad\b|too many|drop|^\W*out\b|failed|balance|reject|ineligible|restricted/i.test(d)) return 'Declined';
    return 'Submitted';
  }
  if (/declin|denied|not interested|\bfailed\b|^out\b|no go|\bpass(ed)?\b|withdr|^closed\b|no room|no refi/i.test(t)) return 'Declined';
  if (/^\s*\$\s?\d|approv|\bfunded\b|\boffer\b/i.test(t)) return 'Approved';
  if (/awaiting|pending|processing|review|portal required|in progress/i.test(t)) return 'In review';
  return 'Submitted';
}
/** "~$47.2K", "$47,200", "1.2M" → a number. */
export function money(text: string): number | null {
  const m = String(text || '').replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*([kKmM])?\b/); if (!m) return null;
  const v = parseFloat(m[1]) * (/k/i.test(m[2] || '') ? 1e3 : /m/i.test(m[2] || '') ? 1e6 : 1);
  return v > 0 && v < 1e9 ? Math.round(v) : null;
}
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "since Aug 2022 (4 years)", "3 years", "18 months" → months in business. */
export function tibFrom(text: string, at: number | null): number | null {
  const t = String(text || ''); if (!t) return null;
  const since = t.match(/since\s+([A-Za-z]{3,9})\.?\s+(\d{4})/i) || t.match(/since\s+(\d{4})/i);
  if (since) { const y = +since[since.length - 1], mi = since.length > 2 ? MON.indexOf(since[1].slice(0, 3).toLowerCase()) : 0; const ref = new Date(at || Date.now());
    const months = (ref.getFullYear() - y) * 12 + (ref.getMonth() - Math.max(0, mi)); return months >= 0 && months < 1200 ? months : null; }
  const n = t.match(/(\d+(?:\.\d+)?)\s*(years?|yrs?|months?|mos?)\b/i);
  if (n) { const v = parseFloat(n[1]); const m = /^m/i.test(n[2]) ? v : v * 12; return m >= 0 && m < 1200 ? Math.round(m) : null; }
  return null;
}
export function parseBlockSubmissions(rows: SheetRow[]): { ok: SubRow[]; errors: RowError[] } {
  const ok: SubRow[] = [], errors: RowError[] = [];
  const col = (r: SheetRow, name: RegExp) => { const k = Object.keys(r.cells).find((x) => name.test(x)); return k ? r.cells[k] ?? '' : ''; };
  let section: Section = 'ACTIVE';
  let cur: { start: number; business: string; date: number | null; offset: number; text: string; agent: string; contactName: string; email: string; phone: string; source: string; sources: string[]; cols: Record<string, string[]>; values: string[]; subs: { row: number; lender: string; status: SubRow['status']; note: string; offerText: string }[]; section: Section } | null = null;
  const flush = () => {
    if (!cur) return;
    const t = cur.text;
    const st = (field(t, /State/) || field(t, /Located in/)).toUpperCase().slice(0, 2);
    const tibTxt = field(t, /Time in Business/);
    const tibMonths = tibFrom(tibTxt, cur.date);
    // the lead source is the line that reads like one (Web Leads, Referral, …); other names are contacts, kept in the sheet notes
    const SRC = /lead|referr|\bweb\b|website|\bads?\b|facebook|google|instagram|tiktok|\biso\b|broker|organic|ucc|cold call|campaign|mailer|direct mail|\bsms\b|text blast|repeat|renewal|inbound|outbound/i;
    if (!cur.source) cur.source = cur.sources.find((x) => SRC.test(x)) || cur.sources[0] || '';
    const others = cur.sources.filter((x) => x !== cur!.source);
    const sheetNotes = [others.length ? 'Other contacts: ' + others.join('; ') : '', ...Object.entries(cur.cols).map(([k, v]) => `${/^Column /.test(k) ? '' : k + ':\n'}${v.join('\n')}`)].filter(Boolean).join('\n\n').slice(0, 8000);
    const base = {
      business: cur.business, key: businessKey(cur.business), date: cur.date, amount: num(field(t, /Amount Needed/)), agent: cur.agent, source: cur.source,
      industry: field(t, /Type of Business/), state: US_STATES.has(st) ? st : '', city: '',
      contact: { name: cur.contactName, phone: cur.phone, email: cur.email.toLowerCase() },
      revenue: money(field(t, /Average Monthly Revenue/) || field(t, /Avg\.? monthly revenue/) || field(t, /Monthly revenue/) || field(t, /Average/)), fico: int((field(t, /Credit Score/).match(/\d{3}/) || [''])[0]),
      tib: tibMonths, positions: null, product: null as string | null, sheetNotes, blockValues: [...new Set(cur.values)],
    };
    if (base.fico !== null && (base.fico < 300 || base.fico > 900)) base.fico = null;
    if (base.tib !== null && (base.tib < 0 || base.tib > 1200)) base.tib = null;
    const subs = cur.subs.length ? cur.subs : [{ row: cur.start, lender: '', status: 'Submitted' as const, note: '', offerText: '' }];
    for (const s of subs) {
      const v: SubRow = { ...base, row: s.row, hash: '', lender: s.lender, status: s.status, note: s.note, section: cur.section, ...(s.offerText ? { offerText: s.offerText } : {}) };
      v.hash = hash(JSON.stringify({ ...v, hash: '' }));
      if (v.key) ok.push(v);
    }
    cur = null;
  };
  for (const r of rows) {
    const sec = sectionOf(r);
    if (sec) { flush(); section = sec; continue; }
    const d = date(col(r, /^DATE$/i)), deal = col(r, /^DEAL/i).trim();
    if (d !== null && deal) { flush(); cur = { start: r.row, business: deal, date: d, offset: 0, text: '', agent: '', contactName: '', email: '', phone: '', source: '', sources: [], cols: {}, values: [], subs: [], section }; }
    else if (!cur) { errors.push({ row: r.row, error: 'Row is outside a deal block (no date and business name above it)' }); continue; }
    else cur.offset++;
    const a = col(r, /^DATE$/i).trim();
    if (cur.offset === 1) {
      const orig = field(a, /Deal Originator/), ls = field(a, /Lead Source/);
      cur.agent = orig || a.split(/\n/)[0].trim(); if (ls) cur.source = ls; cur.contactName = deal;
    }
    else if (cur.offset > 0 && deal) {
      if (/@/.test(deal) && !cur.email) cur.email = (deal.match(/[^\s,;]+@[^\s,;]+/) || [deal])[0];
      else if (/\d{3}\D*\d{3}\D*\d{4}/.test(deal) && !cur.phone) cur.phone = deal.split(/\n/)[0].trim();
      else if (!/:/.test(deal)) cur.sources.push(deal.split(/\n/)[0].trim());
    }
    for (const v of Object.values(r.cells)) if (String(v || '').trim()) cur.values.push(String(v).trim());
    { const ks = Object.keys(r.cells), dk = ks.findIndex((x) => /^DEAL/i.test(x));
      ks.forEach((k, i) => { const v = String(r.cells[k] || '').trim(); if (v && i > dk + 1 && !/^(DATE|DEAL|LENDER|APPROVED|DECLINED)/i.test(k)) (cur!.cols[k] ||= []).push(v); }); }
    cur.text += '\n' + Object.entries(r.cells).filter(([k], i) => !/^(DATE|DEAL|LENDER|APPROVED|DECLINED)/i.test(k) && i !== Object.keys(r.cells).findIndex((x) => /^DEAL/i.test(x)) + 1).map(([, v]) => v).join('\n');
    const keys = Object.keys(r.cells), di = keys.findIndex((k) => /^DEAL/i.test(k));
    const lender = (col(r, /^LENDER$/i) || (/^Column /.test(keys[di + 1] || '') ? r.cells[keys[di + 1]] : '')).trim();
    if (lender) {
      const ap = col(r, /^APPROVED$/i).trim(), de = col(r, /^DECLINED$/i).trim();
      const status = blockStatus(ap, de);
      const both = [ap, de].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' — ');
      cur.subs.push({ row: r.row, lender, status, note: both.replace(/\s+/g, ' ').slice(0, 1200), offerText: status === 'Approved' ? ap : '' });
    }
  }
  flush();
  return { ok, errors };
}

export function parseSubmissions(rows: SheetRow[], m: Mapping): { ok: SubRow[]; errors: RowError[] } {
  const ok: SubRow[] = [], errors: RowError[] = [];
  if (isBlockLayout(rows)) return parseBlockSubmissions(rows);
  if (!m.business) return { ok, errors: [{ row: 0, error: 'Choose which column holds the business name.' }] };
  for (const r of rows) {
    const business = pick(r, m, 'business');
    if (!business) { errors.push({ row: r.row, error: 'No business name' }); continue; }
    const st = pick(r, m, 'state').toUpperCase();
    const v: SubRow = {
      row: r.row, hash: '', business, key: businessKey(business), lender: pick(r, m, 'lender'), status: subStatus(pick(r, m, 'status')),
      note: pick(r, m, 'note'), date: date(pick(r, m, 'date')), amount: num(pick(r, m, 'amount')), agent: pick(r, m, 'agent'),
      source: pick(r, m, 'source'), industry: pick(r, m, 'industry'), state: /^[A-Z]{2}$/.test(st) ? st : pick(r, m, 'state'),
      city: pick(r, m, 'city'), contact: { name: pick(r, m, 'contactName'), phone: pick(r, m, 'contactPhone'), email: pick(r, m, 'contactEmail').toLowerCase() },
      revenue: num(pick(r, m, 'revenue')), fico: int(pick(r, m, 'fico')), tib: int(pick(r, m, 'tib')), positions: int(pick(r, m, 'positions')),
      product: product(pick(r, m, 'product')),
    };
    if (v.fico !== null && (v.fico < 300 || v.fico > 900)) v.fico = null;
    if (!v.key) { errors.push({ row: r.row, error: 'Business name has no letters or numbers' }); continue; }
    v.hash = hash(JSON.stringify({ ...v, hash: '' }));
    ok.push(v);
  }
  return { ok, errors };
}

/** Group submission rows into one deal per business; the first row (lowest row number) supplies deal details. */
export function groupDeals(rows: SubRow[]) {
  const g = new Map<string, SubRow[]>();
  for (const r of [...rows].sort((a, b) => a.row - b.row)) { if (!g.has(r.key)) g.set(r.key, []); g.get(r.key)!.push(r); }
  return [...g.entries()].map(([key, rs]) => {
    const firstVal = <T,>(f: (r: SubRow) => T) => rs.map(f).find((x) => x !== null && x !== undefined && x !== '') ?? null;
    const statuses = rs.filter((r) => r.lender).map((r) => r.status);
    // a business still in the active part of the sheet stays open; otherwise the closed section decides
    const secs = new Set(rs.map((r) => r.section || 'ACTIVE'));
    const closed: string | null = secs.has('ACTIVE') ? null : secs.has('KIF') ? 'KIF' : secs.has('ONA') ? 'ONA' : secs.has('NAP') ? 'NAP' : null;
    return {
      closed,
      key, rows: rs, business: rs[0].business,
      stage: closed ?? (statuses.includes('Approved') ? 'OFR' : statuses.length ? 'SUB' : 'APP'),
      amount: firstVal((r) => r.amount), agent: firstVal((r) => r.agent), source: firstVal((r) => r.source),
      industry: firstVal((r) => r.industry), state: firstVal((r) => r.state), city: firstVal((r) => r.city),
      contactName: firstVal((r) => r.contact.name), contactPhone: firstVal((r) => r.contact.phone), contactEmail: firstVal((r) => r.contact.email),
      revenue: firstVal((r) => r.revenue), fico: firstVal((r) => r.fico), tib: firstVal((r) => r.tib), positions: firstVal((r) => r.positions),
      product: firstVal((r) => r.product), created: firstVal((r) => r.date),
      sheetNotes: firstVal((r) => r.sheetNotes ?? null), blockValues: rs[0].blockValues || [],
    };
  });
}

export type LenderRow = { row: number; hash: string; name: string; fields: Record<string, unknown> };

export function parseLenders(rows: SheetRow[], m: Mapping): { ok: LenderRow[]; errors: RowError[] } {
  const ok: LenderRow[] = [], errors: RowError[] = [];
  if (!m.name) return { ok, errors: [{ row: 0, error: 'Choose which column holds the lender name.' }] };
  const seen = new Set<string>();
  for (const r of rows) {
    const name = pick(r, m, 'name');
    if (!name) { errors.push({ row: r.row, error: 'No lender name' }); continue; }
    if (seen.has(name.toLowerCase())) { errors.push({ row: r.row, error: `"${name}" appears more than once; the first row was used` }); continue; }
    seen.add(name.toLowerCase());
    const f: Record<string, unknown> = {};
    const has = (k: string) => !!m[k] && pick(r, m, k) !== '';
    if (has('products')) f.products = products(pick(r, m, 'products'));
    for (const k of ['minAmt', 'maxAmt', 'minRev', 'minAdb']) if (has(k)) f[k] = num(pick(r, m, k));
    for (const k of ['minFico', 'minTib', 'maxNsf', 'minPos', 'maxPos', 'minDeposits']) if (has(k)) f[k] = int(pick(r, m, k));
    if (has('noInd')) f.noInd = list(pick(r, m, 'noInd'));
    if (has('noStates')) f.noStates = list(pick(r, m, 'noStates')).map((s) => s.toUpperCase()).filter((s) => US_STATES.has(s));
    for (const k of ['restricted', 'contact', 'email', 'phone', 'portal', 'notes']) if (has(k)) f[k] = pick(r, m, k);
    if (has('active')) { const b = bool(pick(r, m, 'active')); if (b !== null) f.active = b; }
    if (typeof f.minFico === 'number' && (f.minFico < 0 || f.minFico > 900)) delete f.minFico;
    if (typeof f.minAmt === 'number' && typeof f.maxAmt === 'number' && f.maxAmt < f.minAmt && f.maxAmt > 0) delete f.maxAmt;
    ok.push({ row: r.row, name, fields: f, hash: hash(JSON.stringify([name, f])) });
  }
  return { ok, errors };
}
