import { after, NextResponse, type NextRequest } from 'next/server';
import { canSettings } from '@/lib/crm/access';
import { requireAccess } from '@/lib/crm/serverAccess';
import { adminClient } from '@/lib/google/background';
import { exchange } from '@/lib/social/api';
import { connectionRow, keysOf, must, syncAccount } from '@/lib/social/engine';
import { isNetwork, NETWORKS } from '@/lib/social/networks';

export const maxDuration = 120;

// The network sends the person back here: check it is the sign-in we started, swap the code for tokens, store them encrypted.
export async function GET(req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  const { network: n } = await params, p = req.nextUrl.searchParams;
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/social-media?${new URLSearchParams({ tab: 'settings', ...q })}`, req.url));
    res.cookies.delete({ name: 'soc_oauth', path: '/auth/social' });
    return res;
  };
  if (!isNetwork(n)) return back({ error: 'Unknown network.' });
  const name = NETWORKS[n].name;
  try {
    if (p.get('error')) return back({ error: /denied|cancel/.test(p.get('error')!) ? `You cancelled the ${name} connection.` : `${name} said: ${(p.get('error_description') || p.get('error'))!.slice(0, 200)}` });
    const [net, state, verifier] = (req.cookies.get('soc_oauth')?.value || '').split('.');
    if (!state || net !== n || state !== p.get('state')) return back({ error: `The ${name} sign-in expired or was not started here. Try again.` });
    const me = await requireAccess(canSettings, 'Only an admin can connect accounts.'), k = keysOf(n), db = adminClient();
    if (!k || !db) return back({ error: `${name} is not set up on the server yet.` });
    const list = await exchange(n, k, `${req.nextUrl.origin}/auth/social/${n}/callback`, (p.get('code') || '').replace(/#_$/, ''), verifier);
    if (!list.length) return back({ error: n === 'facebook' ? 'No Facebook Page was shared. Connect again and tick the Page on the Facebook screen.' : `${name} did not share an account.` });
    const saved = must(await db.from('social_accounts').upsert(list.map((c) => connectionRow(me.ws, me.id, n, c)), { onConflict: 'workspace_id,network,external_id' }).select('id')) as { id: string }[];
    if (n !== 'x' && n !== 'linkedin') after(async () => { for (const a of saved) await syncAccount(db, a.id).catch(() => {}); }); // its earlier posts
    return back({ connected: n });
  } catch (e) { return back({ error: `${name}: ${e instanceof Error ? e.message : String(e)}` }); }
}
