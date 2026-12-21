/* eslint-disable @typescript-eslint/no-explicit-any */
// One Jotform submission → one CRM deal: Claude reads the form answers and the uploaded statements,
// the files go to deal storage, the underwriting numbers fill the deal, and active lenders are ranked
// with the CRM's own fit rules (lib/crm/calc.ts). Nothing is sent to lenders; matching is a list to act on.
import type { SupabaseClient } from '@supabase/supabase-js';
import { statementNumbers } from './statementMath';
import { askJson, type Doc, type Img } from '@/lib/claude/server';
import { BUCKET } from '@/lib/crm/bucket';
import { fit, type Deal, type Lender } from '@/lib/crm/calc';
import type { JotFile, JotMail } from './jotform';
import { checkAndAlert } from '@/lib/alerts/docCheck';
export type GetFile = (f: JotFile) => Promise<{ data: Buffer; mime: string } | { error: string }>;

type Sb = SupabaseClient<any, any, any>;
export type JotResult = { mail: string; subject: string; status: 'created' | 'updated' | 'skipped' | 'failed'; deal?: string; business?: string; files?: number; fileErrors?: string[]; topLenders?: string[]; note?: string };

const INDUSTRIES = ['Construction & Trades', 'Restaurant & Food Service', 'Trucking & Freight', 'Healthcare Practices', 'Retail', 'Automotive', 'Beauty, Wellness & Fitness', 'Manufacturing', 'Professional Services', 'Landscaping', 'Wholesale', 'Childcare', 'Agriculture'];
const PRODUCTS = ['MCA', 'Line of Credit', 'Term Loan', 'Equipment Financing', 'SBA Loan', 'Invoice Factoring'];
const safe = (n: string) => n.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120) || 'file';
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null);
const int = (v: any) => (num(v) === null ? null : Math.round(v));
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

