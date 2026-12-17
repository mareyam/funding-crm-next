import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET } from '@/lib/crm/bucket';
import { OUT_HEADERS, directOn, sendMime } from './outbox';

// Lender submissions ("Email to lenders"): one email per lender with the deal's stored documents attached,
// SENT straight away from info@ with Maryam in BCC (user's choice 12/17) once the 'mail_direct' switch is on
// (outbox.ts); until then, and for a lender with no email address, a Gmail draft as before.
type Sb = SupabaseClient<any>;

export const canDraft = (scopes: string[] | null | undefined) => (scopes || []).includes('https://www.googleapis.com/auth/gmail.compose');

const SUBJ = 'New submission: {business} - {amount}';
const BODY = 'Hi {lender_first},\n\nPlease find the attached file for {business}.\n\nRequested: {amount}\nIndustry: {industry}\nState: {state}\nMonthly revenue: {revenue}\nTime in business: {tib} months\nFICO: {fico}\nOpen positions: {positions}\n\nLet me know if you need anything else.\n\nThanks,\nAlex\nAllStateFundPros';
const money = (n: any) => (+n ? '$' + Math.round(+n).toLocaleString('en-US') : 'n/a');
function fill(t: string, d: any, l: any, me: string, company: string) {
  const v: Record<string, string> = {
    business: d.business, amount: money(d.amount), industry: d.industry || '', state: d.state || '', revenue: money(d.monthly_revenue),
    tib: d.tib_months ?? 'n/a', fico: d.fico ?? 'n/a', positions: d.positions ?? 'n/a', me, company,
    lender: l.name, lender_first: (l.contact || '').trim().split(/\s+/)[0] || 'team', contact: d.contact_name || '',
  };
  return t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const wrap = (x: string) => x.replace(/.{76}/g, '$&\r\n');
const fname = (n: string) => String(n).replace(/["\r\n]/g, '');
function mime(to: string, subject: string, body: string, files: { name: string; type: string; data: Buffer }[]) {
  const bd = 'fcrm_' + Date.now().toString(36);
  let m = OUT_HEADERS + (to ? `To: ${to}\r\n` : '') + `Subject: =?UTF-8?B?${b64(subject)}?=\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${bd}"\r\n\r\n`
    + `--${bd}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(body))}\r\n`;
  for (const f of files) m += `--${bd}\r\nContent-Type: ${f.type || 'application/octet-stream'}; name="${fname(f.name)}"\r\nContent-Disposition: attachment; filename="${fname(f.name)}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(f.data.toString('base64'))}\r\n`;
  return m + `--${bd}--`;
}

export type DraftResult = { lender: string; name: string; to: string; ok: boolean; sent?: boolean; messageId?: string; draftId?: string; error?: string };

/** One Gmail draft per lender for this deal (deal and lenders by their CRM codes, e.g. D-1044 and LNx0imte). */
export async function makeDrafts(sb: Sb, ws: string, token: string, me: string, dealCode: string, lenderCodes: string[]) {
  const { data: d, error } = await sb.from('deals').select('*').eq('workspace_id', ws).eq('code', dealCode).maybeSingle();
  if (error || !d) throw new Error(`Deal ${dealCode} was not found.`);
  const { data: ls } = await sb.from('lenders').select('code, name, contact, email').eq('workspace_id', ws).in('code', lenderCodes);
  const { data: w } = await sb.from('workspaces').select('name').eq('id', ws).single();
  // the deal's stored documents, up to 24 MB in all (Gmail's limit is 25 MB)
  const { data: docs } = await sb.from('documents').select('doc_key, file_name, storage_path, mime_type, size_bytes').eq('deal_id', (d as any).id).not('storage_path', 'is', null);
  const files: { name: string; type: string; data: Buffer }[] = [];
  const skipped: string[] = [];
  let size = 0;
  for (const doc of (docs || []) as any[]) {
    const dl = await sb.storage.from(BUCKET).download(doc.storage_path);
    if (dl.error || !dl.data) { skipped.push(`${doc.file_name || doc.doc_key}: could not be read`); continue; }
    const data = Buffer.from(await dl.data.arrayBuffer());
    if (size + data.length > 24e6) { skipped.push(`${doc.file_name || doc.doc_key}: too big to attach`); continue; }
    size += data.length;
    files.push({ name: doc.file_name || `${doc.doc_key}.pdf`, type: doc.mime_type || 'application/pdf', data });
  }
  const direct = await directOn(sb, ws);
  const out: DraftResult[] = [];
  for (const code of lenderCodes) {
    const l = ((ls || []) as any[]).find((x) => x.code === code);
    if (!l) { out.push({ lender: code, name: code, to: '', ok: false, error: 'lender not found' }); continue; }
    const to = String(l.email || '').trim();
    try {
      const raw = mime(to, fill(SUBJ, d, l, me, (w as any)?.name || ''), fill(BODY, d, l, me, (w as any)?.name || ''), files);
      if (to && direct) { const s = await sendMime(token, raw); out.push({ lender: code, name: l.name, to, ok: true, sent: true, messageId: s.id }); continue; }
      const r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/drafts?uploadType=media', {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'message/rfc822' }, body: raw, signal: AbortSignal.timeout(120_000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message || r.statusText);
      out.push({ lender: code, name: l.name, to, ok: true, draftId: j.id });
    } catch (e) { out.push({ lender: code, name: l.name, to, ok: false, error: (e as Error).message }); }
  }
  return { deal: dealCode, business: (d as any).business, direct, files: files.map((f) => f.name), skipped, drafts: out };
}
