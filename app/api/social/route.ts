/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from 'node:crypto';
import { canAssign, canSettings } from '@/lib/crm/access';
import { memberAccess } from '@/lib/crm/serverAccess';
import { adminClient } from '@/lib/google/background';
import { decrypt, fail, googleConfig, HttpError } from '@/lib/google/server';
import { answer, NetError, readComments, revoke, tiktokCreator } from '@/lib/social/api';
import { advance, BUCKET, keysOf, links, must, SETUP, syncAccount, tokenFor } from '@/lib/social/engine';
import { HAS_COMMENTS, isNetwork, kindOf, NETWORK_IDS, NETWORKS, problems, textFor, type Media, type NetworkId } from '@/lib/social/networks';

export const maxDuration = 120;

// Everyone signed in can look. Posting, scheduling and answering: Global Admin, Admin and Manager. Connecting accounts: Global Admin and Admin.
// GET             accounts, posts (one row per post and account) and what is set up on the server
// GET ?comments=1 the latest comments      GET ?creator=<account> what TikTok allows right now
// POST {action}: upload | save | retry | resolve | continue | unschedule | delete | sync | disconnect | reply
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (x: unknown) => { if (!UUID.test(String(x))) throw new HttpError(400, 'That does not exist.'); return String(x); };
const ids = (x: unknown) => (Array.isArray(x) ? x : []).slice(0, 200).map(id);
const MIME: Record<string, 'image' | 'video'> = { 'image/jpeg': 'image', 'video/mp4': 'video', 'video/quicktime': 'video' };
const oops = (e: unknown) => fail(e instanceof NetError ? new HttpError(e.sure ? 400 : 502, e.message) : e);

async function context() {
  const me = await memberAccess(), db = adminClient();
  if (!db) throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.');
  return { me, db, ws: me.ws, post: () => { if (!canAssign(me)) throw new HttpError(403, 'Your role can look at posts but not change them.'); }, settings: () => { if (!canSettings(me)) throw new HttpError(403, 'Only an admin can connect accounts.'); } };
}
/** An account of this workspace. */
async function account(db: any, ws: string, x: unknown) {
  const a = (must(await db.from('social_accounts').select('id, network, external_id, name').eq('workspace_id', ws).eq('id', id(x)).limit(1)) as any[])[0];
  if (!a) throw new HttpError(404, 'This account does not exist any more.');
  return a as { id: string; network: NetworkId; external_id: string; name: string };
}
async function all(q: () => any) {
  const out: any[] = [];
  for (let i = 0; i < 5000; i += 1000) { const r = must(await q().range(i, i + 999)) as any[]; out.push(...r); if (r.length < 1000) break; }
  return out;
}

