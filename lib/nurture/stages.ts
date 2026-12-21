import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { docStatus } from '@/lib/alerts/docCheck';

// Stage emails (user, 12/21): 5 email sequences that follow a deal's pipeline stage.
//  - Deals that qualify are added by themselves (every background run) and their emails are written from fixed
//    templates (no AI). NOTHING is sent until a person presses Approve on the Nurture page.
//  - One sequence per merchant: a deal moving to another stage stops the old stage's unsent emails; anyone already
//    running in another sequence is skipped (not stopped).
//  - Daily sequences send on weekdays only (New York time).
type Sb = SupabaseClient<any, any, any>;

export type StageSeq = { key: string; name: string; short: string; stages: string[]; steps: { step: number; day: number; purpose: string }[]; daily: boolean };
const daily = (purposes: string[]) => purposes.map((purpose, i) => ({ step: i + 1, day: i + 1, purpose }));
export const STAGE_SEQS: StageSeq[] = [
  { key: 'stage_docs', name: 'Missing Bank Statements', short: 'Missing docs', stages: ['DOC'], daily: true, steps: daily([
    'Ask for the missing documents', 'Friendly reminder', 'Why we need them', 'Make it easy: reply with the PDFs', 'Offer help', 'Ask if anything is in the way', 'Last reminder']) },
  { key: 'stage_ona', name: 'Offer Not Accepted', short: 'Offer not accepted', stages: ['ONA'], daily: true, steps: daily([
    'Check in after the offer', 'Ask what would make it work', 'Other options we can look at', 'Offer a quick call', 'Timing: is later better?', 'Ask for any questions', 'Last note: the door stays open']) },
  { key: 'stage_review', name: 'Submitted / In Underwriting', short: 'Under review', stages: ['SUB', 'REV'], daily: false, steps: [
    { step: 1, day: 1, purpose: 'Your file is being reviewed (asks for the driver\'s license if we do not have it)' }] },
  { key: 'stage_accepted', name: 'Offer Accepted', short: 'Offer accepted', stages: ['ACC'], daily: false, steps: [
    { step: 1, day: 1, purpose: 'Congratulations: get ready for the agreement' }] },
  { key: 'stage_funded', name: 'Funded', short: 'Funded', stages: ['FND'], daily: false, steps: [
    { step: 1, day: 1, purpose: 'Congratulations on your funding' }, { step: 2, day: 7, purpose: 'One-week check-in' },
    { step: 3, day: 30, purpose: '30-day check-in' }, { step: 4, day: 60, purpose: '60-day check-in' }, { step: 5, day: 90, purpose: '90-day check-in: future needs' }] },
];
export const STAGE_KEYS = STAGE_SEQS.map((s) => s.key);
export const stageSeq = (key: string) => STAGE_SEQS.find((s) => s.key === key) || null;
export const isStageSeq = (key: string) => STAGE_KEYS.includes(key);

const RUNNING = new Set(['drafts_ready', 'active', 'replied', 'interested', 'negotiating', 'ready', 'follow_up', 'paused']);
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const mail = (s: string) => (String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/) || [''])[0];
const digits = (s: string) => String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const money = (n: any) => (+n ? '$' + Math.round(+n).toLocaleString('en-US') : '');

