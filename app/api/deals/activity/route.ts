/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { queueClient } from '@/lib/jobs/queue';
import { canWrite, isGlobal } from '@/lib/crm/access';

const bad = (status: number, message: string) => Object.assign(new Error(message), { status });
const fail = (e: any) => Response.json({ error: e.message }, { status: e.status || 500 });

async function me() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw bad(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, name, access' as 'id, workspace_id, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw bad(403, 'This account is not part of a workspace.');
  return { sb: sb as any, m };
}

export async function POST(req: Request) {
  try {
    const { sb, m } = await me();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || ''), id = String(b.id || ''), code = String(b.code || '');
    if (!id && !code) throw bad(400, 'Which activity?');

    if (!canWrite(m as { access?: string })) throw bad(403, 'Your role is read only.');
    if (action === 'delete' && !isGlobal(m as { access?: string })) throw bad(403, 'Only a Global Admin can delete.');
    const db = queueClient();
    if (!db) throw bad(503, 'The server is missing its database key.');
    // what this person may see decides which rows they reach; the full row (it can hold commission data they may not see) is then read by the server
    const { data: seen, error: se } = await sb.from('activities_team').select('id, body').eq('workspace_id', m.workspace_id).eq(id ? 'id' : 'code', id || code).maybeSingle();
    if (se) throw new Error(se.message);
    const { data: row, error: re } = seen ? await (db as any).from('activities').select('id, deal_id, body, extra').eq('id', seen.id).maybeSingle() : { data: null, error: null };
    if (re) throw new Error(re.message);
    if (row && action === 'edit' && seen.body !== row.body) throw bad(403, 'This funding record cannot be edited.');
    if (!row) throw bad(404, 'This activity is not saved yet or was deleted. Reload the page and try again.');
    if (row.extra?.deleted) throw bad(403, 'This activity has been deleted and cannot be changed.');

    const write = async (q: any) => {
      const { data, error } = await q.eq('id', row.id).eq('workspace_id', m.workspace_id).select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw bad(409, 'Nothing was changed. Reload the page and try again.');
    };

    if (action === 'pin' || action === 'unpin') {
      const { pinned_by: _b, pinned_by_name: _n, pinned_at: _a, ...extra } = row.extra || {};
      const at = Date.now(), last = extra.pin_last;
      const before = Array.isArray(extra.pin_log) ? extra.pin_log : last?.at ? [last] : _b && _a ? [{ action: 'pin', name: _n, at: _a }] : [];
      const event = { action, name: m.name, at };
      const patch = { ...(action === 'pin' ? { pinned_by: m.id, pinned_by_name: m.name, pinned_at: at } : {}), pin_last: event, pin_log: [...before, event] };
      await write(db.from('activities').update({ extra: { ...extra, ...patch } }));
      return Response.json({ id: row.id, patch });
    }

    if (action === 'edit') {
      const text = String(b.text || '').trim();
      if (!text) throw bad(400, 'Text is required.');
      if (text === row.body) return Response.json({ id: row.id, text, patch: {} });
      const old = Array.isArray(row.extra?.edit_log) ? row.extra.edit_log : [];
      const patch = { edit_log: [...old, { name: m.name, at: Date.now(), before: row.body }] };
      await write(db.from('activities').update({ body: text, extra: { ...(row.extra || {}), ...patch } }));
      return Response.json({ id: row.id, text, patch });
    }

    if (action === 'delete') {
      const patch = { deleted: { by: m.id, name: m.name, at: Date.now() } };
      await write(db.from('activities').update({ extra: { ...(row.extra || {}), ...patch } }));
      return Response.json({ id: row.id, patch });
    }
    throw bad(400, 'Unknown action.');
  } catch (e) { return fail(e); }
}
