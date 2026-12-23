// The 6 networks: names, limits and the check every post goes through (browser and server use the same one).
export type NetworkId = 'facebook' | 'instagram' | 'tiktok' | 'linkedin' | 'threads' | 'x';
export type Media = { path: string; type: 'image' | 'video'; mime: string; size: number; width?: number; height?: number; duration?: number; url?: string };
/** TikTok asks for these on every post; the person picks them, nothing is chosen for them. */
export type TikTokOptions = { privacy?: string; comment?: boolean; duet?: boolean; stitch?: boolean; commercial?: boolean; ownBrand?: boolean; branded?: boolean };

export const NETWORKS: Record<NetworkId, { name: string; color: string; max: number; images: number; mix: boolean; needs: string; env: [string, string]; portal: string; connects: string }> = {
  facebook: { name: 'Facebook', color: '#0866ff', max: 63206, images: 10, mix: false, needs: '', env: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'], portal: 'https://developers.facebook.com/apps/', connects: 'Pages you manage' },
  instagram: { name: 'Instagram', color: '#e1306c', max: 2200, images: 10, mix: true, needs: 'media', env: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'], portal: 'https://developers.facebook.com/apps/', connects: 'A business or creator account' },
  tiktok: { name: 'TikTok', color: '#111111', max: 2200, images: 0, mix: false, needs: 'video', env: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'], portal: 'https://developers.tiktok.com/apps/', connects: 'One account, videos only' },
  linkedin: { name: 'LinkedIn', color: '#0a66c2', max: 3000, images: 20, mix: false, needs: '', env: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'], portal: 'https://www.linkedin.com/developers/apps', connects: 'Your profile, and company pages once LinkedIn approves' },
  threads: { name: 'Threads', color: '#111111', max: 500, images: 20, mix: true, needs: '', env: ['THREADS_APP_ID', 'THREADS_APP_SECRET'], portal: 'https://developers.facebook.com/apps/', connects: 'One account' },
  x: { name: 'X', color: '#111111', max: 280, images: 4, mix: false, needs: '', env: ['X_CLIENT_ID', 'X_CLIENT_SECRET'], portal: 'https://console.x.com/', connects: 'One account' },
};
export const NETWORK_IDS = Object.keys(NETWORKS) as NetworkId[];
export const isNetwork = (x: unknown): x is NetworkId => typeof x === 'string' && Object.hasOwn(NETWORKS, x);
/** Networks whose comments can be read and answered here. */
export const HAS_COMMENTS: NetworkId[] = ['facebook', 'instagram', 'threads'];

const graphemes = (s: string) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);
const isEmoji = (g: string) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(g);
/** Length the way each network counts it: X counts links as 23 and emoji as 2, Threads counts emoji by bytes. */
export function textLength(n: NetworkId, text: string) {
  if (n === 'x') {
    let sum = 0;
    const rest = text.normalize('NFC').replace(/https?:\/\/\S+/g, () => { sum += 23; return ''; });
    for (const g of graphemes(rest)) {
      if (isEmoji(g)) { sum += 2; continue; }
      for (const ch of g) { const c = ch.codePointAt(0)!; sum += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2; }
    }
    return sum;
  }
  if (n === 'threads') return graphemes(text).reduce((a, g) => a + (isEmoji(g) ? new TextEncoder().encode(g).length : [...g].length), 0);
  return text.length;
}

/** Why this post cannot go to this network. Empty = fine. */
export function problems(n: NetworkId, text: string, media: Pick<Media, 'type'>[], tiktok?: TikTokOptions): string[] {
  const N = NETWORKS[n], out: string[] = [], len = textLength(n, text), videos = media.filter((m) => m.type === 'video').length, images = media.length - videos;
  if (!text.trim() && !media.length) return ['Write something or add a picture.'];
  if (len > N.max) out.push(`${N.name} allows ${N.max.toLocaleString('en-US')} characters. This has ${len.toLocaleString('en-US')}.`);
  if (n === 'tiktok') {
    if (media.length !== 1 || videos !== 1) out.push('TikTok needs exactly one video.');
    if (!tiktok?.privacy) out.push('Choose who can see it on TikTok.');
    if (tiktok?.commercial && !tiktok.ownBrand && !tiktok.branded) out.push('TikTok: say if it promotes your brand, someone else, or both.');
    if (tiktok?.commercial && tiktok.branded && tiktok.privacy === 'SELF_ONLY') out.push('TikTok: branded content cannot be private.');
    return out;
  }
  if (N.needs === 'media' && !media.length) out.push(`${N.name} needs a picture or a video.`);
  if (n === 'instagram' && (text.match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) out.push('Instagram allows 30 hashtags.');
  if (N.mix) { if (media.length > N.images) out.push(`${N.name} allows ${N.images} pictures or videos.`); }
  else if (videos && images) out.push(`${N.name} cannot mix pictures and videos in one post.`);
  else if (videos > 1) out.push(`${N.name} allows one video.`);
  else if (images > N.images) out.push(`${N.name} allows ${N.images} pictures.`);
  return out;
}

export const textFor = (n: NetworkId, p: { caption: string; captions?: Partial<Record<NetworkId, string>> }) => p.captions?.[n] ?? p.caption;
export const kindOf = (media: Pick<Media, 'type'>[]) => (!media.length ? 'Text' : media.length > 1 ? 'Carousel' : media[0].type === 'video' ? 'Video' : 'Photo');