/** The template emails for one merchant (fixed text, no AI). need = documents still missing. */
export function stageEmails(seqKey: string, m: any, need: string[]) {
  const biz = m.business || 'your business';
  const list = need.length ? need.map((x) => `- ${x}`).join('\n') : '';
  const T: Record<string, { subject: string; body: string }[]> = {
    stage_docs: [
      { subject: `Documents needed for ${biz}`, body: `Thanks for applying with us. To move your file forward we still need:\n\n${list}\n\nYou can reply to this email with the PDFs attached.` },
      { subject: `Quick reminder: documents for ${biz}`, body: `Just a reminder that we are still waiting on:\n\n${list}\n\nOnce we have them we can send your file to our lenders.` },
      { subject: 'Why we need these documents', body: `Lenders look at your most recent bank statements and a signed application to decide on an offer. Without them we cannot get you options.\n\nStill needed:\n${list}` },
      { subject: 'Just reply with the PDFs', body: `The easiest way: reply to this email and attach the files. Phone photos or screenshots of the statements are fine too.\n\nStill needed:\n${list}` },
      { subject: 'Can I help with the documents?', body: `If you are not sure how to download your statements, or which ones we need, just reply and I will walk you through it.\n\nStill needed:\n${list}` },
      { subject: 'Anything in the way?', body: `I have not seen the documents yet. Is anything holding you up? If the timing is not right, just let me know.\n\nStill needed:\n${list}` },
      { subject: `Last reminder: ${biz}`, body: `This is my last reminder about your file. When you are ready, reply with:\n\n${list}\n\nand we will pick it up right away.` },
    ],
    stage_ona: [
      { subject: 'Following up on your offer', body: `I saw the offer did not work out for you this time. Thanks for considering it.\n\nIf you tell me what did not fit (amount, payment, term), I can look for something better.` },
      { subject: 'What would make it work?', body: 'Was it the amount, the daily or weekly payment, or the length of the term? A one-line reply helps me find the right option.' },
      { subject: 'Other options for you', body: 'We work with many lenders, so there may be a better fit: a different amount, a longer term or a lower payment. Want me to check?' },
      { subject: 'Quick call?', body: 'Happy to go over your options on a quick call. Reply with a good time and the best number to reach you.' },
      { subject: 'Is later better?', body: 'If now is not the right time, no problem. Tell me when to check back and I will reach out then.' },
      { subject: 'Any questions?', body: 'If anything about the offer or the process was unclear, just reply. I am happy to explain.' },
      { subject: 'The door stays open', body: 'This is my last note for now. Whenever you need working capital, just reply to this email and we will pick it up.' },
    ],
    stage_review: [
      { subject: `Your file is being reviewed: ${biz}`, body: `Good news: your file has been submitted and is now being reviewed by our lenders. We will let you know as soon as we hear back.${need.length ? `\n\nTo prepare your contract quickly, please send:\n${list}` : ''}` },
    ],
    stage_accepted: [
      { subject: `Congratulations, ${biz}!`, body: `Congratulations on accepting your offer${m.lender ? ` with ${m.lender}` : ''}${money(m.offer_amount) ? ` for ${money(m.offer_amount)}` : ''}!\n\nThe next step is the agreement. We are preparing your contract now. Please keep an eye on your email for it, and have your business bank login ready in case the lender asks to verify.${need.length ? `\n\nPlease send us:\n${list}` : ''}` },
    ],
    stage_funded: [
      { subject: `Congratulations on your funding, ${biz}!`, body: `Congratulations: your funding${money(m.offer_amount) ? ` of ${money(m.offer_amount)}` : ''} is complete! Thank you for working with Allstate Fund Pros.\n\nIf you have any questions about your payments, just reply to this email.` },
      { subject: 'How is everything going?', body: 'Just checking in a week after your funding. Did everything arrive as expected? Let me know if you need anything.' },
      { subject: '30-day check-in', body: 'It has been about a month since your funding. How is the business doing? If anything comes up, I am here to help.' },
      { subject: '60-day check-in', body: 'A quick check-in at two months. If you are planning for growth, inventory or a slow season, keep us in mind.' },
      { subject: 'Planning ahead', body: 'It has been about three months since your funding. As you pay it down you may qualify for more. Reply anytime and we can check your options.' },
    ],
  };
  const sq = stageSeq(seqKey)!;
  return (T[seqKey] || []).map((e, i) => ({ step: i + 1, subject: e.subject.slice(0, 200), body: e.body }))
    .filter((e) => sq.steps.some((s) => s.step === e.step));
}

