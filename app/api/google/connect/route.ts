import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { authUrl, fail, googleConfig, globalContext } from '@/lib/google/server';

// Starts "Connect Google": sends the owner to Google's consent screen (read-only Sheets + Gmail).
export async function GET(req: NextRequest) {
  try {
    await globalContext();
    const c = googleConfig();
    if (!c.ok) return NextResponse.redirect(new URL(`/google?error=${encodeURIComponent('Google is not set up on the server yet (missing ' + c.missing.join(', ') + ').')}`, req.url));
    const state = randomBytes(24).toString('base64url');
    const res = NextResponse.redirect(authUrl(req.nextUrl.origin, state));
    res.cookies.set('g_oauth_state', state, { httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: '/auth/google', maxAge: 600 });
    return res;
  } catch (e) { return fail(e); }
}
