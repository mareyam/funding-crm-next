/* eslint-disable @typescript-eslint/no-explicit-any */
// Writes a parsed Google Sheet into the CRM tables. Runs on the server as the signed-in owner,
// so Row Level Security still applies. No Google calls here: the caller passes the sheet's cells.
//
// Duplicates are prevented three ways:
//   - every sheet row is recorded in sheet_imports (spreadsheet + tab + row) with a hash of its content:
//     unchanged rows are skipped, changed rows update the same records;
//   - deals are matched by business name (same rule as the original importer), lenders by name;
//   - a submission row that already exists (same deal and sheet row) is updated, not added again.
// Deal details typed in the CRM are never overwritten: the sheet only fills fields that are empty.
import { stampIn } from './stamp.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOfferText, saveOffer } from './offers.ts';
import { businessKey, gmailLines, isRegression, groupDeals, hash, isTransposedLenders, transposeLenders, parseLenders, parseSubmissions, toRows, type Kind, type Mapping, type RowError } from './mapping.ts';

type Sb = SupabaseClient<any, any, any>;
export type Source = { id: string; spreadsheet_id: string; spreadsheet_title: string; sheet_name: string; kind: Kind; header_row: number; mapping: Mapping };
export type ImportResult = { rows: number; created: number; updated: number; skipped: number; errors: RowError[]; dealsCreated: number; dealsUpdated: number; lendersCreated: number; lendersUpdated: number; at: string;
  /** dry run only: what each lender row would do, field by field (old → new). Nothing is written. */
  plan?: { row: number; name: string; action: 'add' | 'update' | 'same'; crm?: string; changes: { field: string; from: any; to: any }[] }[] };

async function all(sb: Sb, table: string, ws: string, cols: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(cols).eq('workspace_id', ws).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : undefined);

/** Sheets often name lenders by a short code (LENDINI, WMG, GARDEN) while the CRM has the full name ("Lendini (1)"). */
const lkey = (n: string) => n.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const initials = (n: string) => lkey(n).split(' ').map((w) => w[0]).join('');
export function matchLender(code: string, lenders: any[]): any | null {
  const c = lkey(code); if (!c) return null;
  const named = lenders.map((l) => ({ l, k: lkey(String(l.sheet_name || l.name || '')) })).filter((x) => x.k);
  return named.find((x) => x.k === c)?.l
    ?? named.find((x) => x.k.startsWith(c + ' ') || x.k.replace(/ /g, '').startsWith(c.replace(/ /g, '')))?.l
    ?? (c.length >= 2 && c.length <= 4 && !c.includes(' ') ? named.find((x) => initials(x.k) === c)?.l : null)
    ?? null;
}

// lender criteria sheet names carry tags: "Mantis Funding (1)", "Honest Funding (1) (Inactive)", "RAPID FINANCE (LOC 1 A) 60-Day Pause".
// Strip them to a core name and match only when exactly one CRM lender fits, so no duplicate lender is made.
const LTAG = /\b(inactive|pause|paused|defaults?|till|until|sept|loc|day|funding|fundings|capital|group|financing|finance|financial|advance|merchant|partners|llc|inc|the)\b/g;
const lcore = (n: string) => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\d+/g, ' ').replace(LTAG, ' ').replace(/[^a-z]+/g, '');
/** One CRM lender, 'ambiguous' when several could be it (never guessed, never added), or null when none is close. */
export function matchLenderLoose(name: string, lenders: any[]): any | 'ambiguous' | null {
  const k = lcore(name); if (k.length < 3) return null;
  const keys = lenders.map((l) => ({ l, ks: [l.name, l.sheet_name, ...(Array.isArray(l.extra?.aliases) ? l.extra.aliases : [])].filter(Boolean).map((x: string) => lcore(x)).filter((x: string) => x.length >= 3) }));
  const eq = keys.filter((x) => x.ks.includes(k));
  if (eq.length === 1) return eq[0].l;
  if (eq.length > 1) return 'ambiguous';
  const pre = keys.filter((x) => x.ks.some((c: string) => (c.length >= 4 && k.startsWith(c)) || (k.length >= 4 && c.startsWith(k))));
  return pre.length === 1 ? pre[0].l : pre.length > 1 ? 'ambiguous' : null;
}
// compare text by letters and digits only, so spacing, bullets and line breaks never count as a change
const ws1 = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const fromSheetNote = (v: unknown) => /^(SUBMIT|CONTACTS|CONTRACTS \/ OTHER CONTACTS|RESTRICTED INDUSTRIES|NOTES)\n/.test(String(v ?? ''));

