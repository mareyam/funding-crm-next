/* eslint-disable @typescript-eslint/no-explicit-any */
import { accessToken, fail, HttpError, ownerContext, requireReady } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { approve, sendDue, control, generate, importMerchants, makeDrafts, tick } from '@/lib/nurture/engine';
import { NURTURE_SHEET } from '@/lib/nurture/sheet';
import { importStatements, SEGMENTS } from '@/lib/nurture/statements';
import { canDraft } from '@/lib/google/drafts';
import { enrollRenewals } from '@/lib/crm/renewalSequence';
import { SHARED } from '@/lib/nurture/templates';
import { savedFill } from '@/lib/workflows/personal';
import { enrollStages, STAGE_SEQS } from '@/lib/nurture/stages';
import { enrollNewLenders, LENDER_OUTREACH_KEY, LENDER_OUTREACH_STEPS } from '@/lib/nurture/lenderOutreach';

export const maxDuration = 300;

// Nurture Sequence (owner only).
// GET: merchants with their sequence progress, the summary numbers and settings.
// POST {action}: import | generate | drafts | approve | pause | resume | stop | settings | tick
// Reply categories that count as a positive or a negative answer (Follow Up Later and Unclear are neither).
const POSITIVE = new Set(['Interested', 'Ready to Proceed', 'Negotiating', 'Wants More Information', 'Needs Documents']);
const NEGATIVE = new Set(['Not Interested', 'Declined', 'Opted Out']);

