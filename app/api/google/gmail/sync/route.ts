import { accessToken, fail, requireReady, ownerContext } from '@/lib/google/server';
import { syncGmail } from '@/lib/google/gmail';

export const maxDuration = 120;

// Read new Gmail messages (read only) and attach them to matching leads and deals.
// First run looks back 30 days; later runs start shortly before the last sync.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    const body = await req.json().catch(() => ({}));
    const { token, row } = await accessToken(ctx);
    const days = Math.min(365, Math.max(1, parseInt(body.days, 10) || 30));
    const since = body.days || !row.gmail_last_sync_at ? Date.now() - days * 864e5 : Date.parse(row.gmail_last_sync_at) - 3600e3;
    const result = await syncGmail(ctx.sb, ctx.ws, token, row.google_email, since);
    await ctx.sb.from('google_connections').update({ gmail_last_sync_at: result.at, gmail_result: result }).eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id);
    return Response.json({ result });
  } catch (e) { return fail(e); }
}
