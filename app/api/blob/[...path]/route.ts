import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { BUCKET } from '@/lib/crm/bucket';

// Opens a stored deal document. Runs as the signed-in user, so Storage rules decide access:
// the file opens only if the user can see its deal. Serves a short-lived signed link.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const name = path.map(decodeURIComponent).join('/');
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return new NextResponse('Sign in to open this file.', { status: 401 });
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(name, 60);
  if (error || !data) return new NextResponse('File not found, or you do not have access to it.', { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { 'Cache-Control': 'private, no-store' } });
}
