import { decrypt, fail, googleConfig, globalContext } from '@/lib/google/server';

// Disconnect: ask Google to revoke access, then delete the saved connection.
export async function POST() {
  try {
    const ctx = await globalContext();
    const c = googleConfig();
    const { data: row } = await ctx.sb.from('google_connections').select('refresh_token_enc').eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id).maybeSingle();
    let revoked = false;
    if (row && c.key) {
      try {
        const r = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: decrypt(row.refresh_token_enc, c.key) }) });
        revoked = r.ok;
      } catch { /* still delete locally */ }
    }
    const { error } = await ctx.sb.from('google_connections').delete().eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id);
    if (error) throw new Error(error.message);
    await ctx.sb.from('integrations').upsert({ workspace_id: ctx.ws, key: 'email', connected: false }, { onConflict: 'workspace_id,key' });
    return Response.json({ ok: true, revoked });
  } catch (e) { return fail(e); }
}
