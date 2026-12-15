/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';

// Deal notes with @mentions. Any team member can read and add notes on their workspace's deals.
// Everyone tagged with @Name gets a notification (bell in the top bar) linking to the deal.
async function me() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw Object.assign(new Error('Please log in again.'), { status: 401 });
  const { data: m } = await sb.from('members').select('id, workspace_id, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw Object.assign(new Error('This account is not part of a workspace.'), { status: 403 });
  return { sb: sb as any, m };
}
const fail = (e: any) => Response.json({ error: e.message }, { status: e.status || 500 });

export async function GET(req: Request) {
  try {
    const { sb, m } = await me();
    const deal = new URL(req.url).searchParams.get('deal') || '';
    const [notes, members] = await Promise.all([
      sb.from('deal_notes').select('*').eq('workspace_id', m.workspace_id).eq('deal_code', deal).order('created_at', { ascending: false }).limit(200),
      sb.from('members').select('id, name, user_id, color').eq('workspace_id', m.workspace_id).eq('active', true).order('name'),
    ]);
    if (notes.error) throw new Error(notes.error.message);
    return Response.json({ me: m.id, notes: notes.data, members: (members.data || []).map((x: any) => ({ id: x.id, name: x.name, color: x.color, canNotify: !!x.user_id })) });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const { sb, m } = await me();
    const b = await req.json().catch(() => ({}));
    const deal = String(b.deal || '').trim(), body = String(b.body || '').trim();
    if (!deal || !body) throw Object.assign(new Error('Write a note first.'), { status: 400 });
    const { data: members } = await sb.from('members').select('id, name, user_id').eq('workspace_id', m.workspace_id).eq('active', true);
    // a mention counts only if "@Name" is really in the text
    const tagged = (members || []).filter((x: any) => (Array.isArray(b.mentions) ? b.mentions : []).includes(x.id) && body.toLowerCase().includes('@' + String(x.name).toLowerCase()));
    const ins = await sb.from('deal_notes').insert({ workspace_id: m.workspace_id, deal_code: deal, author_id: m.id, body: body.slice(0, 5000), mentions: tagged.map((x: any) => x.id) }).select().single();
    if (ins.error) throw new Error(ins.error.message);
    const notify = tagged.filter((x: any) => x.user_id); // tagging yourself notifies you too
    if (notify.length) {
      const r = await sb.from('notifications').insert(notify.map((x: any) => ({ workspace_id: m.workspace_id, user_id: x.user_id, title: `${m.name} tagged you on ${deal}`, body: body.slice(0, 300), link: `/deals/${deal}` })));
      if (r.error) throw new Error('Note saved, but the notification failed: ' + r.error.message);
    }
    const noLogin = tagged.filter((x: any) => !x.user_id).map((x: any) => x.name);
    return Response.json({ note: ins.data, notified: notify.map((x: any) => x.name), noLogin });
  } catch (e) { return fail(e); }
}
