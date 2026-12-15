import { fail, ownerContext } from '@/lib/google/server';
import { adminClient, watchJob } from '@/lib/google/background';

// POST (owner): start Gmail new-mail alerts now instead of waiting for the daily timer.
export async function POST() {
  try {
    const ctx = await ownerContext();
    const sb = adminClient();
    if (!sb) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' }, { status: 503 });
    return Response.json(await watchJob(sb, ctx.ws));
  } catch (e) { return fail(e); }
}
