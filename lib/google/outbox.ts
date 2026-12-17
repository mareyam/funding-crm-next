import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */

// Every email the CRM sends: From info@ (Gmail uses it when it is the connected account or a "Send mail as"
// address of it; otherwise Gmail shows the connected account), and a blind copy to Maryam + Christine (user's rule, 12/17-18).
export const MAIL_FROM = 'info@allstatefundpros.com';
export const MAIL_BCC = 'maryam@allstatefundpros.com, christine@allstatefundpros.com';
export const MAIL_TEST = 'maryam@allstatefundpros.com'; // test emails go only here
export const OUT_HEADERS = `From: Allstate Fund Pros <${MAIL_FROM}>\r\nBcc: ${MAIL_BCC}\r\n`;

// Safety switch (integrations key 'mail_direct'): OFF = lender emails and stip replies stay Gmail drafts as before;
// ON = they are sent. It stays off until a test email to Maryam has been checked (rule: test before real customers).
export async function directOn(sb: any, ws: string) {
  const { data } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'mail_direct').maybeSingle();
  return !!(data as any)?.config?.on;
}
export async function setDirect(sb: any, ws: string, on: boolean, by: string) {
  const r = await sb.from('integrations').upsert({ workspace_id: ws, key: 'mail_direct', connected: on, config: { on, by, at: new Date().toISOString() } }, { onConflict: 'workspace_id,key' });
  if (r.error) throw new Error(r.error.message);
}

/** Save a full MIME message as a Gmail draft (switch off). */
export async function draftMime(token: string, raw: string, threadId?: string | null) {
  const b64url = Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { raw: b64url, ...(threadId ? { threadId } : {}) } }), signal: AbortSignal.timeout(120_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Gmail said: ${j?.error?.message || r.statusText}`), { status: r.status });
  return { id: j.id as string };
}

/** Send a full MIME message (text, not base64) straight away. Returns Gmail's {id, threadId}. */
export async function sendMime(token: string, raw: string, threadId?: string | null) {
  const b64url = Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: b64url, ...(threadId ? { threadId } : {}) }), signal: AbortSignal.timeout(120_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Gmail said: ${j?.error?.message || r.statusText}`), { status: r.status });
  return { id: j.id as string, threadId: j.threadId as string };
}

/** From / To / Bcc of a sent message, read back from Gmail (used by the test send). */
export async function sentHeaders(token: string, id: string) {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Bcc&metadataHeaders=Subject`, { headers: { authorization: `Bearer ${token}` } });
  const j: any = await r.json().catch(() => ({}));
  return Object.fromEntries(((j.payload?.headers || []) as any[]).map((h) => [h.name, h.value]));
}
