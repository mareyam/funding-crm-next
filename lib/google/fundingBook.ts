/* eslint-disable @typescript-eslint/no-explicit-any */
import { google, workspaceToken } from '@/lib/google/server';

// Funding Book → CRM (this file only reads the sheet; CRM → Funding Book is fundingBookWrite.ts).
// Reads the "Team Funding" tab (DATE, REPS NAME, COMPANY, FUNDED $$, PTS, PSF, LENDER ...) and keeps one CRM
// funding per row. A funding is matched by business + lender + funded date, so re-syncing never makes copies,
// and a second lender on the same merchant is added next to the first (e.g. Glamour: Wide Merchant + Bitty).
// Anything unclear (no deal, several deals, unknown lender, or a CRM entry that differs) goes to the review list
// and is not changed. dryRun: report what would change, write nothing.

const SUFFIX = /\b(l\s*l\s*c|inc|incorporated|corp|corporation|co|company|ltd|pc|pllc|dba)\b/g;
export const normBiz = (s: string) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, '');
const LWORDS = /\b(capital|funding|financing|finance|group|llc|inc|merchant services)\b/g;
export const normLender = (s: string) => String(s || '').toLowerCase().replace(LWORDS, ' ').replace(/[^a-z0-9]+/g, '');
const money = (s: string) => { const v = parseFloat(String(s || '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(v) ? v : null; };
const isoDay = (s: string) => { // 12-16-26, 12/16/2026, 2026-12-16
  const t = String(s || '').trim(); let m = t.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? t : null;
};
const nyNoon = (day: string) => new Date(`${day}T12:00:00-05:00`).toISOString();

export type ReviewItem = { row: number; business: string; lender: string; amount: number | null; date: string | null; why: string };
export type Planned = { row: number; action: 'add' | 'update' | 'same' | 'stage'; deal: string; business: string; lender: string; amount: number; points: number; date: string; rep: string; note?: string };

export async function fundingBookJob(sb: any, ws: string, opts: { dryRun?: boolean } = {}) {
  const dry = !!opts.dryRun;
  const { data: src } = await sb.from('sheet_sources').select('*').eq('workspace_id', ws).eq('kind', 'fundings').maybeSingle();
  if (!src) return { skipped: 'no Funding Book source set up' };
  const from = String(src.mapping?.from || '2026-12-01');
  const { token } = await workspaceToken(sb, ws);
  const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${src.spreadsheet_id}/values/${encodeURIComponent(`'${String(src.sheet_name).replace(/'/g, "''")}'`)}?valueRenderOption=FORMATTED_VALUE`);
  const rows: string[][] = v.values || [];
  const hi = Math.max(0, (src.header_row || 1) - 1), head = (rows[hi] || []).map((h) => String(h).trim().toUpperCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const C = { date: col(/^DATE$/), rep: col(/REP/), biz: col(/^COMPANY$|BUSINESS/), amt: col(/FUNDED/), pts: col(/^PTS$|POINTS/), psf: col(/^PSF$/), lender: col(/^LENDER$/) };
  if (C.date < 0 || C.biz < 0 || C.amt < 0 || C.lender < 0) throw new Error('Funding Book: could not find the DATE / COMPANY / FUNDED / LENDER columns.');

  const [{ data: deals }, { data: lenders }, { data: members }, { data: funds }] = await Promise.all([
    sb.from('deals').select('id, code, business, stage, owner_id, extra').eq('workspace_id', ws).limit(5000),
    sb.from('lenders').select('id, code, name, extra').eq('workspace_id', ws).limit(5000),
    sb.from('members').select('id, name').eq('workspace_id', ws),
    sb.from('fundings').select('*').eq('workspace_id', ws).limit(10000),
  ]);
  const byBiz = new Map<string, any[]>();
  for (const d of deals || []) { const k = normBiz(d.business); if (!k) continue; byBiz.set(k, [...(byBiz.get(k) || []), d]); }
  const lenderFor = (name: string) => {
    const k = normLender(name); if (!k) return [];
    const names = (l: any) => [l.name, ...((l.extra?.aliases as string[]) || [])].map(normLender).filter(Boolean);
    const exact = (lenders || []).filter((l: any) => names(l).includes(k));
    return exact.length ? exact : (lenders || []).filter((l: any) => names(l).some((n) => n.length >= 4 && (n.startsWith(k) || k.startsWith(n))));
  };
  const memberFor = (rep: string) => { const f = String(rep || '').trim().split(/\s+/)[0].toLowerCase(); return f ? (members || []).find((m: any) => String(m.name).toLowerCase().split(/\s+/)[0] === f) : undefined; };
  const keyOf = (dealId: string, lenderId: string, day: string) => `${dealId}|${lenderId}|${day}`;
  const byKey = new Map((funds || []).map((f: any) => [f.match_key, f]));
  const usedCodes = new Set((funds || []).map((f: any) => f.code));
  const countBy = new Map<string, number>(); for (const f of funds || []) countBy.set(f.deal_id, (countBy.get(f.deal_id) || 0) + 1);

  const plan: Planned[] = [], review: ReviewItem[] = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [], day = isoDay(r[C.date]), biz = String(r[C.biz] || '').trim();
    if (!day || day < from || !biz) continue;
    const amount = money(r[C.amt]), points = C.pts >= 0 ? money(r[C.pts]) : null, psf = C.psf >= 0 ? money(r[C.psf]) : null;
    const lname = String(r[C.lender] || '').trim(), rep = C.rep >= 0 ? String(r[C.rep] || '').trim() : '';
    const base = { row: i + 1, business: biz, lender: lname, amount, date: day };
    if (!amount || amount <= 0) { review.push({ ...base, why: 'No funded amount' }); continue; }
    // book says "Fulltime", CRM says "FULLTIME AUTO GLASS LLC": exact name first, else names that start with it
    const nb = normBiz(biz);
    let ds = (byBiz.get(nb) || []).filter((d: any) => d.stage !== 'ARC');
    if (!ds.length && nb.length >= 4) ds = [...byBiz.entries()].filter(([k]) => k.startsWith(nb) || nb.startsWith(k) && k.length >= 4).flatMap(([, v]) => v).filter((d: any) => d.stage !== 'ARC');
    if (ds.length !== 1) { review.push({ ...base, why: ds.length ? `Several CRM deals match: ${ds.map((d: any) => d.code).join(', ')}` : 'No CRM deal with this business name' }); continue; }
    const d = ds[0], ls = lenderFor(lname);
    if (ls.length !== 1) { review.push({ ...base, why: ls.length ? `Several lenders match: ${ls.map((l: any) => l.name).join(', ')}` : 'Lender not found in the CRM' }); continue; }
    const l = ls[0], k = keyOf(d.id, l.id, day), m = memberFor(rep), pts = points ?? 0;
    const have: any = byKey.get(k);
    const p: Planned = { row: i + 1, action: 'add', deal: d.code, business: d.business, lender: l.name, amount, points: pts, date: day, rep };
    if (have) {
      const differs = Math.abs(+have.amount - amount) > 0.009 || Math.abs(+have.points - pts) > 0.0009;
      if (!differs) { plan.push({ ...p, action: 'same' }); }
      else if (have.source === 'sheet') { plan.push({ ...p, action: 'update', note: `was $${have.amount} at ${have.points}%` }); if (!dry) await must(sb.from('fundings').update({ amount, points: pts, psf, rep_id: m?.id ?? null, rep_name: m?.name || rep }).eq('id', have.id)); }
      else review.push({ ...base, why: `CRM entry (entered by hand) says $${have.amount} at ${have.points}%, Funding Book says $${amount} at ${pts}%: not changed` });
    } else {
      // same deal + lender + amount on another day: probably the same funding with a different date
      const near = (funds || []).find((f: any) => f.deal_id === d.id && f.lender_id === l.id && Math.abs(+f.amount - amount) < 0.01);
      if (near) { review.push({ ...base, why: `CRM has this funding dated ${String(near.funded_at).slice(0, 10)} (Funding Book says ${day}): not changed` }); continue; }
      // the CRM writes its own fundings to the Book with the submission sheet's lender: a different lender name on the
      // same deal, amount and days is that same funding, never a second one
      const twin = (funds || []).find((f: any) => f.deal_id === d.id && Math.abs(+f.amount - amount) < 0.01 && Math.abs(Date.parse(f.funded_at) - Date.parse(nyNoon(day))) < 4 * 864e5);
      if (twin) { review.push({ ...base, why: `CRM has this funding under ${(lenders || []).find((x: any) => x.id === twin.lender_id)?.name || 'another lender'} (Funding Book says ${lname}): not changed` }); continue; }
      plan.push(p);
      if (!dry) {
        const n = countBy.get(d.id) || 0; let code = n === 0 && !usedCodes.has(d.code) ? d.code : `${d.code}-F${n + 1}`, j = n + 1;
        while (usedCodes.has(code)) code = `${d.code}-F${++j}`;
        const ins = await must(sb.from('fundings').insert({ workspace_id: ws, code, deal_id: d.id, lender_id: l.id, amount, points: pts, psf, funded_at: nyNoon(day),
          rep_id: m?.id ?? null, rep_name: m?.name || rep, source: 'sheet', match_key: k, extra: { from: 'Funding Book', row: i + 1 } }).select('*').single());
        usedCodes.add(code); countBy.set(d.id, n + 1); byKey.set(k, ins); (funds as any[]).push(ins);
        await sb.from('activities').insert({ workspace_id: ws, deal_id: d.id, kind: 'Funded', body: `Funding added from the Funding Book: ${l.name} $${amount.toLocaleString('en-US')} at ${pts}% on ${day}`, extra: { by: '' } });
      }
    }
    if (!['FND', 'RNW'].includes(d.stage)) {
      plan.push({ ...p, action: 'stage', note: `${d.stage} → Funded` });
      if (!dry) { await must(sb.from('deals').update({ stage: 'FND', extra: { ...(d.extra || {}), stageLock: true } }).eq('id', d.id)); d.stage = 'FND'; }
    }
  }
  const result = { at: new Date().toISOString(), dryRun: dry, from, added: plan.filter((p) => p.action === 'add').length, updated: plan.filter((p) => p.action === 'update').length,
    same: plan.filter((p) => p.action === 'same').length, stage: plan.filter((p) => p.action === 'stage').length, plan, review };
  if (!dry) await sb.from('sheet_sources').update({ last_import_at: result.at, last_result: result }).eq('id', src.id);
  return result;
}

async function must(q: any) { const { data, error } = await q; if (error) throw new Error(error.message); return data; }
