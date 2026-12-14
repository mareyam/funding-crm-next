import { accessToken, fail, google, HttpError, ownerContext, spreadsheetId } from '@/lib/google/server';
import { autoMap, FIELDS, toRows, type Kind } from '@/lib/google/mapping';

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
    const { headers, rows } = toRows(v.values || [], headerRow);
    return Response.json({
      spreadsheetId: id, title: meta.properties?.title || '', tabs, sheetName: tab, headerRow, kind,
      headers: headers.filter(Boolean), sample: rows.slice(0, 3).map((r) => r.cells), suggested: autoMap(kind, headers), fields: FIELDS[kind],
    });
  } catch (e) { return fail(e); }
}
