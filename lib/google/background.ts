/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { errorsOf, tellErrors, watched } from '@/lib/alerts/errors';
import { stipFollowup } from './stips';
import { createClient } from '@supabase/supabase-js';
import { fundingBookJob } from '@/lib/google/fundingBook';
import { google, workspaceToken } from '@/lib/google/server';
import { processInbox } from '@/lib/google/gmailProcess';
import { runImport, type Source } from '@/lib/google/importer';
import { claudeConfigured } from '@/lib/claude/server';
import { JOTFORM_AUTO, processNew } from '@/lib/jotform/auto';
import { deadline } from '@/lib/jobs/queue';
import { writeInboxSheet } from '@/lib/google/inboxSheet';

// Jobs that run with no browser open (webhooks and the daily timer). They use the service-role key,
// so they act for the workspace owner without a signed-in session.

export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } }) as any;
}

export const nyMidnight = () => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const off = (new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value || 'GMT-5').replace('GMT', '');
  const m = off.match(/^([+-])(\d{1,2})(?::(\d\d))?$/);
  return Date.parse(`${day}T00:00:00${m ? `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}` : '-05:00'}`);
};

async function owner(sb: any, ws: string, userId?: string) {
  let q = sb.from('members').select('id,name').eq('workspace_id', ws).eq('active', true);
  q = userId ? q.eq('user_id', userId) : q.eq('role', 'owner');
  const { data } = await q.limit(1).maybeSingle();
  return data as { id: string; name: string } | null;
}

/** Read new Gmail for one workspace and update deals (update-only rules apply). Each email is applied once.
 *  Resumable: emails go on the job list; a run stopped part-way leaves the rest for the next run. */
export const gmailJob = (sb: any, ws: string, stopAt = deadline(240_000)) => watched(sb, ws, 'Gmail reading', () => readGmail(sb, ws, stopAt), (r: any) => [r.error, r.sheetOut?.error && `"Temp sheets for claude": ${r.sheetOut.error}`]); // one email that fails is retried, then reported by alertFailedMails
async function readGmail(sb: any, ws: string, stopAt: number) {
  if (!claudeConfigured()) return { error: 'Claude is not set up on the server.' };
  const { token, row } = await workspaceToken(sb, ws);
  const me = await owner(sb, ws, row.user_id);
  if (!me) return { error: 'No active member for the Google connection.' };
  // look back to the last run (1 hour overlap, at most 3 days), so emails from late yesterday are never skipped
  const { data: cur } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'job_cursor_gmail').maybeSingle();
  const last = Date.parse((cur?.config as any)?.at || '');
  const since = Number.isFinite(last) ? Math.max(Math.min(last - 3600e3, nyMidnight()), Date.now() - 3 * 86400e3) : nyMidnight();
  const startedAt = new Date().toISOString();
  const g = await processInbox(sb, ws, me.id, token, `${me.name || ''} <${row.google_email}>`, since, { cap: 200, stopAt });
  await sb.from('integrations').upsert({ workspace_id: ws, key: 'job_cursor_gmail', connected: true, config: { at: startedAt } }, { onConflict: 'workspace_id,key' });
  let stips: unknown = null;
  if (stopAt - Date.now() > 30_000) { try { stips = await stipFollowup(sb, ws, token); } catch (e) { g.errors.push('stips: ' + (e as Error).message); } }
  const total = { checked: g.checked, processed: g.processed, changes: g.changes.length, errors: g.errors.length, waiting: g.remaining, queue: g.queue, stips };
  // "temp sheet for claude" tab = the newest 50 inbox emails in the December layout (only that tab; only when a new email came in)
  // "Temp sheets for claude" Sheet1: one row added at the bottom per new deal-related email (never cleared). Never fails the Gmail job.
  try { (total as any).sheetOut = await writeInboxSheet(sb, ws); } catch (e) { (total as any).sheetOut = { error: (e as Error).message }; }
  await mark(sb, ws, 'gmail', total);
  return total;
}