/** Documents this merchant still needs to send, for the email text and the "What I need" box. */
async function needFor(sb: Sb, seqKey: string, dealId: string) {
  if (seqKey === 'stage_docs') { try { return (await docStatus(sb, dealId)).missing; } catch { return []; } }
  if (seqKey === 'stage_review' || seqKey === 'stage_accepted') {
    const { data } = await sb.from('documents').select('id').eq('deal_id', dealId).eq('doc_key', 'dl').eq('received', true).limit(1);
    return data && (data as any[]).length ? [] : ["driver's license (photo of the front)"];
  }
  return [];
}

const stopRows = async (sb: Sb, ids: string[], why: string) => {
  if (!ids.length) return;
  await sb.from('nurture_emails').update({ status: 'skipped', error: why }).in('merchant_id', ids).in('status', ['draft', 'approved']);
  await sb.from('nurture_merchants').update({ status: 'completed', next_action: why }).in('id', ids);
};

/** Adds every deal that qualifies for a stage sequence and writes its emails (drafts). Sends nothing. */
export async function enrollStages(sb: Sb, ws: string, { dryRun = false } = {}) {
  const allStages = STAGE_SEQS.flatMap((s) => s.stages);
  const deals = must(await sb.from('deals').select('id, code, business, contact_name, contact_email, contact_phone, stage, amount, owner_id, agent_name')
    .eq('workspace_id', ws).in('stage', allStages).limit(5000), 'deals') as any[];
  const ms = must(await sb.from('nurture_merchants').select('id, source_key, email, sequence, status, deal_id').eq('workspace_id', ws).limit(10000), 'nurture') as any[];
  const dnc = new Set((must(await sb.from('do_not_call').select('phone').eq('workspace_id', ws), 'dnc') as any[]).map((x) => digits(x.phone)));
  const funds = must(await sb.from('fundings').select('deal_id, amount, funded_at, lenders(name)').eq('workspace_id', ws).order('funded_at', { ascending: false }).limit(10000), 'fundings') as any[];
  const keys = new Set(ms.map((m) => m.source_key));
  const out = { added: 0, stopped: 0, skipped: [] as { code: string; seq: string; why: string }[], list: [] as { code: string; business: string; seq: string }[] };

  // 1. a deal that left the stage: its unsent stage emails stop (sent ones stay as history)
  const stageOf = new Map(deals.map((d) => [d.id, d.stage]));
  const moved = ms.filter((m) => isStageSeq(m.sequence) && RUNNING.has(m.status) && m.deal_id && !stageSeq(m.sequence)!.stages.includes(stageOf.get(m.deal_id) || ''));
  if (!dryRun && moved.length) { await stopRows(sb, moved.map((m) => m.id), 'Deal moved to another stage'); out.stopped += moved.length; }

  const seen = new Set<string>();
  for (const d of deals) {
    const sq = STAGE_SEQS.find((s) => s.stages.includes(d.stage))!;
    const email = mail(d.contact_email);
    const key = `${sq.key}:${d.id}`; // once per deal per sequence: a deal is never added to the same sequence twice
    if (keys.has(key)) continue;
    const skip = (why: string) => out.skipped.push({ code: d.code, seq: sq.name, why });
    if (!email) { skip('No email address on the deal'); continue; }
    if (d.contact_phone && dnc.has(digits(d.contact_phone))) { skip('On Do Not Call'); continue; }
    if (ms.some((m) => m.status === 'opted_out' && String(m.email).toLowerCase() === email)) { skip('Opted out of emails'); continue; }
    if (seen.has(email)) { skip('Same email as another deal on this list'); continue; }
    const f = funds.find((x) => x.deal_id === d.id);
    if (sq.key === 'stage_funded') {
      if (!f) { skip('No funding recorded'); continue; }
      if (Date.now() - Date.parse(f.funded_at) > 90 * 864e5) { skip('Funded more than 90 days ago'); continue; }
    }
    // one sequence per person: someone already running in another sequence is left there (never stopped from here;
    // the offer, statements and renewal sequences stop themselves when the deal changes stage)
    const other = ms.find((m) => RUNNING.has(m.status) && !(isStageSeq(m.sequence) && moved.some((x) => x.id === m.id)) && (String(m.email).toLowerCase() === email || (m.deal_id && m.deal_id === d.id)));
    if (other) { skip(`Already in the ${other.sequence} sequence (${other.status})`); continue; }
    seen.add(email);
    out.list.push({ code: d.code, business: d.business, seq: sq.name });
    if (dryRun) continue;
    const need = await needFor(sb, sq.key, d.id);
    const row = { workspace_id: ws, source_key: key, sequence: sq.key, segment: sq.name, deal_id: d.id, business: String(d.business || '').slice(0, 200),
      contact_name: d.contact_name || '', email, phone: d.contact_phone || '', lender: sq.key === 'stage_funded' ? f?.lenders?.name || '' : '',
      offer_amount: sq.key === 'stage_funded' ? +f?.amount || null : +d.amount || null, offer_date: f ? String(f.funded_at).slice(0, 10) : null,
      status: 'drafts_ready', next_action: 'Read the emails, then Approve (nothing is sent before that)',
      extra: { stageAtStart: d.stage, need, agent: d.agent_name || '', from: `Deal ${d.code} in ${sq.name}` } };
    const ins = await sb.from('nurture_merchants').upsert(row, { onConflict: 'workspace_id,source_key', ignoreDuplicates: true }).select('id');
    if (ins.error) throw new Error(`stage add: ${ins.error.message}`);
    const id = (ins.data as any[])?.[0]?.id;
    if (!id) continue; // added by a run at the same moment
    const rows = stageEmails(sq.key, row, need).map((e) => {
      const s = sq.steps.find((x) => x.step === e.step)!;
      return { workspace_id: ws, merchant_id: id, step: s.step, day: s.day, purpose: s.purpose, subject: e.subject, body: e.body, status: 'draft' };
    });
    if (rows.length) must(await sb.from('nurture_emails').upsert(rows, { onConflict: 'merchant_id,step' }), 'stage emails');
    // Offer Accepted starts the contract process: a task for the deal owner (once per deal)
    if (sq.key === 'stage_accepted') {
      await sb.from('tasks').upsert({ workspace_id: ws, code: `contract:${d.id}`, title: `Prepare the contract (${d.business})`.slice(0, 300), deal_id: d.id,
        due_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()), owner_id: d.owner_id, created_by_workflow: 'stage_accepted', extra: { deal: d.code } },
      { onConflict: 'workspace_id,code', ignoreDuplicates: true });
    }
    out.added++;
  }
  return out;
}

