/* eslint-disable @typescript-eslint/no-explicit-any */
// Everything said to the 6 networks: connect, publish, read posts, read and answer comments.
// Server only. Written from each network's own documentation (checked 12/24/2026).
import type { Media, NetworkId, TikTokOptions } from './networks.ts';

const FB = 'https://graph.facebook.com/v25.0', IG = 'https://graph.instagram.com/v25.0', TH = 'https://graph.threads.com/v1.0', LI = 'https://api.linkedin.com/rest', X = 'https://api.x.com/2', TT = 'https://open.tiktokapis.com/v2';
const LI_HEADERS = { 'linkedin-version': '202611', 'x-restli-protocol-version': '2.0.0' };

/** sure = the network answered "no", so nothing was posted. Not sure = no clear answer (it may have been posted). */
export class NetError extends Error {
  sure: boolean; auth: boolean;
  constructor(message: string, sure: boolean, auth = false) { super(message); this.sure = sure; this.auth = auth; }
}
async function call(url: string, init: RequestInit = {}, ms = 60_000): Promise<{ j: any; h: Headers }> {
  let r: Response;
  try { r = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(ms) }); }
  catch (e) { throw new NetError(`Could not reach the network (${(e as Error).message}).`, false); }
  const text = await r.text().catch(() => ''); let j: any = {};
  try { j = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  const code = j?.error?.code;
  const bad = !r.ok || (code !== undefined && code !== 'ok') || (typeof j?.error === 'string' && j.error);
  if (!bad) return { j, h: r.headers };
  const msg = j?.error?.error_user_msg || j?.error?.message || j?.error_message || j?.error_description || j?.detail || j?.message || (typeof j?.error === 'string' ? j.error : '') || code || `Error ${r.status}`;
  throw new NetError(String(msg).slice(0, 400), r.status < 500, r.status === 401 || code === 190 || code === 'access_token_invalid');
}
const get = async (url: string, q: Record<string, string>, headers?: Record<string, string>) => (await call(`${url}?${new URLSearchParams(q)}`, { headers })).j;
const form = async (url: string, body: Record<string, string>, headers: Record<string, string> = {}) => (await call(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body) })).j;
const json = (url: string, body: unknown, headers: Record<string, string>) => call(url, { method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8', ...headers }, body: JSON.stringify(body) });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

// ---------- connect ----------
export type Keys = { id: string; secret: string };
export type Connected = { external_id: string; name: string; handle: string; avatar_url: string; token: string; refresh?: string; expiresIn?: number };
/** LinkedIn company pages need LinkedIn's own approval first; asking for them without it makes the sign-in fail. */
const linkedinPages = () => process.env.LINKEDIN_COMPANY_PAGES === '1';

export function authUrl(n: NetworkId, k: Keys, redirect: string, state: string, challenge: string) {
  const q = (u: string, p: Record<string, string>) => `${u}?${new URLSearchParams({ redirect_uri: redirect, response_type: 'code', state, ...p })}`;
  switch (n) {
    case 'facebook': return q('https://www.facebook.com/v25.0/dialog/oauth', { client_id: k.id, scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,pages_read_user_content,pages_manage_engagement' });
    case 'instagram': return q('https://www.instagram.com/oauth/authorize', { client_id: k.id, scope: 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments' });
    case 'threads': return q('https://threads.com/oauth/authorize', { client_id: k.id, scope: 'threads_basic,threads_content_publish,threads_read_replies,threads_manage_replies,threads_manage_insights' });
    case 'tiktok': return q('https://www.tiktok.com/v2/auth/authorize/', { client_key: k.id, scope: 'user.info.basic,video.publish,video.list' });
    case 'linkedin': return q('https://www.linkedin.com/oauth/v2/authorization', { client_id: k.id, scope: 'openid profile w_member_social' + (linkedinPages() ? ' r_organization_admin w_organization_social r_organization_social' : '') });
    case 'x': return q('https://x.com/i/oauth2/authorize', { client_id: k.id, scope: 'tweet.read tweet.write users.read media.write offline.access', code_challenge: challenge, code_challenge_method: 'S256' });
  }
}
const basic = (k: Keys) => ({ authorization: 'Basic ' + Buffer.from(`${encodeURIComponent(k.id)}:${encodeURIComponent(k.secret)}`).toString('base64') });

/** The code from the sign-in screen → the accounts it gives access to, each with its own token. */
export async function exchange(n: NetworkId, k: Keys, redirect: string, code: string, verifier: string): Promise<Connected[]> {
  const std = { client_id: k.id, client_secret: k.secret, grant_type: 'authorization_code', redirect_uri: redirect, code };
  switch (n) {
    case 'facebook': {
      const short = await get(`${FB}/oauth/access_token`, { client_id: k.id, client_secret: k.secret, redirect_uri: redirect, code });
      const long = await get(`${FB}/oauth/access_token`, { grant_type: 'fb_exchange_token', client_id: k.id, client_secret: k.secret, fb_exchange_token: short.access_token });
      const out: Connected[] = []; let after = '';
      do {
        const p = await get(`${FB}/me/accounts`, { access_token: long.access_token, fields: 'id,name,username,access_token,picture{url}', limit: '100', ...(after ? { after } : {}) });
        for (const a of p.data || []) if (a.access_token) out.push({ external_id: a.id, name: a.name, handle: a.username || '', avatar_url: a.picture?.data?.url || '', token: a.access_token });
        after = p.paging?.next ? p.paging.cursors?.after || '' : '';
      } while (after);
      return out;
    }
    case 'instagram': {
      const r = await form('https://api.instagram.com/oauth/access_token', std), s = r.data?.[0] || r;
      const long = await get('https://graph.instagram.com/access_token', { grant_type: 'ig_exchange_token', client_secret: k.secret, access_token: s.access_token });
      const me = await get(`${IG}/me`, { fields: 'user_id,username,name,profile_picture_url', access_token: long.access_token });
      return [{ external_id: String(me.user_id), name: me.name || me.username, handle: me.username, avatar_url: me.profile_picture_url || '', token: long.access_token, expiresIn: long.expires_in }];
    }
    case 'threads': {
      const s = await form('https://graph.threads.com/oauth/access_token', std);
      const long = await get('https://graph.threads.com/access_token', { grant_type: 'th_exchange_token', client_secret: k.secret, access_token: s.access_token });
      const me = await get(`${TH}/me`, { fields: 'id,username,name,threads_profile_picture_url', access_token: long.access_token });
      return [{ external_id: String(me.id), name: me.name || me.username, handle: me.username, avatar_url: me.threads_profile_picture_url || '', token: long.access_token, expiresIn: long.expires_in || 5184000 }];
    }
    case 'tiktok': {
      const t = await form(`${TT}/oauth/token/`, { client_key: k.id, client_secret: k.secret, code, grant_type: 'authorization_code', redirect_uri: redirect });
      const u = (await get(`${TT}/user/info/`, { fields: 'open_id,avatar_url,display_name' }, bearer(t.access_token))).data?.user || {};
      return [{ external_id: t.open_id, name: u.display_name || 'TikTok', handle: '', avatar_url: u.avatar_url || '', token: t.access_token, refresh: t.refresh_token, expiresIn: t.expires_in }];
    }
    case 'linkedin': {
      const t = await form('https://www.linkedin.com/oauth/v2/accessToken', std);
      const me = await get('https://api.linkedin.com/v2/userinfo', {}, bearer(t.access_token)), same = { token: t.access_token, refresh: t.refresh_token, expiresIn: t.expires_in };
      const out: Connected[] = [{ external_id: `urn:li:person:${me.sub}`, name: me.name || 'LinkedIn', handle: 'Profile', avatar_url: me.picture || '', ...same }];
      if (linkedinPages()) {
        const acl = await get(`${LI}/organizationAcls`, { q: 'roleAssignee', role: 'ADMINISTRATOR', state: 'APPROVED', count: '50', start: '0' }, { ...bearer(t.access_token), ...LI_HEADERS });
        for (const e of acl.elements || []) {
          const id = String(e.organization).split(':').pop()!, o = (await call(`${LI}/organizations/${id}`, { headers: { ...bearer(t.access_token), ...LI_HEADERS } })).j;
          out.push({ external_id: e.organization, name: o.localizedName || 'Company page', handle: 'Company page', avatar_url: '', ...same });
        }
      }
      return out;
    }
    case 'x': {
      const t = await form(`${X}/oauth2/token`, { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }, basic(k));
      const me = (await get(`${X}/users/me`, { 'user.fields': 'profile_image_url' }, bearer(t.access_token))).data;
      return [{ external_id: me.id, name: me.name, handle: me.username, avatar_url: me.profile_image_url || '', token: t.access_token, refresh: t.refresh_token, expiresIn: t.expires_in }];
    }
  }
}

/** A new token before the old one runs out. null = this network has no renewal (Facebook pages do not expire; LinkedIn needs a new sign-in). */
export async function renew(n: NetworkId, k: Keys, token: string, refresh: string | null): Promise<{ token: string; refresh?: string; expiresIn?: number } | null> {
  const out = (t: any) => ({ token: t.access_token as string, refresh: t.refresh_token as string | undefined, expiresIn: t.expires_in as number | undefined });
  if (n === 'instagram') return out(await get('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token }));
  if (n === 'threads') return out(await get('https://graph.threads.com/refresh_access_token', { grant_type: 'th_refresh_token', access_token: token }));
  if (!refresh) return null;
  if (n === 'tiktok') return out(await form(`${TT}/oauth/token/`, { client_key: k.id, client_secret: k.secret, grant_type: 'refresh_token', refresh_token: refresh }));
  if (n === 'x') return out(await form(`${X}/oauth2/token`, { grant_type: 'refresh_token', refresh_token: refresh }, basic(k)));
  if (n === 'linkedin') return out(await form('https://www.linkedin.com/oauth/v2/accessToken', { grant_type: 'refresh_token', refresh_token: refresh, client_id: k.id, client_secret: k.secret }));
  return null;
}
/** Tell the network the connection is over (only the two that offer it per account). */
export async function revoke(n: NetworkId, k: Keys, token: string) {
  if (n === 'tiktok') await form(`${TT}/oauth/revoke/`, { client_key: k.id, client_secret: k.secret, token });
  if (n === 'x') await form(`${X}/oauth2/revoke`, { token, client_id: k.id }, basic(k));
}

// ---------- publish ----------
export type File = Media & { url: string; bytes: () => Promise<Buffer> };
export type Job = { network: NetworkId; account: string; token: string; text: string; files: File[]; tiktok?: TikTokOptions; state: Record<string, any>;
  /** Saves where we are. Always called with sending: true right before the request that makes the post public. */
  save: (state: Record<string, any>) => Promise<void> };
export type Result = { done: false } | { done: true; id: string; link: string };

/** One step of publishing. { done: false } = the network is still preparing the pictures or video; call it again later. */
export async function publish(o: Job): Promise<Result> {
  switch (o.network) {
    case 'facebook': return facebook(o);
    case 'instagram': return containers(o, IG, 'media', 'media_publish', 'status_code');
    case 'threads': return containers(o, TH, 'threads', 'threads_publish', 'status');
    case 'linkedin': return linkedin(o);
    case 'x': return x(o);
    case 'tiktok': return tiktok(o);
  }
}
const sending = (o: Job) => { o.state = { ...o.state, sending: true }; return o.save(o.state); };
const keep = (o: Job, more: Record<string, any>) => { o.state = { ...o.state, ...more }; return o.save(o.state); };
const linkBest = async (f: () => Promise<string>) => { try { return await f(); } catch { return ''; } };

async function facebook(o: Job): Promise<Result> {
  const access_token = o.token, page = `${FB}/${o.account}`, video = o.files.find((f) => f.type === 'video');
  const at = (id: string) => ({ done: true as const, id, link: `https://www.facebook.com/${id}` });
  if (video) {
    await sending(o);
    const v = await form(`${page}/videos`, { file_url: video.url, description: o.text, access_token });
    const post = await linkBest(async () => (await get(`${FB}/${v.id}`, { fields: 'post_id', access_token })).post_id || '');
    return { done: true, id: post ? (post.includes('_') ? post : `${o.account}_${post}`) : v.id, link: `https://www.facebook.com/${v.id}` };
  }
  if (o.files.length === 1) { await sending(o); const p = await form(`${page}/photos`, { url: o.files[0].url, caption: o.text, access_token }); return at(p.post_id || p.id); }
  const body: Record<string, string> = { message: o.text, access_token };
  for (const [i, f] of o.files.entries()) body[`attached_media[${i}]`] = JSON.stringify({ media_fbid: (await form(`${page}/photos`, { url: f.url, published: 'false', access_token })).id });
  const link = !o.files.length && o.text.match(/https?:\/\/\S+/)?.[0]; if (link) body.link = link.replace(/[.,!?)]+$/, '');
  await sending(o);
  return at((await form(`${page}/feed`, body)).id);
}

/** Instagram and Threads work the same way: make a container per file, wait until it is ready, publish it. */
async function containers(o: Job, host: string, make: string, pub: string, field: string): Promise<Result> {
  const ig = o.network === 'instagram', me = `${host}/${o.account}`, access_token = o.token, words = ig ? 'caption' : 'text';
  const fileBody = (f: File, item: boolean): Record<string, string> => ({
    ...(f.type === 'video' ? { media_type: ig && !item ? 'REELS' : 'VIDEO', video_url: f.url } : { ...(ig ? {} : { media_type: 'IMAGE' }), image_url: f.url }), ...(item ? { is_carousel_item: 'true' } : {}), access_token });
  const ready = async (id: string) => {
    const s = await get(`${host}/${id}`, { fields: ig ? field : `${field},error_message`, access_token });
    if (['ERROR', 'EXPIRED'].includes(s[field])) throw new NetError(s.error_message ? `The file was refused: ${s.error_message}` : 'The file was refused. Check its size and format.', true);
    return s[field] === 'FINISHED';
  };
  if (!o.state.container && o.files.length > 1) {
    const kids: string[] = o.state.children || [];
    for (const f of o.files.slice(kids.length)) { kids.push((await form(`${me}/${make}`, fileBody(f, true))).id); await keep(o, { children: kids }); }
    for (const id of kids) if (!(await ready(id))) return { done: false };
    await keep(o, { container: (await form(`${me}/${make}`, { media_type: 'CAROUSEL', children: kids.join(','), [words]: o.text, access_token })).id });
  } else if (!o.state.container) {
    await keep(o, { container: (await form(`${me}/${make}`, { ...(o.files[0] ? fileBody(o.files[0], false) : { media_type: 'TEXT', access_token }), [words]: o.text })).id });
  }
  if (!(await ready(o.state.container))) return { done: false };
  await sending(o);
  const { id } = await form(`${me}/${pub}`, { creation_id: o.state.container, access_token });
  return { done: true, id, link: await linkBest(async () => (await get(`${host}/${id}`, { fields: 'permalink', access_token })).permalink || '') };
}

/** LinkedIn reads its own small text format: these characters need a backslash, and hashtags have their own form. */
export const linkedinText = (s: string) => s.split(/((?<![\p{L}\p{N}_&/])#[\p{L}\p{N}_]+)/u)
  .map((p, i) => (i % 2 ? `{hashtag|\\#|${p.slice(1).replace(/_/g, '\\_')}}` : p.replace(/[|{}@[\]()<>#\\*_~]/g, '\\$&'))).join('');

async function linkedin(o: Job): Promise<Result> {
  const h = { ...bearer(o.token), ...LI_HEADERS };
  if (!o.state.media && o.files.length) {
    const ids: string[] = [];
    for (const f of o.files) {
      const body = await f.bytes();
      if (f.type === 'image') {
        const v = (await json(`${LI}/images?action=initializeUpload`, { initializeUploadRequest: { owner: o.account } }, h)).j.value;
        await call(v.uploadUrl, { method: 'PUT', headers: bearer(o.token), body: new Uint8Array(body) }, 120_000); ids.push(v.image);
      } else {
        const v = (await json(`${LI}/videos?action=initializeUpload`, { initializeUploadRequest: { owner: o.account, fileSizeBytes: body.length, uploadCaptions: false, uploadThumbnail: false } }, h)).j.value, parts: string[] = [];
        for (const p of v.uploadInstructions) parts.push((await call(p.uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(body.subarray(p.firstByte, p.lastByte + 1)) }, 120_000)).h.get('etag') || '');
        await json(`${LI}/videos?action=finalizeUpload`, { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: parts } }, h); ids.push(v.video);
      }
    }
    await keep(o, { media: ids });
  }
  const media: string[] = o.state.media || [];
  if (o.files[0]?.type === 'video') {
    // a personal profile may not be allowed to read the video's status: then LinkedIn itself decides when we post
    const v = await call(`${LI}/videos/${encodeURIComponent(media[0])}`, { headers: h }).then((r) => r.j, (e) => { if (e instanceof NetError && e.sure && !e.auth) return { status: 'AVAILABLE' }; throw e; });
    if (v.status === 'PROCESSING_FAILED') throw new NetError(`LinkedIn could not use the video. ${v.processingFailureReason || ''}`.trim(), true);
    if (v.status !== 'AVAILABLE') return { done: false };
  }
  await sending(o);
  const r = await json(`${LI}/posts`, {
    author: o.account, commentary: linkedinText(o.text), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(media.length > 1 ? { content: { multiImage: { images: media.map((id) => ({ id })) } } } : media.length ? { content: { media: { id: media[0] } } } : {}),
    lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
  }, h);
  const id = r.h.get('x-restli-id') || '';
  return { done: true, id, link: id ? `https://www.linkedin.com/feed/update/${id}/` : '' };
}

async function x(o: Job): Promise<Result> {
  const h = bearer(o.token);
  if (!o.state.media && o.files.length) {
    const ids: string[] = [];
    for (const f of o.files) {
      const body = await f.bytes(), part = (from: number, to: number) => new Blob([new Uint8Array(body.subarray(from, to))], { type: f.mime });
      const id = (await json(`${X}/media/upload/initialize`, { media_type: f.mime, total_bytes: body.length, media_category: f.type === 'video' ? 'tweet_video' : 'tweet_image' }, h)).j.data.id, SIZE = 4 * 1024 * 1024;
      for (let i = 0; i * SIZE < body.length; i++) { const d = new FormData(); d.set('segment_index', String(i)); d.set('media', part(i * SIZE, (i + 1) * SIZE), 'part'); await call(`${X}/media/upload/${id}/append`, { method: 'POST', headers: h, body: d }, 120_000); }
      await call(`${X}/media/upload/${id}/finalize`, { method: 'POST', headers: h }); ids.push(id);
    }
    await keep(o, { media: ids });
  }
  if (o.files[0]?.type === 'video') {
    const p = (await get(`${X}/media/upload`, { command: 'STATUS', media_id: o.state.media[0] }, h)).data?.processing_info;
    if (p?.state === 'failed') throw new NetError('X could not use the video. Check its length and format.', true);
    if (p && p.state !== 'succeeded') return { done: false };
  }
  await sending(o);
  const { id } = (await json(`${X}/tweets`, { text: o.text, ...(o.state.media?.length ? { media: { media_ids: o.state.media } } : {}) }, h)).j.data;
  return { done: true, id, link: `https://x.com/i/status/${id}` };
}

async function tiktok(o: Job): Promise<Result> {
  const h = bearer(o.token), t = o.tiktok || {}, f = o.files[0];
  if (!o.state.publish_id) {
    const body = await f.bytes();
    const { data } = (await json(`${TT}/post/publish/video/init/`, {
      post_info: { title: o.text, privacy_level: t.privacy, disable_comment: !t.comment, disable_duet: !t.duet, disable_stitch: !t.stitch, brand_content_toggle: !!(t.commercial && t.branded), brand_organic_toggle: !!(t.commercial && t.ownBrand) },
      source_info: { source: 'FILE_UPLOAD', video_size: body.length, chunk_size: body.length, total_chunk_count: 1 }, // our files are under 50 MB: one piece
    }, h)).j;
    await keep(o, { publish_id: data.publish_id }); // from here its status says what happened, so it can never be posted twice
    try { await call(data.upload_url, { method: 'PUT', headers: { 'content-type': f.mime, 'content-range': `bytes 0-${body.length - 1}/${body.length}` }, body: new Uint8Array(body) }, 180_000); }
    catch (e) { if (!(e instanceof NetError) || e.sure) throw e; } // no clear answer: its status tells
    return { done: false };
  }
  const { data } = (await json(`${TT}/post/publish/status/fetch/`, { publish_id: o.state.publish_id }, h)).j;
  if (data.status === 'FAILED') throw new NetError(`TikTok refused the video (${String(data.fail_reason || 'no reason given').replace(/_/g, ' ')}).`, true);
  if (data.status !== 'PUBLISH_COMPLETE') return { done: false };
  return { done: true, id: String(data.publicaly_available_post_id?.[0] || o.state.publish_id), link: '' };
}
/** What this TikTok account may do right now. TikTok wants it asked every time a post is prepared. */
export async function tiktokCreator(token: string) {
  const d = (await json(`${TT}/post/publish/creator_info/query/`, {}, bearer(token))).j.data;
  return { name: d.creator_nickname as string, privacy: d.privacy_level_options as string[], noComment: !!d.comment_disabled, noDuet: !!d.duet_disabled, noStitch: !!d.stitch_disabled, maxSeconds: d.max_video_post_duration_sec as number };
}

// ---------- read ----------
export type Found = { external_id: string; caption: string; thumb_url: string; permalink: string; kind: string; published_at: string; likes: number | null; comments: number | null; shares: number | null; views: number | null };
const num = (v: any) => (typeof v === 'number' ? v : null);
const kind = (t: string) => (/CAROUSEL/i.test(t) ? 'Carousel' : /VIDEO|REEL/i.test(t) ? 'Video' : /IMAGE|PHOTO/i.test(t) ? 'Photo' : 'Text');
/** The latest posts on the account with their numbers. null = the network does not let us read them. */
export async function recent(n: NetworkId, account: string, token: string): Promise<Found[] | null> {
  const access_token = token;
  switch (n) {
    case 'facebook': return ((await get(`${FB}/${account}/posts`, { access_token, limit: '50', fields: 'id,message,created_time,permalink_url,full_picture,attachments{media_type},likes.limit(0).summary(true),comments.limit(0).summary(true),shares' })).data || []).map((p: any) => ({
      external_id: p.id, caption: p.message || '', thumb_url: p.full_picture || '', permalink: p.permalink_url || '', kind: /album/.test(p.attachments?.data?.[0]?.media_type || '') ? 'Carousel' : kind(p.attachments?.data?.[0]?.media_type || ''), published_at: new Date(p.created_time).toISOString(),
      likes: num(p.likes?.summary?.total_count), comments: num(p.comments?.summary?.total_count), shares: p.shares?.count ?? 0, views: null }));
    case 'instagram': return ((await get(`${IG}/${account}/media`, { access_token, limit: '50', fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count' })).data || []).map((p: any) => ({
      external_id: p.id, caption: p.caption || '', thumb_url: p.thumbnail_url || p.media_url || '', permalink: p.permalink || '', kind: kind(p.media_type), published_at: new Date(p.timestamp).toISOString(), likes: num(p.like_count), comments: num(p.comments_count), shares: null, views: null }));
    case 'threads': {
      const list = ((await get(`${TH}/${account}/threads`, { access_token, limit: '25', fields: 'id,text,media_type,media_url,thumbnail_url,permalink,timestamp' })).data || []).filter((p: any) => p.media_type !== 'REPOST_FACADE');
      return Promise.all(list.map(async (p: any) => {
        const v: Record<string, number> = {};
        try { for (const m of (await get(`${TH}/${p.id}/insights`, { access_token, metric: 'views,likes,replies,reposts,quotes' })).data || []) v[m.name] = m.values?.[0]?.value; } catch { /* numbers are optional */ }
        return { external_id: p.id, caption: p.text || '', thumb_url: p.thumbnail_url || p.media_url || '', permalink: p.permalink || '', kind: kind(p.media_type), published_at: new Date(p.timestamp).toISOString(), likes: num(v.likes), comments: num(v.replies), shares: num(v.reposts) === null ? null : (v.reposts || 0) + (v.quotes || 0), views: num(v.views) };
      }));
    }
    case 'tiktok': return ((await json(`${TT}/video/list/?fields=id,title,video_description,cover_image_url,share_url,create_time,like_count,comment_count,share_count,view_count`, { max_count: 20 }, bearer(token))).j.data?.videos || []).map((p: any) => ({
      external_id: String(p.id), caption: p.video_description || p.title || '', thumb_url: p.cover_image_url || '', permalink: p.share_url || '', kind: 'Video', published_at: new Date(p.create_time * 1000).toISOString(), likes: num(p.like_count), comments: num(p.comment_count), shares: num(p.share_count), views: num(p.view_count) }));
    case 'x': {
      const r = await get(`${X}/users/${account}/tweets`, { max_results: '20', exclude: 'retweets,replies', 'tweet.fields': 'created_at,public_metrics,attachments', expansions: 'attachments.media_keys', 'media.fields': 'type,url,preview_image_url' }, bearer(token));
      const files = new Map<string, any>((r.includes?.media || []).map((m: any) => [m.media_key, m]));
      return (r.data || []).map((p: any) => { const keys = p.attachments?.media_keys || [], m = files.get(keys[0]), k = p.public_metrics || {}; return {
        external_id: p.id, caption: p.text || '', thumb_url: m?.url || m?.preview_image_url || '', permalink: `https://x.com/i/status/${p.id}`, kind: keys.length > 1 ? 'Carousel' : kind(m?.type || ''), published_at: new Date(p.created_at).toISOString(), likes: num(k.like_count), comments: num(k.reply_count), shares: num(k.retweet_count), views: num(k.impression_count) }; });
    }
    case 'linkedin': return null;
  }
}
export type Comment = { id: string; text: string; by: string; at: string };
export async function readComments(n: NetworkId, post: string, access_token: string): Promise<Comment[]> {
  if (n === 'facebook') return ((await get(`${FB}/${post}/comments`, { access_token, fields: 'id,message,from,created_time', order: 'reverse_chronological', limit: '50' })).data || []).map((c: any) => ({ id: c.id, text: c.message || '', by: c.from?.name || 'Facebook user', at: new Date(c.created_time).toISOString() }));
  if (n === 'instagram') return ((await get(`${IG}/${post}/comments`, { access_token, fields: 'id,text,username,timestamp' })).data || []).map((c: any) => ({ id: c.id, text: c.text || '', by: c.username || 'Instagram user', at: new Date(c.timestamp).toISOString() }));
  if (n === 'threads') return ((await get(`${TH}/${post}/replies`, { access_token, fields: 'id,text,username,timestamp' })).data || []).map((c: any) => ({ id: c.id, text: c.text || '', by: c.username || 'Threads user', at: new Date(c.timestamp).toISOString() }));
  return [];
}
export async function answer(n: NetworkId, account: string, comment: string, text: string, access_token: string) {
  if (n === 'facebook') return void (await form(`${FB}/${comment}/comments`, { message: text, access_token }));
  if (n === 'instagram') return void (await form(`${IG}/${comment}/replies`, { message: text, access_token }));
  if (n === 'threads') {
    const { id } = await form(`${TH}/${account}/threads`, { media_type: 'TEXT', text, reply_to_id: comment, access_token });
    return void (await form(`${TH}/${account}/threads_publish`, { creation_id: id, access_token }));
  }
  throw new NetError('Comments on this network cannot be answered here.', true);
}