/** Re-import the saved submission sheets for one workspace (unchanged rows are skipped). */
export const sheetsJob = (sb: any, ws: string, stopAt = deadline(240_000)) => watched(sb, ws, 'Lender sheet sync', () => syncSheets(sb, ws, stopAt), (r) => r.map((x: any) => (x.error ? `${x.sheet}: ${x.error}` : null)));
async function syncSheets(sb: any, ws: string, stopAt: number) {
  const { token, row } = await workspaceToken(sb, ws);
  const me = await owner(sb, ws, row.user_id);
  // Only the lender criteria sheet is read (lenders matched by name, never deleted). Submission sheets
  // (SUBMISSION PAGE 2026 etc.) are NOT imported any more: Gmail is the only source of submission statuses (user, 12/18).
  const { data: srcs } = await sb.from('sheet_sources').select('*').eq('workspace_id', ws).eq('kind', 'lenders');
  const out: any[] = [];
  for (const src of srcs || []) {
    if ((src as any).mapping?.paused === true) { out.push({ sheet: src.sheet_name, skipped: 'paused' }); continue; } // e.g. November: paused, only December syncs
    // rows are saved one by one, so a stopped import loses nothing; the next run skips rows that did not change
    if (stopAt - Date.now() < 60_000) { out.push({ sheet: src.sheet_name, waiting: 'next run (out of time)' }); continue; }
    try {
      const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${src.spreadsheet_id}/values/${encodeURIComponent(`'${src.sheet_name.replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
      const r = await runImport(sb, ws, me?.id as string, src as Source, v.values || []);
      await sb.from('sheet_sources').update({ last_import_at: r.at, last_result: { ...r, errors: r.errors.slice(0, 200), errorCount: r.errors.length } }).eq('id', src.id);
      await tellErrors(sb, ws, `Lender sheet sync (${src.sheet_name})`, errorsOf(r));
      out.push({ sheet: src.sheet_name, created: r.created, updated: r.updated, errors: r.errors.length });
    } catch (e) { out.push({ sheet: src.sheet_name, error: (e as Error).message }); }
  }
  // Funding Book (read only): one CRM funding per row, matched by business + lender + date; unclear rows go to review
  if (stopAt - Date.now() > 30_000) { try { const fb: any = await fundingBookJob(sb, ws); if (!fb.skipped) out.push({ fundingBook: { added: fb.added, updated: fb.updated, same: fb.same, review: fb.review?.length } }); } catch (e) { out.push({ fundingBook: { error: (e as Error).message } }); await tellErrors(sb, ws, 'Funding Book sync', [(e as Error).message]); } }
  return out;
}

/** Process today's new Jotform submissions for one workspace (deal, statements, lender match). */
export async function jotformJob(sb: any, ws: string, stopAt = deadline(240_000)) {
  if (!JOTFORM_AUTO) return { paused: 'forms are read from their email' };
  const me = await owner(sb, ws);
  if (!me) return { error: 'No workspace owner.' };
  const done = await processNew(sb, ws, me.id, 10, stopAt);
  await mark(sb, ws, 'jotform', { processed: done.length });
  return done.map((d) => ({ status: d.status, deal: d.deal, note: d.note }));
}

/** Ask Gmail to notify our Pub/Sub topic about new inbox mail. Lasts 7 days; the daily timer renews it. */
export const watchJob = (sb: any, ws: string) => watched(sb, ws, 'Gmail new-mail alerts', () => renewWatch(sb, ws));
async function renewWatch(sb: any, ws: string) {
  const topic = process.env.GMAIL_PUBSUB_TOPIC;
  if (!topic) return { skipped: 'GMAIL_PUBSUB_TOPIC is not set' };
  const { token } = await workspaceToken(sb, ws);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/watch', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ topicName: topic, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: j?.error?.message || `Gmail watch failed (${r.status})` };
  await mark(sb, ws, 'watch', { expires: new Date(+j.expiration).toISOString() });
  return { expires: new Date(+j.expiration).toISOString() };
}

/** Ask Google Drive to call us whenever a synced submission sheet changes, so the CRM updates right away.
 *  Drive alerts last at most a day: the hourly timer renews any that end within 3 hours. */
export const sheetWatchJob = (sb: any, ws: string, base = process.env.APP_URL || 'https://funding-crm-next.vercel.app') => watched(sb, ws, 'Lender sheet change alerts', () => renewSheetWatch(sb, ws, base));
async function renewSheetWatch(sb: any, ws: string, base: string) {
  const { token } = await workspaceToken(sb, ws);
  const { data: srcs } = await sb.from('sheet_sources').select('spreadsheet_id').eq('workspace_id', ws).eq('kind', 'lenders'); // submission sheets: not watched (Gmail only)
  const ids = [...new Set((srcs || []).map((x: any) => x.spreadsheet_id))] as string[];
  const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'sheet_watch').maybeSingle();
  const old: any[] = (st?.config as any)?.channels || [];
  const keep = old.filter((c) => ids.includes(c.fileId) && +c.expiration > Date.now() + 3 * 3600e3);
  const out: any[] = [];
  for (const fileId of ids) {
    if (keep.some((c) => c.fileId === fileId)) continue;
    const ch = { id: crypto.randomUUID(), token: crypto.randomUUID().replace(/-/g, '') };
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/watch?supportsAllDrives=true`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: ch.id, type: 'web_hook', address: `${base}/api/webhooks/sheets`, token: ch.token, expiration: Date.now() + 86400e3 }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { out.push({ fileId, error: j?.error?.message || `Drive watch failed (${r.status})` }); continue; }
    keep.push({ fileId, id: ch.id, token: ch.token, resourceId: j.resourceId, expiration: +j.expiration });
    out.push({ fileId, until: new Date(+j.expiration).toISOString() });
  }
  // drop alerts we no longer keep (best effort)
  for (const c of old.filter((c) => !keep.includes(c))) {
    await fetch('https://www.googleapis.com/drive/v3/channels/stop', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: c.id, resourceId: c.resourceId }) }).catch(() => null);
  }
  await sb.from('integrations').upsert({ workspace_id: ws, key: 'sheet_watch', connected: true, config: { ...(st?.config || {}), channels: keep } }, { onConflict: 'workspace_id,key' });
  return out.length ? out : { ok: 'all sheet alerts active', channels: keep.length };
}

