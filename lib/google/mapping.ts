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

/** Turn the raw grid into rows keyed by header, skipping blank rows. Row numbers are the sheet's own. */
export function toRows(values: string[][], headerRow: number): { headers: string[]; rows: SheetRow[] } {
  const headers = (values[headerRow - 1] || []).map((h) => String(h ?? '').trim());
  const rows: SheetRow[] = [];
  for (let i = headerRow; i < values.length; i++) {
    const r = values[i] || [];
    if (!r.some((c) => String(c ?? '').trim())) continue;
    const cells: Record<string, string> = {};
    headers.forEach((h, j) => { if (h) cells[h] = String(r[j] ?? '').trim(); });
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
};
export type RowError = { row: number; error: string };

export function parseSubmissions(rows: SheetRow[], m: Mapping): { ok: SubRow[]; errors: RowError[] } {
  const ok: SubRow[] = [], errors: RowError[] = [];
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
    return {
      key, rows: rs, business: rs[0].business,
      stage: statuses.includes('Approved') ? 'OFR' : statuses.length ? 'SUB' : 'APP',
      amount: firstVal((r) => r.amount), agent: firstVal((r) => r.agent), source: firstVal((r) => r.source),
      industry: firstVal((r) => r.industry), state: firstVal((r) => r.state), city: firstVal((r) => r.city),
      contactName: firstVal((r) => r.contact.name), contactPhone: firstVal((r) => r.contact.phone), contactEmail: firstVal((r) => r.contact.email),
      revenue: firstVal((r) => r.revenue), fico: firstVal((r) => r.fico), tib: firstVal((r) => r.tib), positions: firstVal((r) => r.positions),
      product: firstVal((r) => r.product), created: firstVal((r) => r.date),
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
