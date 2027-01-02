'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Database sync for the CRM.
//
// The CRM's screens work on one in-memory object `S` (the original app's state). This module:
//   load()    reads the workspace from Supabase and builds `S` in exactly the shape the app expects;
//   persist() runs after every save(): it maps `S` to table rows, compares them with what this page
//             loaded or saved last, and writes only the fields that were changed here. A record on this
//             page can be old: someone else may have changed it since, so a whole row is never sent for it.
// Row Level Security still applies, so an agent only loads and writes their own leads and deals.
//
// Each synced table has `code` (the app's own id, e.g. D-1001) and `extra` (every field of the app
// record that has no column of its own), so a load → save round trip loses nothing.

import { canMoney, canWrite, isGlobal, type Access } from '@/lib/crm/access';
import type { SupabaseClient } from '@supabase/supabase-js';

type Sb = SupabaseClient<any, any, any>;
type Obj = Record<string, any>;
export type SyncStatus = { state: 'idle' | 'saving' | 'saved' | 'error'; message?: string; at?: number };

// How many reads run at the same time: while the CRM opens, and for the timeline after that (26 at once spiked the free database's memory).
export const OPENING_READS = 8, READS_AT_ONCE = 4;

const DOC_KEYS = ['app', 'bs1', 'bs2', 'bs3', 'dl', 'vc', 'eq', 'tax', 'pl', 'ds', 'ar', 'stips'];
const isBsKey = (k: string) => /^bs[0-9]+$/.test(k);

// Nearly all document rows are empty: not received, no file. On every page such a row looks the same as no row at all, so it
// is not loaded, and what is not loaded is never saved or deleted. Only an empty statement that is not on the product's own
// document list matters, because the deal shows an extra line for it: statement 5 and up, or 1 to 4 if the list leaves it out.
const STATEMENTS = ['bs1', 'bs2', 'bs3', 'bs4'], LISTED_DOCS = ['app', ...STATEMENTS, 'dl', 'vc', 'stips', 'eq', 'tax', 'pl', 'ds', 'ar'];
export const DOCS_TO_LOAD = `received.is.true,file_name.not.is.null,storage_path.not.is.null,extracted.not.is.null,doc_key.not.in.(${LISTED_DOCS})`;
const leftOut = (pdocs: Obj | undefined, product: string) => (pdocs?.[product] ? STATEMENTS.filter((k) => !pdocs[product].includes(k)) : []);
const emptyDoc = (r: Obj) => !r.received && [r.file_name, r.storage_path, r.extracted].every((x) => x === null || x === undefined);
const KNOWN_TOP = ['v', 'settings', 'team', 'stages', 'lenders', 'deals', 'leads', 'tasks', 'intake', 'convos', 'calls',
  'voicemails', 'campaigns', 'ads', 'workflows', 'runs', 'rules', 'integrations', 'webhooks', 'audit', 'contacts', 'glog',
  'dnc', 'dialSet', 'numbers', 'setupFlags', 'notifRead', 'extraProducts', 'prodSet', 'imported', 'pdocs'];
const THEME_KEY = 'fundingcrm.theme';

// ---------- small helpers ----------
const iso = (ms: any) => (ms === null || ms === undefined || ms === '' || !isFinite(+ms) ? null : new Date(+ms).toISOString());
const ms = (v: any) => (v ? Date.parse(v) : 0);
const num = (v: any) => (v === null || v === undefined || v === '' || !isFinite(+v) ? null : +v);
const int = (v: any) => { const n = num(v); return n === null ? null : Math.round(n); };
const str = (v: any) => (v === null || v === undefined ? '' : String(v));
const arr = (v: any) => (Array.isArray(v) ? v.map(String) : []);
function rest(o: Obj, used: string[]): Obj { const r: Obj = {}; for (const k in o) if (!used.includes(k)) r[k] = o[k]; return r; }
function fnv(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
// stable codes for app records that have no id (activity entries, audit lines, calls, ...)
function codes<T>(list: T[], base: (x: T) => string, prefix = ''): string[] {
  const seen = new Map<string, number>();
  return list.map((x) => { const b = prefix + fnv(base(x)); const n = (seen.get(b) || 0) + 1; seen.set(b, n); return n > 1 ? `${b}~${n}` : b; });
}

export const activityCodes = (d: Obj) => codes(d.act || [], (a: Obj) => `${a.t}|${a.type}|${a.by}|${a.text}`, d.id + ':');

async function all(sb: Sb, table: string, ws: string, cols = '*') {
  const out: Obj[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(cols).eq('workspace_id', ws).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as Obj[]));
    if (!data || data.length < 1000) return out;
  }
}

// The history grows forever, so the CRM opens with its newest entries only (the engine keeps the same number in memory).
export const AUDIT_LOADED = 800;
async function newestAudit(sb: Sb, ws: string) {
  const { data, error } = await sb.from('audit_log').select('*').eq('workspace_id', ws)
    .order('occurred_at', { ascending: false }).order('id', { ascending: false }).limit(AUDIT_LOADED);
  if (error) throw new Error('audit_log: ' + error.message);
  return data as Obj[];
}

// The biggest tables (activities, documents, submissions, deals) are read in four parts, split by id. Each part continues after the last
// id it got, so the database never walks past rows it already sent, and a row saved meanwhile cannot push another one out.
const CUTS = [null, '40000000-0000-0000-0000-000000000000', '80000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000000', null];
const quarters = (sb: Sb, table: string, ws: string, only = (q: any) => q) => [0, 1, 2, 3].map((n) => async () => {
  const from = CUTS[n], to = CUTS[n + 1], out: Obj[] = [];
  for (let last = ''; ;) {
    let q = only(sb.from(table).select('*').eq('workspace_id', ws));
    if (last) q = q.gt('id', last); else if (from) q = q.gte('id', from);
    if (to) q = q.lt('id', to);
    const { data, error } = await q.order('id').limit(1000);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as Obj[]));
    if (!data || data.length < 1000) return out;
    last = (data as Obj[])[data.length - 1].id;
  }
});
const joined = (parts: Obj[][]) => parts.flat().sort((a, b) => ms(a.created_at) - ms(b.created_at));

// Starts the reads in the given order, at most `atOnce` at a time; one promise per read
function queue<T>(jobs: (() => Promise<T>)[], atOnce: number): Promise<T>[] {
  const waiting: (() => Promise<void>)[] = [];
  const out = jobs.map((job) => new Promise<T>((ok, no) => { waiting.push(() => job().then(ok, no)); }));
  const lane = async () => { for (let next = waiting.shift(); next; next = waiting.shift()) await next(); };
  for (let i = 0; i < atOnce; i++) lane();
  return out;
}

// ---------- deal timelines (read last, after the CRM can already open) ----------
// answers only when every part has finished, so a retry never adds reads on top of ones still running
async function wholeTimeline(parts: Promise<Obj[]>[]): Promise<Obj[]> {
  const done = await Promise.allSettled(parts);
  for (const p of done) if (p.status === 'rejected') throw p.reason;
  return joined(done.map((p) => (p as PromiseFulfilledResult<Obj[]>).value));
}
export const readTimeline = (ctx: SyncCtx) => wholeTimeline(queue(quarters(ctx.sb, canMoney(ctx) ? 'activities' : 'activities_team', ctx.ws), READS_AT_ONCE));

/** Adds the timeline rows to the deals. An entry made on this page meanwhile may already be among the rows (same database id
 *  or same code): it stays the same object and is not added again. Safe to run twice. */
export function addTimeline(S: Obj, maps: Maps, rows: Obj[]) {
  const byDeal = new Map<string, Obj[]>();
  for (const r of rows) if (r.deal_id) { const l = byDeal.get(r.deal_id); if (l) l.push(r); else byDeal.set(r.deal_id, [r]); }
  const byPos = (a: Obj, b: Obj) => (a.extra?.pos ?? 0) - (b.extra?.pos ?? 0);
  for (const d of S.deals as Obj[]) {
    const own: Obj[] = d.act || [], cs = activityCodes(d);
    const byId = new Map(own.filter((a) => a.dbId).map((a) => [a.dbId, a])), byCode = new Map(own.map((a, i) => [cs[i], a] as const).filter(([, a]) => !a.dbId));
    const add: Obj[] = [];
    for (const r of timeline(byDeal.get(maps.deal.get(d.id) || '') || [], byPos)) {
      if (byId.has(r.id)) continue;
      const mine = r.code ? byCode.get(r.code) : undefined;
      if (mine) { mine.dbId = r.id; continue; }
      const { pos: _p, by, ...e } = r.extra || {};
      add.push({ ...e, dbId: r.id, t: ms(r.occurred_at), type: r.kind, by: by ?? (r.actor_id ? maps.memberKey.get(r.actor_id) ?? '' : ''), text: r.body });
    }
    if (add.length) d.act = [...own, ...add].sort((a, b) => (b.t || 0) - (a.t || 0));
  }
}

// ---------- id maps (app id <-> database uuid) ----------
// the column that identifies a row in the database; these three tables have no id of their own
const idCol = (table: string) => (['pipeline_stages', 'workflows', 'integrations'].includes(table) ? 'key' : 'id');
type Maps = { member: Map<string, string>; memberKey: Map<string, string>; lender: Map<string, string>; lenderCode: Map<string, string>;
  deal: Map<string, string>; dealCode: Map<string, string>; lead: Map<string, string>; withAccount: Set<string>;
  row: Map<string, string>;   // 'table|key' -> database id of every record that is saved from here
  pos: Map<string, number> }; // 'table|key' -> its place in the list (extra.pos); it never changes once the record has one
export const newMaps = (): Maps => ({ row: new Map(), pos: new Map(), member: new Map(), memberKey: new Map(), lender: new Map(), lenderCode: new Map(), deal: new Map(), dealCode: new Map(), lead: new Map(), withAccount: new Set() });

export type SyncCtx = { sb: Sb; ws: string; myMemberId: string; role: 'owner' | 'agent'; access: Access };

// Places for the records of one list. A record keeps the place it has in the database, whatever is added or deleted around
// it; only a new one gets a place, before, between or after its neighbours. So a new record never moves (and saves) the others.
function places(m: Maps, table: string, keys: string[], first: number[]): number[] {
  let at = keys.map((k) => m.pos.get(`${table}|${k}`));
  if (at.every((x) => x === undefined)) at = [...first];   // a list nobody saved yet
  for (let i = 0; i < at.length; i++) {
    if (at[i] !== undefined) continue;
    let end = i; while (end < at.length && at[end] === undefined) end++;
    const n = end - i, before = at[i - 1], after = at[end];
    for (let x = 1; x <= n; x++) at[i + x - 1] = before === undefined ? after! - n + x - 1 : after !== undefined ? before + (after - before) * x / (n + 1)
      : first[0] >= 0 ? before + x   // lists counted from the end (leads, intake, ...) stay below 0: records the server adds without a place come last
        : before < -1e-6 ? before * (1 - x / (n + 1)) : before + x * 1e-6;
    i = end;
  }
  keys.forEach((k, i) => m.pos.set(`${table}|${k}`, at[i]!));
  return at as number[];
}
// the lender lines or offers of a deal, also those whose lender is not in the lender list (they are kept inside the deal)
const linePlaces = (m: Maps, table: 'submissions' | 'offers', d: Obj, list: Obj[]) => places(m, table, list.map((x, i) => x.id || `${d.id}:${table[0]}${i}`), list.map((_, i) => i));

// Deal timeline: entries made in the CRM keep their saved order; emails read from Gmail (which have
// no place in that order) are slotted in by date, newest first like the rest of the timeline.
function timeline(rows: Obj[], byPos: (a: Obj, b: Obj) => number) {
  // newest first, so items written by the server (Gmail, sheet sync, Jotform) land on top too;
  // same-time items keep the order the app saved them in
  return [...rows].sort((a, b) => ms(b.occurred_at) - ms(a.occurred_at) || byPos(a, b));
}

