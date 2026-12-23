import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { getMails, listIds } from './jotform';
import { nameKeys } from './jotformProcess';
import { matchPsf, nyDay, readCanceled, readPsf } from './psfPlan';

// PSF emails → the funding of that lender (fundings.psf). Each email is one row in psf_emails, so it is used once.
// The Funding Book gets the amount from the funding (fundingBookWrite.ts). Amounts are never written in the deal history,
// because people without PSF access read it.
type Mail = { id: string; from: string; subject: string; text: string; date: number };
type Deal = { id: string; code: string; business: string; dba?: string | null };
const DAY = 864e5;
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const usd = (n: any) => '$' + (+n).toLocaleString('en-US');

/** Global Admins only: they are the ones who see PSF. */
async function tell(sb: any, ws: string, title: string, body: string, code?: string) {
  const who = must(await sb.from('members').select('user_id').eq('workspace_id', ws).eq('active', true).eq('access', 'global_admin').not('user_id', 'is', null), 'members') as any[];
  if (who.length) must(await sb.from('notifications').insert(who.map((w) => ({ workspace_id: ws, user_id: w.user_id, title: title.slice(0, 200), body: body.slice(0, 300), link: code ? `/deals/${code}` : '/offers' }))), 'notifications');
}

const byName = (deals: Deal[], business: string) => { const k = nameKeys(business, null); return deals.filter((d) => nameKeys(d.business, d.dba).some((x) => k.includes(x))); };

/** Match one waiting PSF email to a funding. Returns what happened, without the amount. */
async function settle(sb: any, ws: string, e: any, deal: Deal): Promise<string | null> {
  const funds = must(await sb.from('fundings').select('id, code, amount, psf, funded_at, lender_id, extra').eq('deal_id', deal.id), 'fundings') as any[];
  const used = must(await sb.from('psf_emails').select('id, funding_id, amount, sent_at, status').eq('deal_id', deal.id), 'psf emails') as any[];
  const linked = new Set(used.filter((x) => x.id !== e.id && x.funding_id).map((x) => x.funding_id));
  const list = funds.map((f) => ({ id: f.id, day: nyDay(f.funded_at), psf: f.psf === null ? null : +f.psf, amount: +f.amount, linked: linked.has(f.id) }));
  const save = async (x: any) => { must(await sb.from('psf_emails').update(x).eq('id', e.id), 'psf email'); };
  const review = async (why: string) => { await save({ status: 'review', why }); await tell(sb, ws, `PSF needs a check: ${deal.business}`, `PSF email of ${nyDay(e.sent_at)} for ${usd(e.amount)}: ${why}. Nothing was saved. Open the deal and press Edit on the right funding.`, deal.code); return 'PSF email needs a check (nothing saved)'; };

  // the same signing emailed twice
  const twin = used.find((x) => x.id !== e.id && +x.amount === +e.amount && ['used', 'waiting'].includes(x.status) && Math.abs(Date.parse(x.sent_at) - Date.parse(e.sent_at)) < 3 * DAY);
  if (twin) {
    if (list.some((f) => !f.linked && f.psf === null) || twin.status === 'waiting') return review('Two PSF emails with the same amount');
    await save({ status: 'duplicate', why: 'Same amount as another PSF email' });
    return null;
  }
  const v = matchPsf({ amount: +e.amount, sentAt: e.sent_at }, list, nyDay(Date.now()));
  if (v.to === 'waiting') return null;
  if (v.to === 'expired') { await save({ status: 'expired', why: v.why }); return null; }
  if (v.to === 'review') return review(v.why);
  if (v.to === 'use') {
    // only while it is still empty: an amount typed a second ago is never replaced
    const hit = must(await sb.from('fundings').update({ psf: +e.amount }).eq('id', v.funding).is('psf', null).select('id'), 'funding') as any[];
    if (!hit.length) return review('The funding was changed at the same moment');
    const f = funds.find((x) => x.id === v.funding);
    const l = f.lender_id ? (must(await sb.from('lenders').select('name').eq('id', f.lender_id).maybeSingle(), 'lender') as any)?.name : f.extra?.lender;
    await sb.from('activities').insert({ workspace_id: ws, deal_id: deal.id, kind: 'Edit', body: `PSF added to the ${l || 'lender'} funding from the team's PSF email`, extra: { by: '' } });
  }
  await save({ status: 'used', funding_id: v.funding, why: v.why });
  return v.to === 'use' ? 'PSF added to the funding' : null;
}

