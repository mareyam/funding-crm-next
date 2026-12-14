import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Clears a session the server no longer accepts (for example the account was deleted), then goes to login.
// Without this, the proxy (which only checks the token's signature) and the server (which checks the
// account) disagree and bounce the visitor between / and /login forever.
export async function GET(req: NextRequest) {
  const sb = await createClient();
  await sb.auth.signOut({ scope: 'local' });
  const res = NextResponse.redirect(new URL('/login', req.url));
  for (const c of req.cookies.getAll()) if (c.name.startsWith('sb-') && c.name.includes('-auth-token')) res.cookies.delete(c.name);
  return res;
}