/** Before each stage email: stop if the deal left the stage, the documents arrived, or they are on Do Not Call. */
export async function stageStop(sb: Sb, ws: string, m: any): Promise<string | null> {
  if (m.phone) {
    const { data: dn } = await sb.from('do_not_call').select('phone').eq('workspace_id', ws).eq('phone', digits(m.phone)).maybeSingle();
    if (dn) return 'On Do Not Call';
  }
  const sq = stageSeq(m.sequence);
  if (!sq || !m.deal_id) return null;
  const { data: d } = await sb.from('deals').select('stage').eq('id', m.deal_id).maybeSingle();
  if (d && !sq.stages.includes((d as any).stage)) return `Deal moved to ${(d as any).stage}: sequence done`;
  if (sq.key === 'stage_docs') { try { if ((await docStatus(sb, m.deal_id)).complete) return 'Documents received: sequence done'; } catch { /* keep going */ } }
  return null;
}

/** Send dates: daily sequences = one email per weekday; others = day offsets, moved off weekends. */
export function stageSchedule(seqKey: string, start: Date) {
  const sq = stageSeq(seqKey)!;
  const DAY = 864e5;
  const wk = (t: number) => ['Sat', 'Sun'].includes(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date(t)));
  const out: Date[] = [];
  let t = +start;
  while (wk(t)) t += DAY;
  for (const s of sq.steps) {
    if (sq.daily) { if (out.length) { t += DAY; while (wk(t)) t += DAY; } out.push(new Date(t)); }
    else { let x = +start + (s.day - 1) * DAY; while (wk(x)) x += DAY; out.push(new Date(x)); }
  }
  return out;
}
