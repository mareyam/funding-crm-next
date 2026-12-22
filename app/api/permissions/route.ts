import { fail, HttpError } from '@/lib/google/server';
import { requireAccess } from '@/lib/crm/serverAccess';
import { canPermissions, ROLES } from '@/lib/crm/access';

export const dynamic = 'force-dynamic';
const me = () => requireAccess(canPermissions, 'Only info@ and christine@ can open Permissions.');

// The team with their roles, and the latest lines of the change log.
export async function GET() {
  try {
    const { sb, ws, id } = await me();
    const [people, log] = await Promise.all([
      sb.from('members').select('id, name, email, access, user_id, color').eq('workspace_id', ws).eq('active', true).order('name'),
      sb.from('change_log').select('id, at, kind, deal_code, detail, actor:members(name)').eq('workspace_id', ws).order('at', { ascending: false }).limit(300),
    ]);
    if (people.error) throw new Error(people.error.message);
    if (log.error) throw new Error(log.error.message);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Response.json({ me: id, people: people.data.map(({ user_id, ...p }: any) => ({ ...p, login: !!user_id })), log: log.data }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (e) { return fail(e); }
}

// {member, access}: give a person a role. The database checks it again and writes it to the change log.
export async function POST(req: Request) {
  try {
    const { sb, ws } = await me();
    const b = await req.json().catch(() => ({}));
    if (!ROLES.some((r) => r.id === b.access)) throw new HttpError(400, 'Pick a role.');
    const { data: m } = await sb.from('members').select('id').eq('workspace_id', ws).eq('id', String(b.member || '')).maybeSingle();
    if (!m) throw new HttpError(404, 'Person not found.');
    const { error } = await sb.rpc('set_member_access', { p_member: m.id, p_access: b.access });
    if (error) throw new HttpError(400, error.message);
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}
