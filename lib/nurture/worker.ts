import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@supabase/supabase-js';
import { workspaceToken } from '@/lib/google/server';
import { tellErrors } from '@/lib/alerts/errors';
import { tick } from './engine';

// Background runner for the Nurture Sequence: sends due emails (when switched on) and reads replies every
// 5 minutes, with no browser open. Needs SUPABASE_SERVICE_ROLE_KEY on the server (it reads every workspace
// that uses Nurture). Without that key the CRM runs the same pass from any open owner page instead.
const EVERY = 5 * 60_000;
const g = globalThis as any;

export function startNurtureWorker() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.log('[nurture] background runner off (no SUPABASE_SERVICE_ROLE_KEY); open CRM pages run it instead'); return; }
  if (g.__nurtureWorker) return; // one per server process, also across hot reloads
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const pass = async () => {
    if (g.__nurtureBusy) return;
    g.__nurtureBusy = true;
    try {
      const { data } = await sb.from('nurture_settings').select('workspace_id');
      for (const { workspace_id: ws } of (data || []) as any[]) {
        try {
          const { token, row } = await workspaceToken(sb, ws);
          const r = await tick(sb, ws, token, row.google_email);
          if (r.send?.sent || r.replies?.replies || r.error) console.log('[nurture]', ws, JSON.stringify({ sent: r.send?.sent, replies: r.replies?.replies, error: r.error }));
        } catch (e) { console.error('[nurture]', ws, (e as Error).message); await tellErrors(sb, ws, 'Nurture', [(e as Error).message]); }
      }
    } finally { g.__nurtureBusy = false; }
  };
  g.__nurtureWorker = setInterval(pass, EVERY);
  setTimeout(pass, 20_000);
  console.log('[nurture] background runner on (every 5 minutes)');
}