async function board(db: any, ws: string, me: any) {
  const setup = Object.fromEntries(NETWORK_IDS.map((n) => [n, NETWORKS[n].env.filter((k) => !process.env[k])])) as Record<NetworkId, string[]>;
  const base = { networks: setup, canPost: canAssign(me), canConnect: canSettings(me), safe: !!googleConfig().key };
  const first = await db.from('social_accounts').select('id, network, name, handle, avatar_url, status, error, expires_at, last_sync_at, refresh_token_enc').eq('workspace_id', ws).order('created_at');
  if (['42P01', 'PGRST205'].includes(first.error?.code)) return { ...base, setup: SETUP, accounts: [], rows: [] };
  const accounts = (must(first) as any[]).map(({ refresh_token_enc, ...a }) => ({ ...a, renews: !!refresh_token_enc || a.network !== 'linkedin' })); // the token itself never leaves the server
  const [posts, targets, team] = await Promise.all([
    all(() => db.from('social_posts').select('*').eq('workspace_id', ws).neq('status', 'deleted').order('created_at', { ascending: false }).order('id')),
    all(() => db.from('social_targets').select('id, post_id, account_id, status, permalink, error, caption, thumb_url, kind, published_at, likes, comments, shares, views').eq('workspace_id', ws).order('created_at', { ascending: false }).order('id')),
    db.from('members').select('id, name').eq('workspace_id', ws).then(must) as Promise<any[]>]);
  const url = await links(db, posts.flatMap((p) => p.media.map((m: Media) => m.path))), who = new Map(team.map((m) => [m.id, m.name]));
  const full = new Map(posts.map((p) => [p.id, { id: p.id, caption: p.caption, captions: p.captions, options: p.options, status: p.status, scheduled_at: p.scheduled_at, by: who.get(p.created_by) || '', created_at: p.created_at, media: p.media.map((m: Media) => ({ ...m, url: url.get(m.path) || '' })), accounts: targets.filter((t) => t.post_id === p.id).map((t) => t.account_id) }]));
  const net = new Map(accounts.map((a) => [a.id, a.network as NetworkId]));
  const rows = targets.filter((t) => !t.post_id || full.has(t.post_id)).map((t) => {
    const p = t.post_id ? full.get(t.post_id)! : null, m = p?.media[0];
    return { key: t.id, target: t.id, post: t.post_id, account: t.account_id, status: t.status === 'waiting' ? (p!.status === 'publishing' ? 'publishing' : p!.status) : t.status, caption: p ? textFor(net.get(t.account_id)!, p) : t.caption, kind: p ? kindOf(p.media) : t.kind,
      thumb: m ? { url: m.url, type: m.type } : t.thumb_url ? { url: t.thumb_url, type: 'image' } : null, at: t.published_at || p?.scheduled_at || p?.created_at, link: t.permalink, error: t.error, likes: t.likes, comments: t.comments, shares: t.shares, views: t.views, own: !!t.post_id };
  });
  for (const p of full.values()) if (!p.accounts.length) rows.push({ key: p.id, target: null, post: p.id, account: null, status: p.status, caption: p.caption, kind: kindOf(p.media), thumb: p.media[0] ? { url: p.media[0].url, type: p.media[0].type } : null, at: p.scheduled_at || p.created_at, link: '', error: '', likes: null, comments: null, shares: null, views: null, own: true });
  return { ...base, accounts, rows: rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), posts: Object.fromEntries(full) };
}

/** The latest comments on the posts that have some, straight from the networks. */
async function comments(db: any, ws: string) {
  const accts = new Map((must(await db.from('social_accounts').select('id, network, name').eq('workspace_id', ws).eq('status', 'connected').in('network', HAS_COMMENTS)) as any[]).map((a) => [a.id, a]));
  if (!accts.size) return { items: [], errors: [] };
  const posts = must(await db.from('social_targets').select('id, account_id, external_id, caption, permalink, thumb_url, post_id, social_posts(caption)').eq('workspace_id', ws).eq('status', 'published').in('account_id', [...accts.keys()]).gt('comments', 0).order('published_at', { ascending: false }).limit(25)) as any[];
  const items: any[] = [], errors = new Set<string>(), tokens = new Map<string, Promise<string>>();
  await Promise.all(posts.map(async (p) => {
    const a = accts.get(p.account_id)!;
    try {
      if (!tokens.has(a.id)) tokens.set(a.id, tokenFor(db, a.id).then((t) => t.token));
      for (const c of await readComments(a.network, p.external_id, await tokens.get(a.id)!)) items.push({ ...c, account: a.id, target: p.id, post: (p.social_posts?.caption || p.caption || '').slice(0, 140), link: p.permalink });
    } catch (e) { errors.add(`${a.name}: ${(e as Error).message}`); }
  }));
  return { items: items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), errors: [...errors] };
}

export async function GET(req: Request) {
  try {
    const { db, ws, me } = await context(), q = new URL(req.url).searchParams;
    if (q.get('comments')) return Response.json(await comments(db, ws));
    if (q.get('creator')) { const a = await account(db, ws, q.get('creator')); if (a.network !== 'tiktok') throw new HttpError(400, 'Not a TikTok account.'); return Response.json(await tiktokCreator((await tokenFor(db, a.id)).token)); }
    return Response.json(await board(db, ws, me));
  } catch (e) { return oops(e); }
}