export async function GET() {
  try {
    const { sb: typed, ws } = await ownerContext();
    const sb = typed as any; // nurture tables are newer than the generated types
    const [ms, es, st, deals] = await Promise.all([
      sb.from('nurture_merchants').select('*').eq('workspace_id', ws).order('offer_date', { ascending: false, nullsFirst: false }).limit(5000),
      sb.from('nurture_emails').select('merchant_id, step, day, status, scheduled_for, sent_at').eq('workspace_id', ws).limit(50000),
      sb.from('nurture_settings').select('*').eq('workspace_id', ws).maybeSingle(),
      sb.from('deals').select('id, code, stage, business, contact_name, contact_email, contact_phone').eq('workspace_id', ws).limit(5000),
    ]);
    if (ms.error) throw new HttpError(ms.error.code === '42P01' || /relation|does not exist|schema cache/i.test(ms.error.message) ? 409 : 500,
      /relation|does not exist|schema cache/i.test(ms.error.message) ? 'The Nurture Sequence tables are not in the database yet. Run supabase/migrations/20261215000017_nurture.sql in the Supabase SQL Editor.' : ms.error.message);
    const byM = new Map<string, any[]>();
    for (const e of (es.data || []) as any[]) byM.set(e.merchant_id, [...(byM.get(e.merchant_id) || []), e]);
    const dealOf = new Map(((deals.data || []) as any[]).map((d) => [d.id, d]));
    const merchants = ((ms.data || []) as any[]).map((m) => {
      const list = (byM.get(m.id) || []).sort((a, b) => a.step - b.step);
      const sent = list.filter((e) => e.status === 'sent');
      const next = list.find((e) => e.status === 'approved');
      const d = m.deal_id ? dealOf.get(m.deal_id) : null;
      const lastSentStep = sent.length ? sent[sent.length - 1].step : 0;
      const nextStep = next?.step ?? (list.find((e: any) => e.status === 'draft')?.step ?? null);
      return { ...m, deal_code: d?.code || null, deal_stage: d?.stage || null, emails: list.length, sent: sent.length, approved: list.filter((e) => e.status === 'approved').length,
        day: sent.length ? sent[sent.length - 1].day : 0, next_send: next?.scheduled_for || null, last_sent: sent.length ? sent[sent.length - 1].sent_at : null,
        current_step: lastSentStep, next_step: nextStep };
    });
    const statsOf = (merchants: any[]) => { const live = merchants.filter((m) => m.status !== 'excluded'); return {
      eligible: live.length, active: merchants.filter((m) => m.status === 'active').length,
      sent: merchants.reduce((a, m) => a + m.sent, 0), replies: merchants.filter((m) => m.last_reply_at).length,
      awaiting: merchants.filter((m) => m.status === 'active' && m.sent > 0).length,
      positive: merchants.filter((m) => m.last_reply_at && POSITIVE.has(m.reply_category)).length,
      negative: merchants.filter((m) => m.last_reply_at && NEGATIVE.has(m.reply_category)).length, ready: merchants.filter((m) => m.status === 'ready').length,
    }; };
    const stage = (m: any) => /^stage_/.test(m.sequence);
    const stats: Record<string, any> = { offer: statsOf(merchants.filter((m) => !['statements', 'renewal', LENDER_OUTREACH_KEY].includes(m.sequence) && !stage(m))), statements: statsOf(merchants.filter((m) => m.sequence === 'statements')),
      renewal: statsOf(merchants.filter((m) => m.sequence === 'renewal')), stages: statsOf(merchants.filter(stage)),
      [LENDER_OUTREACH_KEY]: statsOf(merchants.filter((m) => m.sequence === LENDER_OUTREACH_KEY)) };
    for (const sq of STAGE_SEQS) stats[sq.key] = statsOf(merchants.filter((m) => m.sequence === sq.key));
    const nurtureStages = new Set(STAGE_SEQS.flatMap((s) => s.stages));
    const enrolledDealIds = new Set(merchants.map((m) => m.deal_id).filter(Boolean));
    const missingEmail = ((deals.data || []) as any[])
      .filter((d) => nurtureStages.has(d.stage) && !d.contact_email && !enrolledDealIds.has(d.id) && !/^test/i.test(d.business || ''))
      .map((d) => ({ id: d.id, code: d.code, business: d.business, contact_name: d.contact_name, stage: d.stage,
        sequence: STAGE_SEQS.find((s) => s.stages.includes(d.stage))?.name || d.stage }));
    return Response.json({ sheet: NURTURE_SHEET, segments: SEGMENTS, stageSeqs: STAGE_SEQS.map((x) => ({ key: x.key, name: x.name, steps: x.steps.length, daily: x.daily })),
      lenderOutreach: { key: LENDER_OUTREACH_KEY, steps: LENDER_OUTREACH_STEPS.length },
      settings: st.data || { send_enabled: false }, stats, merchants, missingEmail });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    await requireReady(ctx);
    const body = await req.json().catch(() => ({}));
    const ids: string[] = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 500);
    const ws = ctx.ws, sb = (adminClient() ?? ctx.sb) as any; // server key: an Admin cannot read fundings, which some sequences need
    switch (body.action) {
      case 'import': if (body.sequence === 'stages') return Response.json(await enrollStages(sb, ws, { dryRun: !!body.dryRun }));
      if (body.sequence === 'renewal') return Response.json(await enrollRenewals(sb, ws, { dryRun: !!body.dryRun }));
      if (body.sequence === 'lender_outreach') return Response.json(await enrollNewLenders(sb, ws, { dryRun: !!body.dryRun }));
      if (body.sequence === 'statements') {
        const { token } = await accessToken(ctx); const r = await importStatements(sb, ws, token);
        await sb.from('nurture_settings').upsert({ workspace_id: ws, statements_imported_at: new Date().toISOString() }); return Response.json(r);
      } else { const { token } = await accessToken(ctx); const r = await importMerchants(sb, ws, token); await sb.from('nurture_settings').upsert({ workspace_id: ws, sheet_imported_at: new Date().toISOString() }); return Response.json(r); }
      case 'generate': return Response.json({ results: await generate(sb, ws, ids.slice(0, 12)) });
      case 'drafts': {
        const { token, row } = await accessToken(ctx);
        if (!canDraft(row.scopes)) throw new HttpError(403, 'Google needs permission to make and send Gmail emails. Open Google Sheets & Gmail and press Connect Google again.');
        return Response.json({ results: await makeDrafts(sb, ws, token, ids.slice(0, 50)) });
      }
      case 'approve': {
        const r = await approve(sb, ws, ids, Array.isArray(body.emailIds) ? body.emailIds.map(String) : undefined);
        const { token, row } = await accessToken(ctx);
        const sent = await sendDue(sb, ws, token, row.google_email); // Day 1 goes out now
        return Response.json({ ...r, sent: sent.sent, errors: sent.errors });
      }
      case 'pause': case 'resume': case 'stop': return Response.json(await control(sb, ws, ids, body.action));
      case 'settings': {
        if (body.send_enabled === true) {
          const { row } = await accessToken(ctx);
          if (!canDraft(row.scopes)) throw new HttpError(403, 'Google needs permission to send Gmail emails. Open Google Sheets & Gmail and press Connect Google again.');
        }
        if (body.fill && typeof body.fill === 'object') { // the shared [brackets] of the templates; '' clears one
          const fill: Record<string, string> = { ...(await savedFill(sb, ws)) };
          for (const { key, label } of SHARED) {
            if (typeof body.fill[key] !== 'string') continue;
            const v = body.fill[key].trim().slice(0, 300), un = key === 'Unsubscribe link';
            if (v && /link$/.test(key) && !(un ? /^(https:\/\/|mailto:)\S+$/ : /^https:\/\/\S+$/).test(v)) throw new HttpError(400, `${label} must start with https://${un ? ' or mailto:' : ''}`);
            if (/[[\]{}\n]/.test(v)) throw new HttpError(400, `${label} cannot have brackets in it.`);
            fill[key] = v;
          }
          const { error } = await sb.from('nurture_settings').upsert({ workspace_id: ws, fill });
          if (error) throw new HttpError(/fill/.test(error.message) ? 409 : 500, /fill/.test(error.message) ? 'The database is not ready for this yet. Run supabase/migrations/20261224000050_workflow_workdays.sql in the Supabase SQL Editor.' : error.message);
          return Response.json({ ok: true });
        }
        if (typeof body.application_url === 'string') {
          const u = body.application_url.trim();
          if (u && !/^https:\/\/\S+$/.test(u)) throw new HttpError(400, 'The application link must start with https://');
          const { error } = await sb.from('nurture_settings').upsert({ workspace_id: ws, application_url: u || null });
          if (error) throw new Error(error.message);
          return Response.json({ ok: true });
        }
        const { error } = await sb.from('nurture_settings').upsert({ workspace_id: ws, send_enabled: !!body.send_enabled });
        if (error) throw new Error(error.message);
        return Response.json({ ok: true });
      }
      case 'search_lenders': {
        const lenders = await sb.from('lenders').select('id, code, name, contact, email, phone, active, extra')
          .eq('workspace_id', ws).eq('active', true).limit(2000);
        return Response.json({ lenders: lenders.data || [] });
      }
      case 'tick': {
        const { token, row } = await accessToken(ctx);
        return Response.json(await tick(sb, ws, token, row.google_email));
      }
      default: throw new HttpError(400, 'Unknown action');
    }
  } catch (e) { return fail(e); }
}