/** People and lenders by their database id: records() needs them to name owners and lenders. */
export function knowPeople(maps: Maps, members: Obj[], lenders: Obj[]) {
  for (const m of members) { const key = m.legacy_key || m.id; maps.member.set(key, m.id); maps.memberKey.set(m.id, key); if (m.user_id) maps.withAccount.add(key); }
  for (const l of lenders) { maps.lender.set(l.code, l.id); maps.lenderCode.set(l.id, l.code); }
}

/** Settings, team, stages and lenders in the app's shape. */
export function basics({ ex, byPos }: ReturnType<typeof records>, w: Obj, members: Obj[], stages: Obj[], lenders: Obj[], myMemberId: string): Obj {
  const me = members.find((m) => m.id === myMemberId);
  return {
    settings: { ...(w.legacy_state?.settingsRest || {}), company: w.name, user: me ? (me.legacy_key || me.id) : 'u1',
      defPoints: +w.default_points, partnerSplit: +w.partner_split, clawDays: w.clawback_days },
    team: members.filter((m) => m.active).sort(byPos).map((m) => ({ ...ex(m), id: m.legacy_key || m.id, name: m.name, color: m.color })),
    stages: stages.sort((a, b) => a.position - b.position).map((s) => ({ ...ex(s), id: s.key, name: s.name, type: s.kind, prob: +s.probability })),
    lenders: lenders.sort(byPos).map((l) => ({ ...ex(l), id: l.code, name: l.name, contact: l.contact, email: l.email, phone: l.phone,
      products: l.products, minAmt: num(l.min_amount), maxAmt: num(l.max_amount), minRev: num(l.min_revenue), minFico: l.min_fico,
      minTib: l.min_tib, maxPos: l.max_positions, noInd: l.excluded_industries, noStates: l.excluded_states, points: num(l.points),
      days: l.funding_days, active: l.active, notes: l.notes, sheetName: l.sheet_name, stage: l.stage, inactiveWhy: l.inactive_reason,
      portal: l.portal, maxNsf: l.max_nsf, minPos: l.min_positions, minAdb: num(l.min_adb), minDeposits: l.min_deposits,
      restricted: l.restricted, ...(l.tiers?.length ? { tiers: l.tiers } : {}) })),
  };
}

// Database rows -> the app's records. Used when everything is loaded, when the newest copy of one record is read, and for the fast pages (quick.ts).
export function records(maps: Maps) {
  const mk = (id: string | null) => (id ? maps.memberKey.get(id) ?? '' : '');
  const lc = (id: string | null) => (id ? maps.lenderCode.get(id) ?? '' : '');
  const ex = (r: Obj) => { const { pos: _p, ...e } = r.extra || {}; return e; };
  const toFunding = (f: Obj) => ({ ...ex(f), id: f.code, lender: f.extra?.lender ?? lc(f.lender_id), amount: num(f.amount), date: ms(f.funded_at), points: num(f.points), commission: num(f.commission), paid: f.commission_paid,
    termCount: f.term_count ?? null, termUnit: f.term_unit ?? null, freq: f.payment_freq ?? null, type: f.funding_type ?? null, renewalDate: f.renewal_date ?? null,
    markedBy: f.marked_by ? mk(f.marked_by) : null, markedAt: ms(f.marked_at), rep: f.rep_id ? mk(f.rep_id) : '', repName: f.rep_name || '', psf: num(f.psf), source: f.source || 'manual' });
  const byPos = (a: Obj, b: Obj) => (a.extra?.pos ?? 0) - (b.extra?.pos ?? 0) || ms(a.created_at) - ms(b.created_at);   // two people can add at the same place: the older one first
  const toDeal = (d: Obj, docRows: Obj[] = [], subRows: Obj[] = [], offerRows: Obj[] = [], fundRows: Obj[] = []): Obj => {
    subRows = [...subRows].sort(byPos); offerRows = [...offerRows].sort(byPos);
    const docs: Obj = { ...(d.extra?.docsRest || {}) }, files: Obj = { ...(d.extra?.filesRest || {}) }, blobs: Obj = { ...(d.extra?.blobsRest || {}) };
    for (const r of docRows) {
      docs[r.doc_key] = r.received; if (r.file_name !== null) files[r.doc_key] = r.file_name;
      if (r.storage_path) blobs[r.doc_key] = { id: r.storage_path, name: r.file_name || '', type: r.mime_type || '', size: r.size_bytes ?? 0, t: Date.parse(r.updated_at),
        ...(r.extracted ? { ai: { type: r.extracted.type || '', signed: r.extracted.signed ?? null } } : {}) }; // ai: Claude has read this file
    }
    // several fundings per deal, oldest first; d.funding stays the newest one (same object) for older code
    const fl = [...fundRows].sort((a, b) => (ms(a.funded_at) || 0) - (ms(b.funded_at) || 0)).map(toFunding), f = fl.length ? fl[fl.length - 1] : null;
    const { docsRest: _a, filesRest: _b, blobsRest: _c, contactRest, finRest, subsUnlinked, offersUnlinked, pos: _p, ...x } = d.extra || {};
    return {
      ...x, id: d.code, business: d.business, industry: d.industry, product: d.product, amount: num(d.amount), use: d.use_of_funds,
      city: d.city, state: d.state, source: d.source, owner: d.owner_id ? mk(d.owner_id) : (x.owner ?? ''), stage: d.stage, created: ms(d.created_at),
      // last time anything on the deal changed (deal, lender lines, offers), for "last activity" and stalled alerts
      touched: Math.max(ms(d.updated_at) || 0, ...subRows.map((s) => ms(s.updated_at) || 0), ...offerRows.map((o) => ms(o.updated_at) || 0)),
      contact: { ...(contactRest || {}), name: d.contact_name, title: d.contact_title, phone: d.contact_phone, email: d.contact_email },
      fin: { ...(finRest || {}), revenue: num(d.monthly_revenue), adb: num(d.avg_daily_balance), deposits: d.monthly_deposits, nsf: d.nsf_count,
        fico: d.fico, tib: d.tib_months, positions: d.positions, confirmed: d.financials_confirmed },
      docs, files, ...(Object.keys(blobs).length ? { blobs } : {}),
      subs: [...subRows.map((s) => ({ ...ex(s), pos: s.extra?.pos ?? 0, id: s.code, lender: lc(s.lender_id), date: ms(s.submitted_at), status: s.status, note: s.note, sheetRow: s.sheet_row })), ...(subsUnlinked || [])].sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0)).map(({ pos: _p, ...s }) => s),
      offers: [...offerRows.map((o) => ({ ...ex(o), pos: o.extra?.pos ?? 0, id: o.code, lender: lc(o.lender_id), amount: num(o.amount), factor: num(o.factor), term: o.term, freq: o.frequency, points: num(o.points), status: o.status, date: ms(o.offered_at) })), ...(offersUnlinked || [])].sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0)).map(({ pos: _p, ...o }) => o),
      funding: f, fundings: fl,
      act: [],   // filled by addTimeline()
      ref: d.external_ref, sourceRaw: d.source_raw, agent: x.agent ?? (d.agent_name || null),
    };
  };
  const toLead = (l: Obj): Obj => ({ ...ex(l), id: l.code, name: l.name, business: l.business, phone: l.phone, email: l.email, city: l.city, state: l.state,
      source: l.source, amount: num(l.amount), status: l.status, owner: l.extra?.owner ?? mk(l.owner_id), created: ms(l.created_at), notes: l.notes,
      ...(l.product !== null ? { product: l.product } : {}), ...(l.industry ? { industry: l.industry } : {}), ...(l.use_of_funds ? { use: l.use_of_funds } : {}) });
  const toTask = (t: Obj): Obj => ({ ...ex(t), ...(t.deal_id && !t.extra?.deal ? { deal: maps.dealCode.get(t.deal_id) } : {}), id: t.code, title: t.title, due: t.due_date ?? (t.extra?.due ?? ''), owner: t.extra?.owner ?? mk(t.owner_id), done: t.done, created: ms(t.created_at), ...(t.created_by_workflow ? { auto: t.created_by_workflow } : {}) });
  const toIntake = (i: Obj): Obj => ({ ...ex(i), id: i.code, from: i.from_name, email: i.from_email, subject: i.subject, kind: i.kind, files: i.file_names, docKey: i.doc_key ?? '', status: i.status, received: ms(i.received_at), body: i.body });
  const toConvo = (c: Obj): Obj => ({ ...ex(c), id: c.code, name: c.name, phone: c.phone });
  const toRule = (r: Obj): Obj => ({ ...ex(r), id: r.code, on: r.enabled, name: r.name, product: r.product, field: r.field, op: r.op, value: r.value, then: r.outcome });
  return { mk, lc, ex, byPos, toDeal, toLead, toTask, toIntake, toConvo, toRule };
}

