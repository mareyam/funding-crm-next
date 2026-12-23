/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { decrypt, encrypt, googleConfig, HttpError } from '@/lib/google/server';
import { NetError, publish, recent, renew, type Job, type Keys } from './api.ts';
import { kindOf, NETWORKS, problems, textFor, type NetworkId } from './networks.ts';

// Social media: tokens, publishing and reading posts in. db is always the server key: browsers cannot read these tables.
export const BUCKET = 'social-media';
export const SETUP = 'The social media tables are not in the database yet. Run supabase/migrations/20261224000051_social_media.sql in the Supabase SQL Editor.';
export const must = <T,>(r: { data: T; error: any }): NonNullable<T> => {
  if (r.error) throw ['42P01', 'PGRST205'].includes(r.error.code) ? new HttpError(409, SETUP) : new Error(r.error.message);
  return r.data as NonNullable<T>;
};
const ok = (r: { error: any }) => void must({ data: true, error: r.error });

/** The app's id and secret for a network, from the server settings. null = not set up yet. */
export function keysOf(n: NetworkId): Keys | null {
  const [a, b] = NETWORKS[n].env, id = process.env[a], secret = process.env[b];
  return id && secret ? { id, secret } : null;
}
function box() {
  const k = googleConfig().key; // the same key that protects the Google connection
  if (!k) throw new HttpError(503, 'GOOGLE_TOKEN_KEY is not set on the server, so connections cannot be stored safely.');
  return k;
}
export const seal = (s: string) => encrypt(s, box());
const until = (sec?: number) => (sec ? new Date(Date.now() + sec * 1000).toISOString() : null);

