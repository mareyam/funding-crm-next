import { createClient } from '@supabase/supabase-js';
import { submission } from '@/lib/jotform/api';

export const maxDuration = 60;

// Jotform calls this the moment a form is submitted. The secret in the URL proves it is our hook;
// the submission itself is fetched from the Jotform API, so nothing in the request body is trusted.
export async function POST(req: Request) {
  const secret = new URL(req.url).searchParams.get('secret') || '';
  if (!process.env.JOTFORM_WEBHOOK_SECRET || secret !== process.env.JOTFORM_WEBHOOK_SECRET) return new Response('not allowed', { status: 403 });
  let id = '';
  try { const f = await req.formData(); id = String(f.get('submissionID') || ''); } catch { /* not form data */ }
  if (!/^\d{10,25}$/.test(id)) return new Response('no submission id', { status: 400 });
  try {
    const row = await submission(id);
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { error } = await sb.rpc('jotform_ingest', { p_secret: secret, p_row: row });
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  } catch (e) { return new Response((e as Error).message, { status: 502 }); }
}
