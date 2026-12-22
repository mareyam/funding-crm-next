import 'server-only';
import { createClient } from '@/lib/supabase/server';

// Google OAuth and API calls. Server only: the client secret and tokens never reach the browser.
// Gmail is read, and drafts are made for lender submissions (gmail.compose): nothing is ever sent or
// deleted; a person opens Gmail and presses Send. Sheets can be read, and written only for the
// Jotform copy (lib/jotform/range.ts JOTFORM_SHEET); imports never change a sheet.
export const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly', // only to be told when a synced sheet changes
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
];

export function googleConfig() {
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET, key = process.env.GOOGLE_TOKEN_KEY;
  const missing = [!id && 'GOOGLE_CLIENT_ID', !secret && 'GOOGLE_CLIENT_SECRET', !key && 'GOOGLE_TOKEN_KEY'].filter(Boolean) as string[];
  let keyBuf: Buffer | null = null;
  if (key) { keyBuf = Buffer.from(key, 'base64'); if (keyBuf.length !== 32) { missing.push('GOOGLE_TOKEN_KEY (must be 32 bytes, base64)'); keyBuf = null; } }
  return { ok: missing.length === 0, missing, id: id ?? '', secret: secret ?? '', key: keyBuf };
}

import { decrypt } from './crypto';
export { encrypt, decrypt } from './crypto';

// ---------- who is calling ----------
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

/** The signed-in owner and their workspace. Google features are owner-only. */
export async function ownerContext() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, role, name, access' as 'id, workspace_id, role, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw new HttpError(403, 'This account is not part of a workspace.');
  if (m.role !== 'owner') throw new HttpError(403, 'Only the workspace owner can connect Google and import data.');
  return { sb, user, memberId: m.id as string, ws: m.workspace_id as string, access: (m as unknown as { access: string }).access };
}
/** Global Admin only: connecting Google, backups and Funding Book jobs. */
export async function globalContext() {
  const c = await ownerContext();
  if (c.access !== 'global_admin') throw new HttpError(403, 'Only a Global Admin can do this.');
  return c;
}

/** Imports must wait until the owner's first visit has set up the workspace (that setup starts from a clean slate). */
export async function requireReady(ctx: Awaited<ReturnType<typeof ownerContext>>) {
  const { data } = await ctx.sb.from('workspaces').select('initialized_at').eq('id', ctx.ws).single();
  if (!data?.initialized_at) throw new HttpError(409, 'Open the CRM once first so your workspace finishes setting up, then try again.');
}

export function fail(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  const message = e instanceof Error ? e.message : String(e);
  if (status === 500) console.error('[google]', e);
  return Response.json({ error: message }, { status });
}

// ---------- OAuth ----------
export function authUrl(origin: string, state: string) {
  const c = googleConfig();
  const p = new URLSearchParams({
    client_id: c.id, redirect_uri: `${origin}/auth/google/callback`, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'select_account consent', include_granted_scopes: 'true', state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

/** fetch that retries network failures (not HTTP errors) a few times. */
async function netFetch(url: string, init: RequestInit, tries = 4): Promise<Response> {
  for (let i = 1; ; i++) {
    try { return await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) }); }
    catch (e) { if (i >= tries) throw new HttpError(503, `Could not reach Google (${(e as Error).message}). Try again in a moment.`); await new Promise((z) => setTimeout(z, 800 * i)); }
  }
}
async function tokenCall(body: Record<string, string>) {
  const r = await netFetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status === 400 ? 400 : 502, `Google sign-in failed: ${j.error_description || j.error || r.status}`);
  return j as { access_token: string; refresh_token?: string; scope?: string; id_token?: string; expires_in: number };
}
export function exchangeCode(code: string, origin: string) {
  const c = googleConfig();
  return tokenCall({ code, client_id: c.id, client_secret: c.secret, redirect_uri: `${origin}/auth/google/callback`, grant_type: 'authorization_code' });
}