const DAY = 86400_000, EARLY: Record<NetworkId, number> = { facebook: 0, instagram: 10 * DAY, threads: 10 * DAY, linkedin: 5 * DAY, tiktok: 30 * 60_000, x: 10 * 60_000 };
export const expired = (db: any, id: string, why: string) => db.from('social_accounts').update({ status: 'expired', error: why.slice(0, 300), updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'connected');

/** Takes a row for one run: true for only one of two runs at the same time. Two plain updates, because PostgREST
 *  checks an .or() again after the update and then answers "nothing changed". */
async function take(db: any, table: string, id: string, col: string, ms: number, more: any = {}, states?: string[]): Promise<any | null> {
  const old = new Date(Date.now() - ms).toISOString();
  for (const free of [(q: any) => q.is(col, null), (q: any) => q.lt(col, old)]) {
    let q = db.from(table).update({ ...more, [col]: new Date().toISOString() }).eq('id', id); if (states) q = q.in('status', states);
    const got = must(await free(q).select('*')) as any[]; if (got.length) return got[0];
  }
  return null;
}

/** A working token for an account, renewed when it is about to run out. */
export async function tokenFor(db: any, id: string): Promise<{ acct: any; token: string }> {
  for (let tries = 0; ; tries++) {
    const acct = (must(await db.from('social_accounts').select('*').eq('id', id).limit(1)) as any[])[0];
    if (!acct || acct.status === 'disconnected' || !acct.access_token_enc) throw new NetError('This account is not connected any more.', true);
    const n = acct.network as NetworkId, name = NETWORKS[n].name;
    if (acct.status === 'expired') throw new NetError(`${name} needs you to connect ${acct.name} again.`, true);
    const token = decrypt(acct.access_token_enc, box()), left = acct.expires_at ? Date.parse(acct.expires_at) - Date.now() : Infinity;
    if (left > EARLY[n]) return { acct, token };
    // one renewal at a time: X and TikTok can replace the refresh token, so two at once would break the connection
    const mine = await take(db, 'social_accounts', id, 'refreshing_at', 60_000);
    if (!mine) {
      if (left > 60_000) return { acct, token };
      if (tries >= 5) throw new NetError(`${name} is busy renewing the connection. Try again in a minute.`, true);
      await new Promise((r) => setTimeout(r, 1500)); continue;
    }
    // another run renewed it between our reading and our turn: read again, the old refresh token is used up
    if (mine.access_token_enc !== acct.access_token_enc) { await db.from('social_accounts').update({ refreshing_at: null }).eq('id', id); continue; }
    const k = keysOf(n);
    try {
      const t = k ? await renew(n, k, token, acct.refresh_token_enc ? decrypt(acct.refresh_token_enc, box()) : null) : null;
      if (t) {
        ok(await db.from('social_accounts').update({ access_token_enc: seal(t.token), ...(t.refresh ? { refresh_token_enc: seal(t.refresh) } : {}), expires_at: until(t.expiresIn), refreshing_at: null, updated_at: new Date().toISOString() }).eq('id', id));
        return { acct, token: t.token };
      }
    } catch (e) {
      await db.from('social_accounts').update({ refreshing_at: null }).eq('id', id);
      if (left > 60_000) return { acct, token }; // still works for now; the next use tries again
      if (!(e instanceof NetError) || !e.sure) throw e;
    }
    if (left > 60_000) { await db.from('social_accounts').update({ refreshing_at: null }).eq('id', id); return { acct, token }; }
    await expired(db, id, 'The connection ran out.');
    throw new NetError(`${name} needs you to connect ${acct.name} again.`, true);
  }
}
export const connectionRow = (ws: string, member: string, n: NetworkId, c: { external_id: string; name: string; handle: string; avatar_url: string; token: string; refresh?: string; expiresIn?: number }) => ({
  workspace_id: ws, network: n, external_id: c.external_id, name: c.name.slice(0, 200), handle: c.handle.slice(0, 200), avatar_url: c.avatar_url, access_token_enc: seal(c.token), refresh_token_enc: c.refresh ? seal(c.refresh) : null,
  expires_at: until(c.expiresIn), refreshing_at: null, status: 'connected', error: '', connected_by: member, updated_at: new Date().toISOString() });

/** Links to stored files that work for a day. */
export async function links(db: any, paths: string[]) {
  const out = new Map<string, string>(), all = [...new Set(paths)];
  for (let i = 0; i < all.length; i += 200) for (const x of must(await db.storage.from(BUCKET).createSignedUrls(all.slice(i, i + 200), 86400)) as any[]) if (x.signedUrl) out.set(x.path, x.signedUrl);
  return out;
}

const STUCK = 5 * 60_000, GIVE_UP = 2 * 3600_000;
/** One step for one account of one post. Two runs at the same time cannot both take it. */
async function step(db: any, t: any, post: any): Promise<void> {
  const got = await take(db, 'social_targets', t.id, 'claimed_at', STUCK, { status: 'publishing' }, ['waiting', 'publishing']);
  if (!got) return;
  const set = async (x: any) => ok(await db.from('social_targets').update({ claimed_at: null, ...x }).eq('id', t.id));
  let state = got.state || {};
  // the last run stopped after asking the network to post: never ask twice, a person checks
  if (state.sending) return set({ status: 'unsure', error: 'We asked the network to post this but got no clear answer. Look at the account, then tell us if it is there.' });
  if (state.started && Date.now() - state.started > GIVE_UP) return set({ status: 'failed', error: 'The network was still preparing the file after 2 hours.' });
  try {
    const { acct, token } = await tokenFor(db, t.account_id), n = acct.network as NetworkId, text = textFor(n, post), tiktok = post.options?.[acct.id];
    const why = problems(n, text, post.media, tiktok); if (why.length) throw new NetError(why.join(' '), true);
    const url = post.media.length ? await links(db, post.media.map((m: any) => m.path)) : new Map<string, string>();
    const job: Job = {
      network: n, account: acct.external_id, token, text, tiktok, state: { started: Date.now(), ...state },
      files: post.media.map((m: any) => {
        const u = url.get(m.path); if (!u) throw new NetError('A picture or video of this post is missing.', true);
        return { ...m, url: u, bytes: async () => { const d = must(await db.storage.from(BUCKET).download(m.path)) as Blob; return Buffer.from(await d.arrayBuffer()); } };
      }),
      save: async (s) => { state = s; ok(await db.from('social_targets').update({ state: s, claimed_at: new Date().toISOString() }).eq('id', t.id)); },
    };
    const r = await publish(job);
    if (!r.done) return await set({ state: job.state });
    // the same post may already have been read in from the account: that copy goes, this one stays
    await db.from('social_targets').delete().eq('account_id', t.account_id).eq('external_id', r.id).is('post_id', null);
    await set({ status: 'published', external_id: r.id || null, permalink: r.link, error: '', published_at: new Date().toISOString(), kind: kindOf(post.media) });
  } catch (e) {
    const err = e as NetError, sure = !(e instanceof NetError) || e.sure;
    if (e instanceof NetError && e.auth) await expired(db, t.account_id, err.message);
    if (state.sending && (!sure || !(e instanceof NetError))) return set({ status: 'unsure', error: `We asked the network to post this but got no clear answer (${err.message}). Look at the account, then tell us if it is there.` });
    await set({ status: 'failed', error: err.message.slice(0, 500) });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Publishes posts that are on their way until they are finished or the time is up. */
export async function advance(db: any, ws: string, end: number, only?: string) {
  for (;;) {
    let q = db.from('social_posts').select('*').eq('workspace_id', ws).eq('status', 'publishing').order('updated_at').limit(20);
    if (only) q = q.eq('id', only);
    const posts = must(await q) as any[]; if (!posts.length) return;
    for (const p of posts) {
      const list = () => db.from('social_targets').select('id, account_id, status').eq('post_id', p.id).then(must) as Promise<any[]>;
      const open = (await list()).filter((t) => ['waiting', 'publishing'].includes(t.status));
      if (Date.now() < end) await Promise.all(open.map((t) => step(db, t, p)));
      const all = await list();
      if (all.every((t) => !['waiting', 'publishing'].includes(t.status)))
        ok(await db.from('social_posts').update({ status: all.length && all.every((t) => t.status === 'published') ? 'done' : 'failed', updated_at: new Date().toISOString() }).eq('id', p.id).eq('status', 'publishing'));
    }
    if (Date.now() + 5000 > end) return;
    await sleep(4000);
  }
}
/** Posts whose time has come. */
export async function startDue(db: any, ws: string) {
  const now = new Date().toISOString();
  return (must(await db.from('social_posts').update({ status: 'publishing', updated_at: now }).eq('workspace_id', ws).eq('status', 'scheduled').lte('scheduled_at', now).select('id')) as any[]).length;
}

/** Reads the latest posts and their numbers from one account. */
export async function syncAccount(db: any, id: string) {
  const { acct, token } = await tokenFor(db, id), now = new Date().toISOString();
  try {
    const found = await recent(acct.network, acct.external_id, token);
    if (found?.length) ok(await db.from('social_targets').upsert(found.map((f) => ({ ...f, workspace_id: acct.workspace_id, account_id: id, status: 'published', stats_at: now })), { onConflict: 'account_id,external_id' }));
    ok(await db.from('social_accounts').update({ last_sync_at: now, error: '' }).eq('id', id));
    return found?.length ?? 0;
  } catch (e) {
    if (e instanceof NetError && e.auth) await expired(db, id, e.message); else await db.from('social_accounts').update({ last_sync_at: now, error: (e as Error).message.slice(0, 300) }).eq('id', id);
    throw e;
  }
}
