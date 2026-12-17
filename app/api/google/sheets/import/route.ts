import { accessToken, fail, requireReady, google, HttpError, ownerContext } from '@/lib/google/server';
import { runImport, type Source } from '@/lib/google/importer';

export const maxDuration = 120;

// Import one saved sheet now. Re-running is safe: unchanged rows are skipped.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    const { sourceId } = await req.json().catch(() => ({}));
    const { data: src } = await ctx.sb.from('sheet_sources').select('*').eq('id', String(sourceId || '')).eq('workspace_id', ctx.ws).maybeSingle();
    if (!src) throw new HttpError(404, 'That sheet is not saved any more.');
    // Gmail is the only source of submission statuses (user, 12/18): submission sheets are never imported
    if ((src as any).kind !== 'lenders') throw new HttpError(410, 'Submission sheets are no longer imported. Lender statuses come from Gmail only.');
    const { token } = await accessToken(ctx);
    const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${src.spreadsheet_id}/values/${encodeURIComponent(`'${src.sheet_name.replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
    const result = await runImport(ctx.sb, ctx.ws, ctx.memberId, src as Source, v.values || []);
    const summary = { ...result, errors: result.errors.slice(0, 200), errorCount: result.errors.length };
    await ctx.sb.from('sheet_sources').update({ last_import_at: result.at, last_result: summary }).eq('id', src.id);
    return Response.json({ result: summary });
  } catch (e) { return fail(e); }
}