const blank = (v: unknown) => v === null || v === undefined || v === '' || v === 0;

export async function runImport(sb: Sb, ws: string, memberId: string, src: Source, values: string[][], opts: { dryRun?: boolean } = {}): Promise<ImportResult> {
  const dry = !!opts.dryRun;
  const lenderGrid = src.kind === 'lenders' && isTransposedLenders(values);
  const { rows } = toRows(lenderGrid ? transposeLenders(values) : values, lenderGrid ? 1 : src.header_row);
  const res: ImportResult = { rows: rows.length, created: 0, updated: 0, skipped: 0, errors: [], dealsCreated: 0, dealsUpdated: 0, lendersCreated: 0, lendersUpdated: 0, at: new Date().toISOString() };
  // what earlier imports of this tab already brought in (row number -> content hash)
  const ledger = new Map<string, any>();
  const mine = await sb.from('sheet_imports').select('row_key,row_hash,entity_id').eq('workspace_id', ws).eq('spreadsheet_id', src.spreadsheet_id).eq('sheet_name', src.sheet_name).limit(20000);
  for (const r of must(mine, 'import log') as any[]) ledger.set(r.row_key, r);

  const log: any[] = [];
  const record = (row: number, entity: string, entity_id: string | null, status: string, row_hash: string | null, error: string | null = null) =>
    log.push({ workspace_id: ws, spreadsheet_id: src.spreadsheet_id, sheet_name: src.sheet_name, row_key: String(row), entity, entity_id, status, row_hash, error, imported_at: new Date().toISOString() });

  const lenders = await all(sb, 'lenders', ws, src.kind === 'lenders' ? '*' : 'id,code,name,sheet_name,extra');
  const lenderBy = new Map<string, any>();
  for (const l of lenders) {
    lenderBy.set(String(l.name).toLowerCase(), l); if (l.sheet_name) lenderBy.set(String(l.sheet_name).toLowerCase(), l);
    // other names of a merged lender (e.g. "Essential Funding Partners" → ESSENTIAL FUNDING) so no second lender is made
    for (const a of Array.isArray(l.extra?.aliases) ? l.extra.aliases : []) if (!lenderBy.has(String(a).toLowerCase())) lenderBy.set(String(a).toLowerCase(), l);
  }
  const lenderCode = (name: string) => 'LN' + hash('lender:' + name.toLowerCase()).slice(0, 6);

  if (src.kind === 'lenders') {
    const { ok, errors } = parseLenders(rows, src.mapping);
    res.errors.push(...errors);
    const maxPos = lenders.reduce((m, l) => Math.max(m, l.extra?.pos ?? 0), -1);
    let pos = maxPos + 1;
    if (dry) res.plan = [];
    for (const r of ok) {
      const prev = ledger.get(String(r.row));
      if (!dry && prev && prev.row_hash === r.hash) { res.skipped++; continue; }
      const f = r.fields as any;
      const colsAll: any = {
        ...(f.products ? { products: f.products } : {}), ...(f.minAmt !== undefined ? { min_amount: f.minAmt } : {}), ...(f.maxAmt !== undefined ? { max_amount: f.maxAmt } : {}),
        ...(f.minRev !== undefined ? { min_revenue: f.minRev } : {}), ...(f.minFico !== undefined ? { min_fico: f.minFico } : {}), ...(f.minTib !== undefined ? { min_tib: f.minTib } : {}),
        ...(f.maxNsf !== undefined ? { max_nsf: f.maxNsf } : {}), ...(f.minPos !== undefined ? { min_positions: f.minPos } : {}), ...(f.maxPos !== undefined ? { max_positions: f.maxPos } : {}),
        ...(f.minAdb !== undefined ? { min_adb: f.minAdb } : {}), ...(f.minDeposits !== undefined ? { min_deposits: f.minDeposits } : {}),
        ...(f.noInd ? { excluded_industries: f.noInd } : {}), ...(f.noStates ? { excluded_states: f.noStates } : {}), ...(f.restricted !== undefined ? { restricted: f.restricted } : {}),
        ...(f.contact !== undefined ? { contact: f.contact } : {}), ...(f.email !== undefined ? { email: f.email } : {}), ...(f.phone !== undefined ? { phone: f.phone } : {}),
        ...(f.portal !== undefined ? { portal: f.portal } : {}), ...(f.notes !== undefined ? { notes: f.notes } : {}), ...(f.active !== undefined ? { active: f.active } : {}),
      };
      const loose = lenderBy.get(r.name.toLowerCase()) ?? matchLender(r.name, lenders) ?? matchLenderLoose(r.name, lenders);
      if (loose === 'ambiguous') {
        res.errors.push({ row: r.row, error: `"${r.name}" could be more than one CRM lender: not changed and not added. Give the CRM lender this exact name (or alias) to link it.` });
        if (dry) res.plan!.push({ row: r.row, name: r.name, action: 'same', crm: 'unclear: skipped', changes: [] });
        continue;
      }
      const existing0 = loose;
      // never write empty values; skip changes that are only spacing; notes typed in the CRM are kept
      // (sheet notes go in only when the CRM's notes are blank or came from the sheet before)
      const cols: any = {};
      for (const [k, v] of Object.entries(colsAll)) {
        if (v === null || v === undefined || v === '') continue;
        if (existing0) {
          const cur = existing0[k];
          if (typeof v === 'string' && ws1(cur) === ws1(v)) continue;
          if (typeof v === 'number' && cur != null && cur !== '' && +cur === v) continue;
          if (typeof v === 'boolean' && cur === v) continue;
          if (Array.isArray(v) && JSON.stringify(cur ?? []) === JSON.stringify(v)) continue;
          if (k === 'notes' && ws1(cur) && !fromSheetNote(cur)) continue;
        }
        cols[k] = v;
      }
      if (dry) {
        const existing = existing0;
        const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (a != null && b != null && String(a).trim() === String(b).trim()) || (a != null && b != null && !isNaN(+a) && +a === +b);
        const changes = existing ? Object.entries(cols).filter(([k, v]) => !same(existing[k], v)).map(([k, v]) => ({ field: k, from: existing[k], to: v })) : Object.entries(cols).map(([k, v]) => ({ field: k, from: null, to: v }));
        res.plan!.push({ row: r.row, name: r.name, action: !existing ? 'add' : changes.length ? 'update' : 'same', crm: existing?.name, changes });
        if (!existing) { res.created++; res.lendersCreated++; } else if (changes.length) { res.updated++; res.lendersUpdated++; } else res.skipped++;
        continue;
      }
      try {
        const existing = existing0;
        if (existing) {
          if (!Object.keys(cols).length) { res.skipped++; record(r.row, 'lender', existing.id, 'updated', r.hash); continue; }
          must(await sb.from('lenders').update(cols).eq('id', existing.id), `row ${r.row}`);
          res.updated++; res.lendersUpdated++; record(r.row, 'lender', existing.id, 'updated', r.hash);
        } else {
          const ins = must(await sb.from('lenders').insert({ workspace_id: ws, code: lenderCode(r.name), name: r.name, sheet_name: r.name, points: 5, extra: { pos: pos++ }, ...cols }).select('id,code,name').single(), `row ${r.row}`) as any;
          lenderBy.set(r.name.toLowerCase(), ins);
          res.created++; res.lendersCreated++; record(r.row, 'lender', ins.id, 'imported', r.hash);
        }
      } catch (e: any) { res.errors.push({ row: r.row, error: e.message }); record(r.row, 'lender', null, 'error', null, e.message); }
    }
  } else {
    if (dry) throw new Error('Dry run is only for lender sheets.');
    const { ok, errors } = parseSubmissions(rows, src.mapping);
    res.errors.push(...errors);
    const fresh = ok.filter((r) => { const p = ledger.get(String(r.row)); if (p && p.row_hash === r.hash) { res.skipped++; return false; } return true; });
    if (fresh.length) {
      const deals = await all(sb, 'deals', ws, 'id,code,business,stage,owner_id,amount,industry,state,city,source,agent_name,contact_name,contact_phone,contact_email,monthly_revenue,fico,tib_months,positions,product,external_ref,extra');
      // deal name is the identity: archived deals count too (live ones win when both exist), so a name never gets a second deal
      const dealBy = new Map<string, any>(); for (const d of [...deals.filter((x: any) => x.stage !== 'ARC'), ...deals.filter((x: any) => x.stage === 'ARC')]) for (const name of [d.business, ...(Array.isArray(d.extra?.aliases) ? d.extra.aliases : [])]) { const k = businessKey(name); if (k && !dealBy.has(k)) dealBy.set(k, d); } // aliases: other spellings of a merged duplicate, so the sheet never re-creates it
      const members = await all(sb, 'members', ws, 'id,name,active');
      const memberBy = new Map<string, string>(members.filter((m: any) => m.active).map((m: any) => [String(m.name).toLowerCase(), m.id]));
      // the sheet's agent ("Patrick", "Deal Originator: Patrick D.") -> team member: full name first, then a unique first-name match
      const first = (n: string) => String(n || '').toLowerCase().trim().split(/[\s,/(]+/)[0];
      const byFirst = new Map<string, string | null>();
      for (const m of members.filter((x: any) => x.active)) { const f = first(m.name); if (f) byFirst.set(f, byFirst.has(f) ? null : m.id); }
      // "PATRICK +VANESSA", "Patrick & Vanessa" → the "Patrick + Vanessa" member (spacing and joiner don't matter)
      const norm = (x: string) => x.toLowerCase().replace(/\s*(\+|&|\band\b|\/)\s*/g, ' + ').replace(/\s+/g, ' ').trim();
      const memberByNorm = new Map<string, string>(members.filter((m: any) => m.active).map((m: any) => [norm(String(m.name)), m.id]));
      const memberFor = (agent: unknown) => { const a = String(agent || '').trim(); if (!a) return null; return memberBy.get(a.toLowerCase()) ?? memberByNorm.get(norm(a)) ?? byFirst.get(first(a)) ?? null; };
      const STAGE_NAME: Record<string, string> = { KIF: 'Killed in Finals', ONA: 'Offer Not Accepted', NAP: 'Not Approved' };
      const floor = (must(await sb.rpc('crm_code_floor', { ws }), 'deal numbers') as any)?.['D-'] || 1000;
      let next = Math.max(1000, floor) + 1;
      let dealPos = deals.reduce((m, d) => Math.max(m, d.extra?.pos ?? 0), -1) + 1;

      for (const g of groupDeals(fresh)) {
        let deal = dealBy.get(g.key);
        let touched = false; // anything written for this deal in this run → tag it 'Sheet'
        try {
          if (!deal) {
            const owner = memberFor(g.agent) || memberId;
            deal = must(await sb.from('deals').insert({
              workspace_id: ws, code: `D-${next++}`, business: g.business, stage: g.stage, owner_id: owner, agent_name: g.agent ?? '',
              amount: g.amount ?? 0, industry: g.industry ?? '', state: g.state ?? '', city: g.city ?? '', source: g.source ?? '', source_raw: g.source ?? '',
              product: g.product ?? 'MCA', contact_name: g.contactName ?? '', contact_phone: g.contactPhone ?? '', contact_email: g.contactEmail ?? '',
              monthly_revenue: g.revenue, fico: g.fico, tib_months: g.tib, positions: g.positions, external_ref: `GS-${g.rows[0].row}`,
              created_at: iso(g.created), extra: { pos: dealPos++, ...(g.agent ? { agent: g.agent } : {}), ...(g.sheetNotes ? { sheetNotes: g.sheetNotes } : {}),
                sheetFields: Object.fromEntries(([['amount', g.amount], ['industry', g.industry], ['state', g.state], ['city', g.city], ['source', g.source], ['agent_name', g.agent], ['contact_name', g.contactName], ['contact_phone', g.contactPhone], ['contact_email', g.contactEmail], ['monthly_revenue', g.revenue], ['fico', g.fico], ['tib_months', g.tib], ['positions', g.positions]] as [string, unknown][]).filter(([, v]) => !blank(v))) },
            }).select('*').single(), g.business) as any;
            dealBy.set(g.key, deal);
            res.dealsCreated++; touched = true;
            await sb.from('activities').upsert({ workspace_id: ws, code: `gs:${src.id.slice(0, 8)}:${deal.code}:new`, deal_id: deal.id, kind: 'System',
              body: `Deal imported from Google Sheet "${src.spreadsheet_title || src.spreadsheet_id}" (${src.sheet_name})`, extra: { pos: -1, by: '' } },
              { onConflict: 'workspace_id,code', ignoreDuplicates: true });
          } else {
            // fill what is empty in the CRM, and keep updating what the sheet itself set earlier; never overwrite what someone typed there
            const fill: any = {};
            const fromSheet: Record<string, unknown> = { ...(deal.extra?.sheetFields || {}) };
            const legacy = !deal.extra?.sheetFields && String(deal.external_ref || '').startsWith('GS-');
            const same = (a: unknown, b: unknown) => String(a ?? '').trim() === String(b ?? '').trim();
            const sheetOwned = (col: string) => blank(deal[col]) || (col in fromSheet ? same(deal[col], fromSheet[col]) : legacy && (g.blockValues || []).some((v: string) => same(v, deal[col])));
            const want: [string, unknown][] = [['amount', g.amount], ['industry', g.industry], ['state', g.state], ['city', g.city], ['source', g.source], ['agent_name', g.agent],
              ['contact_name', g.contactName], ['contact_phone', g.contactPhone], ['contact_email', g.contactEmail], ['monthly_revenue', g.revenue], ['fico', g.fico],
              ['tib_months', g.tib], ['positions', g.positions]];
            for (const [col, v] of want) {
              if (blank(v)) continue;
              if (!same(v, deal[col]) && sheetOwned(col)) fill[col] = v;
              if (fill[col] !== undefined || same(v, deal[col])) fromSheet[col] = v;
            }
            const extraNext: any = { ...(deal.extra || {}), sheetFields: fromSheet, ...(g.sheetNotes ? { sheetNotes: g.sheetNotes } : {}) };
            if (JSON.stringify(extraNext.sheetFields) !== JSON.stringify(deal.extra?.sheetFields || null) || (g.sheetNotes && g.sheetNotes !== deal.extra?.sheetNotes)) fill.extra = extraNext;
            // the sheet's closed sections move a deal out of the active stages (never out of Funded)
            if (g.closed && deal.stage !== g.closed && deal.stage !== 'FND' && deal.stage !== 'ARC' && !deal.extra?.stageLock) { // a stage set by hand after an audit (stageLock) or an archived deal stays put
              // an older month's tab must not close a deal that has newer lender lines in another month's tab
              const latest = Math.max(0, ...g.rows.map((r) => r.date || 0));
              const { data: newer } = await sb.from('submissions').select('id').eq('deal_id', deal.id).like('code', 'gs:%').not('code', 'like', `gs:${src.id.slice(0, 8)}:%`).gt('submitted_at', new Date(latest + 86400000).toISOString()).limit(1);
              if (!newer?.length) fill.stage = g.closed;
            }
            // a deal that fell back to the owner because the agent's name did not match goes to the right person
            const agentMember = memberFor(g.agent);
            if (agentMember && agentMember !== deal.owner_id && (deal.owner_id === memberId || first(String(members.find((m: any) => m.id === deal.owner_id)?.name || '')) === first(String(g.agent || '')))) fill.owner_id = agentMember; // also fixes a first-name-only match (Patrick) for "Patrick + Vanessa"
            if (Object.keys(fill).length) {
              if (fill.agent_name) fill.extra = { ...(fill.extra || deal.extra || {}), agent: fill.agent_name };
              must(await sb.from('deals').update(fill).eq('id', deal.id), g.business);
              if (fill.stage) await sb.from('activities').insert({ workspace_id: ws, deal_id: deal.id, kind: 'Stage',
                body: `Moved to ${STAGE_NAME[fill.stage] || fill.stage}: the deal is in that section of the submission sheet (${src.sheet_name})`, extra: { by: '' } });
              Object.assign(deal, fill); res.dealsUpdated++; touched = true;
            }
          }
        } catch (e: any) {
          for (const r of g.rows) { res.errors.push({ row: r.row, error: e.message }); record(r.row, 'deal', null, 'error', null, e.message); }
          continue;
        }

        const existingSubs = must(await sb.from('submissions').select('id,code,deal_id,sheet_row,lender_id,submitted_at,extra,status,note').eq('deal_id', deal.id), 'submissions') as any[];
        let subPos = existingSubs.reduce((m, s) => Math.max(m, s.extra?.pos ?? 0), -1) + 1;
        // each lender line is matched by DEAL + LENDER (not by row number, which shifts when rows are added above);
        // a line can claim one existing submission only, so the same lender listed twice stays two submissions
        const claimed = new Set<string>();
        const fromThisSheet = (s: any) => String(s.code || '').startsWith(`gs:${src.id.slice(0, 8)}:`);
        for (const r of g.rows) {
          if (!r.lender) { record(r.row, 'deal', deal.id, ledger.has(String(r.row)) ? 'updated' : 'imported', r.hash); res[ledger.has(String(r.row)) ? 'updated' : 'created']++; continue; }
          try {
            let lender = lenderBy.get(r.lender.toLowerCase()) ?? matchLender(r.lender, lenders);
            if (!lender) {
              lender = must(await sb.from('lenders').insert({ workspace_id: ws, code: lenderCode(r.lender), name: r.lender, sheet_name: r.lender, points: 5, active: true,
                notes: 'Added from a Google Sheet import. Fill in the criteria.', extra: { pos: lenders.length + res.lendersCreated } }).select('id,code,name').single(), `lender ${r.lender}`);
              lenderBy.set(r.lender.toLowerCase(), lender); res.lendersCreated++;
            }
            const row = { status: r.status, note: r.note, sheet_row: r.row, lender_id: lender.id, ...(r.date ? { submitted_at: iso(r.date) } : {}) };
            // a submission belongs to exactly one tab and row: never match another tab's row with the same number
            const subCode = `gs:${src.id.slice(0, 8)}:${r.row}`;
            // match by DEAL + LENDER first; the row number is only a tie-break when the same lender is listed more than once on this deal
            const forLender = existingSubs.filter((s) => !claimed.has(s.id) && s.lender_id === lender.id);
            const same = forLender.length <= 1 ? forLender[0]
              : (forLender.find((s) => s.code === subCode) || forLender.find((s) => fromThisSheet(s)) || forLender[0]); // e.g. added by hand in the CRM
            if (same) {
              claimed.add(same.id);
              // newer lender news from Gmail wins: the sheet never moves a status backwards, and Gmail lines stay in the note
              const keepLines = gmailLines(same.note || '').filter((l: string) => !String(row.note || '').includes(l));
              const upd: any = { ...row, deal_id: deal.id, note: [row.note, ...keepLines].filter(Boolean).join('\n') };
              if (same.status && isRegression(same.status, row.status)) upd.status = same.status;
              // write only if something really changed: a rewrite of the same values still bumps updated_at,
              // which made every open CRM tab reload everything (the main load on the free database)
              const t = (v: any) => (v ? Date.parse(v) : null);
              const changed = upd.status !== same.status || (upd.note || '') !== (same.note || '') || upd.sheet_row !== same.sheet_row
                || upd.lender_id !== same.lender_id || upd.deal_id !== same.deal_id || ('submitted_at' in upd && t(upd.submitted_at) !== t(same.submitted_at));
              if (changed) { must(await sb.from('submissions').update(upd).eq('id', same.id), `row ${r.row}`); touched = true; }
              res.updated++; record(r.row, 'submission', same.id, 'updated', r.hash);
            } else {
              // the row's ID may still belong to an older line that moved: then give the new line its own ID
              const taken = (await sb.from('submissions').select('id').eq('workspace_id', ws).eq('code', subCode).maybeSingle()).data;
              const code = taken ? `${subCode}:${Date.now().toString(36)}` : subCode;
              const ins = must(await sb.from('submissions').insert({ workspace_id: ws, deal_id: deal.id, code, extra: { pos: subPos++ }, ...row }).select('id').single(), `row ${r.row}`) as any;
              existingSubs.push({ id: ins.id, sheet_row: r.row, code, lender_id: lender.id });
              claimed.add(ins.id);
              res.created++; touched = true; record(r.row, 'submission', ins.id, 'imported', r.hash);
            }
            // the lender's offer in the APPROVED cell; a revised offer replaces the old one (kept as "Revised")
            const offer = r.offerText ? parseOfferText(r.offerText) : null;
            if (offer) { const sv: any = await saveOffer(sb, ws, deal.id, lender.id, offer, `gs:${src.id.slice(0, 8)}:${r.row}:${hash(offer.text)}`); if (sv?.added) touched = true; }
          } catch (e: any) { res.errors.push({ row: r.row, error: e.message }); record(r.row, 'submission', null, 'error', null, e.message); }
        }
        if (touched && deal?.id) await stampIn(sb, deal.id, 'Sheet', `${src.sheet_name} tab`);
      }
    }
  }

  for (let i = 0; i < log.length; i += 500) {
    must(await sb.from('sheet_imports').upsert(log.slice(i, i + 500), { onConflict: 'workspace_id,spreadsheet_id,sheet_name,row_key' }), 'import log');
  }
  return res;
}
