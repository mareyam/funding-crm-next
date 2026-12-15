/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';

// The signed-in user's own notifications (RLS limits rows to their own). PATCH marks them read.
export async function GET() {
  const sb = (await createClient()) as any;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ items: [] }, { status: 401 });
  const { data, error } = await sb.from('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ items: data });
}
export async function PATCH(req: Request) {
  const sb = (await createClient()) as any;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ ok: false }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  let q = sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user.id).is('read_at', null);
  if (b.id) q = q.eq('id', String(b.id));
  const { error } = await q;
  return Response.json({ ok: !error, error: error?.message });
}
