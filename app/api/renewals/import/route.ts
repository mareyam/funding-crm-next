/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { normBiz } from '@/lib/google/fundingBook';
import { bookAfter } from '@/lib/google/fundingBookAfter';

// Owners only. Adds past fundings (from the SUBMISSION PAGE 2026 sheet, read by hand) so their renewals show in the CRM.
// For each item: finds the deal by business name, or creates one (stage Funded, source "Submission sheet 2026");
// then saves the funding with mark_funded() as the logged-in owner, which works out the renewal date (50% of the term)
// and logs it in the deal history. A deal that already existed keeps the stage it had (it may be a newer round).
// Never deletes or overwrites anything; a funding already saved (same deal, lender, date) is updated, not copied.
// dryRun: report what would happen, write nothing.
type Item = { business: string; contact?: { name?: string; email?: string; phone?: string }; lender: string; amount: number; date: string;
  points: number; termCount: number; termUnit: 'days' | 'weeks' | 'months'; freq: 'daily' | 'weekly'; type: 'new' | 'renewal' };

export async function POST(req: Request) {
  try {
    const sb: any = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const { data: me } = await sb.from('members').select('id, workspace_id, role, name').eq('user_id', user.id).eq('active', true).limit(1).maybeSingle();
    if (!me || me.role !== 'owner') return Response.json({ error: 'Only an owner can import renewals.' }, { status: 403 });
    const b = await req.json().catch(() => ({}));
    const items: Item[] = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
    const dry = !!b.dryRun;
    if (!items.length) return Response.json({ error: 'Nothing to import.' }, { status: 400 });
    const ws = me.workspace_id;
    const { data: deals, error: de } = await sb.from('deals').select('id, code, business, stage, extra').eq('workspace_id', ws).limit(5000);
    if (de) throw new Error(de.message);
    let max = Math.max(1000, ...deals.map((d: any) => +String(d.code).split('-')[1] || 0));
    const out: any[] = [];
    for (const it of items) {
      const r: any = { business: it.business, lender: it.lender, amount: it.amount, date: it.date };
      try {
        if (!it.business || !(it.amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(it.date)) throw new Error('missing business, amount or date');
        const k = normBiz(it.business);
        const hits = deals.filter((d: any) => normBiz(d.business) === k);
        if (hits.length > 1) throw new Error(`${hits.length} deals with this name: ${hits.map((d: any) => d.code).join(', ')} (skipped)`);
        let deal = hits[0], created = false;
        if (!deal) {
          const code = 'D-' + (++max);
          r.action = 'new deal ' + code;
          if (!dry) {
            const c = it.contact || {};
            const { data: nd, error } = await sb.from('deals').insert({ workspace_id: ws, code, business: it.business, product: 'MCA', amount: it.amount, stage: 'FND',
              source: 'Submission sheet 2026', contact_name: c.name || null, contact_email: c.email || null, contact_phone: c.phone || null,
              created_at: new Date(`${it.date}T12:00:00-05:00`).toISOString(), extra: { stageLock: true, importedFrom: 'SUBMISSION PAGE 2026 (ALL FUNDED DEALS 2026)' } }).select('id, code, business, stage, extra').single();
            if (error) throw new Error(error.message);
            deal = nd; deals.push(nd); created = true;
          } else deal = { code, stage: 'FND' };
        } else r.action = 'existing deal ' + deal.code;
        r.deal = deal.code;
        if (dry) { out.push({ ...r, ok: true, dry: true }); continue; }
        const { data: f, error: fe } = await sb.rpc('mark_funded', { p_deal: deal.code, p_lender: it.lender, p_amount: it.amount, p_funded: it.date, p_points: it.points,
          p_term_count: it.termCount, p_term_unit: it.termUnit, p_freq: it.freq, p_type: it.type, p_rep: null });
        if (fe) throw new Error(fe.message);
        r.funding = f?.code; r.renewal = f?.renewal_date;
        if (!created && deal.stage !== 'FND') { // keep the newer round where it was
          const extra = { ...(deal.extra || {}) }; const { data: now } = await sb.from('deals').select('extra').eq('id', deal.id).single();
          const keep = { ...(now?.extra || {}), stageLock: extra.stageLock ?? false };
          const { error: se } = await sb.from('deals').update({ stage: deal.stage, extra: keep }).eq('id', deal.id);
          if (se) throw new Error('funding saved, but stage not restored: ' + se.message);
          r.stageKept = deal.stage;
        }
        out.push({ ...r, ok: true });
      } catch (e) { out.push({ ...r, ok: false, error: (e as Error).message }); }
    }
    if (!dry && out.some((r) => r.ok)) bookAfter(user.id);
    return Response.json({ ok: true, dryRun: dry, results: out });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