// =====================================================================================
// LOAD: database -> S
// =====================================================================================
// `S` comes back with empty timelines; `timeline` brings their rows later, for addTimeline().
export async function load(ctx: SyncCtx): Promise<{ S: Obj | null; initialized: boolean; maps: Maps; timeline: Promise<Obj[]> }> {
  const { sb, ws } = ctx, money = canMoney(ctx);
  const maps = newMaps();
  // the slowest reads first; if one fails, opening stops
  const parts = await Promise.all(queue([
    async () => { const { data, error } = await sb.from('workspaces').select('*').eq('id', ws).single(); if (error) throw new Error('workspace: ' + error.message); return [data as Obj]; },
    ...quarters(sb, 'deals', ws),
    ...quarters(sb, 'submissions', ws),
    ...quarters(sb, 'documents', ws, (q) => q.or(DOCS_TO_LOAD)),
    () => all(sb, 'members', ws),
    () => all(sb, 'pipeline_stages', ws),
    () => all(sb, 'workflows', ws),
    () => all(sb, 'eligibility_rules', ws),
    () => all(sb, 'integrations', ws),
    () => all(sb, 'webhooks', ws).catch(() => []),
    () => all(sb, 'phone_numbers', ws),
    () => all(sb, 'lenders', ws),
    () => all(sb, 'lender_guideline_changes', ws),
    () => all(sb, 'leads', ws),
    () => all(sb, 'offers', ws),
    () => all(sb, money ? 'fundings' : 'fundings_team', ws),   // without commission and PSF unless the role may see them
    () => all(sb, 'tasks', ws),
    () => all(sb, 'contacts', ws),
    () => all(sb, 'intake_items', ws),
    () => all(sb, 'calls', ws),
    () => all(sb, 'conversations', ws),
    () => all(sb, 'campaigns', ws),
    () => all(sb, 'ads', ws),
    () => all(sb, 'automation_runs', ws).catch(() => []),
    () => newestAudit(sb, ws).catch(() => []),
    () => all(sb, 'do_not_call', ws)], OPENING_READS));
  const w = parts[0][0], deals = joined(parts.slice(1, 5)), subs = joined(parts.slice(5, 9)), documents = joined(parts.slice(9, 13));
  const [members, stages, workflows, rules, integrations, webhooks, numbers, lenders, glog, leads, offers, fundings,
    tasks, contacts, intake, calls, convos, campaigns, ads, runs, audit, dnc] = parts.slice(13);

  // products whose own document list leaves out statement 1, 2, 3 or 4: their deals also need the empty rows of those
  const extraLines = new Map(deals.map((d) => [d.id, leftOut(w.legacy_state?.pdocs, d.product)])), extraKeys = [...new Set([...extraLines.values()].flat())];
  if (extraKeys.length) {
    const have = new Set(documents.map((r) => r.id)), more = joined(await Promise.all(queue(quarters(sb, 'documents', ws, (q) => q.in('doc_key', extraKeys)), OPENING_READS)));
    documents.push(...more.filter((r) => !have.has(r.id) && extraLines.get(r.deal_id)?.includes(r.doc_key)));
  }

  const timeline = readTimeline(ctx);   // starts now: opening does not wait for it
  timeline.catch(() => { /* reported by whoever waits for it */ });

  knowPeople(maps, members, lenders);
  for (const d of deals) { maps.deal.set(d.code, d.id); maps.dealCode.set(d.id, d.code); }
  for (const l of leads) maps.lead.set(l.code, l.id);
  const known = (table: string, rows: Obj[], key: (r: Obj) => any = (r) => r.code) => { for (const r of rows) if (key(r)) { maps.row.set(`${table}|${key(r)}`, r[idCol(table)]); maps.pos.set(`${table}|${key(r)}`, r.extra?.pos ?? 0); } };
  known('members', members, (m) => m.legacy_key || m.id); known('pipeline_stages', stages, (s) => s.key); known('workflows', workflows, (x) => x.key); known('integrations', integrations, (i) => i.key);
  known('eligibility_rules', rules); known('webhooks', webhooks); known('phone_numbers', numbers); known('lenders', lenders); known('contacts', contacts); known('campaigns', campaigns); known('ads', ads); known('leads', leads);
  known('deals', deals); known('submissions', subs); known('offers', offers); known('fundings', fundings); known('tasks', tasks); known('intake_items', intake); known('conversations', convos); known('automation_runs', runs);
  known('documents', documents, (r) => maps.dealCode.has(r.deal_id) && `${maps.dealCode.get(r.deal_id)}:${r.doc_key}`);
  for (const d of deals) for (const [table, list] of [['submissions', d.extra?.subsUnlinked], ['offers', d.extra?.offersUnlinked]] as const) for (const x of list || []) if (x.id) maps.pos.set(`${table}|${x.id}`, x.pos ?? 0);

  // a workspace that already holds any data counts as set up, so whoever logs in sees everything
  const initialized = !!w.initialized_at || deals.length > 0 || lenders.length > 0 || leads.length > 0 || members.length > 1;
  if (!initialized) return { S: null, initialized, maps, timeline };

  const rec = records(maps), { mk, lc, ex, byPos, toDeal, toLead, toTask, toIntake, toConvo, toRule } = rec;
  const newest = (col: string) => (a: Obj, b: Obj) => ms(b[col]) - ms(a[col]);
  const group = (rows: Obj[], key: string) => { const g = new Map<string, Obj[]>(); for (const r of rows) { const k = r[key]; if (!g.has(k)) g.set(k, []); g.get(k)!.push(r); } return g; };
  const subsBy = group(subs, 'deal_id'), offersBy = group(offers, 'deal_id'), docsBy = group(documents, 'deal_id'), fundBy = group(fundings, 'deal_id');
  const ls = w.legacy_state || {};
  const base = basics(rec, w, members, stages, lenders, ctx.myMemberId);
  let theme: string | undefined; try { theme = localStorage.getItem(THEME_KEY) || undefined; } catch { /* private mode */ }

  const S: Obj = {
    ...(ls.other || {}),
    v: ls.v ?? 1,
    ...base, settings: { ...base.settings, ...(theme ? { theme } : {}) },
    deals: deals.sort(byPos).map((d) => toDeal(d, docsBy.get(d.id), subsBy.get(d.id), offersBy.get(d.id), fundBy.get(d.id))),
    leads: leads.sort(byPos).map(toLead),
    tasks: tasks.sort(byPos).map(toTask),
    intake: intake.sort(byPos).map(toIntake),
    convos: convos.sort(byPos).map(toConvo),
    calls: calls.sort(newest('called_at')).map((c) => ({ ...ex(c), t: ms(c.called_at), name: c.name, phone: c.phone, outcome: c.outcome, dur: c.duration_sec, by: c.extra?.by ?? mk(c.by_member), notes: c.notes })),
    campaigns: campaigns.sort(byPos).map((c) => ({ ...ex(c), id: c.code, name: c.name })),
    ads: ads.sort(byPos).map((a) => ({ ...ex(a), id: a.code, platform: a.platform, name: a.name, source: a.source, spend: num(a.spend), active: a.active })),
    workflows: workflows.sort(byPos).map((x) => ({ ...ex(x), id: x.key, active: x.active, runs: x.run_count, last: ms(x.last_run_at) })),
    runs: runs.sort(newest('ran_at')).map((r) => ({ ...ex(r), id: r.code, wf: r.workflow_key, t: ms(r.ran_at), target: r.target, status: r.status, detail: r.detail, ...(Object.keys(r.context || {}).length ? { ctx: r.context } : {}) })),
    rules: rules.sort(byPos).map(toRule),
    integrations: Object.fromEntries(integrations.map((i) => [i.key, i.connected])),
    webhooks: webhooks.sort(byPos).map((h) => ({ ...ex(h), id: h.code, url: h.url, events: h.events, active: h.active })),
    audit: audit.sort(newest('occurred_at')).map((a) => ({ ...ex(a), t: ms(a.occurred_at), by: a.extra?.by ?? mk(a.actor_id), text: a.action })),
    contacts: contacts.sort(byPos).map((c) => ({ ...ex(c), id: c.code, type: c.kind, name: c.name, co: c.company, phone: c.phone, email: c.email, created: ms(c.created_at), notes: c.notes })),
    glog: glog.sort(newest('created_at')).map((g) => ({ ...ex(g), t: ms(g.created_at), lender: lc(g.lender_id), by: g.extra?.by ?? mk(g.changed_by), changes: g.changes })),
    dnc: dnc.sort((a, b) => ms(a.created_at) - ms(b.created_at)).map((x) => x.phone),
    dialSet: w.dial_settings, numbers: numbers.sort(byPos).map((n) => ({ ...ex(n), id: n.code, num: n.number, label: n.label, def: n.is_default })),
    setupFlags: w.setup_flags || {},
    notifRead: ls.notifRead ?? [], extraProducts: ls.extraProducts ?? [], prodSet: ls.prodSet ?? {}, imported: ls.imported ?? [],
    voicemails: ls.voicemails ?? [], ...(ls.pdocs ? { pdocs: ls.pdocs } : {}),
  };
  return { S, initialized, maps, timeline };
}

// =====================================================================================
// S -> rows, per table, in write order (parents before children)
// =====================================================================================
type Spec = { table: string; conflict: string; key: string; rows: (S: Obj, m: Maps, c: SyncCtx) => Obj[]; insertOnly?: boolean; plainForAgent?: boolean; ownerOnly?: boolean; softDelete?: boolean; keepRemoved?: boolean; returning?: (rows: Obj[], m: Maps) => void };

