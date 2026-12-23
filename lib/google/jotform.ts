/* eslint-disable @typescript-eslint/no-explicit-any */
// Jotform submissions that arrive by email (read only). Finds the notification emails Jotform sends,
// reads the form answers from the email body, and collects the uploaded files: real attachments, or
// Jotform upload links when the form sends links instead.
import { download } from '@/lib/jotform/api';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function g(token: string, url: string) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      // over Gmail's per-minute limit: wait and try again (up to about a minute and a half)
      if ((r.status === 429 || /quota|rate limit/i.test(j?.error?.message || '')) && i < 6) { await new Promise((z) => setTimeout(z, 5000 * (i + 1))); continue; }
      if (!r.ok) throw Object.assign(new Error(`Gmail said: ${j?.error?.message || r.statusText}`), { fatal: true });
      return j;
    } catch (e: any) { if (e?.fatal || i >= 3) throw e; await new Promise((z) => setTimeout(z, 800 * (i + 1))); }
  }
}

const b64 = (s: string) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

/** HTML email → readable text, keeping table rows as "Label: value" lines. */
export function htmlToText(html: string) {
  return decode(html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

export type JotFile = { name: string; mime: string; size: number; attachmentId?: string; url?: string };
export type JotMail = { id: string; subject: string; from: string; to?: string; date: number; text: string; files: JotFile[]; submissionId: string; threadId?: string; messageId?: string };

function walk(p: any, out: { html: string[]; plain: string[]; files: JotFile[] }) {
  if (!p) return;
  const mime = String(p.mimeType || '');
  // an email attached to this one: Gmail already lists the files inside it, so the attached email itself is not a file
  const opened = mime === 'message/rfc822' && p.parts?.length;
  if (opened) { /* its parts are read below */ }
  else if (p.filename && p.body?.attachmentId) out.files.push({ name: p.filename, mime: mime || 'application/octet-stream', size: +p.body.size || 0, attachmentId: p.body.attachmentId });
  else if (mime === 'text/html' && p.body?.data) out.html.push(b64(p.body.data).toString('utf8'));
  else if (mime === 'text/plain' && p.body?.data) out.plain.push(b64(p.body.data).toString('utf8'));
  for (const c of p.parts || []) walk(c, out);
}

export const JOTFORM_QUERY = 'from:jotform.com';

/** Jotform emails since `sinceMs`, newest first, with answers as text and the files they carry. */
export async function findJotform(token: string, sinceMs: number, cap = 50, query = JOTFORM_QUERY): Promise<JotMail[]> {
  const q = `${query} after:${Math.floor(sinceMs / 1000)}`;
  const ids: string[] = [];
  let page = '';
  do {
    const j = await g(token, `${API}/messages?maxResults=100&q=${encodeURIComponent(q)}${page ? `&pageToken=${page}` : ''}`);
    for (const m of j.messages || []) ids.push(m.id);
    page = j.nextPageToken || '';
  } while (page && ids.length < cap);
  return getMails(token, ids.slice(0, cap));
}

/** Message ids matching a Gmail search, newest first (up to `cap`). */
export async function listIds(token: string, q: string, cap = 500) {
  const ids: string[] = [];
  let page = '';
  do {
    const j = await g(token, `${API}/messages?maxResults=100&q=${encodeURIComponent(q)}${page ? `&pageToken=${page}` : ''}`);
    for (const m of j.messages || []) ids.push(m.id);
    page = j.nextPageToken || '';
  } while (page && ids.length < cap);
  return ids.slice(0, cap);
}

/** Full messages by id: answers as text and the files they carry. */
export async function getMails(token: string, ids: string[]): Promise<JotMail[]> {
  const out: JotMail[] = [];
  // a few at a time keeps it quick without hitting Gmail's rate limit
  const got: any[] = [];
  for (let i = 0; i < ids.length; i += 4) got.push(...await Promise.all(ids.slice(i, i + 4).map((id) => g(token, `${API}/messages/${id}?format=full`))));
  for (const m of got) {
    const h = (n: string) => (m.payload?.headers || []).find((x: any) => x.name.toLowerCase() === n.toLowerCase())?.value || '';
    const parts = { html: [] as string[], plain: [] as string[], files: [] as JotFile[] };
    walk(m.payload, parts);
    const html = parts.html.join('\n');
    const text = parts.html.length ? htmlToText(html) : parts.plain.join('\n');
    // uploaded files sent as links instead of attachments
    const links = new Set<string>();
    for (const mm of (html + '\n' + parts.plain.join('\n')).matchAll(/https?:\/\/[^\s"'<>]*jotform[^\s"'<>]*\/uploads\/[^\s"'<>]+/gi)) links.add(decode(mm[0]));
    for (const url of links) {
      const name = decodeURIComponent(url.split('?')[0].split('/').pop() || 'file');
      if (!parts.files.some((f) => f.name === name)) parts.files.push({ name, mime: /\.pdf$/i.test(name) ? 'application/pdf' : '', size: 0, url });
    }
    const sub = (html.match(/\/(\d{15,20})\//) || text.match(/submission[^\d]{0,20}(\d{15,20})/i) || [])[1] || '';
    out.push({ id: m.id, subject: h('Subject'), from: h('From'), to: [h('To'), h('Cc')].filter(Boolean).join(', '), date: +m.internalDate || Date.now(), text: text.slice(0, 20000), files: parts.files, submissionId: sub, threadId: m.threadId, messageId: h('Message-ID') || h('Message-Id') });
  }
  return out;
}

/** The bytes of one file: a Gmail attachment, or a Jotform upload link (downloaded with the Jotform API key; the link alone asks for a login). */
export async function fileBytes(token: string, mailId: string, f: JotFile): Promise<{ data: Buffer; mime: string } | { error: string }> {
  if (f.attachmentId) {
    const j = await g(token, `${API}/messages/${mailId}/attachments/${f.attachmentId}`);
    return { data: b64(j.data), mime: f.mime };
  }
  if (!f.url) return { error: 'no file' };
  if (/^https:\/\/(www\.|eu\.)?jotform\.com\/uploads\//.test(f.url)) {
    for (let i = 0; ; i++) {
      try { const d = await download(f.url); return { data: d.data, mime: d.mime }; }
      catch (e) { if (i >= 2) return { error: `could not be downloaded from Jotform: ${(e as Error).message}` }; await new Promise((z) => setTimeout(z, 1000 * (i + 1))); }
    }
  }
  try {
    const r = await fetch(f.url, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || /text\/html/i.test(type)) return { error: `Jotform did not hand over the file (${r.status}${/html/.test(type) ? ', asks for a login' : ''})` };
    return { data: Buffer.from(await r.arrayBuffer()), mime: type.split(';')[0] || f.mime };
  } catch { return { error: 'could not download from Jotform' }; }
}
