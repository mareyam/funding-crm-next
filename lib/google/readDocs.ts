/* eslint-disable @typescript-eslint/no-explicit-any */
import { processJotform, type JotResult } from './jotformProcess';
import { BUCKET } from '@/lib/crm/bucket';

// Reads every stored PDF / picture on a deal with Claude: Overview numbers, underwriting verdict, lender match,
// document check. Files are not stored again. keep=true: numbers someone already entered stay; only empty ones fill.
export async function readDealDocs(adm: any, ws: string, memberId: string, dealId: string, keep = false): Promise<JotResult | { note: string }> {
  const { data: deal } = await adm.from('deals').select('id, code, business').eq('id', dealId).single();
  const { data: docs } = await adm.from('documents').select('doc_key, file_name, storage_path, mime_type, size_bytes').eq('deal_id', dealId).not('storage_path', 'is', null);
  const files = (docs || []).filter((d: any) => /pdf|image\//i.test(d.mime_type || '') || /\.(pdf|png|jpe?g|webp)$/i.test(d.file_name || ''));
  if (!files.length) return { note: 'No stored PDFs or pictures on this deal yet.' };
  const byName = new Map(files.map((d: any) => [d.file_name || d.doc_key, d]));
  return processJotform(adm, ws, memberId, async (f) => {
    const d: any = byName.get(f.name); if (!d) return { error: 'not found' };
    const { data, error } = await adm.storage.from(BUCKET).download(d.storage_path);
    if (error || !data) return { error: error?.message || 'download failed' };
    return { data: Buffer.from(await data.arrayBuffer()), mime: d.mime_type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'application/octet-stream') };
  }, { id: `up-${deal.code}-${Date.now()}`, subject: `Documents on ${deal.business}`, from: '', date: Date.now(), text: `Documents stored on the deal ${deal.business}.`,
    files: files.map((d: any) => ({ name: d.file_name || d.doc_key, mime: d.mime_type || 'application/pdf', size: d.size_bytes || 0, attachmentId: d.doc_key })), submissionId: '' },
  `UP-${deal.code}`, true, deal.id, keep, true);
}

const BACKLOG_ON = false, PAUSED_AT = Date.parse('2026-12-18T19:20:00Z');
const UW_START = Date.parse('2026-12-18T17:10:00Z');

/** Safety net, every 15 minutes: any deal with a stored file Claude has not read yet, or no underwriting verdict, gets read (2 deals per run). */
export async function unreadDocsJob(adm: any, ws: string, memberId: string, max = 2) {
  const { data: rows } = await adm.from('documents').select('deal_id, extracted, updated_at, deals!inner(workspace_id, extra)').eq('deals.workspace_id', ws)
    .not('storage_path', 'is', null).order('updated_at', { ascending: false }).limit(1000);
  const need = new Map<string, boolean>();
  for (const r of rows || []) {
    // no verdict: only deals read before the underwriting step existed (or never read); a recent read that ended 'pending' is not repeated
    const ai = r.deals?.extra?.ai, noUw = (!ai?.uw || ai.uw.decision === 'pending') && (!ai?.at || ai.at < UW_START);
    // backlog paused (user, 12/19): only files added from now on are read here; older deals wait until BACKLOG_ON
    if (!BACKLOG_ON && Date.parse(r.updated_at) < PAUSED_AT) continue;
    if (!r.extracted || (BACKLOG_ON && noUw)) need.set(r.deal_id, true);
  }
  const out: any[] = [];
  for (const id of [...need.keys()].slice(0, max)) {
    try { const x: any = await readDealDocs(adm, ws, memberId, id, true); out.push({ deal: x.deal, status: x.status, note: x.note }); }
    catch (e) { out.push({ deal: id, error: (e as Error).message }); }
  }
  return { waiting: Math.max(0, need.size - max), read: out };
}