function prompt(m: JotMail, files: string[]) {
  return `You work at a small-business funding broker (MCA, loans). A merchant filled in a Jotform application. Below is the notification email with their answers; the uploaded files are attached.
1) Read the application answers.
2) Read the bank statements exactly. Copy figures from the statements; do not estimate or round. The CRM does the averaging, so give one entry in "months" per statement (per account per month):
- month: the statement period's month (YYYY-MM). partial: true if it is a month-to-date / partial statement.
- beginning_balance and ending_balance: as printed in the statement summary.
- total_deposits: the statement's own "Total deposits / credits / additions" summary figure, exactly as printed. If there is no summary line, add up every credit line.
- excluded: each credit that is NOT business revenue, with its amount as printed: transfers from the merchant's own accounts, loan or MCA funding deposits (lender names such as OnDeck, Kapitus, Bizfund, any "funding"/"capital"/"advance" deposit), refunds/reversals, returned-item credits. List every one; give an empty list if there are none.
- deposit_count: the number of credit lines that are business revenue (all credits minus the excluded ones).
- avg_daily_balance: the statement's printed average daily / average ledger balance. If it does not print one, the average of the daily ending balances in its daily-balance table. If there is no table either, null.
- nsf: count of NSF / returned-item / overdraft fees in that month. negative_days: count of days that ended below zero.
- Open positions: every MCA / business-funding lender taking recurring daily or weekly debits, once per lender, with its usual debit amount. Monthly consumer loans, credit cards, car loans, mortgages and rent are NOT positions: list them only as "other" if at all.
- FICO and time in business only if stated (application or credit report). Time in business in months, from the business start date to ${new Date().toISOString().slice(0, 10)}.
- Use null for anything you cannot find. Do not guess.
3) Say what each attached file is. For bank statements, also give account_last4: the last 4 digits of the bank account number shown on the statement. For an application, signed = true only if it carries the merchant's signature (handwritten, typed e-signature, or a completed DocuSign / Jotform / Adobe signature block); false if the signature line is blank; null if you cannot tell. For other files signed = null.
4) Underwrite the deal like an MCA / small-business underwriter, using only what you read above:
- decision: "fundable" (most lenders would fund), "borderline" (some higher-risk lenders), "decline" (unlikely to be funded), or "pending" if there are no bank statements yet.
- grade: A (strong) to D (weak), null when pending.
- Usual guidelines: at least $10,000 true monthly revenue and 6+ months in business; more than 5 NSF / negative days in the latest month, 4+ open positions, falling revenue, or a very low average daily balance are serious negatives.
- max_advance: the most a lender would likely fund. Start from 80-125% of monthly revenue and cut it for each open position, NSFs and falling revenue. Keep the new daily payment plus the existing daily debits at or under about 15-20% of average daily deposits.
- recommended_amount: what to ask lenders for (at or under max_advance; at or under the amount requested if that is lower).
- term_months (usually 4-9), est_factor (usually 1.25-1.49), daily_payment = recommended_amount × est_factor ÷ (term_months × 21).
- reasons: the 2-5 facts that drive the decision, with numbers. conditions: what a lender will ask for before funding (e.g. "MTD statement", "payoff letter for X"). next_step: one short sentence for the broker.
industry must be one of: ${INDUSTRIES.join('; ')} (or null). product must be one of: ${PRODUCTS.join('; ')} (MCA if unclear). state is the 2-letter code.
Answer with JSON only, in this shape:
{"business_name":string|null,"contact_name":string|null,"contact_email":string|null,"contact_phone":string|null,"amount_requested":number|null,"product":string,"industry":string|null,"state":string|null,"city":string|null,"use_of_funds":string|null,
"months":[{"month":"YYYY-MM","partial":boolean,"beginning_balance":number|null,"ending_balance":number|null,"total_deposits":number,"excluded":[{"description":string,"amount":number}],"deposit_count":number,"avg_daily_balance":number|null,"nsf":number,"negative_days":number}],"fico":number|null,"time_in_business_months":number|null,"open_positions":number|null,"positions":[{"lender":string,"amount":number,"frequency":"daily"|"weekly"|"other"}],
"documents":[{"file":string,"type":"application"|"bank_statement"|"drivers_license"|"voided_check"|"tax_return"|"other","month":"YYYY-MM"|null,"account_last4":string|null,"signed":true|false|null}],"red_flags":[string],"summary":string,
"underwriting":{"decision":"fundable"|"borderline"|"decline"|"pending","grade":"A"|"B"|"C"|"D"|null,"max_advance":number|null,"recommended_amount":number|null,"term_months":number|null,"est_factor":number|null,"daily_payment":number|null,"reasons":[string],"conditions":[string],"next_step":string}}

ATTACHED FILES: ${files.join(', ') || 'none'}

EMAIL SUBJECT: ${m.subject}
EMAIL:
${m.text}`;
}

const lenderOf = (l: any): Lender => ({
  id: l.code, name: l.name, products: l.products || [], minAmt: num(+l.min_amount), maxAmt: num(+l.max_amount), minRev: +l.min_revenue || 0, minFico: l.min_fico || 0,
  minTib: l.min_tib || 0, maxPos: l.max_positions ?? 99, minPos: l.min_positions, noInd: l.excluded_industries || [], noStates: l.excluded_states || [],
  maxNsf: l.max_nsf, minAdb: num(+l.min_adb), minDeposits: l.min_deposits, tiers: l.tiers || [], points: +l.points || 0, stage: l.stage, active: l.active,
});

/** fillOnly: on an existing deal, only empty fields and missing documents are filled; nothing already there is replaced. */
/** readOnly: the files are already stored on the deal (uploaded in the CRM); read them, save what Claude found on each document, store nothing again. JotFile.attachmentId carries the doc key. */
/** New intake files belong to the member marked extra.intakeOwner (Christine); otherwise whoever ran the import. */
async function intakeOwner(sb: Sb, ws: string): Promise<string | null> {
  const { data } = await sb.from('members').select('id').eq('workspace_id', ws).eq('extra->>intakeOwner', 'true').limit(1).maybeSingle();
  return (data as any)?.id ?? null;
}

