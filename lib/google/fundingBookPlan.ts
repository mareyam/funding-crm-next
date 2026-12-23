/* eslint-disable @typescript-eslint/no-explicit-any */
// Works out what to write to the Funding Book. No network or database here, so it can be tested on real sheet data.
const SUFFIX = /\b(l\s*l\s*c|inc|incorporated|corp|corporation|co|company|ltd|pc|pllc|dba)\b/g;
const biz = (s: string) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, '');
const lend = (s: string) => String(s || '').toLowerCase().replace(/\b(capital|funding|financing|finance|group|llc|inc|advance)\b/g, ' ').replace(/[^a-z0-9]+/g, '');
const sameBiz = (a: string, b: string) => { const x = biz(a), y = biz(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 8 && (x.startsWith(y) || y.startsWith(x)))); };
const sameLender = (a: string, b: string) => { const x = lend(a), y = lend(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))); };

export type Item = { key: string; dealId?: string; deal?: string; business: string; lender: string; amount: number; points: number | null; psf: number | null; day: string; rep: string; type: string; contact: string; email: string; phone: string; source: string; note?: string; crmPsf?: number | null };
export type Stamp = { day: string; amount: number; points: number | null; lender: string; psf?: number | null };
export type Plan = { action: 'same' | 'add' | 'update' | 'review'; row?: number; requests?: any[]; values?: any[]; why?: string };

