/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { askJson, ClaudeError } from '@/lib/claude/server';

// Claude reads emails already matched from Gmail and suggests CRM changes. Suggestions wait in a
// review queue: nothing changes until a person approves (the change is applied in the app, which
// also writes the audit log). GET lists pending, POST scans new emails (owner), PATCH decides.
export const maxDuration = 300;
const KINDS = ['new_lead', 'files', 'offer', 'stage', 'task'];
const DOC_KEYS = ['app', 'bs1', 'bs2', 'bs3', 'bs4', 'bs5', 'bs6', 'bs7', 'bs8', 'bs9', 'bs10', 'bs11', 'bs12', 'dl', 'vc', 'eq', 'tax', 'pl', 'ds', 'ar'];
const err = (message: string, status: number, code = 'error') => NextResponse.json({ error: { code, message } }, { status });
const db = (sb: unknown) => sb as any;   // email_suggestions is newer than the generated types

async function me() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: m } = await sb.from('members').select('id, workspace_id, role').eq('user_id', user.id).eq('active', true).maybeSingle();
  return m ? { sb, id: m.id as string, ws: m.workspace_id as string, owner: m.role === 'owner' } : null;
}

export async function GET() {
  const m = await me();
  if (!m) return err('Sign in to see suggestions.', 401);
  const { data, error } = await db(m.sb).from('email_suggestions')
    .select('id, kind, summary, payload, email_subject, email_from, created_at, deal:deals(code, business), lead:leads(code, business)')
    .eq('workspace_id', m.ws).eq('status', 'pending').order('created_at', { ascending: false }).limit(200);
  if (error) return err(error.message, 500);
  return NextResponse.json({ suggestions: data || [], owner: m.owner });
}

