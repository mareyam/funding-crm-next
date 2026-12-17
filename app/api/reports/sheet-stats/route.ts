/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { fail, google, HttpError, workspaceToken } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';

export const maxDuration = 60;

// Funding Book tabs for Reports (read only): "funded by source" (one row per funding: business, lead source,
// deal owner, status, date, lender) and "where the leads came from" (business, lead source, date).
// Any team member can see these numbers. The sheet is never changed.
const BOOK = '1bKsgDi9dBC213DBpoOwCOjyxDU_RQDcxHruzg_k6PW4', FUNDED_GID = 1608279668, LEADS_GID = 252864643;
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const day = (s: string) => { const m = clean(s).match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/); return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
const titleCase = (s: string) => s ? s.replace(/\w\S*/g, (w) => (w.length <= 2 && w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1))) : '';

export async function GET() {
  try {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new HttpError(401, 'Please log in again.');
    const { data: m } = await sb.from('members').select('workspace_id').eq('user_id', user.id).eq('active', true).maybeSingle();
    if (!m) throw new HttpError(403, 'This account is not part of a workspace.');
    const admin = adminClient();
    if (!admin) throw new HttpError(503, 'Server key missing.');
    const { token } = await workspaceToken(admin, m.workspace_id);
    const meta = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${BOOK}?fields=sheets.properties(sheetId,title)`);
    const tab = (gid: number) => (meta.sheets || []).map((s: any) => s.properties).find((p: any) => p.sheetId === gid)?.title as string | undefined;
    const read = async (gid: number) => {
      const t = tab(gid); if (!t) return { tab: '', rows: [] as string[][] };
      const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${BOOK}/values/${encodeURIComponent(`'${t.replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
      return { tab: t, rows: ((v.values || []) as string[][]).slice(1).filter((r) => clean(r[0])) };
    };
    const [f, l] = await Promise.all([read(FUNDED_GID), read(LEADS_GID)]);
    const src = (s: unknown) => titleCase(clean(s)) || 'No source';
    return Response.json({
      funded: { tab: f.tab, rows: f.rows.map((r) => ({ business: clean(r[0]), source: src(r[1]), owner: clean(r[2]) || '—', status: clean(r[3]) || '—', date: day(r[4]), lender: clean(r[5]).toUpperCase() })) },
      leads: { tab: l.tab, rows: l.rows.map((r) => [src(r[1]), day(r[2])]) },
      at: new Date().toISOString(),
    }, { headers: { 'cache-control': 'private, max-age=60' } });
  } catch (e) { return fail(e); }
}
