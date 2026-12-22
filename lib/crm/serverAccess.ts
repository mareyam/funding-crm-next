/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { HttpError } from '@/lib/google/server';

/** The signed-in person, their workspace and their role. */
export async function memberAccess() {
  const sb: any = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, name, access').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw new HttpError(403, 'This account is not part of a workspace.');
  return { sb, id: m.id as string, ws: m.workspace_id as string, name: m.name as string, email: (user.email || '') as string, access: m.access as string };
}
type Me = Awaited<ReturnType<typeof memberAccess>>;
/** Same, but refuses with 403 unless the role passes the check. */
export async function requireAccess(ok: (m: Me) => boolean, message = 'Your role cannot do this.') {
  const m = await memberAccess();
  if (!ok(m)) throw new HttpError(403, message);
  return m;
}
