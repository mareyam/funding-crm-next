import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { devNoAuth } from '@/lib/devNoAuth';

// Runs before every page: keeps the Supabase session fresh and sends signed-out visitors to /login.
const PUBLIC = ['/login', '/signup', '/reset-password', '/auth', '/privacy', '/terms', '/api/webhooks/jotform', '/api/webhooks/gmail', '/api/webhooks/sheets', '/api/cron/daily','/api/cron/hourly', '/api/cron/social']; // hooks check their own secret; the daily timer checks CRON_SECRET when set

export async function proxy(req: NextRequest) {
  if (devNoAuth()) return NextResponse.next({ request: req }); // TEMPORARY: login switched off locally
  const url = req.nextUrl;

  // Email links can fall back to the site root with ?code=...; finish them in the callback.
  if (url.searchParams.has('code') && !url.pathname.startsWith('/auth')) {
    const to = new URL('/auth/callback', req.url);
    to.searchParams.set('code', url.searchParams.get('code')!);
    to.searchParams.set('next', url.pathname);
    return NextResponse.redirect(to);
  }

  const isPublicPage = PUBLIC.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'));
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    // Settings missing on this server: keep public pages up and say plainly what is wrong.
    if (url.pathname === '/privacy' || url.pathname === '/terms') return NextResponse.next({ request: req });
    return new NextResponse('Allstate Fund Pros CRM is not set up on this server yet: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are missing. Add them in the hosting settings and redeploy.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );
  // getClaims verifies the token signature; do not trust an unverified session here.
  let data: Awaited<ReturnType<typeof sb.auth.getClaims>>['data'] = null;
  try { ({ data } = await sb.auth.getClaims()); } catch { /* treat as signed out */ }
  const signedIn = !!data?.claims?.sub;
  const isPublic = isPublicPage;

  if (!signedIn && url.pathname.startsWith('/api/') && !isPublic) {
    return NextResponse.json({ error: 'Please log in again.' }, { status: 401 });
  }
  if (!signedIn && !isPublic) {
    const to = new URL('/login', req.url);
    if (url.pathname !== '/') to.searchParams.set('next', url.pathname + url.search);
    return copyCookies(res, NextResponse.redirect(to));
  }
  if (signedIn && (url.pathname === '/login' || url.pathname === '/signup')) {
    return copyCookies(res, NextResponse.redirect(new URL('/', req.url)));
  }
  return res;
}

function copyCookies(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  return to;
}

export const config = {
  // everything except Next internals, the legacy engine files and static assets
  matcher: ['/((?!_next/static|_next/image|legacy/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|css|map)$).*)'],
};
