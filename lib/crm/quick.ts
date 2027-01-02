'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// The fast first screen: reads only what one page needs, straight from the database, without the old system (crm-engine.js).
// It only reads. The records have the same shape as the old system's (records() and basics() in sync.ts, rules in calc.ts),
// so the same components draw them. Any page can use it: readBasics() for the lists, crmOf() for the helpers, readDeals() for deals,
// readDeal() for one deal with everything on its page.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as C from '@/lib/crm/calc';
import { canMoney } from '@/lib/crm/access';
import { addTimeline, basics, knowPeople, newMaps, records, type SyncCtx } from '@/lib/crm/sync';
import type { Crm } from '@/lib/crm/store';

type Obj = Record<string, any>;
export type DealsQuery = { owner: string; stages: string[] | null; product: string; search: string; from: string; to: string; since: string; skip: number; take: number };
export type Basics = { S: Obj; toDeals: (rows: Obj[]) => Obj[]; maps: ReturnType<typeof newMaps>; rec: ReturnType<typeof records> };
type Answer = { total: number; all: number; rows: Obj[] };

const FULL = 1000;   // the most rows one answer holds
const read = async (what: string, q: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };

/** Team, stages, lenders (names only) and settings: 4 small reads at once. `all`: also what each lender wants, and the pre-screen rules. */
export async function readBasics({ sb, ws, myMemberId }: SyncCtx, all = false): Promise<Basics> {
  const list = (table: string, cols: string) => read(table, sb.from(table).select(cols).eq('workspace_id', ws)) as Promise<Obj[]>;
  const [w, stages, members, lenders, rules] = await Promise.all([
    read('workspace', sb.from('workspaces').select('name,default_points,partner_split,clawback_days,pdocs:legacy_state->pdocs,extraProducts:legacy_state->extraProducts').eq('id', ws).single()),
    list('pipeline_stages', 'key,name,kind,probability,position,extra'),
    list('members', 'id,legacy_key,user_id,name,color,active,created_at,extra'),
    list('lenders', all ? '*' : 'id,code,name'),
    all ? list('eligibility_rules', '*') : [],
  ]);
  if (lenders.length >= FULL) throw new Error('lenders: more than one answer can hold');
  const maps = newMaps(); knowPeople(maps, members, lenders);
  const rec = records(maps);
  const S: Obj = { ...basics(rec, w, members, stages, lenders, myMemberId), deals: [], tasks: [], intake: [], convos: [], rules: rules.sort(rec.byPos).map(rec.toRule), extraProducts: w.extraProducts ?? [], ...(w.pdocs ? { pdocs: w.pdocs } : {}) };
  // `last` is the newest date on the deal, timeline included, worked out by the database
  const toDeals = (rows: Obj[]) => rows.map((r) => ({ ...rec.toDeal(r.deal, r.documents ?? [], r.submissions ?? [], r.offers ?? [], r.fundings ?? []), touched: Date.parse(r.last) }));
  return { S, toDeals, maps, rec };
}

/** One page of deals, newest activity first, with the totals (supabase/migrations/20270102000054_deals_page.sql). */
export async function readDeals({ sb, ws }: SyncCtx, q: DealsQuery): Promise<Answer> {
  return await read('deals_page', sb.rpc('deals_page', { ws, p_owner: q.owner, p_product: q.product, p_search: q.search, p_skip: q.skip, p_take: q.take,
    ...(q.stages ? { p_stages: q.stages } : {}), ...(q.from ? { p_from: q.from } : {}), ...(q.to ? { p_to: q.to } : {}), ...(q.since ? { p_since: q.since } : {}) }));
}

// ---------- one deal ----------
export const ENTRIES = 50;   // timeline entries per read
/** One deal as its page needs it; `S` holds only this deal. Of its `total` timeline entries the newest `read` are here, down to the time `edge`. */
export type OneDeal = { S: Obj; d: Obj; id: string; maps: Basics['maps']; read: number; total: number; edge: number };
type Entries = { rows: Obj[]; marked: Obj[]; total: number };

