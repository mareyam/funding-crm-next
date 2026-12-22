/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';

async function me() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw Object.assign(new Error('Please log in again.'), { status: 401 });
  const { data: m } = await sb.from('members').select('id, workspace_id, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw Object.assign(new Error('This account is not part of a workspace.'), { status: 403 });
  return { sb: sb as any, m };
}
const fail = (e: any) => Response.json({ error: e.message }, { status: e.status || 500 });

export async function POST(req: Request) {
  try {
    const { sb, m } = await me();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || '');
    const code = String(b.code || '');
    if (!code) throw Object.assign(new Error('Missing activity code.'), { status: 400 });

    const { data: row } = await sb.from('activities').select('*').eq('workspace_id', m.workspace_id).eq('code', code).maybeSingle();
    if (!row) throw Object.assign(new Error('Activity not found.'), { status: 404 });

    if (action === 'pin') {
      const extra = { ...(row.extra || {}), pinned_by: m.id, pinned_by_name: m.name, pinned_at: Date.now() };
      const { error } = await sb.from('activities').update({ extra }).eq('id', row.id);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }

    if (action === 'unpin') {
      const extra = { ...(row.extra || {}) };
      delete extra.pinned_by;
      delete extra.pinned_by_name;
      delete extra.pinned_at;
      const { error } = await sb.from('activities').update({ extra }).eq('id', row.id);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }

    if (action === 'edit') {
      const text = String(b.text || '').trim();
      if (!text) throw Object.assign(new Error('Text is required.'), { status: 400 });
      const { error } = await sb.from('activities').update({ body: text }).eq('id', row.id);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }

    if (action === 'delete') {
      const { error } = await sb.from('activities').delete().eq('id', row.id);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }

    throw Object.assign(new Error('Unknown action: ' + action), { status: 400 });
  } catch (e) { return fail(e); }
}
