import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { devNoAuth } from '@/lib/devNoAuth';

// Runs before every page: keeps the Supabase session fresh and sends signed-out visitors to /login.
const PUBLIC = ['/login', '/signup', '/reset-password', '/auth', '/privacy', '/terms'];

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
  const { data } = await sb.auth.getClaims();
  const signedIn = !!data?.claims?.sub;
  const isPublic = PUBLIC.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'));

  if (!signedIn && url.pathname.startsWith('/api/')) {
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