export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({})), c = await context(), { db, ws, me } = c, now = () => new Date().toISOString();
    if (b.action === 'disconnect') c.settings(); else c.post();
    switch (b.action) {
      case 'upload': {
        const type = MIME[String(b.mime)], size = +b.size || 0;
        if (!type) throw new HttpError(400, 'Use a JPG, PNG or WebP picture, or an MP4 or MOV video.');
        if (size > 52428800) throw new HttpError(400, 'Files can be up to 50 MB.');
        if (type === 'image' && size > 8 * 1024 * 1024) throw new HttpError(400, 'Pictures can be up to 8 MB.');
        const path = `${ws}/${randomUUID()}.${b.mime === 'image/jpeg' ? 'jpg' : b.mime === 'video/mp4' ? 'mp4' : 'mov'}`;
        return Response.json({ path, token: (must(await db.storage.from(BUCKET).createSignedUploadUrl(path)) as any).token });
      }
      case 'save': {
        const when = String(b.when), at = when === 'schedule' ? new Date(b.at) : null;
        if (!['draft', 'now', 'schedule'].includes(when)) throw new HttpError(400, 'Unknown action');
        if (at && !(at.getTime() > Date.now())) throw new HttpError(400, 'Choose a time in the future.');
        const media = (Array.isArray(b.media) ? b.media : []).slice(0, 20).map((m: any) => {
          if (!String(m?.path).startsWith(ws + '/') || !MIME[m?.mime]) throw new HttpError(400, 'A file of this post does not exist.');
          return { path: String(m.path), type: MIME[m.mime], mime: m.mime, size: +m.size || 0, width: +m.width || 0, height: +m.height || 0, duration: +m.duration || 0 };
        });
        const caption = String(b.caption || '').slice(0, 63206), captions = Object.fromEntries(Object.entries(b.captions || {}).filter(([k, v]) => isNetwork(k) && typeof v === 'string').map(([k, v]) => [k, String(v).slice(0, 63206)]));
        const want = [...new Set(ids(b.accounts))], accts = want.length ? must(await db.from('social_accounts').select('id, network, name, status').eq('workspace_id', ws).in('id', want)) as any[] : [];
        if (accts.length !== want.length) throw new HttpError(400, 'One of the accounts does not exist any more.');
        const options = Object.fromEntries(accts.filter((a) => a.network === 'tiktok').map((a) => { const o = b.options?.[a.id] || {}; return [a.id, { privacy: String(o.privacy || ''), ...Object.fromEntries(['comment', 'duet', 'stitch', 'commercial', 'ownBrand', 'branded'].map((k) => [k, o[k] === true])) }]; }));
        if (when !== 'draft') {
          if (!accts.length) throw new HttpError(400, 'Choose at least one account.');
          const why = accts.flatMap((a) => (a.status !== 'connected' ? [`${a.name} (${NETWORKS[a.network as NetworkId].name}) needs to be connected again.`] : problems(a.network, textFor(a.network, { caption, captions }), media, options[a.id] as any)));
          if (why.length) throw new HttpError(400, [...new Set(why)].join(' '));
        }
        // it is a draft until everything is saved, so it can never go out half finished
        const row = { caption, captions, media, options, status: 'draft', scheduled_at: at?.toISOString() || null, updated_at: now() };
        const saved = must(b.id ? await db.from('social_posts').update(row).eq('workspace_id', ws).eq('id', id(b.id)).in('status', ['draft', 'scheduled']).select('id') : await db.from('social_posts').insert({ ...row, workspace_id: ws, created_by: me.id }).select('id')) as any[];
        if (!saved.length) throw new HttpError(409, 'This post is already going out, so it cannot be changed.');
        const post = saved[0].id as string;
        must({ data: true, error: (await db.from('social_targets').delete().eq('post_id', post)).error });
        if (accts.length) must({ data: true, error: (await db.from('social_targets').insert(accts.map((a) => ({ workspace_id: ws, post_id: post, account_id: a.id })))).error });
        if (when !== 'draft') must({ data: true, error: (await db.from('social_posts').update({ status: when === 'now' ? 'publishing' : 'scheduled', updated_at: now() }).eq('id', post).eq('status', 'draft')).error });
        if (when === 'now') await advance(db, ws, Date.now() + 45_000, post);
        return Response.json({ id: post });
      }
      case 'continue': await advance(db, ws, Date.now() + 1000); return Response.json({ ok: true });
      case 'retry': {
        const t = (must(await db.from('social_targets').update({ status: 'waiting', state: {}, error: '', claimed_at: null }).eq('workspace_id', ws).eq('id', id(b.target)).eq('status', 'failed').select('post_id')) as any[])[0];
        if (!t) throw new HttpError(409, 'This post is not waiting for another try.');
        must({ data: true, error: (await db.from('social_posts').update({ status: 'publishing', updated_at: now() }).eq('id', t.post_id)).error });
        await advance(db, ws, Date.now() + 45_000, t.post_id); return Response.json({ ok: true });
      }
      case 'resolve': { // "is it on the account?" after no clear answer from the network
        must({ data: true, error: (await db.from('social_targets').update(b.posted === true ? { status: 'published', error: '', published_at: now() } : { status: 'failed', error: 'It was not on the account.' }).eq('workspace_id', ws).eq('id', id(b.target)).eq('status', 'unsure')).error });
        return Response.json({ ok: true });
      }
      case 'unschedule': return Response.json({ n: (must(await db.from('social_posts').update({ status: 'draft', updated_at: now() }).eq('workspace_id', ws).in('id', ids(b.posts)).eq('status', 'scheduled').select('id')) as any[]).length });
      case 'delete': { // posts that are out stay; the rest is hidden and kept in the database
        const n = must(await db.from('social_posts').update({ status: 'deleted', updated_at: now() }).eq('workspace_id', ws).in('id', ids(b.posts)).in('status', ['draft', 'scheduled']).select('id')) as any[];
        return Response.json({ n: n.length });
      }
      case 'sync': {
        const list = must(await db.from('social_accounts').select('id, name, network').eq('workspace_id', ws).eq('status', 'connected').neq('network', 'linkedin')) as any[], errors: string[] = []; let n = 0;
        await Promise.all(list.map(async (a) => { try { n += await syncAccount(db, a.id); } catch (e) { errors.push(`${a.name} (${NETWORKS[a.network as NetworkId].name}): ${(e as Error).message}`); } }));
        return Response.json({ n, errors });
      }
      case 'disconnect': {
        const a = await account(db, ws, b.account), k = keysOf(a.network), key = googleConfig().key;
        const row = (must(await db.from('social_accounts').select('access_token_enc').eq('id', a.id)) as any[])[0];
        if (k && key && row?.access_token_enc) await revoke(a.network, k, decrypt(row.access_token_enc, key)).catch(() => {}); // our copy goes either way
        must({ data: true, error: (await db.from('social_accounts').update({ access_token_enc: null, refresh_token_enc: null, expires_at: null, status: 'disconnected', error: '', updated_at: now() }).eq('id', a.id)).error });
        return Response.json({ ok: true });
      }
      case 'reply': {
        const a = await account(db, ws, b.account), text = String(b.text || '').trim(), t = String(b.comment || '');
        if (!text) throw new HttpError(400, 'Write an answer first.');
        if (!/^[\w-]{3,100}$/.test(t)) throw new HttpError(400, 'That comment does not exist.');
        await answer(a.network, a.external_id, t, text.slice(0, 2000), (await tokenFor(db, a.id)).token);
        return Response.json({ ok: true });
      }
      default: throw new HttpError(400, 'Unknown action');
    }
  } catch (e) { return oops(e); }
}
