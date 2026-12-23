import 'server-only';
import { watched } from '@/lib/alerts/errors';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Automatic daily backup: a full copy of the workspace's records as one JSON file in the private
// Supabase Storage bucket "backups" (<workspace>/<YYYY-MM-DD>.json). Keeps the last 30 days.
// Google/Gmail tokens (integrations) are never copied.
export const BACKUP_TABLES = ['deals', 'leads', 'merchants', 'submissions', 'offers', 'documents', 'fundings', 'activities', 'tasks', 'calendar_events', 'calls',
  'conversations', 'contacts', 'lenders', 'members', 'invites', 'deal_notes', 'intake_items', 'pipeline_stages', 'do_not_call',
  'nurture_merchants', 'nurture_emails', 'nurture_events',
  'email_workflows', 'email_workflow_steps', 'email_workflow_people', 'email_workflow_history'];
const KEEP = 30;
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function all(sb: any, table: string, ws: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select('*').eq('workspace_id', ws).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Makes today's backup if there is none yet (safe to call every hour). */
export const dailyBackup = (sb: any, ws: string, force = false) => watched(sb, ws, 'Daily backup', () => makeBackup(sb, ws, force));
async function makeBackup(sb: any, ws: string, force: boolean) {
  const day = nyDay(), path = `${ws}/${day}.json`;
  const { data: list } = await sb.storage.from('backups').list(ws, { limit: 1000, sortBy: { column: 'name', order: 'desc' } });
  const files = ((list || []) as any[]).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f.name));
  if (!force && files.some((f) => f.name === `${day}.json`)) return { skipped: 'already backed up today', path };
  const tables: Record<string, any[]> = {}, counts: Record<string, number> = {}, errors: string[] = [];
  for (const t of BACKUP_TABLES) {
    try { tables[t] = await all(sb, t, ws); counts[t] = tables[t].length; } catch (e) { errors.push(`${t}: ${(e as Error).message}`); }
  }
  const body = JSON.stringify({ workspace_id: ws, made_at: new Date().toISOString(), counts, errors, tables });
  const up = await sb.storage.from('backups').upload(path, new Blob([body], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
  if (up.error) throw new Error('backup upload: ' + up.error.message);
  const old = files.map((f) => f.name).filter((n) => n !== `${day}.json`).slice(KEEP - 1);
  if (old.length) await sb.storage.from('backups').remove(old.map((n) => `${ws}/${n}`));
  return { path, counts, errors, bytes: body.length, removedOld: old.length };
}
