/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { workspaceToken } from '@/lib/google/server';
import { subColumns } from '@/lib/crm/subText';

// CRM → "temp sheet for claude" tab of SUBMISSION PAGE 2026, in the same layout as the monthly tab:
// one block per deal (date + business in yellow, deal stage in STATUS), then one row per lender:
// C lender, D where it stands, E the lender's answer / decline reason.
// Writes ONLY to that one tab (found by its id); it never creates, renames or touches any other tab.
// Runs after every Gmail check (instant alerts + hourly), and only writes when something changed.
export const SUB_SHEET = { id: '1xi2AsqbsDSPMYXtz-cB-_ISttGdTE3oriMby0F4MCB4', gid: 760616821, title: 'temp sheet for claude' };

const NY = (ms: number, o: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', ...o });
const mdy = (ms: number) => NY(ms, { month: '2-digit', day: '2-digit', year: '2-digit' }).replace(/\//g, '-');
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

async function call(token: string, url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Sheets said: ${j?.error?.message || r.statusText}`);
  return j;
}

async function inChunks(ids: string[], q: (ids: string[]) => any) {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) { const { data, error } = await q(ids.slice(i, i + 150)); if (error) throw new Error(error.message); out.push(...(data || [])); }
  return { data: out };
}

export async function buildSubmissionRows(sb: any, ws: string, now = Date.now()) {
  const month = NY(now, { year: 'numeric', month: '2-digit' }); // "12/2026"
  const [mm, yyyy] = month.split('/');
  const from = new Date(`${yyyy}-${mm}-01T00:00:00-05:00`).toISOString();
  // read in pages: the database returns at most 1000 rows per call
  const subs: any[] = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await sb.from('submissions').select('id, deal_id, lender_id, status, note, submitted_at, extra').eq('workspace_id', ws).gte('submitted_at', from).order('id').range(at, at + 999);
    if (error) throw new Error('submissions: ' + error.message);
    subs.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const dealIds = [...new Set(subs.map((s: any) => s.deal_id))];
  if (!dealIds.length) return { month: `${mm}/${yyyy}`, rows: [] as string[][], deals: [] as { row: number }[] };
  const [{ data: deals }, { data: lenders }, { data: stages }, { data: members }, { data: funds }] = await Promise.all([
    inChunks(dealIds, (ids) => sb.from('deals').select('id, code, business, stage, owner_id, source, contact_name, contact_phone, contact_email').in('id', ids)),
    sb.from('lenders').select('id, name').eq('workspace_id', ws),
    sb.from('pipeline_stages').select('key, name').eq('workspace_id', ws),
    sb.from('members').select('id, name').eq('workspace_id', ws),
    inChunks(dealIds, (ids) => sb.from('fundings').select('deal_id, amount, lender_id, funded_at').in('deal_id', ids)),
  ]);
  const L = new Map((lenders || []).map((l: any) => [l.id, l.name])), ST = new Map((stages || []).map((s: any) => [s.key, s.name])), M = new Map((members || []).map((m: any) => [m.id, m.name]));
  const byDeal = new Map<string, any[]>();
  for (const s of subs) byDeal.set(s.deal_id, [...(byDeal.get(s.deal_id) || []), s]);
  const first = (d: any) => Math.min(...(byDeal.get(d.id) || []).map((s: any) => Date.parse(s.submitted_at)));
  const order = (deals || []).sort((a: any, b: any) => first(b) - first(a) || String(a.business).localeCompare(b.business));
  const rows: string[][] = [
    ['', '', '', 'Month to Date:', `Deals submitted: ${order.length}`, `Updated ${NY(now, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (NY)`, ''],
    ['DATE', 'DEAL:', '', 'APPROVED', 'DECLINED', 'STATUS', 'FUNDED'],
  ];
  const dealRows: { row: number }[] = [];
  for (const d of order) {
    // one row per lender: when a file went to the same lender again, the newest line is shown
    const newest = new Map<string, any>();
    for (const s of byDeal.get(d.id) || []) { const p = newest.get(s.lender_id); if (!p || Date.parse(s.submitted_at) >= Date.parse(p.submitted_at)) newest.set(s.lender_id, s); }
    const ss = [...newest.values()].sort((a: any, b: any) => (a.extra?.pos ?? 0) - (b.extra?.pos ?? 0) || Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
    const f = (funds || []).filter((x: any) => x.deal_id === d.id);
    const funded = f.map((x: any) => `${money(+x.amount)} ${String(L.get(x.lender_id) || '').toUpperCase()} ${mdy(Date.parse(x.funded_at))}`.trim()).join('\n');
    dealRows.push({ row: rows.length });
    rows.push([mdy(first(d)), String(d.business || '').toUpperCase(), '', '', '', `Stage: ${ST.get(d.stage) || d.stage}`, funded]);
    const side = [String(M.get(d.owner_id) || '').toUpperCase(), d.contact_name, d.contact_phone, d.contact_email, d.source].map((x) => String(x || ''));
    ss.forEach((s: any, i: number) => {
      const { d: dd, e } = subColumns(s.status, s.note, Date.parse(s.submitted_at));
      rows.push([i === 0 ? side[0] : '', side[i + 1] || '', String(L.get(s.lender_id) || 'UNKNOWN LENDER').toUpperCase(), dd, e, i === 0 ? '' : '', '']);
    });
    for (let i = ss.length; i < 4 && side[i + 1]; i++) rows.push(['', side[i + 1], '', '', '', '', '']);
  }
  return { month: `${mm}/${yyyy}`, rows, deals: dealRows };
}

export async function writeSubmissionSheet(sb: any, ws: string, opts: { force?: boolean; dryRun?: boolean } = {}) {
  const { rows, deals, month } = await buildSubmissionRows(sb, ws);
  if (opts.dryRun) return { month, rows: rows.length, deals: deals.length, preview: rows.slice(0, 40) };
  const sig = String(rows.length) + ':' + rows.slice(2).map((r) => r.join('|')).join('\n');
  let h = 0; for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) | 0;
  const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'sub_sheet_out').maybeSingle();
  if (!opts.force && (st?.config as any)?.hash === h) return { skipped: 'no change', deals: deals.length };
  await writeTabRows(sb, ws, rows, deals);
  await sb.from('integrations').upsert({ workspace_id: ws, key: 'sub_sheet_out', connected: true, config: { hash: h, at: new Date().toISOString(), rows: rows.length, deals: deals.length } }, { onConflict: 'workspace_id,key' });
  return { written: rows.length, deals: deals.length, month };
}

/** Clear the "temp sheet for claude" tab and write these rows in the December-tab look. Only that tab is touched. */
export async function writeTabRows(sb: any, ws: string, rows: string[][], deals: { row: number }[], target: { id: string; gid: number; title: string } = SUB_SHEET) {
  const { token } = await workspaceToken(sb, ws);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${target.id}`;
  const meta = await call(token, `${base}?fields=sheets.properties(sheetId,title)`, 'GET');
  const tab = (meta.sheets || []).map((s: any) => s.properties).find((p: any) => p.sheetId === target.gid);
  if (!tab) throw new Error(`The "${target.title}" tab is missing; nothing written.`);
  const range = encodeURIComponent(`'${String(tab.title).replace(/'/g, "''")}'`);
  await call(token, `${base}/values/${range}:clear`, 'POST', {});
  await call(token, `${base}/values/${range}?valueInputOption=RAW`, 'PUT', { values: rows });
  // look like the monthly tab: yellow header and deal rows, colored APPROVED / DECLINED / FUNDED headers, wrapped text
  const sid = tab.sheetId, n = Math.max(rows.length, 3);
  const rgb = (r: number, g: number, b: number) => ({ red: r / 255, green: g / 255, blue: b / 255 });
  const fill = (r0: number, r1: number, c0: number, c1: number, color: any, bold = true) => ({ repeatCell: { range: { sheetId: sid, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 }, cell: { userEnteredFormat: { backgroundColor: color, textFormat: { bold } } }, fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat.bold' } });
  const Y = rgb(255, 255, 0);
  const reqs: any[] = [
    { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: n + 50, startColumnIndex: 0, endColumnIndex: 7 }, cell: { userEnteredFormat: { backgroundColor: rgb(255, 255, 255), textFormat: { bold: false, fontSize: 10 }, wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)' } },
    fill(0, 1, 0, 7, Y), fill(1, 2, 0, 3, Y), fill(1, 2, 3, 4, rgb(246, 178, 107)), fill(1, 2, 4, 5, rgb(234, 67, 53)), fill(1, 2, 5, 6, Y), fill(1, 2, 6, 7, rgb(0, 255, 0)),
    ...deals.map((d) => fill(d.row, d.row + 1, 0, 3, Y)),
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 7 }, properties: { pixelSize: 200 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 3, endIndex: 5 }, properties: { pixelSize: 340 }, fields: 'pixelSize' } },
    { updateSheetProperties: { properties: { sheetId: sid, gridProperties: { frozenRowCount: 2 } }, fields: 'gridProperties.frozenRowCount' } },
  ];
  await call(token, `${base}:batchUpdate`, 'POST', { requests: reqs });
}
