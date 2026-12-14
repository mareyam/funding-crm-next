import { fail } from '@/lib/google/server';
import { ownerOnly } from '@/lib/jotform/context';
import { submissionsSince } from '@/lib/jotform/api';
import { JOTFORM_SINCE } from '@/lib/jotform/range';
import { processNew } from '@/lib/jotform/auto';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// Pull every Jotform submission since JOTFORM_SINCE (all forms), then process today's new funding-form submissions on their own:
// statements downloaded, Claude reads them, the deal is filled and lenders are matched.
export async function POST() {
  try {
    const ctx = await ownerOnly();
    const since = `${JOTFORM_SINCE} 00:00:00`;
    const rows = await submissionsSince(since);
    if (rows.length) {
      const { error } = await ctx.sb.from('jotform_submissions').upsert(rows.map((r) => ({ ...r, workspace_id: ctx.ws })), { onConflict: 'workspace_id,submission_id' });
      if (error) throw new Error(error.message);
    }
    const processed = claudeConfigured() ? await processNew(ctx.sb, ctx.ws, ctx.memberId, 2) : [];
    return Response.json({ since, fetched: rows.length, processed });
  } catch (e) { return fail(e); }
}
