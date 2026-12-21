import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET } from '@/lib/crm/bucket';
import { MAIL_FROM, MAIL_TEST, OUT_HEADERS, directOn, sendMime, withAutoCc } from './outbox';
import { mimeBody, submissionEmail, type EmailSpec } from '@/lib/email/template';

// Lender submissions ("Email to lenders"): one email per lender with the deal's stored documents attached,
// SENT straight away from info@ with Maryam in BCC (user's choice 12/17) once the 'mail_direct' switch is on
// (outbox.ts); until then, and for a lender with no email address, a Gmail draft as before.
type Sb = SupabaseClient<any>;

export const canDraft = (scopes: string[] | null | undefined) => (scopes || []).includes('https://www.googleapis.com/auth/gmail.compose');

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
// Branded HTML email (lib/email/template.ts, user 12/19) with the deal's documents attached as before.
function mime(to: string, subject: string, spec: EmailSpec, files: { name: string; type: string; data: Buffer }[], test = false) {
  return (test ? `From: Allstate Fund Pros <${MAIL_FROM}>\r\n` : OUT_HEADERS) + (to ? `To: ${to}\r\n` : '') + `Subject: =?UTF-8?B?${b64(subject)}?=\r\n` + mimeBody(spec, files);
}

export type DraftResult = { lender: string; name: string; to: string; ok: boolean; sent?: boolean; messageId?: string; draftId?: string; error?: string };

/** One Gmail draft per lender for this deal (deal and lenders by their CRM codes, e.g. D-1044 and LNx0imte). */
// test = true: ONE email, exactly as the first picked lender would get it (files attached), sent only to Maryam
// (MAIL_TEST), no BCC, subject starts with [TEST]. Nothing is recorded on the deal.
export async function makeDrafts(sb: Sb, ws: string, token: string, me: string, dealCode: string, lenderCodes: string[], test = false) {
  const { data: d, error } = await sb.from('deals').select('*').eq('workspace_id', ws).eq('code', dealCode).maybeSingle();
  if (error || !d) throw new Error(`Deal ${dealCode} was not found.`);
  const { data: ls } = await sb.from('lenders').select('code, name, contact, email').eq('workspace_id', ws).in('code', lenderCodes);
    // the deal's stored documents, up to 24 MB in all (Gmail's limit is 25 MB)
  const { data: docs } = await sb.from('documents').select('doc_key, file_name, storage_path, mime_type, size_bytes').eq('deal_id', (d as any).id).not('storage_path', 'is', null);
  const files: { name: string; type: string; data: Buffer }[] = [];
  const skipped: string[] = [];
  let size = 0;
  for (const doc of (docs || []) as any[]) {
    const dl = await sb.storage.from(BUCKET).download(doc.storage_path);
    if (dl.error || !dl.data) { skipped.push(`${doc.file_name || doc.doc_key}: could not be read`); continue; }
    const data = Buffer.from(await dl.data.arrayBuffer());
    size += data.length;
    files.push({ name: doc.file_name || `${doc.doc_key}.pdf`, type: doc.mime_type || 'application/pdf', data });
  }
  if (size > 24e6) {
    const over: string[] = [];
    let running = 0;
    for (const f of files) { running += f.data.length; if (running > 24e6) over.push(f.name); }
    return { deal: dealCode, business: (d as any).business, direct: false, files: files.map((f) => f.name), skipped,
      oversize: true, oversizeFiles: over, totalMB: Math.round(size / 1e6),
      drafts: [{ lender: '', name: '', to: '', ok: false, error: `Total attachments are ${Math.round(size / 1e6)} MB (limit 24 MB). These files do not fit: ${over.join(', ')}` }] };
  }
  const direct = await directOn(sb, ws);
  const out: DraftResult[] = [];
  for (const code of lenderCodes) {
    const l = ((ls || []) as any[]).find((x) => x.code === code);
    if (!l) { out.push({ lender: code, name: code, to: '', ok: false, error: 'lender not found' }); continue; }
    if (test) {
      const { subject, spec } = submissionEmail(d, l, ((docs || []) as any[]).filter((x) => files.some((f) => f.name === (x.file_name || `${x.doc_key}.pdf`))));
      try { const s = await sendMime(token, mime(MAIL_TEST, '[TEST] ' + subject, spec, files, true)); out.push({ lender: code, name: l.name, to: MAIL_TEST, ok: true, sent: true, messageId: s.id }); }
      catch (e) { out.push({ lender: code, name: l.name, to: MAIL_TEST, ok: false, error: (e as Error).message }); }
      break;
    }
    const to = String(l.email || '').trim();
    try {
      const { subject, spec } = submissionEmail(d, l, ((docs || []) as any[]).filter((x) => files.some((f) => f.name === (x.file_name || `${x.doc_key}.pdf`))));
      const raw = mime(to, subject, spec, files);
      if (to && direct) { const s = await sendMime(token, raw); out.push({ lender: code, name: l.name, to, ok: true, sent: true, messageId: s.id }); continue; }
      const r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/drafts?uploadType=media', {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'message/rfc822' }, body: withAutoCc(raw), signal: AbortSignal.timeout(120_000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message || r.statusText);
      out.push({ lender: code, name: l.name, to, ok: true, draftId: j.id });
    } catch (e) { out.push({ lender: code, name: l.name, to, ok: false, error: (e as Error).message }); }
  }
  return { deal: dealCode, business: (d as any).business, direct, files: files.map((f) => f.name), skipped, drafts: out };
}