/** The next entries of a deal's timeline, newest first. */
async function readEntries(ctx: SyncCtx, id: string, from = 0): Promise<Entries> {
  const table = canMoney(ctx) ? 'activities' : 'activities_team', of = (o?: Obj) => ctx.sb.from(table).select('*', o).eq('workspace_id', ctx.ws).eq('deal_id', id);
  const { data, error, count } = await of({ count: 'exact' }).order('occurred_at', { ascending: false }).order('id', { ascending: false }).range(from, from + ENTRIES - 1);
  if (error) throw new Error(`${table}: ${error.message}`);
  const rows = data as unknown as Obj[], upTo = from + rows.length, total = rows.length < ENTRIES ? upTo : Math.max(count ?? 0, upTo);
  // pinned entries stand on top and deleted ones in a list of their own, however old they are
  const marked = !from && upTo < total ? await read(table, of().or('extra->>pinned_by.not.is.null,extra->>deleted.not.is.null')) as Obj[] : [];
  return { rows, marked, total };
}
function putEntries(q: OneDeal, { rows, marked, total }: Entries) {
  addTimeline({ deals: [q.d] }, q.maps, [...rows, ...marked.filter((m) => !rows.some((r) => r.id === m.id))]);   // one that is here already is not added again
  q.read += rows.length; q.total = total;
  if (rows.length) q.edge = Date.parse(rows[rows.length - 1].occurred_at);
}
/** "Load more": the next ENTRIES entries. */
export const readMore = async (ctx: SyncCtx, q: OneDeal) => putEntries(q, await inTime(readEntries(ctx, q.id, q.read), 8000));

// a funded deal without a funding: the old system makes one up, so that one is left to it
const odd = (d: Obj) => d.stage === 'FND' && !d.funding;

/** Everything on the page of one deal, or null if it is not there for this person. */
export async function readDeal(ctx: SyncCtx, code: string): Promise<OneDeal | null> {
  const { sb, ws } = ctx, base = readBasics(ctx, true);
  base.catch(() => { /* reported below */ });
  const [row]: Obj[] = await read('deals', sb.from('deals').select('*').eq('workspace_id', ws).eq('code', code));
  if (!row) return null;
  const of = async (table: string) => {
    const rows: Obj[] = await read(table, sb.from(table).select('*').eq('workspace_id', ws).eq('deal_id', row.id));
    if (rows.length >= FULL) throw new Error(`${table}: more than one answer can hold`);
    return rows;
  };
  const [subs, offers, docs, funds, tasks, convos, intake, entries] = await Promise.all([of('submissions'), of('offers'), of('documents'), of(canMoney(ctx) ? 'fundings' : 'fundings_team'),
    of('tasks'), of('conversations'), of('intake_items'), readEntries(ctx, row.id)]);
  const { S, maps, rec } = await base;
  maps.deal.set(code, row.id); maps.dealCode.set(row.id, code);
  const d = rec.toDeal(row, docs, subs, offers, funds), list = (rows: Obj[], to: (r: Obj) => Obj) => rows.sort(rec.byPos).map(to);
  if (odd(d)) throw new Error('left to the old system');
  const q: OneDeal = { S: { ...S, deals: [d], tasks: list(tasks, rec.toTask), convos: list(convos, rec.toConvo), intake: list(intake, rec.toIntake) }, d, id: row.id, maps, read: 0, total: 0, edge: 0 };
  putEntries(q, entries);
  return q;
}

// What the fast list showed of each deal, for the same person: opening one shows that at once.
const listed = new Map<string, { who: string; base: Basics; row: Obj }>();
const fromList = (ctx: SyncCtx, code: string) => {
  const x = listed.get(code);
  if (!x || x.who !== ctx.myMemberId + ctx.access) return null;
  const S = { ...x.base.S, deals: x.base.toDeals([x.row]) };
  return odd(S.deals[0]) ? null : S;
};

/** The helpers the shared components use (crm.h, crm.c), written exactly as in crm-engine.js. */
export function crmOf(S: Obj): Crm {
  const s = S as any, user = (id: string) => s.team.find((u: Obj) => u.id === id) || { name: 'Unassigned', color: '#888' };
  const ago = (t: number) => { const n = (Date.now() - t) / 1e3; if (n < 60) return 'just now'; if (n < 3600) return Math.floor(n / 60) + 'm ago'; if (n < 86400) return Math.floor(n / 3600) + 'h ago'; const d = Math.floor(n / 86400); return d < 30 ? d + 'd ago' : C.fdate(t); };
  const h = {
    money: (n: number) => '$' + Math.round(+n || 0).toLocaleString('en-US'), ago, fdate: C.fdate, startDay: C.startDay, parseDay: C.parseDay, user, deal: (id: string) => s.deals.find((d: Obj) => d.id === id),
    initials: (n: string) => String(n).split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase(), first: (n: string) => String(n || '').split(' ')[0],
    stage: (id: string) => C.stage(s, id), sIdx: (id: string) => C.sIdx(s, id), open: (d: any) => C.isOpen(s, d), need: (d: any) => C.need(s, d), missing: (d: any) => C.missing(s, d), paper: C.paper, last: C.lastTouch, stalled: (d: any) => C.stalled(s, d),
    estComm: (d: any) => (d.funding ? d.funding.commission : C.estComm(s, d)),   // the list shows the newest funding's commission
  };
  return { S, v: 0, h, c: { DAY: C.DAY, DOCS: C.DOCS, PRODUCTS: [...C.PRODUCTS, ...s.extraProducts.filter((p: string) => !C.PRODUCTS.includes(p))] } } as unknown as Crm;
}