const toSerial = (day: string) => Date.parse(day + 'T00:00:00Z') / 864e5 + 25569;
const fromSerial = (n: number) => new Date((n - 25569) * 864e5).toISOString().slice(0, 10);
const parseDay = (v: any): string => {
  if (typeof v === 'number') return fromSerial(v);
  const m = String(v || '').trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
};
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 3 * 864e5;
const num = (v: any) => typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
const first = (s: string) => { const w = String(s || '').trim().split(/[\s+/]+/)[0].toLowerCase(); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
const title = (s: string) => String(s || '').trim().replace(/\S+/g, (w) => w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);
const phone = (s: string) => { const d = String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(s || '').trim(); };

/** Funded deals in a monthly submission tab: a deal's first row (date + business) whose STATUS starts with "FUNDED date $amount". */
export function parseMonthTab(rows: any[][]): Item[] {
  const out: Item[] = [];
  rows.forEach((r, i) => {
    const m = String(r[5] || '').match(/^\s*(?:(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s+)?FUNDED\s+(?:(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s+)?\$\s*([\d,]+(?:\.\d+)?)/i);
    const day = m ? parseDay(m[1] || m[2] || r[0]) : '', business = String(r[1] || '').trim();
    if (!m || !parseDay(r[0]) || !business || !day) return;
    const block: any[][] = [];
    for (let j = i + 1; j < rows.length && j < i + 12 && (rows[j] || []).some((c) => String(c || '').trim()) && !parseDay(rows[j][0]); j++) block.push(rows[j]);
    const b = block.map((x) => String(x[1] || '').trim()), g = String(r[6] || '');
    const amount = num(m[3]), lender = String(r[2] || '').replace(/\(.*?\)/g, '').trim();
    out.push({ key: `s:${biz(business)}|${lend(lender)}|${amount}|${day}`, business, lender, amount, day,
      points: +(g.match(/([\d.]+)\s*points/i)?.[1] || 0) || null, psf: /PSF\s*\$?\s*[\d,]/i.test(g) ? num(g.match(/PSF\s*\$?\s*([\d,.]+)/i)![1]) : null,
      rep: first(block[0]?.[0]), type: /renewal|refi/i.test(`${r[3] || ''} ${r[5]}`) ? 'renewal' : '', contact: (b[0] || '').replace(/^owner:\s*/i, ''),
      email: b.map((x) => x.match(/[^\s@()]+@[^\s@()]+\.[a-z]{2,}/i)?.[0]).find(Boolean) || '', phone: b.map((x) => x.match(/\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/)?.[0]).find(Boolean) || '', source: '' });
  });
  return out;
}

/** One item per real funding. The CRM and the submission tab often both have it; the tab fills what the CRM lacks and decides the lender. */
export function mergeItems(crm: Item[], sheet: Item[]): Item[] {
  const out = crm.map((x) => ({ ...x })), same = (c: Item, s: Item) => sameBiz(c.business, s.business) && Math.abs(c.amount - s.amount) < 0.01 && near(c.day, s.day);
  // CRM fundings the tab lists under the same lender: another lender with the same amount is a second funding, not a correction
  const agreed = new Set(out.filter((c) => sheet.some((s) => same(c, s) && sameLender(c.lender, s.lender))).map((c) => c.key));
  for (const s of sheet) {
    const hits = out.filter((c) => same(c, s)), open = hits.filter((c) => !agreed.has(c.key));
    const c = hits.find((h) => sameLender(h.lender, s.lender)) || (open.length === 1 ? open[0] : undefined);
    if (!c) { out.push({ ...s }); continue; }
    if (s.lender && !sameLender(c.lender, s.lender)) { c.note = `CRM says ${c.lender || 'no lender'}, submission sheet says ${s.lender}`; c.lender = s.lender; }
    for (const k of ['points', 'psf', 'rep', 'type', 'contact', 'email', 'phone'] as const) if (!c[k]) (c as any)[k] = s[k];
  }
  return out;
}

const cell = (v: any) => ({ userEnteredValue: v === '' || v === null || v === undefined ? undefined : typeof v === 'number' ? { numberValue: v } : String(v).startsWith('=') && /^=G\d+\*H\d+%$/.test(v) ? { formulaValue: v } : { stringValue: String(v) } });
const setCells = (sheetId: number, row: number, col: number, vals: any[]) => ({ updateCells: { start: { sheetId, rowIndex: row - 1, columnIndex: col }, rows: [{ values: vals.map(cell) }], fields: 'userEnteredValue' } });
const setFormula = (sheetId: number, row: number, col: number, f: string) => ({ updateCells: { start: { sheetId, rowIndex: row - 1, columnIndex: col }, rows: [{ values: [{ userEnteredValue: { formulaValue: f } }] }], fields: 'userEnteredValue' } });
const insertRow = (sheetId: number, row: number) => ({ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row }, inheritFromBefore: true } });
const changed = (it: Item, s: Stamp) => it.day !== s.day || Math.abs(it.amount - s.amount) > 0.009 || (it.points ?? 0) !== (s.points ?? 0) || !sameLender(it.lender, s.lender);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The row for a funding, plus its PSF cell: filled when empty, corrected when the CRM wrote it; an amount someone typed is never replaced. */
export function planTeam(grid: any[][], sheetId: number, it: Item, stamp?: Stamp): Plan {
  const p = planTeamRow(grid, sheetId, it, stamp), want = it.crmPsf ?? null, was = stamp?.psf ?? null;
  if ((p.action !== 'same' && p.action !== 'update') || (want === null && was === null)) return p;
  let row = p.row;
  if (!row) {
    const total = grid.findIndex((r) => /^monthly total/i.test(String(r?.[2] || '').trim()));
    const hits = grid.slice(1, total).map((r, i) => ({ r, row: i + 2 })).filter(({ r }) => parseDay(r?.[0]) && sameBiz(String(r[2] || ''), it.business) && Math.abs(num(r[6]) - it.amount) < 0.01 && near(parseDay(r[0]), it.day));
    const exact = hits.filter(({ r }) => !r[10] || sameLender(String(r[10]), it.lender)), use = exact.length ? exact : hits;
    if (use.length !== 1) return want === was ? p : { action: 'review', why: 'Could not find the one Funding Book row for this PSF' };
    row = use[0].row;
  }
  const raw = String(grid[row - 1]?.[9] ?? '').trim(), has = num(raw), empty = !has;
  if (want !== null && Math.abs(has - want) < 0.01) return p;
  if (want === null) return { action: 'review', why: `PSF was removed in the CRM, the Funding Book still says $${has.toLocaleString('en-US')}: change it by hand` };
  if (!empty && !(was !== null && Math.abs(has - was) < 0.01)) return { action: 'review', why: `The Funding Book says PSF $${has.toLocaleString('en-US')}, the CRM says $${want.toLocaleString('en-US')}: not changed` };
  return { action: 'update', row, requests: [...(p.requests || []), setCells(sheetId, row, 9, [want])] };
}

function planTeamRow(grid: any[][], sheetId: number, it: Item, stamp?: Stamp): Plan {
  const want = ['DATE', 'REPS NAME', 'COMPANY', "MERCHANT'S NAME", 'EMAIL', 'CELL', 'FUNDED $$', 'PTS', 'TOTAL COMM', 'PSF', 'LENDER'];
  if (want.some((h, i) => String(grid[0]?.[i] ?? '').trim().toUpperCase() !== h)) return { action: 'review', why: 'The Team Funding columns were moved or renamed' };
  const total = grid.findIndex((r) => /^monthly total/i.test(String(r?.[2] || '').trim()));
  if (total < 0) return { action: 'review', why: 'Could not find the Monthly Total block' };
  const rows = grid.slice(1, total).map((r, i) => ({ row: i + 2, day: parseDay(r?.[0]), business: String(r?.[2] || ''), amount: num(r?.[6]), points: num(r?.[7]), lender: String(r?.[10] || '') })).filter((r) => r.day);
  const mine = rows.filter((r) => sameBiz(r.business, it.business));

  if (stamp) {
    if (!changed(it, stamp)) return { action: 'same' };
    const old = mine.filter((r) => r.day === stamp.day && Math.abs(r.amount - stamp.amount) < 0.01 && (!r.lender || sameLender(r.lender, stamp.lender)));
    if (mine.some((r) => r.day === it.day && Math.abs(r.amount - it.amount) < 0.01 && r.points === (it.points ?? 0) && sameLender(r.lender, it.lender))) return { action: 'same' };
    if (old.length !== 1) return { action: 'review', why: 'This funding was edited in the CRM, but its Funding Book row was also changed by hand' };
    if (it.day.slice(0, 7) !== stamp.day.slice(0, 7)) return { action: 'review', why: `The funded date moved to another month (${stamp.day} to ${it.day}): move the row by hand` };
    const o = old[0], rq: any[] = [];
    if (it.day !== stamp.day) rq.push(setCells(sheetId, o.row, 0, [toSerial(it.day)]));
    if (it.amount !== stamp.amount) rq.push(setCells(sheetId, o.row, 6, [it.amount]));
    if ((it.points ?? 0) !== (stamp.points ?? 0) && it.points !== null) rq.push(setCells(sheetId, o.row, 7, [it.points]));
    if (!sameLender(it.lender, stamp.lender)) rq.push(setCells(sheetId, o.row, 10, [title(it.lender)]));
    return rq.length ? { action: 'update', row: o.row, requests: rq } : { action: 'same' };
  }

  const close = mine.filter((r) => near(r.day, it.day));
  if (close.some((r) => Math.abs(r.amount - it.amount) < 0.01 && (!r.lender || !it.lender || sameLender(r.lender, it.lender)))) return { action: 'same' };
  const odd = close.find((r) => Math.abs(r.amount - it.amount) < 0.01) || close.find((r) => sameLender(r.lender, it.lender));
  if (odd) return { action: 'review', why: `Row ${odd.row} looks like the same funding but says ${odd.lender} $${odd.amount.toLocaleString('en-US')} on ${odd.day}` };

  const before = rows.filter((r) => r.day <= it.day).pop();
  if (!before) return { action: 'review', why: 'Could not find where this row goes' };
  const row = before.row + 1, lender = rows.map((r) => r.lender.trim()).filter((l) => l && sameLender(l, it.lender)).pop() || title(it.lender);
  const values = [toSerial(it.day), first(it.rep), it.business.trim(), title(it.contact), it.email.trim(), phone(it.phone), it.amount, it.points ?? '', `=G${row}*H${row}%`, it.psf ?? '', lender];
  const requests: any[] = [insertRow(sheetId, row), setCells(sheetId, row, 0, values)];

  // the month's totals must include the new row
  const mi = +it.day.slice(5, 7) - 1, at = total + 1 + mi;
  if (String(grid[at]?.[2] || '').trim() !== MONTHS[mi]) return { action: 'review', why: `Could not find ${MONTHS[mi]} in the Monthly Total block` };
  const month = rows.filter((r) => r.day.slice(0, 7) === it.day.slice(0, 7)).map((r) => r.row >= row ? r.row + 1 : r.row).concat(row);
  for (const [col, L] of [[3, 'G'], [4, 'I'], [5, 'J']] as const) {
    const f = String(grid[at]?.[col] ?? '');
    if (month.length > 1 && !new RegExp(`^=SUM\\(${L}\\d+:${L}\\d+\\)$`, 'i').test(f)) return { action: 'review', why: `The ${MONTHS[mi]} total uses a formula the CRM does not know (${f || 'empty'})` };
    requests.push(setFormula(sheetId, at + 2, col, `=SUM(${L}${Math.min(...month)}:${L}${Math.max(...month)})`));
  }
  return { action: 'add', row, values, requests };
}

const SOURCES: [RegExp, string][] = [[/kick/i, 'Kick Deals'], [/facebook|\bfb\b|meta/i, 'FB Leads'], [/website form|jotform|web form/i, 'Web Forms'], [/web lead/i, 'Web Leads'], [/\bghl\b/i, 'GHL'], [/referr/i, 'Referral'], [/fundly/i, 'Fundly '], [/tycoon/i, 'Tycoon '], [/viper/i, 'Viper Leads'], [/tribolt/i, 'Tribolt Packs'], [/clexi/i, 'Clexi Packs'], [/meridian/i, 'Meridian']];

export function planSource(grid: any[][], sheetId: number, it: Item, stamp?: Stamp): Plan {
  const want = ['BUSINESS NAME', 'LEAD SOURCE', 'DEAL OWNER', 'STATUS', 'FUNDED DATE', 'NOTES'];
  if (want.some((h, i) => String(grid[0]?.[i] ?? '').trim().toUpperCase() !== h)) return { action: 'review', why: 'The Funded By Source columns were moved or renamed' };
  const rows = grid.slice(1).map((r, i) => ({ row: i + 2, business: String(r?.[0] || '').trim(), source: String(r?.[1] ?? ''), day: parseDay(r?.[4]), lender: String(r?.[5] || '').trim() })).filter((r) => r.business);
  const mine = rows.filter((r) => sameBiz(r.business, it.business));
  if (stamp) {
    if (it.day === stamp.day && sameLender(it.lender, stamp.lender)) return { action: 'same' };
    const old = mine.filter((r) => r.day === stamp.day && sameLender(r.lender, stamp.lender));
    if (mine.some((r) => r.day === it.day && sameLender(r.lender, it.lender))) return { action: 'same' };
    if (old.length !== 1) return { action: 'review', why: 'This funding was edited in the CRM, but its Funding Book row was also changed by hand' };
    return { action: 'update', row: old[0].row, requests: [setCells(sheetId, old[0].row, 4, [toSerial(it.day), it.lender.toUpperCase()])] };
  }
  const close = mine.filter((r) => r.day && near(r.day, it.day));
  if (close.some((r) => !r.lender || !it.lender || sameLender(r.lender, it.lender))) return { action: 'same' };
  if (!rows.length) return { action: 'review', why: 'The Funded By Source tab is empty' };
  const row = rows[rows.length - 1].row + 1;
  const known = mine.map((r) => r.source).filter((s) => s.trim()).pop() || SOURCES.find(([re]) => re.test(it.source))?.[1] || '';
  const status = it.type === 'renewal' ? 'Renewal' : mine.length ? 'Returning Client' : 'New Client';
  const lender = rows.map((r) => r.lender).filter((l) => sameLender(l, it.lender)).pop() || it.lender.toUpperCase();
  const values = [it.business.trim(), known, first(it.rep), status, toSerial(it.day), lender];
  return { action: 'add', row, values, requests: [insertRow(sheetId, row), setCells(sheetId, row, 0, values)] };
}
