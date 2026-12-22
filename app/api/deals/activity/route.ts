/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { queueClient } from '@/lib/jobs/queue';

const bad = (status: number, message: string) => Object.assign(new Error(message), { status });
const fail = (e: any) => Response.json({ error: e.message }, { status: e.status || 500 });

async function me() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw bad(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, name, role').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw bad(403, 'This account is not part of a workspace.');
  return { sb: sb as any, m };
}

// Pin / unpin: anyone on the team. Edit: the deal's owner or an owner-role user. Delete: owner-role users only.
export async function POST(req: Request) {
  try {
    const { sb, m } = await me();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || ''), id = String(b.id || ''), code = String(b.code || '');
    if (!id && !code) throw bad(400, 'Which activity?');

    const { data: row, error: re } = await sb.from('activities').select('id, deal_id, extra').eq('workspace_id', m.workspace_id).eq(id ? 'id' : 'code', id || code).maybeSingle();
    if (re) throw new Error(re.message);
    if (!row) throw bad(404, 'This activity is not saved yet or was deleted. Reload the page and try again.');

    // The activities table has no update policy, so a write as the user changes 0 rows without an error.
    // Permissions are checked here, then the server key does the write.
    const db = queueClient();
    if (!db) throw bad(503, 'The server is missing its database key.');
    const isOwner = m.role === 'owner';
    const write = async (q: any) => {
      const { data, error } = await q.eq('id', row.id).eq('workspace_id', m.workspace_id).select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw bad(409, 'Nothing was changed. Reload the page and try again.');
    };

    if (action === 'pin' || action === 'unpin') {
      const { pinned_by: _b, pinned_by_name: _n, pinned_at: _a, ...extra } = row.extra || {};
      const at = Date.now(), last = extra.pin_last;
      // every pin and unpin is kept with its name and date; rows from before this list start with the last action they had
      const before = Array.isArray(extra.pin_log) ? extra.pin_log : last?.at ? [last] : _b && _a ? [{ action: 'pin', name: _n, at: _a }] : [];
      const event = { action, name: m.name, at };
      const patch = { ...(action === 'pin' ? { pinned_by: m.id, pinned_by_name: m.name, pinned_at: at } : {}), pin_last: event, pin_log: [...before, event] };
      await write(db.from('activities').update({ extra: { ...extra, ...patch } }));
      return Response.json({ id: row.id, patch });
    }

    if (action === 'edit') {
      const text = String(b.text || '').trim();
      if (!text) throw bad(400, 'Text is required.');
      if (!isOwner) {
        const { data: d } = row.deal_id ? await sb.from('deals').select('owner_id').eq('id', row.deal_id).maybeSingle() : { data: null };
        if (d?.owner_id !== m.id) throw bad(403, 'Only the deal owner can edit this.');
      }
      await write(db.from('activities').update({ body: text }));
      return Response.json({ id: row.id, text });
    }

    if (action === 'delete') {
      if (!isOwner) throw bad(403, 'Only an owner account can delete activity.');
      await write(db.from('activities').delete());
      return Response.json({ id: row.id });
    }
    throw bad(400, 'Unknown action.');
  } catch (e) { return fail(e); }
}