export async function processJotform(sb: Sb, ws: string, memberId: string, getFile: GetFile, m: JotMail, ref?: string, force = false, dealId?: string, fillOnly = false, readOnly = false): Promise<JotResult> {
  const res: JotResult = { mail: m.id, subject: m.subject, status: 'failed' };
  ref = ref || `JF-${m.submissionId || m.id}`;
  // dealId: the caller already knows the deal (Gmail reader); its files and numbers go there
  const seen = dealId
    ? must(await sb.from('deals').select('*').eq('workspace_id', ws).eq('id', dealId).maybeSingle(), 'deals')
    : must(await sb.from('deals').select('*').eq('workspace_id', ws).eq('external_ref', ref).maybeSingle(), 'deals');
  if (seen && !force) return { ...res, status: 'skipped', deal: (seen as any).code, note: 'already in the CRM' };

  // files: up to 12, 20 MB each, 30 MB of PDFs to Claude
  const got: { name: string; mime: string; data: Buffer }[] = [];
  res.fileErrors = [];
  for (const f of m.files.slice(0, 30)) {
    const b = await getFile(f);
    if ('error' in b) { res.fileErrors.push(`${f.name}: ${b.error}`); continue; }
    if (b.data.length > 50e6) { res.fileErrors.push(`${f.name}: over 50 MB`); continue; }
    got.push({ name: f.name, mime: b.mime || f.mime, data: b.data });
  }
  const docs: Doc[] = [], imgs: Img[] = [];
  let budget = 30e6;
  for (const f of got) {
    if (f.data.length > budget) continue;
    if (/pdf/i.test(f.mime) || /\.pdf$/i.test(f.name)) { docs.push({ name: f.name, data: f.data.toString('base64') }); budget -= f.data.length; }
    else if (/^image\/(jpeg|png|webp|gif)$/.test(f.mime)) { imgs.push({ media_type: f.mime as Img['media_type'], data: f.data.toString('base64') }); budget -= f.data.length; }
  }
  const r = (await askJson(prompt(m, got.map((f) => f.name)), imgs.slice(0, 20), docs.slice(0, 20), 'docs')) as any;
  const business = String(r?.business_name || '').trim() || m.subject.replace(/^.*?:\s*/, '').slice(0, 80) || 'Jotform applicant';
  res.business = business;

  // an existing deal for the same contact email gets the files and numbers; otherwise a new deal
  const email = String(r?.contact_email || '').trim().toLowerCase();
  // same email joins a deal only if the business looks the same (brokers reuse one email for many applicants)
  const bkey = (x: string) => String(x || '').toLowerCase().replace(/\b(llc|inc|corp|co|ltd|company|the)\b|[^a-z0-9]/g, '');
  const byEmail = email ? (must(await sb.from('deals').select('*').eq('workspace_id', ws).ilike('contact_email', email).order('created_at', { ascending: false }).limit(20), 'deals') as any[]) : [];
  let deal: any = (seen as any) || byEmail.find((d) => !r?.business_name || bkey(d.business) === bkey(r.business_name) || bkey(d.business).includes(bkey(r.business_name)) || bkey(r.business_name).includes(bkey(d.business))) || null;
  // the statements form has no email: join the applicant's recent deal by business name
  if (!deal && r?.business_name) {
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    const name = String(r.business_name).trim().replace(/[%_]/g, '');
    if (name.length >= 3) {
      const recent = must(await sb.from('deals').select('*').eq('workspace_id', ws).gte('created_at', since).order('created_at', { ascending: false }).limit(500), 'deals') as any[];
      deal = recent.find((d) => bkey(d.business) && bkey(d.business) === bkey(name)) || null;
    }
  }
  const st = statementNumbers(r);
  if (r) r.months = st.months; // keeps each month's revenue as worked out here
  const fin = {
    monthly_revenue: st.revenue, avg_daily_balance: st.adb, monthly_deposits: st.deposits, nsf_count: st.nsf,
    fico: int(r?.fico), tib_months: int(r?.time_in_business_months), positions: st.positions ?? int(r?.open_positions),
  };
  const product = PRODUCTS.includes(r?.product) ? r.product : 'MCA';
  const industry = INDUSTRIES.includes(r?.industry) ? r.industry : '';
  const state = /^[A-Z]{2}$/.test(String(r?.state || '').toUpperCase()) ? String(r.state).toUpperCase() : '';
  const u = r?.underwriting || {};
  const DEC = ['fundable', 'borderline', 'decline', 'pending'];
  const uw = { at: Date.now(), by: 'Claude', decision: DEC.includes(u.decision) ? u.decision : 'pending', grade: ['A', 'B', 'C', 'D'].includes(u.grade) ? u.grade : null,
    maxAdvance: num(u.max_advance), amount: num(u.recommended_amount), termMonths: num(u.term_months), factor: num(u.est_factor), daily: num(u.daily_payment),
    reasons: (Array.isArray(u.reasons) ? u.reasons : []).map(String).slice(0, 6), conditions: (Array.isArray(u.conditions) ? u.conditions : []).map(String).slice(0, 6), next: String(u.next_step || '').slice(0, 300) };
  const ai = { at: Date.now(), from: 'jotform', mail: m.id, summary: String(r?.summary || ''), months: r?.months || [], positions: r?.positions || [], flags: r?.red_flags || [], uw };

  // Gmail never creates deals: an email about a business that is not in the CRM is logged for review instead.
  if (!deal && ref.startsWith('GM-')) return { ...res, status: 'skipped', business, note: 'Business is not in the CRM. Logged for review; no deal created.' };
  // Only December 2026 Jotform submissions start new deals.
  if (!deal && (m.date < Date.parse('2026-12-01T05:00:00Z') || m.date >= Date.parse('2027-01-01T05:00:00Z'))) return { ...res, status: 'skipped', business, note: 'Not a December 2026 submission; no deal created.' };
  if (!deal) {
    const floor = (must(await sb.rpc('crm_code_floor', { ws }), 'deal numbers') as any)?.['D-'] || 1000;
    const pos = must(await sb.from('deals').select('extra').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(500), 'deals') as any[];
    const row = {
      workspace_id: ws, business, stage: 'APP', owner_id: (await intakeOwner(sb, ws)) ?? memberId, product, industry, state, city: String(r?.city || ''),
      amount: num(r?.amount_requested) ?? 0, use_of_funds: String(r?.use_of_funds || ''), source: 'Jotform', source_raw: 'Jotform', external_ref: ref,
      contact_name: String(r?.contact_name || ''), contact_email: email, contact_phone: String(r?.contact_phone || ''), ...fin,
      created_at: new Date(m.date).toISOString(), extra: { pos: pos.reduce((a, d) => Math.max(a, d.extra?.pos ?? 0), -1) + 1, ai },
    };
    // two runs at once can pick the same number: take the next one
    // start after the highest D- number already used (the floor alone can be far below it)
    const codes = must(await sb.from('deals').select('code').eq('workspace_id', ws).like('code', 'D-%').order('created_at', { ascending: false }).limit(2000), 'deal codes') as any[];
    const top = codes.reduce((a, d) => Math.max(a, +String(d.code).slice(2) || 0), 0);
    for (let n = Math.max(1000, floor, top) + 1, tries = 0; ; n++, tries++) {
      const ins = await sb.from('deals').insert({ ...row, code: `D-${n}` }).select('*').single();
      if (!ins.error) { deal = ins.data; break; }
      if (ins.error.code !== '23505' || !/code/.test(ins.error.message) || tries > 20) throw new Error(`${business}: ${ins.error.message}`);
    }
    res.status = 'created';
  } else {
    const fill: any = { extra: { ...(deal.extra || {}), ai: fillOnly && deal.extra?.ai ? { ...deal.extra.ai, ...(uw.decision !== 'pending' || !deal.extra.ai.uw ? { uw } : {}) } : ai } };
    for (const [k, v] of Object.entries(fin)) if (v !== null && (!fillOnly || deal[k] === null || deal[k] === undefined)) fill[k] = v; // fresh statement numbers win, unless fillOnly
    if (!deal.industry && industry) fill.industry = industry;
    if (!deal.state && state) fill.state = state;
    if (!+deal.amount && num(r?.amount_requested)) fill.amount = r.amount_requested;
    deal = must(await sb.from('deals').update(fill).eq('id', deal.id).select('*').single(), business);
    res.status = 'updated';
  }
  res.deal = deal.code;

  // store files; bank statements newest first as bs1..bs3
  const types = new Map<string, any>((Array.isArray(r?.documents) ? r.documents : []).map((d: any) => [String(d.file), d]));
  // what the deal already has: statements from earlier emails are kept (new ones take the next free slot bs1..bsN,
  // the same account+month is never stored twice) and a signed application is never replaced by an unsigned one
  const have = must(await sb.from('documents').select('doc_key, file_name, extracted').eq('deal_id', deal.id).eq('received', true), 'documents') as any[];
  const haveBs = have.filter((x) => /^bs\d+$/.test(x.doc_key));
  const usedBs = new Set(haveBs.map((x) => x.doc_key));
  const acctMonths = new Set(haveBs.map((x) => `${x.extracted?.account || ''}|${x.extracted?.month || ''}`).filter((x) => x !== '|'));
  const names = new Set(haveBs.map((x) => x.file_name));
  const oldApp = have.find((x) => x.doc_key === 'app');
  const nextSlot = () => { for (let i = 1; ; i++) if (!usedBs.has('bs' + i)) return 'bs' + i; };
  const keyOf = (f: { name: string }) => {
    const t = types.get(f.name)?.type;
    if (t === 'bank_statement') {
      const mo = types.get(f.name)?.month;
      const acct = types.get(f.name)?.account_last4 || '';
      const key = `${acct}|${mo || ''}`;
      if (key !== '|' && acctMonths.has(key)) return null;
      if (names.has(f.name)) return null;
      const slot = nextSlot();
      usedBs.add(slot); if (key !== '|') acctMonths.add(key); names.add(f.name);
      return slot;
    }
    return ({ application: 'app', drivers_license: 'dl', voided_check: 'vc', tax_return: 'tax' } as any)[t] || null;
  };
  let stored = 0;
  if (readOnly) {
    const keyByName = new Map(m.files.map((f) => [f.name, f.attachmentId || '']));
    for (const f of got) {
      const key = keyByName.get(f.name); if (!key) continue;
      const u = await sb.from('documents').update({ extracted: types.get(f.name) || { type: 'other', read: true } }).eq('deal_id', deal.id).eq('doc_key', key);
      if (u.error) res.fileErrors.push(`${f.name}: ${u.error.message}`); else stored++;
    }
  }
  const already = fillOnly ? new Set(have.map((x) => x.doc_key)) : new Set<string>();
  for (const f of readOnly ? [] : got) {
    const key = keyOf(f);
    if (!key) { if (types.get(f.name)?.type === 'bank_statement') res.fileErrors.push(`${f.name}: statement already on file (same account + month)`); continue; }
    if (key === 'app' && oldApp && (oldApp.extracted?.signed === true || fillOnly) && types.get(f.name)?.signed !== true) { res.fileErrors.push(`${f.name}: kept the application already on file`); continue; }
    if (already.has(key) && !(key === 'app' && types.get(f.name)?.signed === true && oldApp?.extracted?.signed !== true)) { res.fileErrors.push(`${f.name}: deal already has ${key}, kept the existing file`); continue; }
    const path = `${ws}/${deal.id}/${key}-${Date.now()}-${safe(f.name)}`;
    const up = await sb.storage.from(BUCKET).upload(path, f.data, { contentType: f.mime || 'application/octet-stream', upsert: false });
    if (up.error) { res.fileErrors.push(`${f.name}: ${up.error.message}`); continue; }
    const d = await sb.from('documents').upsert({ workspace_id: ws, deal_id: deal.id, doc_key: key, received: true, file_name: f.name, storage_path: path, mime_type: f.mime, size_bytes: f.data.length,
      extracted: types.get(f.name) || null, code: `jf:${deal.code}:${key}` }, { onConflict: 'deal_id,doc_key' });
    if (d.error) res.fileErrors.push(`${f.name}: ${d.error.message}`); else stored++;
  }
  res.files = stored;
  if (stored && deal.stage === 'APP') {
    const have = must(await sb.from('documents').select('doc_key').eq('deal_id', deal.id).eq('received', true), 'documents') as any[];
    const keys = new Set(have.map((x) => x.doc_key));
    const bsCount = [...keys].filter(k => /^bs\d+$/.test(k)).length; const next = keys.has('app') && bsCount >= 3 ? 'RDY' : 'DOC';
    await sb.from('deals').update({ stage: next }).eq('id', deal.id);
  }

  // lender match with the CRM's own rules
  const haveNumbers = num(+deal.monthly_revenue) !== null && +deal.monthly_revenue > 0;
  const lenders = !haveNumbers ? [] : must(await sb.from('lenders').select('*').eq('workspace_id', ws).eq('active', true).limit(2000), 'lenders') as any[];
  const D: Deal = { id: deal.code, business, product: deal.product || product, amount: +deal.amount || 0, industry: deal.industry, state: deal.state, stage: deal.stage, created: Date.now(),
    fin: { revenue: num(+deal.monthly_revenue), adb: num(+deal.avg_daily_balance), deposits: deal.monthly_deposits, nsf: deal.nsf_count, fico: deal.fico, tib: deal.tib_months, positions: deal.positions },
    docs: {}, offers: [], act: [] };
  const ranked = lenders.map((l) => ({ l, f: fit(D, lenderOf(l)) })).sort((a, b) => b.f.score - a.f.score || (a.l.stage || 99) - (b.l.stage || 99) || (+b.l.points || 0) - (+a.l.points || 0));
  const top = ranked.slice(0, 10).map((x) => ({ lender: x.l.name, code: x.l.code, score: x.f.score, ok: x.f.ok, failed: x.f.checks.filter((c) => !c[0]).map((c) => c[1]) }));
  if (!haveNumbers) res.note = 'waiting for bank statements';
  res.topLenders = top.slice(0, 5).map((t) => `${t.lender} ${t.score}%${t.ok ? ' (eligible)' : ''}`);
  // a later email without statements never wipes an earlier real verdict
  const prevUw = deal.extra?.ai?.uw;
  if (uw.decision === 'pending' && prevUw && prevUw.decision !== 'pending') ai.uw = prevUw;
  await sb.from('deals').update({ extra: { ...(deal.extra || {}), ai, matches: { at: Date.now(), top }, lastIn: { by: 'Jotform', at: new Date().toISOString(), what: 'Jotform application' } } }).eq('id', deal.id);

  const money = (n: any) => (num(n) === null ? 'n/a' : '$' + Math.round(n).toLocaleString('en-US'));
  const eligible = top.filter((t) => t.ok).length;
  await sb.from('activities').upsert({ workspace_id: ws, code: `jf:${m.id}`, deal_id: deal.id, kind: 'System', occurred_at: new Date().toISOString(),
    body: `Jotform submission read by Claude ("${m.subject}"). ${stored} file${stored === 1 ? '' : 's'} stored. `
      + (haveNumbers ? `Revenue ${money(deal.monthly_revenue)}/mo, ADB ${money(deal.avg_daily_balance)}, NSF ${deal.nsf_count ?? 'n/a'}, positions ${deal.positions ?? 'n/a'}. ${eligible} of the top 10 lenders fully eligible. Best matches: ${top.slice(0, 5).map((t) => `${t.lender} (${t.score}%)`).join(', ')}.`
        : 'No bank statements yet, so lenders are not matched. Matching runs when the statements come in.')
      + (uw.decision !== 'pending' ? ` Claude underwriting: ${uw.decision.toUpperCase()}${uw.grade ? ` (grade ${uw.grade})` : ''}${uw.amount ? `, ask for ${money(uw.amount)}` : ''}${uw.maxAdvance ? ` (max ${money(uw.maxAdvance)})` : ''}. ${uw.reasons.slice(0, 3).join('; ')}.` : ' Claude underwriting: pending until bank statements arrive.')
      + (ai.flags.length ? ` Red flags: ${ai.flags.join('; ')}.` : '') + (res.fileErrors.length ? ` Files not read: ${res.fileErrors.join('; ')}.` : ''),
    extra: { by: 'Claude', jotform: true } }, { onConflict: 'workspace_id,code' });
  // documents check: 3 bank statements + 1 signed application; Slack alert while anything is missing
  try { const ck = await checkAndAlert(sb, ws, deal.id, { id: m.id, subject: m.subject, from: m.from }); if (ck && !ck.complete) res.note = [res.note, `missing: ${ck.missing.join('; ')}`].filter(Boolean).join(' · '); } catch (e) { res.fileErrors.push(`documents check: ${(e as Error).message}`); }
  return res;
}