export const WORKSPACE_MAILBOX = 'info@allstatefundpros.com';
/** A fresh access token for a workspace's Google connection (background jobs: no signed-in user). */
export async function workspaceToken(sb: any, ws: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const c = googleConfig();
  if (!c.ok || !c.key) throw new HttpError(503, 'Google is not set up on the server.');
  // the workspace mailbox is info@ (reads lender emails, sends from info@); any other connection only if info@ is not connected
  const { data: rows } = await sb.from('google_connections').select('*').eq('workspace_id', ws).order('updated_at', { ascending: false });
  const row = ((rows || []) as any[]).find((r) => String(r.google_email || '').toLowerCase() === WORKSPACE_MAILBOX) || (rows || [])[0];
  if (!row) throw new HttpError(409, 'Connect your Google account first.');
  const t = await tokenCall({ refresh_token: decrypt(row.refresh_token_enc, c.key), client_id: c.id, client_secret: c.secret, grant_type: 'refresh_token' });
  return { token: t.access_token as string, row };
}

/** A fresh access token for the owner's stored Google connection. */
export async function accessToken(ctx: Awaited<ReturnType<typeof ownerContext>>) {
  const c = googleConfig();
  if (!c.ok || !c.key) throw new HttpError(503, `Google is not set up on the server yet (missing ${c.missing.join(', ')}).`);
  // the signed-in person's own Google connection, else the team's shared one (Christine's), so nobody else has to connect
  const own = await ctx.sb.from('google_connections').select('*').eq('workspace_id', ctx.ws).eq('user_id', ctx.user.id).maybeSingle();
  let row = own.data;
  if (!row && process.env.SUPABASE_SERVICE_ROLE_KEY) { // saved connections are private to their owner, so read the shared one with the server key
    const { createClient: admin } = await import('@supabase/supabase-js');
    const sa = admin(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    row = (await sa.from('google_connections').select('*').eq('workspace_id', ctx.ws).order('updated_at', { ascending: false }).limit(1).maybeSingle()).data;
  }
  if (!row) throw new HttpError(409, 'Connect your Google account first.');
  let refresh: string;
  try { refresh = decrypt(row.refresh_token_enc, c.key); } catch { throw new HttpError(409, 'The saved Google connection cannot be read. Disconnect and connect again.'); }
  const t = await tokenCall({ refresh_token: refresh, client_id: c.id, client_secret: c.secret, grant_type: 'refresh_token' })
    .catch((e) => { if (e instanceof HttpError && e.status === 503) throw e; throw new HttpError(409, `${e.message}. Disconnect and connect Google again.`); });
  return { token: t.access_token, row };
}

export async function google<T = any>(token: string, url: string): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await netFetch(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.error?.message || r.statusText;
    if (r.status === 403 || r.status === 404) throw new HttpError(r.status, `Google said: ${msg}. Check the link and that this Google account can open it.`);
    throw new HttpError(502, `Google said: ${msg}`);
  }
  return j as T;
}

/** Spreadsheet id from a full link or a bare id. */
export function spreadsheetId(input: string) {
  const s = String(input || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/) || s.match(/^([A-Za-z0-9_-]{20,})$/);
  if (!m) throw new HttpError(400, 'That does not look like a Google Sheets link.');
  return m[1];
}

/** Every Google connection of the workspace, each tested: can its token be refreshed and its Gmail read? */
export async function checkConnections(sb: any, ws: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const c = googleConfig();
  const { data: rows } = await sb.from('google_connections').select('google_email, refresh_token_enc, scopes, updated_at, gmail_last_sync_at').eq('workspace_id', ws);
  const out = [];
  for (const r of (rows || []) as any[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      const t = await tokenCall({ refresh_token: decrypt(r.refresh_token_enc, c.key!), client_id: c.id, client_secret: c.secret, grant_type: 'refresh_token' });
      const p = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { authorization: `Bearer ${t.access_token}` } });
      const j = await p.json().catch(() => ({}));
      out.push({ email: r.google_email, ok: p.ok, gmail: p.ok ? j.emailAddress : j?.error?.message, canSend: (r.scopes || []).some((x: string) => /gmail\.(compose|send)/.test(x)), lastSync: r.gmail_last_sync_at, mailbox: String(r.google_email).toLowerCase() === WORKSPACE_MAILBOX });
    } catch (e) { out.push({ email: r.google_email, ok: false, gmail: (e as Error).message }); }
  }
  return out;
}