const SPECS: Spec[] = [
  { table: 'members', conflict: 'workspace_id,legacy_key', key: 'legacy_key', ownerOnly: true, softDelete: true,
    rows: (S, m, c) => (S.team || []).map((u: Obj, pos: number) => ({ workspace_id: c.ws, legacy_key: u.id, name: str(u.name) || 'Team member', color: u.color || '#2f6bff', active: true, extra: { ...rest(u, ['id', 'name', 'color']), pos } }))
      .filter((r: Obj) => !m.withAccount.has(r.legacy_key)),   // people with an account keep their own name and colour
    returning: (rows, m) => rows.forEach((r) => { m.member.set(r.legacy_key, r.id); m.memberKey.set(r.id, r.legacy_key); }) },
  { table: 'pipeline_stages', conflict: 'workspace_id,key', key: 'key', ownerOnly: true,
    rows: (S, _m, c) => (S.stages || []).map((s: Obj, i: number) => ({ workspace_id: c.ws, key: s.id, name: str(s.name), kind: s.type, probability: +s.prob || 0, position: i + 1, extra: rest(s, ['id', 'name', 'type', 'prob']) })) },
  { table: 'workflows', conflict: 'workspace_id,key', key: 'key', ownerOnly: true,
    rows: (S, _m, c) => (S.workflows || []).map((w: Obj, pos: number) => ({ workspace_id: c.ws, key: w.id, active: !!w.active, run_count: int(w.runs) || 0, last_run_at: w.last ? iso(w.last) : null, extra: { ...rest(w, ['id', 'active', 'runs', 'last']), pos } })) },
  { table: 'eligibility_rules', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.rules || []).map((r: Obj, pos: number) => ({ workspace_id: c.ws, code: r.id, enabled: !!r.on, name: str(r.name), product: str(r.product) || 'All products', field: str(r.field), op: str(r.op), value: str(r.value), outcome: str(r.then), extra: { ...rest(r, ['id', 'on', 'name', 'product', 'field', 'op', 'value', 'then']), pos } })) },
  { table: 'integrations', conflict: 'workspace_id,key', key: 'key', ownerOnly: true,
    rows: (S, _m, c) => Object.entries(S.integrations || {}).map(([k, v]) => ({ workspace_id: c.ws, key: k, connected: !!v })) },
  { table: 'webhooks', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.webhooks || []).map((h: Obj, pos: number) => ({ workspace_id: c.ws, code: h.id, url: str(h.url), events: arr(h.events), active: h.active !== false, extra: { ...rest(h, ['id', 'url', 'events', 'active']), pos } })) },
  { table: 'phone_numbers', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.numbers || []).map((n: Obj, pos: number) => ({ workspace_id: c.ws, code: n.id, number: str(n.num), label: str(n.label), is_default: !!n.def, extra: { ...rest(n, ['id', 'num', 'label', 'def']), pos } })) },
  { table: 'lenders', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.lenders || []).map((l: Obj, pos: number) => ({ workspace_id: c.ws, code: l.id, name: str(l.name) || 'Lender', contact: str(l.contact), email: str(l.email), phone: str(l.phone), portal: str(l.portal),
      products: arr(l.products), min_amount: num(l.minAmt), max_amount: num(l.maxAmt), min_revenue: num(l.minRev), min_fico: int(l.minFico), min_tib: int(l.minTib), min_positions: int(l.minPos), max_positions: int(l.maxPos),
      max_nsf: int(l.maxNsf), min_adb: num(l.minAdb), min_deposits: int(l.minDeposits), excluded_industries: arr(l.noInd), excluded_states: arr(l.noStates), restricted: str(l.restricted), tiers: arr(l.tiers),
      points: num(l.points), funding_days: int(l.days), stage: int(l.stage), active: l.active !== false, inactive_reason: str(l.inactiveWhy), notes: str(l.notes), sheet_name: str(l.sheetName),
      extra: { ...rest(l, ['id', 'name', 'contact', 'email', 'phone', 'portal', 'products', 'minAmt', 'maxAmt', 'minRev', 'minFico', 'minTib', 'minPos', 'maxPos', 'maxNsf', 'minAdb', 'minDeposits', 'noInd', 'noStates', 'restricted', 'tiers', 'points', 'days', 'stage', 'active', 'inactiveWhy', 'notes', 'sheetName']), pos } })),
    returning: (rows, m) => rows.forEach((r) => { m.lender.set(r.code, r.id); m.lenderCode.set(r.id, r.code); }) },
  { table: 'contacts', conflict: 'workspace_id,code', key: 'code',
    rows: (S, _m, c) => (S.contacts || []).map((x: Obj, pos: number) => ({ workspace_id: c.ws, code: x.id, kind: str(x.type) || 'Other', name: str(x.name) || 'Contact', company: str(x.co), phone: str(x.phone), email: str(x.email), notes: str(x.notes), created_at: iso(x.created) ?? undefined, extra: { ...rest(x, ['id', 'type', 'name', 'co', 'phone', 'email', 'notes', 'created']), pos } })) },
  { table: 'do_not_call', conflict: 'workspace_id,phone', key: 'phone', insertOnly: true,
    rows: (S, _m, c) => [...new Set((S.dnc || []).map(String))].map((p) => ({ workspace_id: c.ws, phone: p })) },
  { table: 'campaigns', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.campaigns || []).map((x: Obj, i: number, all: Obj[]) => ({ workspace_id: c.ws, code: x.id, name: str(x.name) || 'Campaign', extra: { ...rest(x, ['id', 'name']), pos: i - all.length } })) },
  { table: 'ads', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.ads || []).map((x: Obj, pos: number) => ({ workspace_id: c.ws, code: x.id, platform: str(x.platform), name: str(x.name), source: str(x.source), spend: num(x.spend) ?? 0, active: x.active !== false, extra: { ...rest(x, ['id', 'platform', 'name', 'source', 'spend', 'active']), pos } })) },
  { table: 'leads', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.leads || []).map((l: Obj, i: number, all: Obj[]) => ({ workspace_id: c.ws, code: l.id, name: str(l.name), business: str(l.business || l.name) || 'Lead', phone: str(l.phone), email: str(l.email), city: str(l.city), state: str(l.state),
      industry: str(l.industry), product: l.product ?? null, amount: num(l.amount) ?? 0, use_of_funds: str(l.use), source: str(l.source), status: l.status || 'New', owner_id: m.member.get(l.owner) ?? null, notes: str(l.notes), created_at: iso(l.created) ?? undefined,
      extra: { ...rest(l, ['id', 'name', 'business', 'phone', 'email', 'city', 'state', 'industry', 'product', 'amount', 'use', 'source', 'status', 'notes', 'created']), pos: i - all.length } })),
    returning: (rows, m) => rows.forEach((r) => m.lead.set(r.code, r.id)) },
  { table: 'deals', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.deals || []).map((d: Obj, pos: number) => {
      const ct = d.contact || {}, fn = d.fin || {};
      const docAllKeys = [...DOC_KEYS, ...Object.keys(d.docs || {}).filter(isBsKey), ...Object.keys(d.files || {}).filter(isBsKey), ...Object.keys(d.blobs || {}).filter(isBsKey)];
      const docsRest = rest(d.docs || {}, docAllKeys), filesRest = rest(d.files || {}, docAllKeys), blobsRest = rest(d.blobs || {}, docAllKeys);
      const sp = linePlaces(m, 'submissions', d, d.subs || []), op = linePlaces(m, 'offers', d, d.offers || []);
      const subsUnlinked = (d.subs || []).map((s: Obj, i: number) => ({ ...s, pos: sp[i] })).filter((s: Obj) => !m.lender.has(s.lender));
      const offersUnlinked = (d.offers || []).map((o: Obj, i: number) => ({ ...o, pos: op[i] })).filter((o: Obj) => !m.lender.has(o.lender));
      return { workspace_id: c.ws, code: d.id, business: str(d.business) || 'Deal', industry: str(d.industry), product: str(d.product) || 'MCA', amount: num(d.amount) ?? 0, use_of_funds: str(d.use),
        city: str(d.city), state: str(d.state), source: str(d.source), source_raw: str(d.sourceRaw), external_ref: str(d.ref), stage: d.stage || 'NEW', owner_id: m.member.get(d.owner) ?? null, agent_name: str(d.agent),
        contact_name: str(ct.name), contact_title: str(ct.title), contact_phone: str(ct.phone), contact_email: str(ct.email),
        monthly_revenue: num(fn.revenue), avg_daily_balance: num(fn.adb), monthly_deposits: int(fn.deposits), nsf_count: int(fn.nsf), fico: int(fn.fico), tib_months: int(fn.tib), positions: int(fn.positions), financials_confirmed: !!fn.confirmed,
        created_at: iso(d.created) ?? undefined,
        extra: { ...rest(d, ['id', 'business', 'industry', 'product', 'amount', 'use', 'city', 'state', 'source', 'sourceRaw', 'ref', 'stage', 'created', 'contact', 'fin', 'docs', 'files', 'blobs', 'subs', 'offers', 'funding', 'fundings', 'act', 'owner', 'touched']), pos,
          contactRest: rest(ct, ['name', 'title', 'phone', 'email']), finRest: rest(fn, ['revenue', 'adb', 'deposits', 'nsf', 'fico', 'tib', 'positions', 'confirmed']),
          ...(Object.keys(docsRest).length ? { docsRest } : {}), ...(Object.keys(filesRest).length ? { filesRest } : {}), ...(Object.keys(blobsRest).length ? { blobsRest } : {}),
          ...(subsUnlinked.length ? { subsUnlinked } : {}), ...(offersUnlinked.length ? { offersUnlinked } : {}) } };
    }),
    returning: (rows, m) => rows.forEach((r) => { m.deal.set(r.code, r.id); m.dealCode.set(r.id, r.code); }) },
  { table: 'submissions', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.deals || []).flatMap((d: Obj) => { const at = linePlaces(m, 'submissions', d, d.subs || []); return (d.subs || []).map((s: Obj, i: number) => [d, s, i, at[i]] as const); }).filter(([d, s]: any) => m.deal.has(d.id) && m.lender.has(s.lender))
      .map(([d, s, i, pos]: any) => ({ workspace_id: c.ws, code: s.id || `${d.id}:s${i}`, deal_id: m.deal.get(d.id), lender_id: m.lender.get(s.lender), status: s.status || 'Submitted', note: str(s.note), sheet_row: int(s.sheetRow), submitted_at: iso(s.date) ?? undefined, extra: { ...rest(s, ['id', 'lender', 'status', 'note', 'sheetRow', 'date']), pos } })) },
  { table: 'offers', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.deals || []).flatMap((d: Obj) => { const at = linePlaces(m, 'offers', d, d.offers || []); return (d.offers || []).map((o: Obj, i: number) => [d, o, i, at[i]] as const); }).filter(([d, o]: any) => m.deal.has(d.id) && m.lender.has(o.lender))
      .map(([d, o, i, pos]: any) => ({ workspace_id: c.ws, code: o.id || `${d.id}:o${i}`, deal_id: m.deal.get(d.id), lender_id: m.lender.get(o.lender), amount: num(o.amount) ?? 0, factor: num(o.factor), term: num(o.term), frequency: o.freq ?? null, points: num(o.points) ?? 0, status: o.status || 'Pending', offered_at: iso(o.date) ?? undefined, extra: { ...rest(o, ['id', 'lender', 'amount', 'factor', 'term', 'freq', 'points', 'status', 'date']), pos } })) },
  // one row per funding (a deal can have several). Columns written only by the server (term, rep, source, match key...) are left alone.
  { table: 'fundings', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.deals || []).filter((d: Obj) => m.deal.has(d.id)).flatMap((d: Obj) => (d.fundings?.length ? d.fundings : d.funding ? [d.funding] : []).map((f: Obj) => ({
      workspace_id: c.ws, code: f.id || d.id, deal_id: m.deal.get(d.id), lender_id: m.lender.get(f.lender) ?? null, amount: num(f.amount) ?? 0, points: num(f.points) ?? 0, funded_at: iso(f.date) ?? undefined, commission_paid: !!f.paid,
      extra: { ...rest(f, ['id', 'amount', 'points', 'date', 'paid', 'commission', 'termCount', 'termUnit', 'freq', 'type', 'renewalDate', 'markedBy', 'markedAt', 'rep', 'repName', 'psf', 'source']), ...(m.lender.has(f.lender) ? {} : { lender: f.lender ?? null }) } }))) },
  { table: 'documents', conflict: 'deal_id,doc_key', key: 'code',
    rows: (S, m, c) => (S.deals || []).filter((d: Obj) => m.deal.has(d.id)).flatMap((d: Obj) => {
      const keys = [...new Set([...Object.keys(d.docs || {}), ...Object.keys(d.files || {})])].filter((k) => DOC_KEYS.includes(k) || isBsKey(k));
      return keys.map((k) => ({ workspace_id: c.ws, code: `${d.id}:${k}`, deal_id: m.deal.get(d.id), doc_key: k, received: !!(d.docs || {})[k], file_name: (d.files || {})[k] != null ? String(d.files[k]) : null,
        storage_path: (d.blobs || {})[k]?.id ?? null, mime_type: (d.blobs || {})[k]?.type || null, size_bytes: int((d.blobs || {})[k]?.size) ?? null }));
    }) },
  { table: 'activities', conflict: 'workspace_id,code', key: 'code', insertOnly: true, keepRemoved: true,
    rows: (S, m, c) => (S.deals || []).filter((d: Obj) => m.deal.has(d.id)).flatMap((d: Obj) => {
      const list = d.act || []; const cs = activityCodes(d);
      // position counted from the oldest entry, so new entries (added at the front) do not change older rows
      return list.map((a: Obj, i: number) => ({ workspace_id: c.ws, code: cs[i], deal_id: m.deal.get(d.id), kind: str(a.type) || 'Note', body: str(a.text), actor_id: m.member.get(a.by) ?? null, occurred_at: iso(a.t) ?? undefined, extra: { ...rest(a, ['t', 'type', 'text']), pos: i - list.length } }))
        .filter((_r: Obj, i: number) => !list[i].gmail && !list[i].dbId);   // rows already in the database are changed only by /api/deals/activity; saving them here would add copies
    }) },
  { table: 'tasks', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.tasks || []).map((t: Obj, pos: number) => ({ workspace_id: c.ws, code: t.id, title: str(t.title) || 'Task', deal_id: m.deal.get(t.deal) ?? null, lead_id: m.lead.get(t.deal) ?? null,
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : null, owner_id: m.member.get(t.owner) ?? null, done: !!t.done, created_by_workflow: t.auto ?? null, created_at: iso(t.created) ?? undefined,
      extra: { ...rest(t, ['id', 'title', 'done', 'auto', 'created', ...(/^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? ['due'] : [])]), pos } })) },
  { table: 'intake_items', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.intake || []).map((i: Obj, n: number, all: Obj[]) => ({ workspace_id: c.ws, code: i.id, from_name: str(i.from), from_email: str(i.email), subject: str(i.subject), kind: str(i.kind) || 'Documents', body: str(i.body), file_names: arr(i.files),
      deal_id: m.deal.get(i.deal) ?? null, doc_key: i.docKey || null, status: str(i.status) || 'Needs association', received_at: iso(i.received) ?? undefined, extra: { ...rest(i, ['id', 'from', 'email', 'subject', 'kind', 'body', 'files', 'docKey', 'status', 'received']), pos: n - all.length } })) },
  { table: 'conversations', conflict: 'workspace_id,code', key: 'code',
    rows: (S, m, c) => (S.convos || []).map((x: Obj, i: number, all: Obj[]) => ({ workspace_id: c.ws, code: x.id, name: str(x.name), phone: str(x.phone), deal_id: m.deal.get(x.deal) ?? null, lead_id: m.lead.get(x.deal) ?? null, extra: { ...rest(x, ['id', 'name', 'phone']), pos: i - all.length } })) },
  { table: 'calls', conflict: 'workspace_id,code', key: 'code', insertOnly: true,
    rows: (S, m, c) => { const list = S.calls || []; const cs = codes(list, (x: Obj) => `${x.t}|${x.id}|${x.phone}|${x.outcome}`, 'k');
      return list.map((x: Obj, pos: number) => ({ workspace_id: c.ws, code: cs[pos], name: str(x.name), business: str(x.biz), phone: str(x.phone), outcome: str(x.outcome), disposition: str(x.disp), duration_sec: int(x.dur) ?? 0, notes: str(x.notes), caller_id: str(x.cid),
        by_member: m.member.get(x.by) ?? null, called_at: iso(x.t) ?? undefined, lead_id: x.kind === 'lead' ? m.lead.get(x.id) ?? null : null, deal_id: x.kind === 'deal' ? m.deal.get(x.id) ?? null : null,
        extra: rest(x, ['t', 'name', 'phone', 'outcome', 'dur', 'notes']) })); } },
  { table: 'automation_runs', conflict: 'workspace_id,code', key: 'code', ownerOnly: true,
    rows: (S, _m, c) => (S.runs || []).map((r: Obj, pos: number) => ({ workspace_id: c.ws, code: r.id, workflow_key: str(r.wf), target: str(r.target), status: str(r.status) || 'Success', detail: str(r.detail), context: r.ctx || {}, ran_at: iso(r.t) ?? undefined, extra: rest(r, ['id', 'wf', 'target', 'status', 'detail', 'ctx', 't']) })) },
  // agents may add history lines but not read them, and an upsert needs read access: they use a plain insert
  // keepRemoved: only the newest entries are in memory, so one that is missing there must stay in the database
  { table: 'audit_log', conflict: 'workspace_id,code', key: 'code', insertOnly: true, plainForAgent: true, keepRemoved: true,
    rows: (S, m, c) => { const list = S.audit || []; const cs = codes(list, (a: Obj) => `${a.t}|${a.by}|${a.text}`, 'a');
      return list.map((a: Obj, pos: number) => ({ workspace_id: c.ws, code: cs[pos], actor_id: m.member.get(a.by) ?? (c.role === 'owner' ? null : c.myMemberId), action: str(a.text), occurred_at: iso(a.t) ?? undefined, extra: rest(a, ['t', 'text']) })); } },
  { table: 'lender_guideline_changes', conflict: 'workspace_id,code', key: 'code', ownerOnly: true, insertOnly: true,
    rows: (S, m, c) => { const list = (S.glog || []).filter((g: Obj) => m.lender.has(g.lender)); const cs = codes(list, (g: Obj) => `${g.t}|${g.lender}|${JSON.stringify(g.changes)}`, 'g');
      return list.map((g: Obj, pos: number) => ({ workspace_id: c.ws, code: cs[pos], lender_id: m.lender.get(g.lender), changed_by: m.member.get(g.by) ?? null, changes: g.changes ?? [], created_at: iso(g.t) ?? undefined, extra: rest(g, ['t', 'lender', 'changes']) })); } },
];

