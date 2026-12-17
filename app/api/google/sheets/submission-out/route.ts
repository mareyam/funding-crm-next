import { fail, ownerContext } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { writeSubmissionSheet } from '@/lib/google/submissionSheet';
import { writeInboxSheet } from '@/lib/google/inboxSheet';

export const maxDuration = 300;
// Owner only: preview (dryRun) or write now the "temp sheet for claude" tab from the CRM's lender lines.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const b = await req.json().catch(() => ({}));
    const admin = adminClient();
    if (!admin) throw new Error('Server key missing.');
    // source 'inbox' (default): the newest 50 emails; 'crm': this month's lender lines from the CRM
    if (b.source === 'crm') return Response.json(await writeSubmissionSheet(admin, ctx.ws, { dryRun: !!b.dryRun, force: !!b.force }));
    return Response.json(await writeInboxSheet(admin, ctx.ws, { dryRun: !!b.dryRun, force: !!b.force }));
  } catch (e) { return fail(e); }
}
