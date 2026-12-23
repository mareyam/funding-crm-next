/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared by the social media screens (browser side).
import { createClient } from '@/lib/supabase/client';
import type { Media, NetworkId, TikTokOptions } from '@/lib/social/networks';

export type Account = { id: string; network: NetworkId; name: string; handle: string; avatar_url: string; status: 'connected' | 'expired' | 'disconnected'; error: string; expires_at: string | null; last_sync_at: string | null; renews: boolean };
export type Status = 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'unsure';
export type Row = { key: string; target: string | null; post: string | null; account: string | null; status: Status; caption: string; kind: string; thumb: { url: string; type: 'image' | 'video' } | null; at: string; link: string; error: string;
  likes: number | null; comments: number | null; shares: number | null; views: number | null; own: boolean };
export type Post = { id: string; caption: string; captions: Partial<Record<NetworkId, string>>; options: Record<string, TikTokOptions>; status: string; scheduled_at: string | null; by: string; media: Media[]; accounts: string[] };
export type Board = { setup?: string; networks: Record<NetworkId, string[]>; canPost: boolean; canConnect: boolean; safe: boolean; accounts: Account[]; rows: Row[]; posts: Record<string, Post> };
/** A post being written. */
export type Draft = { id?: string; caption: string; captions: Partial<Record<NetworkId, string>>; options: Record<string, TikTokOptions>; media: Media[]; accounts: string[]; at: string };

export const STATUS: Record<Status, [string, string]> = { published: ['Published', 'good'], scheduled: ['Scheduled', 'acc'], publishing: ['Posting…', 'warn'], draft: ['Draft', ''], failed: ['Failed', 'bad'], unsure: ['Check it', 'warn'] };

async function read(r: Response) { const j: any = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.error || `Error ${r.status}`); return j; }
export const socGet = async (q = '') => read(await fetch('/api/social' + q, { cache: 'no-store' }));
export const socPost = async (action: string, extra: any = {}) => read(await fetch('/api/social', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) }));

export const day = (t: string | number | Date) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
export const time = (t: string | number | Date) => new Date(t).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
const two = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const localInput = (t: string | Date) => { const d = new Date(t); return `${isoDay(d)}T${two(d.getHours())}:${two(d.getMinutes())}`; };
export const people = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

/** Any picture becomes a JPG: Instagram takes nothing else. At most 2160 px on the long side. */
async function toJpeg(f: File): Promise<{ file: Blob; width: number; height: number }> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch { throw new Error(`${f.name} could not be opened. Use a JPG, PNG or WebP picture.`); }
  const k = Math.min(1, 2160 / Math.max(bmp.width, bmp.height)), width = Math.round(bmp.width * k), height = Math.round(bmp.height * k), c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.drawImage(bmp, 0, 0, width, height);
  const file = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92)); if (!file) throw new Error(`${f.name} could not be converted.`);
  return { file, width, height };
}
const videoInfo = (url: string) => new Promise<{ width: number; height: number; duration: number }>((ok) => {
  const v = document.createElement('video'), none = () => ok({ width: 0, height: 0, duration: 0 });
  v.preload = 'metadata'; v.onloadedmetadata = () => ok({ width: v.videoWidth, height: v.videoHeight, duration: v.duration || 0 }); v.onerror = none; setTimeout(none, 8000); v.src = url;
});
export async function upload(f: File): Promise<Media> {
  const video = f.type.startsWith('video/');
  if (!video && !f.type.startsWith('image/')) throw new Error(`${f.name} is not a picture or a video.`);
  if (f.size > 52428800) throw new Error(`${f.name} is larger than 50 MB.`);
  const pic = video ? null : await toJpeg(f), file = pic?.file || f, mime = video ? f.type : 'image/jpeg', url = URL.createObjectURL(file);
  const { path, token } = await socPost('upload', { mime, size: file.size });
  const { error } = await createClient().storage.from('social-media').uploadToSignedUrl(path, token, file, { contentType: mime });
  if (error) throw new Error(`${f.name} could not be uploaded: ${error.message}`);
  return { path, type: video ? 'video' : 'image', mime, size: file.size, url, ...(pic ? { width: pic.width, height: pic.height } : await videoInfo(url)) };
}
