/* eslint-disable @typescript-eslint/no-explicit-any */
import { fail, HttpError, ownerContext } from '@/lib/google/server';
import { queueClient } from '@/lib/jobs/queue';

export const dynamic = 'force-dynamic';

// Owners: progress of the background jobs (done / waiting / failed) and the "Retry failed" button.
export async function GET() {
  try {
    const { sb, ws } = await ownerContext();
    const q = queueClient();
    if (!q) throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.');
    const { data: counts, error } = await q.rpc('job_counts', { p_ws: ws });
    if (error) throw new Error(error.message);
    const row = (src: string) => {
      const c = ((counts || []) as any[]).filter((x) => x.source === src);
      const n = (st: string[]) => c.filter((x) => st.includes(x.status)).reduce((a, x) => a + x.n, 0);
      const last = c.map((x) => x.last_at).sort().pop() || null;
      return { done: n(['done']), waiting: n(['pending', 'working']), failed: n(['failed']), last };
    };
    const { data: failedList } = await q.from('job_items').select('source, item_id, attempts, last_error, updated_at').eq('workspace_id', ws).eq('status', 'failed').neq('source', 'test').order('updated_at', { ascending: false }).limit(20);
    const { data: sheets } = await sb.from('sheet_sources').select('sheet_name, last_import_at, last_result').eq('workspace_id', ws).eq('kind', 'submissions');
    const tally = async (table: string, groups: Record<string, string[]>) => {
      const out: Record<string, number> = {};
      for (const [k, st] of Object.entries(groups)) {
        const { count } = await (sb as any).from(table).select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', st);
        out[k] = count || 0;
      }
      return out;
    };
    return Response.json({
      gmail: row('gmail'),
      jotform: row('jotform'),
      nurture: await tally('nurture_emails', { done: ['sent'], waiting: ['approved', 'sending'], failed: ['failed'] }),
      stips: await tally('stip_requests', { done: ['replied', 'closed'], waiting: ['open', 'drafting'] }),
      sheets: ((sheets || []) as any[]).map((s) => ({ sheet: s.sheet_name, last: s.last_import_at, updated: s.last_result?.updated ?? 0, created: s.last_result?.created ?? 0, errors: s.last_result?.errorCount ?? 0 })),
      failedList: failedList || [],
    });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const { ws } = await ownerContext();
    const body = await req.json().catch(() => ({}));
    if (body.action !== 'retry') throw new HttpError(400, 'Unknown action.');
    const q = queueClient();
    if (!q) throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.');
    const { data, error } = await q.rpc('job_retry_failed', { p_ws: ws, p_source: body.source || null });
    if (error) throw new Error(error.message);
    return Response.json({ retried: data || 0 });
  } catch (e) { return fail(e); }
}
