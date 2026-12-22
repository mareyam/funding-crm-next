/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { queueClient } from '@/lib/jobs/queue';
import { writeFundingBook } from '@/lib/google/fundingBookWrite';

export const maxDuration = 300;

// CRM and submission tab → Funding Book, for people who may mark deals funded. GET = report only, nothing written. POST = write.
async function run(dryRun: boolean) {
  try {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const { data: me } = await (sb as any).from('members').select('workspace_id, role, can_fund').eq('user_id', user.id).eq('active', true).limit(1).maybeSingle();
    if (!me || !(me.can_fund || me.role === 'owner')) return Response.json({ error: 'Only people who can mark deals funded can do this.' }, { status: 403 });
    const admin: any = queueClient();
    if (!admin) return Response.json({ error: 'The server key is not set.' }, { status: 503 });
    return Response.json(await writeFundingBook(admin, me.workspace_id, { dryRun }));
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
export const GET = () => run(true);
export const POST = () => run(false);
