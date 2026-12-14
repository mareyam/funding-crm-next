import { fail, googleConfig, ownerContext } from '@/lib/google/server';

// What the Google page shows: server setup, the connection (never the token), saved sheets.
export async function GET() {
  try {
    const ctx = await ownerContext();
    const c = googleConfig();
    const [{ data: conn }, { data: sources }] = await Promise.all([
      ctx.sb.from('google_connections').select('google_email, scopes, gmail_last_sync_at, gmail_result, created_at').eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id).maybeSingle(),
      ctx.sb.from('sheet_sources').select('*').eq('workspace_id', ctx.ws).order('created_at'),
    ]);
    return Response.json({ configured: c.ok, missing: c.missing, connection: conn, sources: sources || [] });
  } catch (e) { return fail(e); }
}
