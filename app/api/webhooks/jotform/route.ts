import { after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { submission } from '@/lib/jotform/api';
import { adminClient, jotformJob, markHook } from '@/lib/google/background';

export const maxDuration = 300;

// Jotform calls this the moment a form is submitted. The secret in the URL proves it is our hook;
// the submission itself is fetched from the Jotform API, so nothing in the request body is trusted.
// After saving it, the form is processed right away (deal, statements, lender match) in the background.
export async function POST(req: Request) {
  const secret = new URL(req.url).searchParams.get('secret') || '';
  if (!process.env.JOTFORM_WEBHOOK_SECRET || secret !== process.env.JOTFORM_WEBHOOK_SECRET) return new Response('not allowed', { status: 403 });
  let id = '';
  try { const f = await req.formData(); id = String(f.get('submissionID') || ''); } catch { /* not form data */ }
  if (!/^\d{10,25}$/.test(id)) return new Response('no submission id', { status: 400 });
  try {
    const row = await submission(id);
    const admin = adminClient();
    if (admin) {
      const { data: ws } = await admin.from('workspaces').select('id').order('created_at').limit(1).single();
      const { error } = await admin.from('jotform_submissions').upsert({
        workspace_id: ws.id, submission_id: row.submission_id, form_id: row.form_id, form_title: row.form_title || '', submitted_at: row.submitted_at,
        business: row.business || '', contact_name: row.contact_name || '', email: row.email || '', phone: row.phone || '', answers: row.answers || [], files: row.files || [], via: 'webhook',
      }, { onConflict: 'workspace_id,submission_id', ignoreDuplicates: false });
      if (error) throw new Error(error.message);
      await markHook(admin, ws.id, 'jotform');
      after(async () => { try { await jotformJob(admin, ws.id); } catch (e) { console.error('[jotform hook]', (e as Error).message); } });
    } else {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
      const { error } = await sb.rpc('jotform_ingest', { p_secret: secret, p_row: row });
      if (error) throw new Error(error.message);
    }
    return Response.json({ ok: true });
  } catch (e) { return new Response((e as Error).message, { status: 502 }); }
}
