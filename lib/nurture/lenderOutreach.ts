import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';

type Sb = SupabaseClient<any, any, any>;
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const mail = (s: string) => (String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/) || [''])[0];

export const LENDER_OUTREACH_KEY = 'lender_outreach';

export const LENDER_OUTREACH_STEPS = [
  { step: 1, day: 1, purpose: 'Introduction: who Allstate Fund Pros is' },
  { step: 2, day: 3, purpose: 'What we bring: deal quality and documentation' },
  { step: 3, day: 7, purpose: 'Ask: what products/verticals they want' },
  { step: 4, day: 14, purpose: 'Follow up: interest in seeing a file?' },
  { step: 5, day: 21, purpose: 'Check in: open door for future' },
];

function lenderEmails(lender: { name: string; contact: string }) {
  const name = lender.contact || 'there';
  return [
    { step: 1, subject: 'Introduction: Allstate Fund Pros',
      body: `Hi ${name},\n\nMy name is Christine and I am with Allstate Fund Pros. We are a funding brokerage that works with business owners looking for working capital.\n\nWe send well-documented files with complete bank statements, applications and ID. I wanted to introduce ourselves and see if we could start sending deals your way.\n\nLooking forward to connecting.` },
    { step: 2, subject: 'What we bring to the table',
      body: `Hi ${name},\n\nJust following up on my last email. Here is what you can expect from files that come from us:\n\n- Complete bank statements (3-6 months)\n- Signed applications\n- Driver\'s license on file\n- Full business details verified\n\nWe focus on quality over quantity. Every file we send is ready for underwriting.\n\nWould you be open to receiving submissions from us?` },
    { step: 3, subject: 'What are you looking for?',
      body: `Hi ${name},\n\nI would love to know what types of deals work best for you:\n\n- What industries do you prefer?\n- What is your sweet spot for deal size?\n- Any minimum FICO, time in business or revenue requirements?\n\nThis way I can make sure I only send you files that are a good fit. A quick reply helps me match the right deals to you.` },
    { step: 4, subject: 'Want to see a file?',
      body: `Hi ${name},\n\nI have a few deals coming through that might be a fit. Would you like me to send one over so you can see the quality of our submissions?\n\nNo pressure — just want to get on your radar for when the right deal comes along.` },
    { step: 5, subject: 'Keeping the door open',
      body: `Hi ${name},\n\nThis is my last note for now. Whenever you are looking for new brokers to work with, we are here.\n\nFeel free to reply anytime and we will pick things up. Have a great week.` },
  ];
}

export async function enrollNewLenders(sb: Sb, ws: string, { dryRun = false } = {}) {
  const lenders = must(await sb.from('lenders').select('id, code, name, contact, email, phone, active, extra')
    .eq('workspace_id', ws).eq('active', true).limit(5000), 'lenders') as any[];
  const subs = must(await sb.from('submissions').select('lender_id').eq('workspace_id', ws), 'submissions') as any[];
  const submittedLenderIds = new Set(subs.map((s: any) => s.lender_id));
  const ms = must(await sb.from('nurture_merchants').select('id, source_key, email, sequence, status')
    .eq('workspace_id', ws).limit(10000), 'nurture') as any[];
  const keys = new Set(ms.map((m: any) => m.source_key));
  const RUNNING = new Set(['drafts_ready', 'active', 'replied', 'interested', 'negotiating', 'ready', 'follow_up', 'paused']);

  const out = { added: 0, skipped: [] as { name: string; why: string }[], list: [] as { name: string; email: string }[] };

  for (const l of lenders) {
    const email = mail(l.email);
    const key = `${LENDER_OUTREACH_KEY}:${l.id}`;
    if (keys.has(key)) continue;
    const skip = (why: string) => out.skipped.push({ name: l.name, why });

    if (!email) { skip('No email address'); continue; }
    if (submittedLenderIds.has(l.id)) { skip('Already submitted deals to this lender'); continue; }
    if (ms.some((m: any) => RUNNING.has(m.status) && String(m.email).toLowerCase() === email)) { skip('Email already in another sequence'); continue; }

    out.list.push({ name: l.name, email });
    if (dryRun) continue;

    const row = {
      workspace_id: ws, source_key: key, sequence: LENDER_OUTREACH_KEY, segment: 'New Lender Outreach',
      deal_id: null, business: String(l.name || '').slice(0, 200),
      contact_name: l.contact || '', email, phone: l.phone || '',
      lender: l.name, offer_amount: null, offer_date: null,
      status: 'drafts_ready', next_action: 'Read the emails, then Approve (nothing is sent before that)',
      extra: { lender_id: l.id, lender_code: l.code, from: `Lender ${l.name}` },
    };
    const ins = await sb.from('nurture_merchants').upsert(row, { onConflict: 'workspace_id,source_key', ignoreDuplicates: true }).select('id');
    if (ins.error) throw new Error(`lender add: ${ins.error.message}`);
    const id = (ins.data as any[])?.[0]?.id;
    if (!id) continue;

    const emails = lenderEmails({ name: l.name, contact: l.contact || '' });
    const rows = emails.map((e) => {
      const s = LENDER_OUTREACH_STEPS.find((x) => x.step === e.step)!;
      return { workspace_id: ws, merchant_id: id, step: s.step, day: s.day, purpose: s.purpose, subject: e.subject, body: e.body, status: 'draft' };
    });
    if (rows.length) must(await sb.from('nurture_emails').upsert(rows, { onConflict: 'merchant_id,step' }), 'lender emails');
    out.added++;
  }
  return out;
}