const inTime = <T,>(p: Promise<T>, ms: number) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error('too slow')), ms); p.then(ok, no).finally(() => clearTimeout(t)); });

/** The fast Deals list. `make` gives the question (null: nothing to ask now), `me` is this person's id in the app.
 *  `failed`: not possible here, so the page works with the old system's data, as before. */
export function useQuickDeals(ctx: SyncCtx | null, make: ((me: string) => DealsQuery) | null) {
  const [base, setBase] = useState<Basics | null>(null);
  const [got, setGot] = useState<(Answer & { key: string }) | null>(null);
  const [failed, setFailed] = useState(!ctx);
  const q = make && !failed ? make(base?.S.settings.user ?? ctx!.myMemberId) : null, key = q ? JSON.stringify(q) : '', search = q?.search ?? '';
  const asked = useRef(search), on = !!key;

  useEffect(() => {
    if (!ctx || !on || base) return;
    let live = true;
    inTime(readBasics(ctx), 8000).then((b) => { if (live) setBase(b); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [ctx, on, base]);
  useEffect(() => {
    if (!ctx || !key) return;
    let live = true;   // an answer to an older question is ignored
    const t = setTimeout(() => { asked.current = search; inTime(readDeals(ctx, JSON.parse(key)), 8000).then((a) => { if (live) setGot({ ...a, key }); }, () => { if (live) setFailed(true); }); }, asked.current === search ? 0 : 250);
    return () => { live = false; clearTimeout(t); };
  }, [ctx, key, search]);

  const crm = useMemo(() => (base ? crmOf(base.S) : null), [base]);
  const deals = useMemo(() => (base && got ? base.toDeals(got.rows) : null), [base, got]);
  useEffect(() => { if (ctx && base && got) for (const row of got.rows) listed.set(row.deal.code, { who: ctx.myMemberId + ctx.access, base, row }); }, [ctx, base, got]);
  const leave = !!got && (!got.all || !!deals?.some(odd));   // a brand-new workspace is left to the old system too
  return { crm, deals: leave ? null : deals, total: got?.total ?? 0, all: got?.all ?? 0, fresh: !!got && got.key === key, failed: failed || leave };
}

/** The fast deal page. `q`: the deal with everything; until it is here, `crm` holds what the list showed of it, if anything.
 *  `gone`: not there for this person. `failed`: not possible here, so the page waits for the old system, as before. */
export function useQuickDeal(ctx: SyncCtx | null, code: string) {
  const [got, setGot] = useState<{ code: string; q: OneDeal | null; failed: boolean } | null>(null);
  const [more, setMore] = useState<'' | 'loading' | 'failed'>('');
  useEffect(() => {
    if (!ctx || window.__CRM) return;
    let live = true;
    const end = (q: OneDeal | null, failed: boolean) => { if (live) setGot({ code, q, failed }); };
    inTime(readDeal(ctx, code), 8000).then((q) => end(q, false), () => end(null, true));
    return () => { live = false; };
  }, [ctx, code]);
  const mine = got?.code === code ? got : null, q = mine?.q ?? null, gone = !!mine && !q && !mine.failed;
  const S = useMemo(() => q?.S ?? (ctx && !gone ? fromList(ctx, code) : null), [ctx, code, q, gone]);
  const crm = useMemo(() => (S ? crmOf(S) : null), [S]);
  const loadMore = async () => {
    if (!ctx || !q || more === 'loading') return;
    setMore('loading');
    try { await readMore(ctx, q); setMore(''); } catch { setMore('failed'); }
  };
  return { crm, q, gone, failed: !ctx || !!mine?.failed, more, loadMore };
}

// ---------- the old system starts after the first rows, or after the deal ----------
let open: () => void = () => {};
const shown = new Promise<void>((r) => { open = r; });
/** The fast list or deal is on screen, or will not come. */
export const firstRowsShown = () => open();
/** The pages that come first. */
export const isFastPage = (path: string) => /^\/deals(\/|$)/.test(path);
/** Waits for that, `ms` at most. */
export const firstRows = (ms: number) => Promise.race([shown, new Promise<void>((r) => setTimeout(r, ms))]);
