import { accessToken, fail, HttpError, ownerContext } from '@/lib/google/server';
import { directOn, MAIL_BCC, MAIL_FROM, MAIL_TEST, OUT_HEADERS, sendMime, sentHeaders, setDirect } from '@/lib/google/outbox';

// Owner only. GET: which account sends + whether direct sending is on.
// POST {action:'test'}: one test email TO Maryam only (never a lender or customer), then reads back From/To/Bcc.
// POST {action:'on'|'off'}: the direct-send switch.
export async function GET() {
  try {
    const ctx = await ownerContext();
    const { row } = await accessToken(ctx);
    return Response.json({ account: row.google_email, from: MAIL_FROM, bcc: MAIL_BCC, direct: await directOn(ctx.sb, ctx.ws) });
  } catch (e) { return fail(e); }
}
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const body = await req.json().catch(() => ({}));
    const { token, row } = await accessToken(ctx);
    if (body.action === 'on' || body.action === 'off') {
      await setDirect(ctx.sb, ctx.ws, body.action === 'on', String(row.google_email || ''));
      return Response.json({ direct: body.action === 'on' });
    }
    if (body.action !== 'test') throw new HttpError(400, 'action must be test, on or off');
    const subject = `CRM test email ${new Date().toISOString().slice(0, 16)}`;
    const raw = `${OUT_HEADERS}To: ${MAIL_TEST}\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\nTest from the CRM: this is how lender emails will be sent (From ${MAIL_FROM}, BCC ${MAIL_BCC}). Nothing else was sent.`;
    const s = await sendMime(token, raw);
    return Response.json({ account: row.google_email, sent: s.id, headers: await sentHeaders(token, s.id) });
  } catch (e) { return fail(e); }
}