export async function PATCH(req: NextRequest) {
  const m = await me();
  if (!m) return err('Sign in first.', 401);
  const b = await req.json().catch(() => ({}));
  if (!b?.id || !['approved', 'dismissed'].includes(b.status)) return err('Bad request.', 400);
  const { data, error } = await db(m.sb).from('email_suggestions')
    .update({ status: b.status, decided_by: m.id, decided_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', b.id).eq('status', 'pending').select('id');
  if (error) return err(error.message, 500);
  if (!data?.length) return err('That suggestion was already handled or is not yours.', 409);
  return NextResponse.json({ ok: true });
}

export async function POST() {
  const m = await me();
  if (!m) return err('Sign in first.', 401);
  if (!m.owner) return err('Only the workspace owner can check new emails.', 403);
  const sb = m.sb, ws = m.ws;

  const [acts, intake, done, deals, stages] = await Promise.all([
    sb.from('activities').select('code, body, deal_id, lead_id, occurred_at, extra').eq('workspace_id', ws).like('code', 'gm:%').order('occurred_at', { ascending: false }).limit(80),
    sb.from('intake_items').select('code, subject, body, from_name, from_email, received_at, gmail_message_id').eq('workspace_id', ws).not('gmail_message_id', 'is', null).order('received_at', { ascending: false }).limit(40),
    db(sb).from('email_suggestions').select('source_code').eq('workspace_id', ws).limit(20000),
    sb.from('deals').select('id, code, business, stage, product, contact_name').eq('workspace_id', ws).limit(5000),
    sb.from('pipeline_stages').select('key, name').eq('workspace_id', ws).order('position'),
  ]);
  for (const r of [acts, intake, done, deals, stages]) if (r.error) return err(r.error.message, 500);
  const seen = new Set((done.data || []).map((r: any) => r.source_code));
  const dealById = new Map((deals.data || []).map((d: any) => [d.id, d]));
  const dealByCode = new Map((deals.data || []).map((d: any) => [d.code, d]));

  const emails = [
    ...(acts.data || []).filter((a: any) => !seen.has(a.code)).map((a: any) => ({
      source: a.code, gmail: a.extra?.gmail?.id || null, deal_id: a.deal_id, lead_id: a.lead_id,
      subject: a.extra?.gmail?.subject || '', from: a.extra?.gmail?.from || '', text: a.body,
      deal: a.deal_id ? (dealById.get(a.deal_id) as any)?.code : null })),
    ...(intake.data || []).filter((i: any) => !seen.has(i.code)).map((i: any) => ({
      source: i.code, gmail: i.gmail_message_id, deal_id: null, lead_id: null,
      subject: i.subject, from: `${i.from_name} <${i.from_email}>`, text: i.body, deal: null })),
  ].slice(0, 25);
  if (!emails.length) return NextResponse.json({ scanned: 0, added: 0, message: 'No new emails to check. Connect Google and sync Gmail first, or wait for new mail.' });

  const prompt = `You help a small-business funding broker keep their CRM up to date from email.
For each email below, suggest at most one CRM change, or none. Only suggest what the email clearly says. Do not guess.
Kinds:
- "task": a follow-up the broker must do. payload {"title": string, "due_days": number}
- "stage": the deal clearly moved. payload {"stage": one of ${(stages.data || []).map((s: any) => `"${s.key}" (${s.name})`).join(', ')}}
- "offer": a lender sent an offer. payload {"lender": string, "amount": number, "factor": number|null, "term": number|null, "points": number|null}
- "files": the merchant sent documents. payload {"docs": [one or more of ${DOC_KEYS.map((k) => `"${k}"`).join(', ')}]} (app=application, bs1-bs3=bank statements, dl=driver's license, vc=voided check, tax=tax return)
- "new_lead": an email from a new business asking about funding (only for emails with no deal). payload {"business": string, "name": string, "email": string, "phone": string|null, "amount": number|null}
Answer with JSON only: {"suggestions":[{"source": string, "kind": string, "summary": "one short sentence for the broker", "payload": {...}}]}
Leave out emails that need no change.

EMAILS:
${emails.map((e) => `--- source: ${e.source}${e.deal ? ` | deal: ${e.deal} ${(dealByCode.get(e.deal) as any)?.business || ''} (stage ${(dealByCode.get(e.deal) as any)?.stage || ''})` : ' | no deal'}\nFrom: ${e.from}\nSubject: ${e.subject}\n${String(e.text).slice(0, 1500)}`).join('\n\n')}`;

  let out: any;
  try { out = await askJson(prompt); }
  catch (e) { const c = e as ClaudeError; return err(c.message, c.status || 502, c.code); }

  const bySource = new Map(emails.map((e) => [e.source, e]));
  const rows: any[] = [], used = new Set<string>();
  for (const s of Array.isArray(out?.suggestions) ? out.suggestions : []) {
    const e = bySource.get(String(s?.source || ''));
    if (!e || used.has(e.source) || !KINDS.includes(s.kind)) continue;
    if (s.kind !== 'new_lead' && !e.deal_id && !e.lead_id) continue;      // changes need a deal or lead to change
    used.add(e.source);
    rows.push({ workspace_id: ws, source_code: e.source, gmail_message_id: e.gmail, deal_id: e.deal_id, lead_id: e.lead_id, kind: s.kind,
      summary: String(s.summary || '').slice(0, 300), payload: s.payload && typeof s.payload === 'object' ? s.payload : {}, email_subject: String(e.subject).slice(0, 300), email_from: String(e.from).slice(0, 300) });
  }
  for (const e of emails) if (!used.has(e.source)) rows.push({ workspace_id: ws, source_code: e.source, gmail_message_id: e.gmail, deal_id: e.deal_id, lead_id: e.lead_id, kind: 'none', status: 'skipped', email_subject: String(e.subject).slice(0, 300), email_from: String(e.from).slice(0, 300) });
  const { error } = await db(sb).from('email_suggestions').insert(rows);
  if (error) return err(error.message, 500);
  return NextResponse.json({ scanned: emails.length, added: used.size });
}
