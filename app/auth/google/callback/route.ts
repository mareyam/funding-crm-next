import { NextResponse, type NextRequest } from 'next/server';
import { encrypt, exchangeCode, googleConfig, globalContext, SCOPES } from '@/lib/google/server';

// Google sends the owner back here. Check the state, swap the code for tokens, keep only the
// refresh token (encrypted), and mark the email inbox as connected.
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/google?${q}`, req.url));
    res.cookies.delete({ name: 'g_oauth_state', path: '/auth/google' });
    return res;
  };
  try {
    const p = req.nextUrl.searchParams;
    if (p.get('error')) return back(`error=${encodeURIComponent(p.get('error') === 'access_denied' ? 'You cancelled the Google connection.' : 'Google returned: ' + p.get('error'))}`);
    const state = req.cookies.get('g_oauth_state')?.value;
    if (!state || state !== p.get('state')) return back(`error=${encodeURIComponent('The Google sign-in link expired or was not started here. Try again.')}`);
    const ctx = await globalContext();
    const c = googleConfig();
    if (!c.ok || !c.key) return back(`error=${encodeURIComponent('Google is not set up on the server yet.')}`);
    const t = await exchangeCode(p.get('code') || '', req.nextUrl.origin);
    const granted = (t.scope || '').split(' ');
    const missing = SCOPES.filter((s) => s.startsWith('https://') && !granted.includes(s));
    if (missing.length) return back(`error=${encodeURIComponent('Please tick both boxes (Sheets and Gmail) on the Google screen and try again.')}`);
    if (!t.refresh_token) return back(`error=${encodeURIComponent('Google did not give a lasting connection. Remove this app at myaccount.google.com/permissions, then connect again.')}`);
    let email = '';
    try { email = JSON.parse(Buffer.from((t.id_token || '').split('.')[1] || '', 'base64url').toString()).email || ''; } catch { /* no id token */ }
    const { error } = await ctx.sb.from('google_connections').upsert({
      workspace_id: ctx.ws, user_id: ctx.user.id, google_email: email, scopes: granted, refresh_token_enc: encrypt(t.refresh_token, c.key),
    }, { onConflict: 'workspace_id,user_id' });
    if (error) return back(`error=${encodeURIComponent('Could not save the connection: ' + error.message)}`);
    await ctx.sb.from('integrations').upsert({ workspace_id: ctx.ws, key: 'email', connected: true }, { onConflict: 'workspace_id,key' });
    return back('connected=1');
  } catch (e) {
    return back(`error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
  }
}
