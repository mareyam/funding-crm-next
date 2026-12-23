import { fail, HttpError } from '@/lib/google/server';
import { ownerOnly } from '@/lib/jotform/context';
import { tellErrors } from '@/lib/alerts/errors';
import { processRow } from '@/lib/jotform/auto';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// One Jotform submission → deal: Claude reads the answers and uploaded statements, files are stored on
// the deal, and lenders are ranked. Submissions from the same applicant email land on the same deal.
export async function POST(req: Request) {
  try {
    const ctx = await ownerOnly();
    if (!claudeConfigured()) throw new HttpError(503, 'Claude is not set up on the server.');
    const { id } = await req.json().catch(() => ({}));
    const { data: s } = await ctx.sb.from('jotform_submissions').select('*').eq('id', String(id || '')).maybeSingle();
    if (!s) throw new HttpError(404, 'Submission not found.');
    await ctx.sb.from('jotform_submissions').update({ status: 'processing' }).eq('id', s.id);
    const r = await processRow(ctx.sb, ctx.ws, ctx.memberId, s, true);
    if (r.status === 'failed') await tellErrors(ctx.sb, ctx.ws, 'Jotform "Process now"', [`${s.form_title}, ${s.business || 'no business name'}: ${r.note || 'failed'}`]);
    return Response.json({ result: r });
  } catch (e) { return fail(e); }
}
