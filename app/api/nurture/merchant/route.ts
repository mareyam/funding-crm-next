/* eslint-disable @typescript-eslint/no-explicit-any */
import { fail, HttpError, ownerContext } from '@/lib/google/server';

// GET ?id=: one merchant with its six emails and the conversation. PATCH {emailId, subject, body}: edit an email
// that is not sent yet (an approved email goes back to draft so it is approved again after the change).
export async function GET(req: Request) {
  try {
    const { sb: typed, ws } = await ownerContext();
    const sb = typed as any; // nurture tables are newer than the generated types
    const id = new URL(req.url).searchParams.get('id') || '';
    const { data: m, error } = await sb.from('nurture_merchants').select('*').eq('workspace_id', ws).eq('id', id).maybeSingle();
    if (error || !m) throw new HttpError(404, 'Merchant not found.');
    const [emails, events, deal] = await Promise.all([
      sb.from('nurture_emails').select('*').eq('merchant_id', id).order('step'),
      sb.from('nurture_events').select('*').eq('merchant_id', id).order('occurred_at'),
      (m as any).deal_id ? sb.from('deals').select('code, business, stage').eq('id', (m as any).deal_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    return Response.json({ merchant: m, deal: deal.data, emails: emails.data || [], events: events.data || [] });
  } catch (e) { return fail(e); }
}

export async function PATCH(req: Request) {
  try {
    const { sb: typed, ws } = await ownerContext();
    const sb = typed as any; // nurture tables are newer than the generated types
    const b = await req.json().catch(() => ({}));
    const { data: e } = await sb.from('nurture_emails').select('status').eq('workspace_id', ws).eq('id', String(b.emailId || '')).maybeSingle();
    if (!e) throw new HttpError(404, 'Email not found.');
    if (!['draft', 'approved', 'failed'].includes((e as any).status)) throw new HttpError(409, 'This email was already sent or skipped.');
    const upd: any = { subject: String(b.subject || '').slice(0, 200), body: String(b.body || '').slice(0, 5000), status: 'draft', scheduled_for: null };
    if (!upd.subject || !upd.body) throw new HttpError(400, 'Subject and body are needed.');
    const { error } = await sb.from('nurture_emails').update(upd).eq('id', String(b.emailId));
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}
