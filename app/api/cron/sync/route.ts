/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@supabase/supabase-js';
import { google, workspaceToken } from '@/lib/google/server';
import { processInbox } from '@/lib/google/gmailProcess';
import { runImport, type Source } from '@/lib/google/importer';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Background refresh with no browser open: a database timer calls this every 5 minutes.
// For each workspace with Google connected it reads new Gmail (update-only rules apply) and re-imports
// the saved submission sheets. Safe to call any time: runs at most once per 4 minutes and every step
// skips what it has already done. Needs SUPABASE_SERVICE_ROLE_KEY on the server.
const GAP = 4 * 60_000;

const nyMidnight = () => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const off = (new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value || 'GMT-5').replace('GMT', '');
  const m = off.match(/^([+-])(\d{1,2})(?::(\d\d))?$/);
  return Date.parse(`${day}T00:00:00${m ? `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}` : '-05:00'}`);
};

async function run() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { status: 503, body: { error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' } };
  const sb = createClient(url, key, { auth: { persistSession: false } }) as any;
  const { data: conns } = await sb.from('google_connections').select('workspace_id');
  const out: any[] = [];
  for (const ws of [...new Set((conns || []).map((c: any) => c.workspace_id))] as string[]) {
    // throttle per workspace through the database, so many callers still mean one run
    const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'background_sync').maybeSingle();
    const last = Date.parse((st?.config as any)?.started_at || '') || 0;
    if (Date.now() - last < GAP) { out.push({ ws, skipped: 'ran less than 4 minutes ago' }); continue; }
    const startedAt = new Date().toISOString();
    await sb.from('integrations').upsert({ workspace_id: ws, key: 'background_sync', connected: true, config: { ...(st?.config || {}), started_at: startedAt } }, { onConflict: 'workspace_id,key' });
    const res: any = { ws };
    try {
      const { token, row } = await workspaceToken(sb, ws);
      const { data: owner } = await sb.from('members').select('id,name').eq('workspace_id', ws).eq('user_id', row.user_id).maybeSingle();
      if (owner && claudeConfigured()) {
        const g = await processInbox(sb, ws, owner.id, token, `${owner.name || ''} <${row.google_email}>`, nyMidnight(), { cap: 40 });
        res.gmail = { checked: g.checked, processed: g.processed, remaining: g.remaining, changes: g.changes.length, errors: g.errors.length };
      }
      const { data: srcs } = await sb.from('sheet_sources').select('*').eq('workspace_id', ws).eq('kind', 'submissions');
      res.sheets = [];
      for (const src of srcs || []) {
        try {
          const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${src.spreadsheet_id}/values/${encodeURIComponent(`'${src.sheet_name.replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
          const r = await runImport(sb, ws, owner?.id, src as Source, v.values || []);
          const summary = { ...r, errors: r.errors.slice(0, 200), errorCount: r.errors.length };
          await sb.from('sheet_sources').update({ last_import_at: r.at, last_result: summary }).eq('id', src.id);
          res.sheets.push({ sheet: src.sheet_name, errors: r.errors.length });
        } catch (e) { res.sheets.push({ sheet: src.sheet_name, error: (e as Error).message }); }
      }
    } catch (e) { res.error = (e as Error).message; }
    await sb.from('integrations').upsert({ workspace_id: ws, key: 'background_sync', connected: true, config: { started_at: startedAt, finished_at: new Date().toISOString(), result: res } }, { onConflict: 'workspace_id,key' });
    out.push(res);
  }
  return { status: 200, body: { ok: true, ran: out } };
}

export async function GET() { const r = await run(); return Response.json(r.body, { status: r.status }); }
export async function POST() { return GET(); }
