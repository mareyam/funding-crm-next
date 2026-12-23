/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { adminClient } from '@/lib/google/background';
import { canEditAll, canWrite } from '@/lib/crm/access';
import { tellErrors } from '@/lib/alerts/errors';
import { readDealDocs } from '@/lib/google/readDocs';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// Files added in the CRM (merchant upload page or the Documents tab) are read by Claude, the same way an emailed
// application is read. Any team member who can see the deal may run it (checked with their own login).
// {deal, keep:true} keeps numbers already entered and only fills empty ones.
export async function POST(req: Request) {
  try {
    const sb: any = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const { data: me } = await sb.from('members').select('id, workspace_id, access').eq('user_id', user.id).eq('active', true).limit(1).maybeSingle();
    if (!me) return Response.json({ error: 'This account is not part of a workspace.' }, { status: 403 });
    if (!claudeConfigured()) return Response.json({ error: 'Claude is not set up on the server.' }, { status: 503 });
    const b = await req.json().catch(() => ({}));
    const { data: deal } = await sb.from('deals').select('id, owner_id, code, business').eq('workspace_id', me.workspace_id).eq('code', String(b.deal || '')).maybeSingle();
    if (!deal) return Response.json({ error: `Deal ${b.deal} not found.` }, { status: 404 });
    if (!canWrite(me) || (!canEditAll(me) && deal.owner_id !== me.id)) return Response.json({ error: 'Your role cannot change this deal.' }, { status: 403 });
    let res;
    try { res = await readDealDocs(adminClient(), me.workspace_id, me.id, deal.id, !!b.keep); }
    catch (e) { await tellErrors(sb, me.workspace_id, 'Process with AI', [(e as Error).message], deal); throw e; }
    return Response.json({ ok: true, result: res });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
