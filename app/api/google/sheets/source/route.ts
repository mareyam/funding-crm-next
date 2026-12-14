import { fail, HttpError, ownerContext, spreadsheetId } from '@/lib/google/server';
import { FIELDS, type Kind } from '@/lib/google/mapping';

// Save (or remove) a sheet to import, with its column mapping.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const b = await req.json().catch(() => ({}));
    if (b.remove) {
      const { error } = await ctx.sb.from('sheet_sources').delete().eq('id', String(b.remove)).eq('workspace_id', ctx.ws);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }
    const kind: Kind = b.kind === 'lenders' ? 'lenders' : 'submissions';
    const allowed = new Set(FIELDS[kind].map((f) => f.key));
    const mapping: Record<string, string> = {};
    for (const [k, v] of Object.entries(b.mapping || {})) if (allowed.has(k) && typeof v === 'string' && v) mapping[k] = v.slice(0, 200);
    const need = kind === 'lenders' ? 'name' : 'business';
    if (!mapping[need]) throw new HttpError(400, kind === 'lenders' ? 'Choose the column with the lender name.' : 'Choose the column with the business name.');
    if (!b.sheetName) throw new HttpError(400, 'Choose a tab.');
    const row = { workspace_id: ctx.ws, spreadsheet_id: spreadsheetId(b.link || b.spreadsheetId), spreadsheet_title: String(b.title || '').slice(0, 300),
      sheet_name: String(b.sheetName).slice(0, 200), kind, header_row: Math.min(50, Math.max(1, parseInt(b.headerRow, 10) || 1)), mapping };
    const { data, error } = await ctx.sb.from('sheet_sources').upsert(row, { onConflict: 'workspace_id,spreadsheet_id,sheet_name' }).select('*').single();
    if (error) throw new Error(error.message);
    return Response.json({ source: data });
  } catch (e) { return fail(e); }
}
