/* eslint-disable @typescript-eslint/no-explicit-any */
import { fail, globalContext } from '@/lib/google/server';

export const dynamic = 'force-dynamic';
// Owners: the automatic daily backups, newest first, each with a 10-minute download link.
export async function GET() {
  try {
    const { sb, ws } = await globalContext();
    const s = (sb as any).storage.from('backups');
    const { data, error } = await s.list(ws, { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    if (error) throw new Error(error.message);
    const files = ((data || []) as any[]).filter((f) => /\.json$/.test(f.name));
    const out = await Promise.all(files.map(async (f) => {
      const { data: u } = await s.createSignedUrl(`${ws}/${f.name}`, 600, { download: `funding-crm-backup-${f.name}` });
      return { day: f.name.replace('.json', ''), size: f.metadata?.size ?? null, url: u?.signedUrl || null };
    }));
    return Response.json({ backups: out });
  } catch (e) { return fail(e); }
}