function workspaceRow(S: Obj) {
  const st = S.settings || {};
  const other: Obj = {}; for (const k in S) if (!KNOWN_TOP.includes(k)) other[k] = S[k];
  return {
    name: str(st.company) || 'Allstate Fund Pros CRM', default_points: num(st.defPoints) ?? 5, partner_split: num(st.partnerSplit) ?? 30, clawback_days: int(st.clawDays) ?? 90,
    dial_settings: S.dialSet || {}, setup_flags: S.setupFlags || {},
    legacy_state: { v: S.v ?? 1, settingsRest: rest(st, ['company', 'user', 'defPoints', 'partnerSplit', 'clawDays', 'theme']), notifRead: S.notifRead ?? [],
      extraProducts: S.extraProducts ?? [], prodSet: S.prodSet ?? {}, imported: S.imported ?? [], voicemails: S.voicemails ?? [], ...(S.pdocs ? { pdocs: S.pdocs } : {}), other },
  };
}

// =====================================================================================
// PERSIST: write only what changed
// =====================================================================================
// Every place, apart from the deal or lead itself, that holds a deal or lead number. `f` answers with the number to use there.
function eachLink(S: Obj, f: (code: string) => string) {
  const at = (o: Obj | undefined, k: string) => { if (typeof o?.[k] === 'string' && o[k]) { const n = f(o[k]); if (n !== o[k]) o[k] = n; } };
  for (const list of [S.tasks, S.intake, S.convos, S.voicemails, S.leads]) for (const o of list || []) at(o, 'deal');
  for (const c of S.calls || []) at(c, 'id');
  for (const r of S.runs || []) { at(r.ctx, 'd'); at(r.ctx, 'l'); }
  for (const f1 of S.listFiles || []) for (const r of f1.recs || []) at(r, 'lead');
}
export type Moved = { from: string; to: string };
/** What came of getting the newest copy of a record. 'failed': too slow or no connection. 'deleted': sure. 'away': deleted, or no access any more. */
export type Newest = { state: 'ok' | 'failed' | 'deleted' | 'away'; changed?: boolean };
const TRIES = 20;

// Saves running at the same time, records per request, and how often a change is merged again when others keep changing the record
export const SAVES_AT_ONCE = 8;
const PART = 100, MERGES = 5;
// A failed save is tried again after this many seconds, and at every next save
const AGAIN = [5, 15, 30, 60, 120];
const parts = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
async function lanes(jobs: (() => Promise<void>)[]) { const left = [...jobs]; await Promise.all(Array.from({ length: SAVES_AT_ONCE }, async () => { for (let job = left.shift(); job; job = left.shift()) await job(); })); }

type Failure = { code?: string; message: string };
/** The database refused a record (bad value, broken rule, not allowed), as opposed to a connection problem. */
const refused = (e: Failure) => /^(22|23|42501|P0)/.test(String(e.code || ''));
const ask = async (q: PromiseLike<{ data: any; error: any }>): Promise<{ data: Obj[]; error: Failure | null }> => { try { const { data, error } = await q; return { data: data || [], error }; } catch (e: any) { return { data: [], error: { message: e?.message || String(e) } }; } };
/** Sends a list in one request. If the database refuses it, the list is halved until the bad records are alone, so the others are still saved. */
async function send<T>(list: T[], one: (part: T[]) => Promise<Failure | null>, bad: (x: T, e: Failure) => void, left = { n: 200 }): Promise<void> {
  if (!list.length) return;
  const error = await one(list), half = list.length >> 1;
  if (!error) return;
  if (half && refused(error) && left.n > 0) { left.n -= 2; await send(list.slice(0, half), one, bad, left); await send(list.slice(half), one, bad, left); } else for (const x of list) bad(x, error);
}

// ---------- which fields were changed on this page ----------
// Fields are named by column, those inside `extra` as 'extra.name'. These belong together and are saved together:
const TOGETHER: Record<string, string[][]> = {
  documents: [['file_name', 'storage_path', 'mime_type', 'size_bytes']],
  tasks: [['done', 'extra.status'], ['deal_id', 'lead_id', 'extra.deal']],
  conversations: [['deal_id', 'lead_id', 'extra.deal']], intake_items: [['deal_id', 'extra.deal']],
};
const NESTED = ['contactRest', 'finRest', 'docsRest', 'filesRest', 'blobsRest'];   // compared one level deeper
const plain = (v: any): any => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, plain(v[k])])) : v);
const same = (a: any, b: any) => a === b || JSON.stringify(plain(a)) === JSON.stringify(plain(b));
const empty = (v: any) => v === null || v === undefined || v === '' || v === 0 || v === false || (typeof v === 'object' && !Object.keys(v).length);
const keysOf = (...o: Obj[]) => [...new Set(o.flatMap((x) => Object.keys(x || {})))];
/** `base` is what this page loaded or saved last. Without it (the record was added by someone else meanwhile) only what is filled in here counts. */
function changedFields(spec: Spec, base: Obj | null, cur: Obj): string[] {
  const fixed = [...spec.conflict.split(','), 'workspace_id', 'code', 'extra', ...(base ? [] : ['created_at'])], differs = (a: any, b: any) => (base ? !same(a, b) : !empty(b));
  const out = new Set([...Object.keys(cur).filter((k) => !fixed.includes(k) && differs(base?.[k], cur[k])),
    ...keysOf(base?.extra, cur.extra).filter((k) => k !== 'pos' && differs(base?.extra?.[k], cur.extra?.[k])).map((k) => 'extra.' + k)]);
  const has = (k: string) => (k.startsWith('extra.') ? [base?.extra, cur.extra].some((x) => x && k.slice(6) in x) : k in cur);
  if (base) for (const g of TOGETHER[spec.table] || []) if (g.some((k) => out.has(k))) for (const k of g) if (has(k)) out.add(k);
  return [...out];
}
/** The newest `extra` from the database with only this page's changes put in. */
function mergeExtra(latest: Obj | null, base: Obj | null, cur: Obj, fields: string[]): Obj {
  const out: Obj = { ...(latest || {}) };
  for (const f of fields) {
    if (!f.startsWith('extra.')) continue;
    const k = f.slice(6), was = base?.[k], is = cur[k];
    if (NESTED.includes(k)) {
      const o: Obj = { ...(out[k] || {}) };
      for (const x of keysOf(was, is)) if (!same(was?.[x], is?.[x])) { if (is && x in is) o[x] = is[x]; else delete o[x]; }
      if (Object.keys(o).length || k in cur) out[k] = o; else delete out[k];
    } else if (k in cur) out[k] = is; else delete out[k];
  }
  return out;
}

// ---------- messages ----------
const NAMES: Record<string, string> = { members: 'Team member', pipeline_stages: 'Stage', workflows: 'Workflow', eligibility_rules: 'Rule', webhooks: 'Webhook', phone_numbers: 'Phone number', lenders: 'Lender', contacts: 'Contact', campaigns: 'Campaign', ads: 'Ad',
  leads: 'Lead', deals: 'Deal', submissions: 'Submission', offers: 'Offer', fundings: 'Funding', documents: 'Document', tasks: 'Task', intake_items: 'Intake item', conversations: 'Conversation', automation_runs: 'Automation run' };
const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));
// what Sales Managers and Processors see all of; Global Admins and Admins see all of everything that is saved from here
const TEAM_SEES = ['deals', 'leads', 'contacts', 'submissions', 'offers', 'documents'];
// rows the database deletes together with their deal or lead
const PARTS_OF_DEAL = ['submissions', 'offers', 'fundings', 'documents', 'activities', 'tasks', 'conversations'];
type Item = { k: string; j: string; cur: Obj; base: Obj | null; fields: string[]; latest?: Obj; seen?: string; missed?: boolean };

