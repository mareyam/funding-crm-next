import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { canWrite } from '@/lib/crm/access';
import { devNoAuth } from '@/lib/devNoAuth';
import { askJson, ClaudeError, type Img } from '@/lib/claude/server';

// Server side of "Read documents with Claude": the browser sends the document text (and page
// pictures for scanned PDFs); Claude returns the underwriting numbers as JSON.
export const maxDuration = 300;
const fail = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });

export async function POST(req: NextRequest) {
  if (!devNoAuth()) {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return fail('not_granted', 'Sign in to use Claude.', 401);
    const { data: m } = await sb.from('members').select('id, access' as 'id').eq('user_id', user.id).eq('active', true).maybeSingle();
    if (!canWrite(m as { access?: string } | null)) return fail('not_granted', 'Your role cannot use Claude.', 403);
  }
  let body: { prompt?: string; images?: Img[] };
  try { body = await req.json(); } catch { return fail('bad_request', 'Bad request.', 400); }
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt || prompt.length > 400_000) return fail('bad_request', 'Nothing to read, or too much text.', 400);
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 20)
    .filter((i) => i && typeof i.data === 'string' && ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(i.media_type));
  try { return NextResponse.json({ result: await askJson(prompt, images, [], 'docs') }); }
  catch (e) { const c = e as ClaudeError; return fail(c.code || 'api_error', c.message, c.status || 502); }
}
