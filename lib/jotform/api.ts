/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Jotform API (server only; the key never reaches the browser).
const BASE = 'https://api.jotform.com';
export const jotformConfigured = () => !!process.env.JOTFORM_API_KEY;
const key = () => { const k = process.env.JOTFORM_API_KEY; if (!k) throw new Error('JOTFORM_API_KEY is not set on the server.'); return k; };

async function jf(path: string, params: Record<string, string> = {}, init?: RequestInit) {
  const u = new URL(BASE + path);
  u.searchParams.set('apiKey', key());
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(u, { ...init, cache: 'no-store', signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.responseCode !== 200) throw Object.assign(new Error(`Jotform said: ${j.message || r.statusText}`), { fatal: r.status < 500 });
      return j.content;
    } catch (e: any) { if (e?.fatal || i >= 3) throw e; await new Promise((z) => setTimeout(z, 800 * (i + 1))); }
  }
}

/** Midnight today in the Jotform account's time zone (New York), as Jotform's filter wants it. */
export function todayStart(tz = 'America/New_York') {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return `${d} 00:00:00`;
}

export type Answer = { label: string; type: string; value: string; files: string[] };
export type Row = { submission_id: string; form_id: string; form_title: string; submitted_at: string; business: string; contact_name: string; email: string; phone: string; answers: Answer[]; files: { label: string; name: string; url: string }[] };

const text = (a: any): string => {
  const v = a?.answer;
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(String).join(', ');
  if (typeof v === 'object') return a?.prettyFormat || Object.values(v).filter(Boolean).join(' ');
  return String(v);
};
const isUrl = (s: string) => /^https?:\/\//.test(s);
const sensitive = (label: string) => /\b(ssn|social security)\b/i.test(label);

/** Jotform submission → CRM row. SSNs keep only the last 4 digits. */
export function toRow(s: any, formTitle: string): Row {
  const answers: Answer[] = [];
  const files: Row['files'] = [];
  const list = Object.values(s.answers || {}).sort((a: any, b: any) => (+a.order || 0) - (+b.order || 0)) as any[];
  for (const a of list) {
    const label = String(a.text || a.name || '').replace(/:\s*$/, '').trim();
    if (!label || ['control_head', 'control_button', 'control_text', 'control_divider', 'control_image'].includes(a.type)) continue;
    let value = text(a).trim();
    const urls = (Array.isArray(a.answer) ? a.answer : [a.answer]).filter((x: any) => typeof x === 'string' && isUrl(x) && /\/uploads\//.test(x));
    if (a.type === 'control_signature' && isUrl(value)) value = '(signed)';
    else if (urls.length) { value = urls.map((u: string) => decodeURIComponent(u.split('/').pop() || '')).join(', '); for (const u of urls) files.push({ label, name: decodeURIComponent(u.split('/').pop() || 'file'), url: u }); }
    if (!value) continue;
    if (sensitive(label)) { const d = value.replace(/\D/g, ''); value = d.length >= 4 ? `***-**-${d.slice(-4)}` : '(hidden)'; }
    answers.push({ label, type: String(a.type || ''), value: value.slice(0, 4000), files: urls });
  }
  const find = (re: RegExp) => answers.find((x) => re.test(x.label) && !x.files.length)?.value || '';
  const name = find(/owner name|full name|^name\b|officer/i);
  return {
    submission_id: String(s.id), form_id: String(s.form_id), form_title: formTitle,
    submitted_at: nyToIso(String(s.created_at)), // Jotform reports New York time
    business: find(/legal.*name|corporate name|business name|company/i), contact_name: name,
    email: find(/e-?mail/i), phone: find(/cell|mobile|phone|telephone/i), answers, files,
  };
}

/** "2026-12-14 11:51:25" in New York time → ISO (handles daylight saving). */
export function nyToIso(t: string) {
  const guess = new Date(t.replace(' ', 'T') + 'Z');
  const ny = new Date(guess.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() + (utc.getTime() - ny.getTime())).toISOString();
}

let formTitles: Map<string, string> | null = null;
export async function titles() {
  if (formTitles) return formTitles;
  const forms = (await jf('/user/forms', { limit: '1000' })) as any[];
  formTitles = new Map(forms.map((f) => [String(f.id), String(f.title || '').trim()]));
  return formTitles;
}
export async function forms() { return (await jf('/user/forms', { limit: '1000' })) as any[]; }

/** Every submission since `since` (Jotform time, default today), all forms. */
export async function submissionsSince(since = todayStart()) {
  const t = await titles();
  const out: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = (await jf('/user/submissions', { limit: '1000', offset: String(offset), orderby: 'created_at', filter: JSON.stringify({ 'created_at:gt': since }) })) as any[];
    for (const s of page || []) if (s.status !== 'DELETED') out.push(toRow(s, t.get(String(s.form_id)) || ''));
    if (!page || page.length < 1000) break;
  }
  return out;
}

export async function submission(id: string) {
  const s = await jf(`/submission/${encodeURIComponent(id)}`);
  return toRow(s, (await titles()).get(String(s.form_id)) || '');
}

/** Download an uploaded file (Jotform upload links need the API key). */
export async function download(url: string) {
  if (!/^https:\/\/(www\.|eu\.)?jotform\.com\/uploads\//.test(url)) throw new Error('not a Jotform upload link');
  const u = new URL(url); u.searchParams.set('apiKey', key());
  const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(90_000) });
  const type = (r.headers.get('content-type') || '').split(';')[0];
  if (!r.ok || type === 'text/html') throw new Error(`Jotform did not hand over the file (${r.status})`);
  const name = decodeURIComponent(url.split('?')[0].split('/').pop() || 'file');
  const mime = type === 'application/octet-stream' && /\.pdf$/i.test(name) ? 'application/pdf' : type || 'application/octet-stream';
  return { data: Buffer.from(await r.arrayBuffer()), mime, name };
}

export async function webhooks(formId: string) { return Object.values((await jf(`/form/${formId}/webhooks`)) || {}) as string[]; }
export async function addWebhook(formId: string, url: string) {
  const body = new URLSearchParams({ webhookURL: url });
  return jf(`/form/${formId}/webhooks`, {}, { method: 'POST', body });
}
