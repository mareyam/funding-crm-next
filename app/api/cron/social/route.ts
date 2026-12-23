/* eslint-disable @typescript-eslint/no-explicit-any */
import { adminClient } from '@/lib/google/background';
import { advance, must, startDue, syncAccount } from '@/lib/social/engine';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Every 5 minutes (Supabase timer, see 20261224000051_social_media.sql): posts that are due, videos a network is still
// preparing, and once a day the latest posts and numbers. X is left out of the daily read, because X charges for every post read.
export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (want && req.headers.get('authorization') !== `Bearer ${want}`) return new Response('not allowed', { status: 403 });
  const db = adminClient(); if (!db) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' }, { status: 503 });
  const end = Date.now() + 200_000, out: any[] = [];
  try {
    const accounts = must(await db.from('social_accounts').select('id, workspace_id, network, status, last_sync_at').neq('status', 'disconnected')) as any[];
    const waiting = must(await db.from('social_posts').select('workspace_id').in('status', ['scheduled', 'publishing'])) as any[];
    for (const ws of new Set([...accounts, ...waiting].map((a) => a.workspace_id as string))) {
      const r: any = { due: await startDue(db, ws) };
      await advance(db, ws, Math.min(end, Date.now() + 45_000)); // what is still being prepared goes on in the next run
      for (const a of accounts.filter((x) => x.workspace_id === ws && x.status === 'connected' && x.network !== 'x' && x.network !== 'linkedin' && !(Date.parse(x.last_sync_at) > Date.now() - 86400_000)))
        if (Date.now() < end) { try { r.read = (r.read || 0) + await syncAccount(db, a.id); } catch (e) { (r.errors ||= []).push((e as Error).message); } }
      out.push(r);
    }
    return Response.json({ ok: true, ran: out });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
