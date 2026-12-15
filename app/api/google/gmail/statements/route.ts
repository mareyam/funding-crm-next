import { accessToken, fail, requireReady, ownerContext } from '@/lib/google/server';
import { readStatements } from '@/lib/google/gmailStatements';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// Incoming Gmail with attachments (read only): Claude says what each email is about and which ones carry
// bank statements; those are read, filed on the deal and matched to lenders like Jotform submissions.
// {preview:true}: sort only, nothing saved. Each email is handled once.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    if (!claudeConfigured()) return Response.json({ error: 'Claude is not set up on the server.' }, { status: 503 });
    const body = await req.json().catch(() => ({}));
    const { token, row } = await accessToken(ctx);
    const days = Math.min(60, Math.max(1, parseInt(body.days, 10) || 3));
    const out = await readStatements(ctx.sb, ctx.ws, ctx.memberId, token, Date.now() - days * 864e5, { cap: +body.cap || 25, max: Math.min(10, +body.max || 5), preview: !!body.preview });
    return Response.json({ account: row.google_email, ...out });
  } catch (e) { return fail(e); }
}