async function mark(sb: any, ws: string, what: string, result: unknown) {
  const { data: st } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', 'background_sync').maybeSingle();
  await sb.from('integrations').upsert({ workspace_id: ws, key: 'background_sync', connected: true, config: { ...(st?.config || {}), [what]: { at: new Date().toISOString(), result } } }, { onConflict: 'workspace_id,key' });
}

export async function connectedWorkspaces(sb: any) {
  const { data } = await sb.from('google_connections').select('workspace_id, google_email');
  return (data || []) as { workspace_id: string; google_email: string }[];
}

// ---------- instant alerts seen ----------
// Each instant alert (sheet edit, new Gmail, new Jotform) notes when it arrived. The 15-minute check skips a
// source whose alert arrived in the last 15 minutes, and checks it when none did (an alert may have been lost).
export type HookSource = 'sheets' | 'gmail' | 'jotform';
export const HOOK_FRESH_MS = 15 * 60_000;
export async function markHook(sb: any, ws: string, source: HookSource) {
  try { await sb.from('integrations').upsert({ workspace_id: ws, key: `hook_seen_${source}`, connected: true, config: { at: new Date().toISOString() } }, { onConflict: 'workspace_id,key' }); }
  catch { /* never block the alert itself */ }
}
export async function hookFresh(sb: any, ws: string, source: HookSource) {
  const { data } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', `hook_seen_${source}`).maybeSingle();
  const at = Date.parse((data?.config as any)?.at || '');
  return Number.isFinite(at) && Date.now() - at < HOOK_FRESH_MS ? new Date(at).toISOString() : null;
}