export function createSync(ctx: SyncCtx, maps: Maps, onStatus: (s: SyncStatus) => void, onMoved: (list: Moved[]) => void = () => {}) {
  const snap = new Map<string, Map<string, string>>();   // table -> key -> row JSON last written
  let wsSnap = '';
  let pending: Obj | null = null, running = false, timer: ReturnType<typeof setTimeout> | null = null, retry: ReturnType<typeof setTimeout> | null = null, retries = 0;
  const gone = new Set<string>();     // 'table|key' of records someone else deleted, and the ids of such deals and leads: they stay deleted
  const failed = new Set<string>();   // refused last time: sent apart from the others
  const lost = new Map<string, string>();   // new records whose save got no answer -> what was sent

  const rowKey = (spec: Spec, r: Obj) => String(r[spec.key]);
  // A row with no key (e.g. a record made by the server without a code) can never be matched to its database row:
  // saving it would insert a new copy every time (this turned 6 tasks into 216,000). Such rows are never saved from here.
  const keyed = (spec: Spec, r: Obj) => r[spec.key] !== null && r[spec.key] !== undefined && r[spec.key] !== '';

  // the rows of a table as they would be saved, each with its lasting place in the list
  function rowsOf(spec: Spec, S: Obj): Obj[] {
    const rows = spec.rows(S, maps, ctx).filter((r) => keyed(spec, r));
    if (rows[0]?.extra?.pos === undefined || ['activities', 'submissions', 'offers'].includes(spec.table)) return rows;
    const at = places(maps, spec.table, rows.map((r) => rowKey(spec, r)), rows.map((r) => r.extra.pos));
    rows.forEach((r, i) => { r.extra.pos = at[i]; });
    return rows;
  }

  // Remember what the database already holds, so the first save only writes real changes.
  function prime(S: Obj) {
    for (const spec of SPECS) {
      const m = new Map<string, string>();
      for (const r of rowsOf(spec, S)) m.set(rowKey(spec, r), JSON.stringify(r));
      snap.set(spec.table, m);
    }
    wsSnap = JSON.stringify(workspaceRow(S));
  }

  // ---------- numbers of new deals and leads ----------
  // The browser picks a number (D-1002) from what it knew when it opened, so someone else may have taken it since.
  // `renamed` leads from every number that turned out to be taken to the one the record has now.
  const rowIds = new WeakMap<Obj, string>(), firstSent = new WeakMap<Obj, string>(), picked = new WeakMap<Obj, string>(), renamed = new Map<string, string>();
  const now = (code: string) => renamed.get(code) ?? code;
  const isSaved = (code: string) => maps.deal.has(code) || maps.lead.has(code);
  /** The final number of a deal or lead. A new one has it after its first save; until then this waits. */
  async function saved(code: string, wait = 30_000): Promise<string> {
    for (const end = Date.now() + wait; !isSaved(now(code)); await new Promise((r) => setTimeout(r, 100))) if (Date.now() >= end) throw new Error('This record is not saved yet. Try again in a moment.');
    return now(code);
  }
  /** Numbers on this page that are not in the database yet: they may belong to someone else's record. */
  const waiting = (S: Obj) => new Set<string>([...(S.deals || []).filter((d: Obj) => !maps.deal.has(d.id)), ...(S.leads || []).filter((l: Obj) => !maps.lead.has(l.id))].map((x: Obj) => x.id).filter(Boolean));

  function rename(S: Obj, x: Obj, to: string) {
    const from: string = x.id, swap = (text: any) => str(text).replace(/\b[DL]-\d+\b/g, (c) => (c === from ? to : c));
    if (!picked.has(x)) picked.set(x, from);
    x.id = to;
    for (const [k, v] of renamed) if (v === from) renamed.set(k, to);
    renamed.set(from, to);
    eachLink(S, now);
    // history written since the record was made; none of it is in the database yet (see `held`)
    for (const a of S.audit || []) if (a.t >= x.created) a.text = swap(a.text);
    for (const d of S.deals || []) if ((d.act || []).some((a: Obj) => str(a.text).includes(from))) {
      const cs = activityCodes(d), old = snap.get('activities');
      d.act.forEach((a: Obj, i: number) => { if (a.t >= x.created && !a.dbId && !old?.has(cs[i])) a.text = swap(a.text); });
    }
  }

  // Puts new deals or leads in the database. They are only ever added: if a number is taken the database skips the row
  // (also when it belongs to a deal this person may not see), and the record tries again with the next free number.
  // One that the database refuses is reported in `errors` and waits; the others are added.
  async function addNew(S: Obj, table: 'deals' | 'leads', errors: string[]): Promise<number> {
    const { sb, ws } = ctx, spec = SPECS.find((x) => x.table === table)!, prefix = table === 'deals' ? 'D-' : 'L-', known = table === 'deals' ? maps.deal : maps.lead;
    const skip = new Set<Obj>(), why = new Map<string, string[]>();   // refused now, and why
    const moved: Moved[] = [];
    let writes = 0;
    try {
      for (let tries = 1; ; tries++) {
        const list: Obj[] = S[table] || [];
        if (list.every((x) => !x.id || known.has(x.id))) return writes;
        const open = waiting(S), byCode = new Map(rowsOf(spec, S).map((r) => [r.code, r]));
        const todo = list.filter((x) => x.id && !known.has(x.id) && !skip.has(x)).map((x) => ({ x, row: byCode.get(x.id)! })).filter(({ row }) => !open.has(row.extra?.deal));   // a lead waits for its deal
        const taken: Obj[] = [], isBad = ({ x }: { x: Obj }) => failed.has(rowIds.get(x) || '');
        for (let part of [...parts(todo.filter((t) => !isBad(t)), PART), ...parts(todo.filter(isBad), PART)]) {   // refused last time: apart, so they never hold up the others
          for (const { x, row } of part) { if (!rowIds.has(x)) rowIds.set(x, crypto.randomUUID()); if (!firstSent.has(x)) firstSent.set(x, JSON.stringify(row)); }
          const added = new Set<string>();
          await send(part, async (some) => {
            const { data, error } = await ask(sb.from(table).upsert(some.map(({ x, row }) => ({ ...row, id: rowIds.get(x) })), { onConflict: spec.conflict, ignoreDuplicates: true }).select('id,code'));
            if (!error) for (const r of data) added.add(r.id);
            return error;
          }, ({ x }, e) => { if (!refused(e)) throw new Error(e.message); skip.add(x); failed.add(rowIds.get(x)!); why.set(e.message, [...(why.get(e.message) || []), x.id]); });
          part = part.filter(({ x }) => !skip.has(x));
          const left = part.filter(({ x }) => !added.has(rowIds.get(x)!));
          writes += part.length - left.length;
          // skipped: either the number is someone else's, or this very record was saved before and the answer got lost
          const own = new Set<string>();
          if (left.length) {
            const { data: found, error: fe } = await sb.from(table).select('id,code').eq('workspace_id', ws).in('id', left.map(({ x }) => rowIds.get(x)!));
            if (fe) throw new Error(fe.message);
            for (const r of found as Obj[]) own.add(r.id);
          }
          if (!snap.has(table)) snap.set(table, new Map());
          for (const { x, row } of part) {
            const id = rowIds.get(x)!;
            // saved before: the database has what was sent then, and later edits are saved as edits
            if (added.has(id)) snap.get(table)!.set(x.id, JSON.stringify(row)); else if (own.has(id)) snap.get(table)!.set(x.id, firstSent.get(x)!); else { taken.push(x); continue; }
            failed.delete(id); maps.row.set(`${table}|${x.id}`, id);
            spec.returning!([{ id, code: x.id }], maps);
            if (picked.has(x)) moved.push({ from: picked.get(x)!, to: x.id });
          }
        }
        if (!taken.length) return writes;
        if (tries >= TRIES) throw new Error(`no free number found after ${TRIES} tries`);
        // the highest number in the workspace, records this person may not see included
        const { data: top, error } = await sb.rpc('crm_code_floor', { ws });
        if (error) throw new Error('the next free number could not be checked: ' + error.message);
        if (!Number.isFinite(top?.[prefix])) throw new Error('the next free number could not be checked');
        let n = Math.max(top[prefix], ...(S[table] as Obj[]).map((x) => +str(x.id).slice(2) || 0));
        for (const x of taken) rename(S, x, prefix + ++n);
      }
    } finally { for (const [m, codes] of why) errors.push(`${table}: ${m} (${listed(codes)})`); if (moved.length) onMoved(moved); }
  }

  // ---------- one table: add what is new, change what was changed here ----------
  const nameOf = (spec: Spec, { k, cur }: { k: string; cur: Obj }) => {
    const what = NAMES[spec.table] || spec.table, deal = maps.dealCode.get(cur.deal_id);
    if (spec.table === 'deals' || spec.table === 'leads') return `${what} ${k}`;
    if (spec.table === 'documents') return `${what} ${cur.doc_key} of ${deal}`;
    const name = cur.title || cur.name || cur.label || cur.subject;
    return name ? `${what} "${name}"` : deal ? `${what} of ${deal}` : what;
  };
  type Told = { errors: string[]; notes: string[]; me?: Promise<Obj | undefined> };
  /** May this person, with the role they have right now, see every record of this table? Only then "not there" means "deleted". */
  async function seesAll(table: string, told: Told) {
    told.me ||= ask(ctx.sb.from('members').select('access,role,active').eq('id', ctx.myMemberId)).then(({ data }) => data[0]);
    const me = await told.me;
    if (!me?.active) return false;
    return table === 'fundings' ? me.access === 'global_admin' : me.role === 'owner' || (['manager', 'processor'].includes(me.access) && TEAM_SEES.includes(table));
  }

  async function saveTable(spec: Spec, list: Item[], told: Told): Promise<number> {
    const { sb, ws } = ctx, { table } = spec, owner = ctx.role === 'owner', prev = snap.get(table)!, tag = (k: string) => `${table}|${k}`, id = idCol(table);
    const conflict = spec.conflict.split(','), match = (r: Obj) => conflict.map((c) => r[c]).join('|');
    const errors = new Map<string, string[]>(), refusals: [Item, Failure][] = [];
    let writes = 0, offline = 0;
    const done = (it: Item) => { prev.set(it.k, it.j); failed.delete(tag(it.k)); lost.delete(tag(it.k)); writes++; };
    const problem = (it: Item, message: string) => { failed.add(tag(it.k)); errors.set(message, [...(errors.get(message) || []), nameOf(spec, it)]); };
    const bad = (it: Item, e: Failure) => { if (refused(e)) refusals.push([it, e]); else { offline++; problem(it, e.message); } };
    const wasRefused = (it: Item) => failed.has(tag(it.k));
    const groups = (items: Item[], n: number) => [...parts(items.filter((it) => !wasRefused(it)), n), ...parts(items.filter(wasRefused), n)];

    let edits = list.filter((it) => it.base);
    const fresh = list.filter((it) => !it.base);
    for (const part of groups(spec.insertOnly ? list : fresh, 500)) {
      if (offline) { for (const it of part) problem(it, 'not sent, the connection failed'); continue; }
      if (spec.insertOnly) {   // history, calls: only ever added
        await send(part, async (some) => {
          const rows = some.map((it) => it.cur);
          const { error } = await ask(spec.plainForAgent && !owner ? sb.from(table).insert(rows) : sb.from(table).upsert(rows, { onConflict: spec.conflict, ignoreDuplicates: true }));
          if (error && !(some.length === 1 && error.code === '23505')) return error;   // one that is already there was saved before
          some.forEach(done); return null;
        }, bad);
        continue;
      }
      await send(part, async (some) => {
        const { data, error } = await ask(sb.from(table).upsert(some.map((it) => it.cur), { onConflict: spec.conflict, ignoreDuplicates: true }).select([...new Set([id, ...conflict])].join(',')));
        if (error) { if (!refused(error)) for (const it of some) if (!lost.has(tag(it.k))) lost.set(tag(it.k), it.j); return error; }
        const added = new Map(data.map((r) => [match(r), r]));
        for (const it of some) {
          const r = added.get(match(it.cur));
          // already there: added by someone else (keep theirs, fill in ours), or by this page when the answer got lost
          if (!r) { it.base = lost.has(tag(it.k)) ? JSON.parse(lost.get(tag(it.k))!) : null; edits.push(it); continue; }
          maps.row.set(tag(it.k), r[id]); spec.returning?.([r], maps); done(it);
        }
        return null;
      }, bad);
    }

    edits = edits.filter((it) => { it.fields = changedFields(spec, it.base, it.cur); if (!it.fields.length && maps.row.has(tag(it.k))) { prev.set(it.k, it.j); return false; } return true; });
    const inExtra = (it: Item) => it.fields.some((f) => f.startsWith('extra.'));
    const columns = (it: Item) => Object.fromEntries(it.fields.filter((f) => !f.startsWith('extra.')).map((f) => [f, it.cur[f]]));
    const guard = table === 'automation_runs' ? 'extra' : 'updated_at';   // automation runs have no updated_at: their `extra` itself is compared
    const stamp = (r: Obj) => (guard === 'extra' ? JSON.stringify(r.extra) : r.updated_at);
    const missing: Item[] = [];

    // Reads the newest version. A record is known by its database id; its code or number is only used when that id is not known yet.
    async function look(items: Item[]) {
      const withExtra = items.some(inExtra), cols = [...new Set([id, ...conflict, ...(withExtra ? ['extra', guard] : [])])].join(',');
      for (const it of items) it.latest = undefined;
      const byId = items.filter((it) => maps.row.has(tag(it.k)));
      if (byId.length) {
        const { data, error } = await ask(sb.from(table).select(cols).eq('workspace_id', ws).in(id, byId.map((it) => maps.row.get(tag(it.k))!)));
        if (error) { items.forEach((it) => bad(it, error)); return []; }
        const rows = new Map(data.map((r) => [r[id], r])); for (const it of byId) it.latest = rows.get(maps.row.get(tag(it.k))!);
      }
      // a record with another id is another record, even with the same number (D-1005 deleted and given out again); only a document slot is itself
      const rest = items.filter((it) => !it.latest && (table === 'documents' || !maps.row.has(tag(it.k))));
      if (rest.length) {
        let q = sb.from(table).select(cols).eq('workspace_id', ws);
        for (const c of conflict) if (c !== 'workspace_id') q = q.in(c, [...new Set(rest.map((it) => it.cur[c]))]);
        const { data, error } = await ask(q);
        if (error) { rest.forEach((it) => bad(it, error)); return items.filter((it) => it.latest); }
        const rows = new Map(data.map((r) => [match(r), r]));
        for (const it of rest) { it.latest = rows.get(match(it.cur)); if (it.latest) { maps.row.set(tag(it.k), it.latest[id]); it.seen = undefined; it.missed = false; spec.returning?.([it.latest], maps); } }
      }
      return items.filter((it) => {   // sorts out the ones that cannot be saved
        if (!it.latest) { missing.push(it); return false; }
        if (it.missed && (!inExtra(it) || it.seen === stamp(it.latest))) { problem(it, 'Not allowed for your role'); return false; }   // it is there, nobody changed it, and still nothing was saved
        it.seen = inExtra(it) ? stamp(it.latest) : undefined;
        return true;
      });
    }
    // `extra` is one column, so its newest version is read first and the save only counts if nobody changed the record in between
    const saveOne = (it: Item, missed: Item[]) => async () => {
      if (offline > 2) return problem(it, 'not sent, the connection failed');
      const { data, error } = await ask(sb.from(table).update({ ...columns(it), extra: mergeExtra(it.latest!.extra, it.base?.extra, it.cur.extra || {}, it.fields) }).eq('workspace_id', ws).eq(id, it.latest![id]).eq(guard, it.seen!).select(id));
      if (error) bad(it, error); else if (data.length) done(it); else missed.push(it);
    };
    const saveMany = (items: Item[], missed: Item[]) => async () => {
      if (offline > 2) return items.forEach((it) => problem(it, 'not sent, the connection failed'));
      await send(items, async (some) => {
        const { data, error } = await ask(sb.from(table).update(columns(some[0])).eq('workspace_id', ws).in(id, some.map((it) => maps.row.get(tag(it.k))!)).select(id));
        if (error) return error;
        const ids = new Set(data.map((r) => r[id])); for (const it of some) if (ids.has(maps.row.get(tag(it.k)))) done(it); else missed.push(it);
        return null;
      }, bad);
    };
    for (let round = 1; edits.length; round++) {
      if (round > MERGES) { edits.forEach((it) => problem(it, 'someone else keeps changing it at the same moment')); break; }
      const missed: Item[] = [];
      const straight = edits.filter((it) => !inExtra(it) && !it.missed && maps.row.has(tag(it.k))), first = edits.filter((it) => !straight.includes(it));
      for (const part of parts(first, PART)) {
        const ready = await look(part);
        straight.push(...ready.filter((it) => !inExtra(it)));
        await lanes(ready.filter(inExtra).map((it) => saveOne(it, missed)));
      }
      // the same change on many records is one request
      const alike = new Map<string, Item[]>();
      for (const it of straight) { if (!it.fields.length) { prev.set(it.k, it.j); continue; } const g = `${wasRefused(it)}${JSON.stringify(columns(it))}`; if (alike.has(g)) alike.get(g)!.push(it); else alike.set(g, [it]); }
      await lanes([...alike.values()].flatMap((g) => parts(g, PART)).map((g) => saveMany(g, missed)));
      for (const it of missed) it.missed = true;
      edits = missed;
    }

    // ---------- nothing was changed, or refused: find out why before saying it ----------
    const orphans = [...missing, ...refusals.filter(([, e]) => e.code === '23503' || e.code === '42501').map(([it]) => it)];
    const parents = [...new Set(orphans.flatMap(({ cur }) => [cur.deal_id, cur.lead_id]).filter(Boolean))] as string[];
    const without = parents.length ? await parentsAway(parents, told) : new Map<string, string>();
    // the deal or lead it belongs to is not there: that is told once, not for every part of it
    const parentAway = (it: Item) => {
      const p = [it.cur.deal_id, it.cur.lead_id].find((id) => without.has(id) || gone.has(id));
      if (!p) return false;
      if (gone.has(p) && PARTS_OF_DEAL.includes(table)) forget(spec, it); else problem(it, without.get(p) || 'Its deal or lead was deleted');
      return true;
    };
    if (missing.length) {
      const sure = await seesAll(table, told), again = sure ? await ask(sb.from(table).select(id).eq('workspace_id', ws).in(id, missing.map((it) => maps.row.get(tag(it.k))).filter(Boolean) as string[])) : null;
      const back = new Set((again?.data || []).map((r) => r[id])), away: Item[] = [];
      for (const it of missing) {
        if (parentAway(it)) continue;
        const row = maps.row.get(tag(it.k));
        if (!row) problem(it, 'It exists already, and your role cannot change it');
        else if (!sure || again?.error || back.has(row)) problem(it, 'It was deleted, or you no longer have access to it');
        else { away.push(it); forget(spec, it); }
      }
      if (away.length) told.notes.push(`${listed(away.map((it) => nameOf(spec, it)))} ${away.length > 1 ? 'were' : 'was'} deleted by someone else, so this change was not saved. Reload the page to update your screen.`);
    }
    for (const [it, e] of refusals) if (!parentAway(it)) {
      problem(it, /row-level security/.test(e.message) ? 'Not allowed for your role' : e.message);
    }
    for (const [message, names] of errors) {
      const who = listed([...new Set(names)]);
      told.errors.push(message.startsWith('It ') ? `${who}${message.slice(2)}` : message.startsWith('Not allowed') ? `${message}: ${who}` : `${table}: ${message} (${who})`);
    }
    return writes;
  }
  /** Deleted by someone else: it is not saved again and not made again. */
  function forget(spec: Spec, it: Item) {
    snap.get(spec.table)!.set(it.k, it.j); failed.delete(`${spec.table}|${it.k}`);
    gone.add(`${spec.table}|${it.k}`); if (spec.table === 'deals' || spec.table === 'leads') gone.add(maps.row.get(`${spec.table}|${it.k}`)!);
  }
  /** Of these deals and leads (database ids): those that are not there for this person, with what to say about them. */
  async function parentsAway(ids: string[], told: Told) {
    const out = new Map<string, string>();
    for (const [table, codes] of [['deals', maps.deal], ['leads', maps.lead]] as const) for (const part of parts([...codes].filter(([, id]) => ids.includes(id) && !gone.has(id)), PART)) {
      const sure = await seesAll(table, told), { data, error } = await ask(ctx.sb.from(table).select('id').eq('workspace_id', ctx.ws).in('id', part.map(([, id]) => id)));
      if (error) continue;
      for (const [code, id] of part) if (!data.some((r) => r.id === id)) {
        if (!sure) { out.set(id, `${NAMES[table]} ${code} was deleted, or you no longer have access to it`); continue; }
        gone.add(id); gone.add(`${table}|${code}`); out.set(id, `${NAMES[table]} ${code} was deleted`);
        told.notes.push(`${NAMES[table]} ${code} was deleted by someone else, so changes to it were not saved. Reload the page to update your screen.`);
      }
    }
    return out;
  }

  async function flush(S: Obj, initial = false) {
    const errors: string[] = [], notes: string[] = [], told: Told = { errors, notes };
    let writes = 0;
    const { sb, ws } = ctx;
    if (!canWrite(ctx)) return { errors, notes, writes };   // read-only roles never save
    const owner = ctx.role === 'owner', global = isGlobal(ctx);

    if (renamed.size) eachLink(S, now);   // a form that was open while a number changed may have saved the old one
    const deletes: [Spec, string[]][] = [];
    for (const spec of SPECS) {
      if (spec.table === 'leads') {   // people and lenders are saved; everything after this can point to a deal or lead
        for (const table of ['deals', 'leads'] as const) try { writes += await addNew(S, table, errors); } catch (e: any) { errors.push(`${table}: ${e?.message || e}`); }
        let early = false; const open = waiting(S);   // calling lists and voicemails are in the workspace row
        eachLink({ voicemails: S.voicemails, listFiles: S.listFiles }, (code) => { early ||= open.has(code); return code; });
        const w = workspaceRow(S), j = JSON.stringify(w);
        if (owner && !early && j !== wsSnap) {
          const { error } = await sb.from('workspaces').update(w).eq('id', ws);
          if (error) errors.push('workspace: ' + error.message); else { wsSnap = j; writes++; }
        }
      }
      if (spec.ownerOnly && !owner) continue;
      if ((spec.table === 'members' || spec.table === 'fundings') && !global) continue;   // people and commissions: Global Admin only
      // rows of, or pointing to, a deal or lead that is not in the database yet wait until it is
      const open = waiting(S), held = (r: Obj) => open.size > 0 && ((spec.table === 'deals' || spec.table === 'leads') && open.has(r.code)
        || [r.extra?.deal, r.extra?.id, r.context?.d, r.context?.l].some((c) => open.has(c)) || !!str(r.action ?? (spec.table === 'activities' ? r.body : '')).match(/\b[DL]-\d+\b/g)?.some((c: string) => open.has(c)));
      if (!snap.has(spec.table)) snap.set(spec.table, new Map());
      const prev = snap.get(spec.table)!, here = new Set<string>(), changed: Item[] = [];
      for (const r of rowsOf(spec, S)) {
        const k = rowKey(spec, r); here.add(k);
        if (held(r)) continue;
        const j = JSON.stringify(r), was = prev.get(k);
        if (was === j) continue;
        const cur = JSON.parse(j), away = [r.deal_id, r.lead_id].some((id) => gone.has(id));
        if (gone.has(`${spec.table}|${k}`) || (away && PARTS_OF_DEAL.includes(spec.table))) { prev.set(k, j); continue; }   // deleted by someone else
        if (away) for (const c of ['deal_id', 'lead_id']) if (gone.has(cur[c])) cur[c] = null;   // calls and intake stay, without the deal
        changed.push({ k, j, cur, base: was ? JSON.parse(was) : null, fields: [] });
      }
      if (changed.length) writes += await saveTable(spec, changed, told);
      const removed = [...prev.keys()].filter((k) => !here.has(k) && !(gone.has(`${spec.table}|${k}`) && prev.delete(k)));   // deleted by someone else already: nothing to do
      if (removed.length && !spec.keepRemoved && global) deletes.push([spec, removed]); else for (const k of removed) prev.delete(k);
    }
    // deletes run children-first
    for (const [spec, keys] of deletes.reverse()) {
      const why = new Set<string>();
      for (const part of parts(keys, 200)) await send(part, async (some) => {
        const q = spec.softDelete ? sb.from(spec.table).update({ active: false }) : sb.from(spec.table).delete();
        const { error } = await ask(q.eq('workspace_id', ws).in(spec.key, some));
        if (!error) { for (const k of some) snap.get(spec.table)!.delete(k); writes += some.length; }
        return error;
      }, (_k, e) => { why.add(e.message); });
      for (const m of why) errors.push(`${spec.table} (remove): ${m}`);
    }
    if (initial && owner && !errors.length) {
      const { error } = await sb.from('workspaces').update({ initialized_at: new Date().toISOString() }).eq('id', ws);
      if (error) errors.push('workspace: ' + error.message);
    }
    return { errors, notes, writes };
  }

  // ---------- the newest copy of one deal or lead ----------
  let runs = 0, asks = 0;
  const latestAsk = new Map<string, number>();   // database id -> the read its data came from, so a slower, older answer never comes last
  const LINES = [['submissions', 'subs'], ['offers', 'offers'], ['fundings', 'fundings']] as const;
  type Rows = Record<string, Obj[]>;   // table -> the rows of one deal, or of one lead

  /** Gets the newest copy of one record and puts it into the same object on this page. Changes made here and not saved yet stay.
   *  Answers within `wait` ms; an answer that comes later is not used. null: not in the database yet, so there is nothing to get. */
  function refresh(S: Obj, table: 'deals' | 'leads', code: string, wait = 2000): Promise<Newest> | null {
    const rec = (S[table] || []).find((x: Obj) => x.id === now(code)), id = rec && (table === 'deals' ? maps.deal : maps.lead).get(rec.id);
    if (!id) return null;
    let late = false, end: ReturnType<typeof setTimeout>;
    const over = new Promise<Newest>((ok) => { end = setTimeout(() => { late = true; ok({ state: 'failed' }); }, wait); });
    return Promise.race([getNewest(table, rec, id, () => late, S.pdocs).catch((): Newest => ({ state: 'failed' })), over]).finally(() => clearTimeout(end));
  }

  async function getNewest(table: 'deals' | 'leads', rec: Obj, id: string, late: () => boolean, pdocs?: Obj): Promise<Newest> {
    const read = async (t: string, col: string) => { const { data, error } = await ask(ctx.sb.from(t).select('*').eq('workspace_id', ctx.ws).eq(col, id)); if (error) throw new Error(error.message); return data; };
    const here = () => JSON.stringify({ ...rec, act: 0 });
    for (;;) {
      while (running && !late()) await new Promise((r) => setTimeout(r, 20));   // a save on its way first arrives
      if (late()) return { state: 'failed' };
      const n = ++asks, before = here(), at = runs;
      const [main, submissions = [], offers = [], documents = [], fundings = []] = await Promise.all([read(table, 'id'), ...(table === 'deals' ? [read('submissions', 'deal_id'), read('offers', 'deal_id'), read('documents', 'deal_id'), read(canMoney(ctx) ? 'fundings' : 'fundings_team', 'deal_id')] : [])]);
      if (!main.length) {
        const sure = await seesAll(table, { errors: [], notes: [] }) && !(await read(table, 'id')).length;
        if (late()) return { state: 'failed' };
        if (!sure) return { state: 'away' };   // not marked as gone: if access comes back, everything works again
        gone.add(id); gone.add(`${table}|${rec.id}`);
        return { state: 'deleted' };
      }
      if (late()) return { state: 'failed' };
      if (running || runs !== at || here() !== before) continue;   // saved or changed here while the answer was on its way: it may be old already
      if ((latestAsk.get(id) || 0) > n) return { state: 'ok' };
      latestAsk.set(id, n);
      // the same rule as on opening; an empty row of a document that is on this page counts: a teammate may have emptied it
      const docs = documents.filter((r) => !emptyDoc(r) || !LISTED_DOCS.includes(r.doc_key) || leftOut(pdocs, main[0].product).includes(r.doc_key) || [rec.docs, rec.files].some((x) => x && r.doc_key in x));
      return { state: 'ok', changed: takeIn(table, rec, id, table === 'deals' ? { deals: main, submissions, offers, documents: docs, fundings } : { leads: main }) };
    }
  }

  /** Puts the newest rows into the record. `base` is what this page loaded or saved last: what differs from it here was changed here and stays. */
  function takeIn(table: 'deals' | 'leads', rec: Obj, id: string, got: Rows): boolean {
    const { toDeal, toLead } = records(maps), code: string = rec.id, tables = Object.keys(got);
    const toRecord = (r: Rows) => (table === 'deals' ? toDeal(r.deals[0] || {}, r.documents, r.submissions, r.offers, r.fundings) : toLead(r.leads[0] || {}));
    const rowsFor = (x: Obj): Rows => Object.fromEntries(tables.map((t) => [t, rowsOf(SPECS.find((s) => s.table === t)!, { [table]: [x] })]));
    const tag = (t: string, r: Obj) => `${t}|${t === 'documents' ? `${code}:${r.doc_key}` : r.code}`;

    // lines of a lender that was added after this page opened wait for a reload: saved from here they would lose their lender
    const hold = new Set<string>();
    for (const t of ['submissions', 'offers']) if (got[t]) got[t] = got[t].filter((r) => r.code && !(r.lender_id && !maps.lenderCode.has(r.lender_id) && hold.add(tag(t, r))));
    for (const t of tables) for (const r of got[t]) if (!maps.pos.has(tag(t, r))) maps.pos.set(tag(t, r), r.extra?.pos ?? 0);

    const was: Rows = Object.fromEntries(tables.map((t) => [t, [...(snap.get(t) || [])].filter(([k, j]) => (t === table ? k === code : t === 'documents' ? k.startsWith(code + ':') : j.includes(id))).map(([, j]) => JSON.parse(j)).filter((r) => t === table || r.deal_id === id)]));
    const base = toRecord(was), mine = toRecord(rowsFor(rec)), newest = toRecord(got), next = rowsFor(newest);
    let changed = false;
    const put = (o: Obj, k: string, from: Obj) => { if (same(o[k], from[k])) return; if (k in from) o[k] = from[k]; else delete o[k]; changed = true; };
    const changedHere = (known: boolean, b: any, m: any) => (known ? !same(b, m) : !empty(m));
    const merge = (o: Obj, b: Obj, m: Obj, n: Obj, known: boolean, skip: string[] = []) => { for (const k of keysOf(b, m, n)) if (!skip.includes(k) && !changedHere(known, b[k], m[k])) put(o, k, n); };

    const known = was[table].length > 0;
    merge(rec, base, mine, newest, known, ['id', 'contact', 'fin', 'docs', 'files', 'blobs', 'subs', 'offers', 'funding', 'fundings', 'act']);
    const stays = new Set<string>();   // changed here, deleted by someone else: saving it tells so
    if (table === 'deals') {
      for (const k of ['contact', 'fin']) merge(rec[k] ||= {}, base[k], mine[k], newest[k], known);
      for (const k of ['docs', 'files']) rec[k] ||= {};
      for (const k of keysOf(base.docs, base.files, mine.docs, mine.files, newest.docs, newest.files)) {
        const own = (f: string) => changedHere(k in base.docs || k in base.files, base[f]?.[k], mine[f]?.[k]);
        if (!own('docs')) put(rec.docs, k, newest.docs);
        if (own('files') || own('blobs')) continue;   // the name and the file belong together
        put(rec.files, k, newest.files);
        const o = rec.blobs?.[k], n = newest.blobs?.[k];
        if (!n) { if (o) { delete rec.blobs[k]; changed = true; } continue; }
        if (o?.id === n.id && (o.ai || n.ai)) n.ai = { ...o.ai, ...n.ai };
        for (const x of keysOf(o, n)) put((rec.blobs ||= {})[k] ||= {}, x, n);
      }
      if (!rec.fundings?.length) rec.fundings = rec.funding ? [rec.funding] : [];   // older code may have set only d.funding
      for (const [t, name] of LINES) {
        const free = t === 'fundings' && !isGlobal(ctx);   // never saved from here, so nothing of it can be waiting
        const key = (x: Obj): string => x.id || (t === 'fundings' ? code : JSON.stringify(plain(x))), by = (list: Obj[]) => new Map(list.map((x) => [key(x), x]));
        const live: Obj[] = (rec[name] ||= []), b = by(base[name]), m = by(mine[name]), n = by(newest[name]);
        for (const [k, x] of n) {
          const o = live.find((y) => key(y) === k);
          if (o) { if (free) { for (const f of keysOf(m.get(k)!, x)) put(o, f, x); } else merge(o, b.get(k) || {}, m.get(k) || {}, x, b.has(k), ['id']); continue; }
          if (b.has(k) && !free) continue;   // deleted here, not saved yet
          const at = live.findIndex((y) => maps.pos.get(`${t}|${key(y)}`)! > maps.pos.get(`${t}|${k}`)!);
          live.splice(at < 0 ? live.length : at, 0, x); changed = true;
        }
        for (const o of [...live]) {
          const k = key(o);
          if (n.has(k) || hold.has(`${t}|${k}`)) continue;
          if (!free && (!b.has(k) || !same(b.get(k), m.get(k)))) { stays.add(`${t}|${k}`); continue; }
          live.splice(live.indexOf(o), 1); changed = true;
        }
      }
      rec.fundings.sort((x: Obj, y: Obj) => x.date - y.date);
      const last = rec.fundings[rec.fundings.length - 1] || null;
      if ((rec.funding || null) !== last) { rec.funding = last; changed = true; }
    }

    // from now on this page compares with the newest rows, so they are never saved as if they were changed here
    for (const t of tables) {
      const m = snap.get(t) || new Map<string, string>(), spec = SPECS.find((s) => s.table === t)!;
      snap.set(t, m);
      for (const r of was[t]) { const k = rowKey(spec, r), x = `${t}|${k}`; if (!stays.has(x) && !hold.has(x)) { m.delete(k); maps.row.delete(x); } }
      for (const r of next[t]) m.set(rowKey(spec, r), JSON.stringify(r));
      for (const r of got[t]) { maps.row.set(tag(t, r), r.id); gone.delete(tag(t, r)); }
    }
    gone.delete(id);
    return changed;
  }

  async function run() {
    timer = null; // the 400 ms wait is over (left set, busy() stayed true forever and every page exit warned "Changes may not be saved")
    if (running || !pending) return;
    running = true; runs++;
    if (retry) { clearTimeout(retry); retry = null; }
    const S = pending; pending = null;
    let again = true;
    onStatus({ state: 'saving' });
    try {
      const { errors, notes } = await flush(S), all = [...notes, ...errors];
      again = errors.length > 0;
      onStatus(all.length ? { state: 'error', message: all.join(' · '), at: Date.now() } : { state: 'saved', at: Date.now() });
      if (all.length) console.error('[crm sync]', all);
    } catch (e: any) {
      onStatus({ state: 'error', message: e?.message || String(e), at: Date.now() });
    } finally {
      running = false;
      if (!again) retries = 0;
      else if (!pending && retries < AGAIN.length) {   // what failed is still waiting: try again without anyone doing anything
        retry = setTimeout(() => { retry = null; pending ||= S; run(); }, AGAIN[retries++] * 1000);
        (retry as { unref?: () => void }).unref?.();
      }
      if (pending) run();
    }
  }

  return {
    prime, now, saved, refresh,
    // called on every save(); batches quick bursts of changes
    persist(S: Obj) {
      try { if (S?.settings?.theme) localStorage.setItem(THEME_KEY, S.settings.theme); } catch { /* ignore */ }
      pending = S; retries = 0;
      if (timer) clearTimeout(timer);
      if (retry) { clearTimeout(retry); retry = null; }
      timer = setTimeout(run, 400);
    },
    // first save of a brand-new workspace: write everything, then mark it initialized
    async importAll(S: Obj, report: (s: SyncStatus) => void) {
      snap.clear(); maps.row.clear(); maps.pos.clear(); wsSnap = '';
      report({ state: 'saving', message: 'Importing the CRM data into the database…' });
      // a failed earlier attempt may have left rows behind: start clean so a retry never duplicates
      const { error: ce } = await ctx.sb.rpc('crm_clear_uninitialized', { ws: ctx.ws });
      if (ce) return { errors: ['clear: ' + ce.message], writes: 0 };
      for (const k of ['lender', 'lenderCode', 'deal', 'dealCode', 'lead'] as const) maps[k].clear();
      for (const [key, id] of [...maps.member]) if (!maps.withAccount.has(key)) { maps.member.delete(key); maps.memberKey.delete(id); }
      const r = await flush(S, true);
      report(r.errors.length ? { state: 'error', message: r.errors.join(' · '), at: Date.now() } : { state: 'saved', message: `Imported ${r.writes} records`, at: Date.now() });
      return r;
    },
    busy: () => running || !!pending || !!timer,
  };
}
