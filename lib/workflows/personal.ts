import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Fills in the merge tags and [brackets] of a workflow email for the person who is about to get it.
import { docStatus } from '@/lib/alerts/docCheck';
import { personalize, type Fill } from '@/lib/nurture/templates';

const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}` : x[0] || '');

/** The values saved for the shared [brackets] ({} until some are saved, or while the field is not in the database yet). */
export async function savedFill(sb: any, ws: string): Promise<Fill> {
  return (must(await sb.from('nurture_settings').select('*').eq('workspace_id', ws).maybeSingle(), 'settings') as any)?.fill || {};
}

/** The text for one person of a sequence. seq = the Nurture folder or the campaign. */
export async function fillFor(sb: any, ws: string, seq: string, p: { email: string; name: string; business: string; deal_id?: string | null }, mail: { subject: string; body: string }, fill: Fill) {
  const text = mail.subject + '\n' + mail.body;
  let lender = '';
  // in New Lender Outreach the person's business is the lender
  if (text.includes('{LENDER}')) lender = seq === 'lender_outreach' ? p.business
    : (must(await sb.from('nurture_merchants').select('lender').eq('workspace_id', ws).eq('sequence', seq).eq('email', p.email).limit(1), 'lender') as any[])[0]?.lender || '';
  const own: Fill = {};
  if (p.deal_id && /\[(Missing months|Outstanding items)\]/.test(text)) {
    const s = await docStatus(sb, p.deal_id);
    const dl = must(await sb.from('documents').select('id').eq('deal_id', p.deal_id).eq('doc_key', 'dl').eq('received', true).limit(1), 'documents') as any[];
    own['Missing months'] = list([...new Set(s.missingMonths)]);
    own['Outstanding items'] = list([...s.missing, ...(dl.length ? [] : ["driver's license"])]);
  }
  return personalize(mail.subject, mail.body, { name: p.name, business: p.business, lender }, { ...fill, ...own });
}

/** j = an email handed out by email_workflow_claim. */
export async function textFor(sb: any, ws: string, j: { person_id: string; name: string; subject: string; body: string }, fill: Fill) {
  if (!/\{(FIRST-NAME|BUSINESS|LENDER)\}/.test(j.subject + j.body)) return { subject: j.subject, body: j.body, open: [] as string[] };
  const p = must(await sb.from('email_workflow_people').select('email, business, deal_id, workflow_id').eq('id', j.person_id).single(), 'person') as any;
  const w = must(await sb.from('email_workflows').select('*').eq('id', p.workflow_id).single(), 'workflow') as any;
  return fillFor(sb, ws, w.folder || w.campaign || '', { ...p, name: j.name }, j, fill);
}
