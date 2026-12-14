import { ownerOnly } from '@/lib/jotform/context';
import { download } from '@/lib/jotform/api';

// Opens a file uploaded with a Jotform submission (owner only). Only links stored on that submission are served.
export async function GET(req: Request) {
  try {
    const ctx = await ownerOnly();
    const u = new URL(req.url);
    const { data } = await ctx.sb.from('jotform_submissions').select('files').eq('id', u.searchParams.get('sub') || '').maybeSingle();
    const f = ((data?.files as { url: string; name: string }[]) || [])[+(u.searchParams.get('i') || -1)];
    if (!f) return new Response('File not found.', { status: 404 });
    const d = await download(f.url);
    return new Response(new Uint8Array(d.data), { headers: { 'content-type': d.mime, 'content-disposition': `inline; filename="${d.name.replace(/"/g, '')}"`, 'cache-control': 'private, no-store' } });
  } catch (e) { return new Response((e as Error).message, { status: 403 }); }
}
