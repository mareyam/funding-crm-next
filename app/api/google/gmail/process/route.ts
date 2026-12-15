/* eslint-disable @typescript-eslint/no-explicit-any */
import { adminClient } from '@/lib/google/background';
import { stipFollowup } from '@/lib/google/stips';
import { accessToken, fail, ownerContext, requireReady } from '@/lib/google/server';
import { processInbox } from '@/lib/google/gmailProcess';
import { claudeConfigured } from '@/lib/claude/server';

export const maxDuration = 300;

// POST: read new Gmail (since midnight New York time, or {days}) and update Deals: submissions, lender
// answers, offers, stage, files, history. Each email is applied once. Several open pages share one run.
const running: Map<string, Promise<unknown>> = ((globalThis as any).__gmailProcessRunning ||= new Map());

const nyMidnight = () => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const off = (new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value || 'GMT-5').replace('GMT', '');
  const m = off.match(/^([+-])(\d{1,2})(?::(\d\d))?$/);
  return Date.parse(`${day}T00:00:00${m ? `${m[1]}${m[2].padStart(2, '0')}:${m[3] || '00'}` : '-05:00'}`);
};

export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    if (!claudeConfigured()) return Response.json({ error: 'Claude is not set up on the server.' }, { status: 503 });
    const body = await req.json().catch(() => ({}));
    const days = Math.min(14, Math.max(0, parseInt(body.days, 10) || 0));
    let job = running.get(ctx.ws);
    if (!job) {
      job = (async () => {
        const { token, row } = await accessToken(ctx);
        const { data: me } = await ctx.sb.from('members').select('name').eq('id', ctx.memberId).single();
        const since = days ? Date.now() - days * 864e5 : nyMidnight();
        const r = await processInbox(ctx.sb, ctx.ws, ctx.memberId, token, `${(me as any)?.name || ''} <${row.google_email}>`, since, { cap: Math.min(80, +body.cap || 40) });
        // every few minutes while the CRM is open: 2-hour stip reminders, uploads → reply draft + task closed
        const admin = adminClient();
        if (admin) { try { (r as any).stips = await stipFollowup(admin, ctx.ws, token); } catch (e) { r.errors.push('stips: ' + (e as Error).message); } }
        return { account: row.google_email, ...r };
      })().finally(() => running.delete(ctx.ws));
      running.set(ctx.ws, job);
    }
    return Response.json(await job);
  } catch (e) { return fail(e); }
}
