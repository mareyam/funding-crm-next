import { fail, ownerContext } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { writeSubmissionSheet } from '@/lib/google/submissionSheet';

export const maxDuration = 60;
// Owner only: preview (dryRun) or write now the "temp sheet for claude" tab from the CRM's lender lines.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const b = await req.json().catch(() => ({}));
    const admin = adminClient();
    if (!admin) throw new Error('Server key missing.');
    return Response.json(await writeSubmissionSheet(admin, ctx.ws, { dryRun: !!b.dryRun, force: !!b.force }));
  } catch (e) { return fail(e); }
}
