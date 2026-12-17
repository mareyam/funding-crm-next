/* eslint-disable @typescript-eslint/no-explicit-any */
import { fail, google, HttpError, ownerContext, requireReady, spreadsheetId, workspaceToken } from '@/lib/google/server';
import { adminClient, sheetWatchJob } from '@/lib/google/background';
import { runImport, type Source } from '@/lib/google/importer';
import { autoMap, isTransposedLenders, transposeLenders } from '@/lib/google/mapping';

export const maxDuration = 120;

// Lender criteria sheet (LENDER CRITERIA 2.0) → CRM lenders. Read only: the CRM never writes to the sheet,
// and lenders are matched by name; nothing is ever deleted.
//   dry-run: show what an import would add or change, field by field. Writes nothing.
//   enable:  save the sheet as a synced source, import it now, and ask Google Drive to tell the CRM whenever it changes.
//   status:  is it on, and the last result.
const DEFAULT_SHEET = '13nZ1uLf1oo0uAArzj4cTGrrTihSwNBJNti-BjyX76uA';

// contact names in the sheet are free text ("ISO Rep: …", "Business Name"): too unreliable to copy, so not synced
const noContact = (m: Record<string, string>) => { const { contact: _c, ...rest } = m; void _c; return rest; };

async function readSheet(token: string, id: string, gid: number) {
  const meta = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(sheetId,title)`);
  const tab = (meta.sheets || []).map((s: any) => s.properties).find((p: any) => p.sheetId === gid) || meta.sheets?.[0]?.properties;
  if (!tab) throw new HttpError(404, 'That sheet has no tabs.');
  const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${String(tab.title).replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
  const values: string[][] = v.values || [];
  if (!isTransposedLenders(values)) throw new HttpError(400, 'This does not look like the lender criteria sheet (lender names across row 1).');
  return { title: String(meta.properties?.title || ''), tab: String(tab.title), values, mapping: noContact(autoMap('lenders', transposeLenders(values)[0])) };
}

export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    const b = await req.json().catch(() => ({}));
    const id = spreadsheetId(String(b.link || DEFAULT_SHEET)), gid = Number.isFinite(+b.gid) ? +b.gid : 0;
    if (b.action === 'status') {
      const { data } = await ctx.sb.from('sheet_sources').select('id, spreadsheet_title, sheet_name, last_import_at, last_result').eq('workspace_id', ctx.ws).eq('kind', 'lenders');
      return Response.json({ on: !!data?.length, sources: data || [] });
    }
    const admin = adminClient();
    if (!admin) throw new HttpError(503, 'Server key missing.');
    const { token } = await workspaceToken(admin, ctx.ws);
    const sh = await readSheet(token, id, gid);
    const src: Source = { id: 'dry-run', spreadsheet_id: id, spreadsheet_title: sh.title, sheet_name: sh.tab, kind: 'lenders', header_row: 1, mapping: sh.mapping };
    if (b.action === 'dry-run') {
      const r = await runImport(ctx.sb as any, ctx.ws, ctx.memberId, src, sh.values, { dryRun: true });
      const { data: names } = await ctx.sb.from('lenders').select('name').eq('workspace_id', ctx.ws);
      return Response.json({ sheet: `${sh.title} / ${sh.tab}`, mapping: sh.mapping, result: r, crmNames: (names || []).map((x: any) => x.name).sort() });
    }
    if (b.action === 'enable') {
      const { data: saved, error } = await ctx.sb.from('sheet_sources').upsert({ workspace_id: ctx.ws, spreadsheet_id: id, spreadsheet_title: sh.title, sheet_name: sh.tab, kind: 'lenders', header_row: 1, mapping: sh.mapping },
        { onConflict: 'workspace_id,spreadsheet_id,sheet_name' }).select('*').single();
      if (error) throw new Error(error.message);
      const r = await runImport(ctx.sb as any, ctx.ws, ctx.memberId, saved as Source, sh.values);
      const summary = { ...r, errors: r.errors.slice(0, 200), errorCount: r.errors.length };
      await ctx.sb.from('sheet_sources').update({ last_import_at: r.at, last_result: summary }).eq('id', saved.id);
      const alert = await sheetWatchJob(admin, ctx.ws, new URL(req.url).origin).catch((e) => ({ error: (e as Error).message }));
      return Response.json({ on: true, result: summary, alert });
    }
    throw new HttpError(400, 'Unknown action.');
  } catch (e) { return fail(e); }
}
