import { accessToken, fail, requireReady, ownerContext } from '@/lib/google/server';
import { fileBytes, findJotform } from '@/lib/google/jotform';
import { processJotform, type JotResult } from '@/lib/google/jotformProcess';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 800;

// Jotform applications from the connected Gmail (read only).
// {preview:true}: list what was found. Otherwise: each new submission becomes a deal, Claude reads
// the statements, files are stored and lenders are ranked. Already-processed submissions are skipped.
export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    const body = await req.json().catch(() => ({}));
    const { token, row } = await accessToken(ctx);
    const days = Math.min(365, Math.max(1, parseInt(body.days, 10) || 14));
    const mails = await findJotform(token, Date.now() - days * 864e5, Math.min(50, +body.cap || 20));
    if (body.preview) {
      return Response.json({ account: row.google_email, found: mails.length,
        mails: mails.map((m) => ({ id: m.id, subject: m.subject, from: m.from, date: new Date(m.date).toISOString(), submissionId: m.submissionId,
          files: m.files.map((f) => ({ name: f.name, mime: f.mime, size: f.size, how: f.attachmentId ? 'attachment' : 'link' })), text: m.text.slice(0, body.full ? 6000 : 700) })) });
    }
    if (!claudeConfigured()) return Response.json({ error: { message: 'Claude is not set up on the server.' } }, { status: 503 });
    const only = body.mailId ? mails.filter((m) => m.id === body.mailId) : mails;
    const results: JotResult[] = [];
    for (const m of only.slice(0, Math.min(10, +body.max || 5))) {
      try { results.push(await processJotform(ctx.sb, ctx.ws, ctx.memberId, (f) => fileBytes(token, m.id, f), m)); }
      catch (e) { results.push({ mail: m.id, subject: m.subject, status: 'failed', note: (e as Error).message }); }
    }
    return Response.json({ account: row.google_email, found: mails.length, results });
  } catch (e) { return fail(e); }
}
