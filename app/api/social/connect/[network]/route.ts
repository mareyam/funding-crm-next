import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { canSettings } from '@/lib/crm/access';
import { requireAccess } from '@/lib/crm/serverAccess';
import { fail, HttpError } from '@/lib/google/server';
import { authUrl } from '@/lib/social/api';
import { keysOf, seal } from '@/lib/social/engine';
import { isNetwork, NETWORKS } from '@/lib/social/networks';

// Starts "Connect": sends the person to the network's own sign-in screen. The CRM never sees their password.
export async function GET(req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  try {
    await requireAccess(canSettings, 'Only an admin can connect accounts.');
    const { network: n } = await params; if (!isNetwork(n)) throw new HttpError(404, 'Unknown network.');
    const k = keysOf(n);
    if (!k) return NextResponse.redirect(new URL(`/social-media?tab=settings&error=${encodeURIComponent(`${NETWORKS[n].name} is not set up on the server yet.`)}`, req.url));
    seal('check'); // stops here if tokens could not be stored safely
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    const res = NextResponse.redirect(authUrl(n, k, `${req.nextUrl.origin}/auth/social/${n}/callback`, state, createHash('sha256').update(verifier).digest('base64url')));
    res.cookies.set('soc_oauth', `${n}.${state}.${verifier}`, { httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: '/auth/social', maxAge: 900 });
    return res;
  } catch (e) { return fail(e); }
}
