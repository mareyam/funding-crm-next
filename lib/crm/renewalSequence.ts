/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';

// Nurture Sequence 3: "Renewal follow-up". A merchant whose newest funding has reached its renewal date (50% of
// the term) is added here, one row per funding (source_key "renewal:<funding code>"), so they are never added twice.
// Adding someone sends nothing: emails are written when you press "Write emails", and Email 1 goes out only when
// you press Approve. Skipped: no email, on Do Not Call, already running in another sequence, deal renewed or closed.
type Sb = SupabaseClient<any, any, any>;

export const RENEW_STEPS = [
  { step: 1, day: 1, purpose: 'Check in: they may qualify for a renewal or more working capital now' },
  { step: 2, day: 3, purpose: 'What we need to check: latest 3-4 months of business bank statements' },
  { step: 3, day: 6, purpose: 'Ask about their plans: growth, inventory, equipment, slow season' },
  { step: 4, day: 10, purpose: 'Offer a quick call at a time that suits them' },
  { step: 5, day: 14, purpose: 'Last friendly note: the door stays open' },
];
const RUNNING = new Set(['drafts_ready', 'active', 'replied', 'interested', 'negotiating', 'ready', 'follow_up', 'paused']);
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const mail = (s: string) => (String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/) || [''])[0];
const digits = (s: string) => String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const nyDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms));

export type RenewalPlan = { added: number; eligible: number; already: number; list: { code: string; business: string; email: string; renewal: string; status: 'add' | 'skip'; why?: string }[] };

/** Adds renewal-eligible merchants to the Renewal follow-up sequence. dryRun: report only, nothing written. */
export async function enrollRenewals(sb: Sb, ws: string, { dryRun = false, now = Date.now() } = {}): Promise<RenewalPlan> {
  const today = nyDay(now);
  const funds = must(await sb.from('fundings').select('id, code, deal_id, amount, funded_at, renewal_date, rep_name, lenders(name), deals!inner(id, code, business, contact_name, contact_email, contact_phone, stage)')
    .eq('workspace_id', ws).not('renewal_date', 'is', null).lte('renewal_date', today), 'fundings') as any[];
  const allFunds = must(await sb.from('fundings').select('deal_id, funded_at').eq('workspace_id', ws), 'all fundings') as any[];
  const ms = must(await sb.from('nurture_merchants').select('id, source_key, email, sequence, status').eq('workspace_id', ws), 'nurture') as any[];
  const dnc = new Set((must(await sb.from('do_not_call').select('phone').eq('workspace_id', ws), 'dnc') as any[]).map((x) => digits(x.phone)));
  const keys = new Set(ms.map((m) => m.source_key));
  const plan: RenewalPlan = { added: 0, eligible: 0, already: 0, list: [] };
  const fresh: any[] = [];
  const seen = new Set<string>();
  for (const f of funds) {
    const d = f.deals;
    if (!d) continue;
    const key = `renewal:${f.code}`;
    if (keys.has(key)) { plan.already++; continue; } // added before (whatever happened since)
    const email = mail(d.contact_email);
    const row = { code: f.code, business: d.business, email, renewal: f.renewal_date };
    const skip = (why: string) => plan.list.push({ ...row, status: 'skip', why });
    // only the newest funding on the deal counts: a later funding means they already renewed
    if (allFunds.some((x) => x.deal_id === f.deal_id && Date.parse(x.funded_at) > Date.parse(f.funded_at))) { skip('Already renewed (newer funding on the deal)'); continue; }
    if (!['RNW', 'FND'].includes(d.stage)) { skip(`Deal is in stage ${d.stage}`); continue; }
    if (!email) { skip('No email address on the deal'); continue; }
    if (d.contact_phone && dnc.has(digits(d.contact_phone))) { skip('On Do Not Call'); continue; }
    const other = ms.find((m) => String(m.email).toLowerCase() === email && RUNNING.has(m.status));
    if (other) { skip(`Already in the ${other.sequence} sequence (${other.status})`); continue; }
    if (seen.has(email)) { skip('Same email as another renewal on this list'); continue; }
    seen.add(email);
    plan.eligible++;
    plan.list.push({ ...row, status: 'add' });
    fresh.push({ workspace_id: ws, source_key: key, sequence: 'renewal', segment: 'Renewal', deal_id: d.id, business: String(d.business || '').slice(0, 200),
      contact_name: d.contact_name || '', email, phone: d.contact_phone || '', lender: f.lenders?.name || '', offer_amount: +f.amount || null,
      offer_date: nyDay(Date.parse(f.funded_at)), status: 'not_started', next_action: 'Write the emails, check them, then Approve',
      extra: { fundingCode: f.code, renewalDate: f.renewal_date, stageAtStart: d.stage, agent: f.rep_name || '', from: `Funding ${f.code}` } });
  }
  if (!dryRun && fresh.length) {
    // ignoreDuplicates: a second run at the same moment can never add the same funding twice
    must(await sb.from('nurture_merchants').upsert(fresh, { onConflict: 'workspace_id,source_key', ignoreDuplicates: true }), 'nurture insert');
    plan.added = fresh.length;
  }
  return plan;
}

/** Before each renewal email: stop if the merchant renewed, the deal moved on, or they are on Do Not Call. */
export async function renewalStop(sb: Sb, ws: string, m: any): Promise<string | null> {
  if (m.phone) {
    const { data: dn } = await sb.from('do_not_call').select('phone').eq('workspace_id', ws).eq('phone', digits(m.phone)).maybeSingle();
    if (dn) return 'On Do Not Call';
  }
  if (!m.deal_id) return null;
  const { data: d } = await sb.from('deals').select('stage').eq('id', m.deal_id).maybeSingle();
  if (!d) return null;
  // a funding dated after the one this sequence is about = they renewed
  if (m.offer_date) {
    const { data: nf } = await sb.from('fundings').select('id').eq('deal_id', m.deal_id).gt('funded_at', `${m.offer_date}T23:59:59-05:00`).limit(1);
    if (nf && (nf as any[]).length) return 'Renewed: a new funding was recorded';
  }
  // Funded ↔ Renewals is normal for this sequence; any other stage means a person has taken it over
  if (!['FND', 'RNW'].includes((d as any).stage)) return `Deal moved to ${(d as any).stage}: a person handles it now`;
  return null;
}
