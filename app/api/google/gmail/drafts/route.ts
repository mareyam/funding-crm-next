import { accessToken, fail, HttpError, ownerContext } from '@/lib/google/server';
import { canDraft, makeDrafts } from '@/lib/google/drafts';

export const maxDuration = 300;

// POST {deal: 'D-1044', lenders: ['LN...']}: one email per lender with the deal's documents attached, sent right
// away from info@ with Maryam in BCC; a lender with no email address gets a draft instead.
// {test: true}: one copy of the first lender's email goes only to Maryam (no BCC), marked [TEST].
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const body = await req.json().catch(() => ({}));
    const deal = String(body.deal || '');
    const lenders = (Array.isArray(body.lenders) ? body.lenders : []).map(String).filter(Boolean).slice(0, 60);
    if (!deal || !lenders.length) throw new HttpError(400, 'Pick a deal and at least one lender.');
    const { token, row } = await accessToken(ctx);
    if (!canDraft(row.scopes)) throw new HttpError(403, 'Google needs permission to make Gmail drafts. Open Google Sheets & Gmail and press Connect Google again.');
    const { data: me } = await ctx.sb.from('members').select('name').eq('id', ctx.memberId).single();
    const out = await makeDrafts(ctx.sb, ctx.ws, token, (me as { name?: string } | null)?.name || '', deal, lenders, body.test === true);
    return Response.json({ account: row.google_email, ...out });
  } catch (e) { return fail(e); }
}
