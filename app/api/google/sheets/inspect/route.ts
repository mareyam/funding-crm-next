import { accessToken, fail, google, HttpError, ownerContext, spreadsheetId } from '@/lib/google/server';
import { autoMap, FIELDS, groupDeals, isBlockLayout, isTransposedLenders, transposeLenders, parseBlockSubmissions, toRows, type Kind } from '@/lib/google/mapping';

// Look at a spreadsheet before importing: its tabs, and for one tab its headers, a few sample rows
// and a suggested column mapping.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const body = await req.json().catch(() => ({}));
    const id = spreadsheetId(body.link);
    const kind: Kind = body.kind === 'lenders' ? 'lenders' : 'submissions';
    const headerRow = Math.min(50, Math.max(1, parseInt(body.headerRow, 10) || 1));
    const { token } = await accessToken(ctx);
    const meta = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(title,gridProperties.rowCount)`);
    const tabs = (meta.sheets || []).map((s: { properties: { title: string; gridProperties?: { rowCount?: number } } }) => ({ title: s.properties.title, rows: s.properties.gridProperties?.rowCount ?? 0 }));
    const tab = body.sheetName && tabs.some((t: { title: string }) => t.title === body.sheetName) ? body.sheetName : tabs[0]?.title;
    if (!tab) throw new HttpError(400, 'This spreadsheet has no tabs.');
    const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:AZ${headerRow + 5}`)}?valueRenderOption=FORMATTED_VALUE`);
    let lgrid: string[][] | null = null;
    if (kind === 'lenders') {
      const all = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:CZ200`)}?valueRenderOption=FORMATTED_VALUE`);
      if (isTransposedLenders(all.values || [])) lgrid = transposeLenders(all.values || []);
    }
    const { headers, rows } = toRows(lgrid || v.values || [], lgrid ? 1 : headerRow);
    const suggested = autoMap(kind, headers);
    // Block layout (one deal per block of rows): read the whole tab and show what an import would create.
    let blocks: null | { deals: number; submissions: number; skipped: number; first: { business: string; agent: string | null; email: string | null; lenders: string[] }[] } = null;
    if (kind === 'submissions' && isBlockLayout(rows)) {
      const all = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:AZ5000`)}?valueRenderOption=FORMATTED_VALUE`);
      const full = toRows(all.values || [], headerRow).rows;
      const { ok, errors } = parseBlockSubmissions(full);
      const deals = groupDeals(ok);
      blocks = { deals: deals.length, submissions: ok.filter((r) => r.lender).length, skipped: errors.length,
        first: deals.slice(0, 5).map((d) => ({ business: d.business, agent: d.agent, email: d.contactEmail, lenders: d.rows.filter((r) => r.lender).map((r) => `${r.lender} (${r.status})`) })) };
      const deal = headers.find((h) => /^DEAL/i.test(h));
      if (deal) suggested.business = deal;
    }
    return Response.json({
      spreadsheetId: id, title: meta.properties?.title || '', tabs, sheetName: tab, headerRow, kind,
      headers: headers.filter(Boolean), sample: rows.slice(0, 3).map((r) => r.cells), suggested, sideways: lgrid ? rows.length : 0, fields: FIELDS[kind], blocks,
    });
  } catch (e) { return fail(e); }
}