async function record(sb: any, ws: string, m: Mail, business: string, amount: number | null, deal: Deal | null, status: string, why = '') {
  // the message id is unique: an email read twice (a retried run) is one row
  const r = must(await sb.from('psf_emails').upsert({ workspace_id: ws, message_id: m.id, deal_id: deal?.id ?? null, business: business.slice(0, 200), amount, sent_at: new Date(m.date).toISOString(), status, why },
    { onConflict: 'workspace_id,message_id', ignoreDuplicates: true }).select('*'), 'psf email') as any[];
  return r[0] || null;
}

/** One email from the inbox. Not about PSF → null. `guess` = the deal the email was matched to, used when the name in the subject fits no deal. */
export async function psfEmail(sb: any, ws: string, m: Mail, deals: Deal[], guess: Deal | null): Promise<string | null> {
  const off = readCanceled(m);
  if (off) {
    const ds = byName(deals, off), deal = ds.length === 1 ? ds[0] : guess;
    if (!(await record(sb, ws, m, off, null, deal, 'canceled', 'Authorization form canceled'))) return null;
    if (deal) must(await sb.from('psf_emails').update({ status: 'canceled', why: 'The authorization form was canceled' }).eq('deal_id', deal.id).eq('status', 'waiting').lt('sent_at', new Date(m.date).toISOString()), 'psf emails');
    await tell(sb, ws, `PSF form canceled: ${deal?.business || off}`, `The authorization form was canceled on ${nyDay(m.date)}. The CRM changed no saved PSF: check the amount on the deal.`, deal?.code);
    return 'PSF form canceled';
  }
  const p = readPsf(m);
  if (!p) return null;
  const ds = byName(deals, p.business), deal = ds.length === 1 ? ds[0] : ds.length ? null : guess;
  if (!deal || p.amount === null) {
    const why = p.amount === null ? 'No amount found in the email' : ds.length ? 'Several deals have this business name' : 'No deal with this business name';
    if (await record(sb, ws, m, p.business, p.amount, deal, 'review', why)) await tell(sb, ws, `PSF needs a check: ${p.business}`, `PSF email of ${nyDay(m.date)}: ${why}. Nothing was saved.`, deal?.code);
    return 'PSF email needs a check (nothing saved)';
  }
  const e = await record(sb, ws, m, p.business, p.amount, deal, 'waiting');
  return e ? await settle(sb, ws, e, deal) || 'PSF email read' : null;
}

/** Try every waiting PSF again (or only one deal's): the deal may have been marked funded since. */
export async function settleWaiting(sb: any, ws: string, dealId?: string) {
  let q = sb.from('psf_emails').select('*').eq('workspace_id', ws).eq('status', 'waiting');
  if (dealId) q = q.eq('deal_id', dealId);
  const rows = must(await q.order('sent_at').limit(200), 'psf emails') as any[];
  for (const e of rows) {
    const d = must(await sb.from('deals').select('id, code, business').eq('id', e.deal_id).maybeSingle(), 'deal') as any;
    if (d) await settle(sb, ws, e, d);
  }
  return rows.length;
}

/** Right after a deal is marked funded: use the PSF email that came before it. When none is waiting, look in the inbox
 *  (30 days back), for emails that arrived before the CRM read PSF emails. */
export async function psfForFunding(sb: any, ws: string, token: string, dealCode: string) {
  const deal = must(await sb.from('deals').select('id, code, business, dba:extra->>dba').eq('workspace_id', ws).eq('code', dealCode).maybeSingle(), 'deal') as any;
  if (!deal) return;
  if (!(await settleWaiting(sb, ws, deal.id))) {
    const blank = must(await sb.from('fundings').select('id').eq('deal_id', deal.id).is('psf', null).limit(1), 'fundings') as any[];
    if (!blank.length) return; // PSF was typed in the form
    const ids = await listIds(token, `subject:PSF from:allstatefundpros.com after:${Math.floor((Date.now() - 30 * DAY) / 1000)}`, 100);
    const seen = new Set((ids.length ? must(await sb.from('psf_emails').select('message_id').eq('workspace_id', ws).in('message_id', ids), 'psf emails') as any[] : []).map((x) => x.message_id));
    const mails = (await getMails(token, ids.filter((x) => !seen.has(x)))).sort((a, b) => a.date - b.date);
    for (const m of mails) { const p = readPsf(m); if (p && byName([deal], p.business).length) await psfEmail(sb, ws, m, [deal], null); }
  }
}
