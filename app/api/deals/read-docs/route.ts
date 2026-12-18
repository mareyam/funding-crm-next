/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { adminClient } from '@/lib/google/background';
import { processJotform } from '@/lib/google/jotformProcess';
import { claudeConfigured } from '@/lib/claude/server';
import { BUCKET } from '@/lib/crm/bucket';

export const maxDuration = 300;

// Files added in the CRM (merchant upload page or the Documents tab) are only stored. This reads them with Claude,
// the same way an emailed application is read: fills the Overview numbers, underwriting verdict, stage, lender match
// and the document check. The stored files are not copied again. Any team member who can see the deal may run it
// (checked with their own login); the work itself runs on the server.
export async function POST(req: Request) {
  try {
    const sb: any = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const { data: me } = await sb.from('members').select('id, workspace_id').eq('user_id', user.id).eq('active', true).limit(1).maybeSingle();
    if (!me) return Response.json({ error: 'This account is not part of a workspace.' }, { status: 403 });
    if (!claudeConfigured()) return Response.json({ error: 'Claude is not set up on the server.' }, { status: 503 });
    const b = await req.json().catch(() => ({}));
    const code = String(b.deal || '');
    const { data: deal } = await sb.from('deals').select('id, code, business').eq('workspace_id', me.workspace_id).eq('code', code).maybeSingle();
    if (!deal) return Response.json({ error: `Deal ${code} not found.` }, { status: 404 });
    const { data: docs } = await sb.from('documents').select('doc_key, file_name, storage_path, mime_type, size_bytes').eq('deal_id', deal.id).not('storage_path', 'is', null);
    const files = (docs || []).filter((d: any) => /pdf|image\//i.test(d.mime_type || '') || /\.(pdf|png|jpe?g|webp)$/i.test(d.file_name || ''));
    if (!files.length) return Response.json({ ok: true, note: 'No stored PDFs or pictures on this deal yet.' });
    const adm: any = adminClient();
    const byName = new Map(files.map((d: any) => [d.file_name || d.doc_key, d]));
    const res = await processJotform(adm, me.workspace_id, me.id, async (f) => {
      const d: any = byName.get(f.name); if (!d) return { error: 'not found' };
      const { data, error } = await adm.storage.from(BUCKET).download(d.storage_path);
      if (error || !data) return { error: error?.message || 'download failed' };
      return { data: Buffer.from(await data.arrayBuffer()), mime: d.mime_type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'application/octet-stream') };
    }, { id: `up-${deal.code}-${Date.now()}`, subject: `Files added in the CRM: ${deal.business}`, from: '', date: Date.now(), text: `Documents uploaded in the CRM for ${deal.business}.`,
      files: files.map((d: any) => ({ name: d.file_name || d.doc_key, mime: d.mime_type || 'application/pdf', size: d.size_bytes || 0, attachmentId: d.doc_key })), submissionId: '' },
    `UP-${deal.code}`, true, deal.id, false, true);
    return Response.json({ ok: true, result: res });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
