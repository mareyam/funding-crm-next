import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { HttpError } from '@/lib/google/server';

/** Signed-in workspace owner (Jotform data holds applicants' personal details). */
export async function ownerOnly() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, role, access' as 'id, workspace_id, role').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw new HttpError(403, 'This account is not part of a workspace.');
  if (m.role !== 'owner') throw new HttpError(403, 'Only workspace owners can see Jotform submissions.');
  return { sb, user, memberId: m.id as string, ws: m.workspace_id as string, access: (m as unknown as { access: string }).access };
}
