import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Campaigns on Marketing: one of the 9 nurture sequences, sent to people someone picks. A campaign is an email workflow
// (email_workflows.campaign = the sequence), so sending, replies and opt-outs are those of lib/workflows/engine.ts.
import { exactEmail, renderHtml } from '@/lib/email/template';
import { audienceOf, isExact, type Fill } from '@/lib/nurture/templates';
import { allRows, workflowEmail } from './engine';
import { fillFor } from './personal';

const emailOf = (x: unknown) => (String(x || '').match(/[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+/) || [''])[0].toLowerCase();
const tail = (p: unknown) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };

/** Everyone the CRM has an email for: deals, leads, saved contacts and lenders (the Contacts page). */
export async function contacts(db: any, ws: string) {
  const rows = (t: string, cols: string) => allRows(() => db.from(t).select(cols).eq('workspace_id', ws).order('id'), t);
  const [deals, leads, saved, lenders] = await Promise.all([rows('deals', 'id, code, business, contact_name, contact_email, contact_phone, stage'),
    rows('leads', 'id, business, name, email, phone, status'), rows('contacts', 'id, kind, name, company, email, phone'), rows('lenders', 'id, name, contact, email, phone')]);
  return [
    ...deals.map((d) => ({ ref: 'deal:' + d.id, type: 'Deal', code: d.code, stage: d.stage, name: d.contact_name, business: d.business, email: emailOf(d.contact_email), phone: d.contact_phone, deal_id: d.id })),
    ...leads.filter((l) => l.status !== 'Converted').map((l) => ({ ref: 'lead:' + l.id, type: 'Lead', name: l.name, business: l.business, email: emailOf(l.email), phone: l.phone })),
    ...saved.map((c) => ({ ref: 'contact:' + c.id, type: c.kind || 'Other', name: c.name, business: c.company, email: emailOf(c.email), phone: c.phone })),
    ...lenders.map((l) => ({ ref: 'lender:' + l.id, type: 'Lender', name: l.contact, business: l.name, email: emailOf(l.email), phone: l.phone })),
  ].map((x) => ({ ...x, name: x.name || '', business: x.business || '', phone: x.phone || '' }))
    .sort((a, b) => (a.business || a.name).localeCompare(b.business || b.name, 'en', { numeric: true }));
}

/** Who this sequence can be sent to. why = the reason someone cannot be picked. also = another workflow that emails them now. */
export async function campaignPeople(db: any, ws: string, seq: string) {
  const all = (t: string, cols: string, f = (q: any) => q) => allRows(() => f(db.from(t).select(cols).eq('workspace_id', ws)).order('id'), t);
  const [list, flows, inside, merchants, dnc] = await Promise.all([contacts(db, ws), all('email_workflows', 'id, name, status, folder, campaign'),
    all('email_workflow_people', 'id, email, status, workflow_id'), all('nurture_merchants', 'id, email', (q) => q.eq('status', 'opted_out')), allRows(() => db.from('do_not_call').select('phone').eq('workspace_id', ws).order('phone'), 'do not call')]);
  const flow = new Map(flows.map((w) => [w.id, w])), same = flows.filter((w) => (w.folder || w.campaign) === seq).map((w) => w.id);
  const sent = new Set<string>();
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  if (same.length) for (const h of await allRows(() => db.from('email_workflow_history').select('person_id').in('workflow_id', same).eq('kind', 'email').in('status', ['sending', 'sent']).gt('at', since).order('id'), 'emails')) sent.add(h.person_id);
  const out = new Set(merchants.map((m) => String(m.email).trim().toLowerCase())), noCall = new Set(dnc.map((x) => tail(x.phone)).filter(Boolean));
  const why = new Map<string, string>(), also = new Map<string, string>();
  for (const p of inside) {
    const w: any = flow.get(p.workflow_id), on = ['active', 'paused'].includes(p.status);
    if (p.status === 'opted_out') out.add(p.email);
    if (!w) continue;
    if ((w.folder || w.campaign) === seq) {
      if (sent.has(p.id)) why.set(p.email, 'Got this sequence in the last 30 days');
      // a Nurture folder that nobody approved yet does not count: its people can be in a campaign
      else if (on && (w.campaign ? w.status !== 'deleted' : w.status === 'active')) why.set(p.email, `Already in "${w.name}"`);
    } else if (on && w.status === 'active') also.set(p.email, w.name);
  }
  const kinds = audienceOf(seq);
  return list.filter((c) => (kinds === 'lenders' ? c.type === 'Lender' : kinds === 'deals' ? c.type === 'Deal' : c.type !== 'Lender'))
    .map((c) => ({ ...c, why: !c.email ? 'No email' : out.has(c.email) ? 'Opted out' : noCall.has(tail(c.phone)) ? 'On Do Not Call' : why.get(c.email) || '', also: also.get(c.email) || '' }));
}

/** The emails as one person will get them. open = what is still missing. Without a person: sample details. */
export async function previewFor(db: any, ws: string, seq: string, who: any, emails: { subject: string; body: string }[], fill: Fill) {
  const p = who || { email: '', name: 'Sample Name', business: 'Sample Business', deal_id: null };
  const out = [];
  for (const e of emails) {
    const t = await fillFor(db, ws, seq, p, e, fill);
    out.push({ subject: t.subject, html: renderHtml(isExact(e.body) ? exactEmail(t.subject, t.body) : workflowEmail(p.name, t.subject, t.body)), open: t.open });
  }
  return out;
}
