/* eslint-disable @typescript-eslint/no-explicit-any */
// The fast deal page (useQuickDeal in lib/crm/quick.ts) must look exactly like the page with the old system, on every tab and for
// every role; it only reads; and when the old system is ready the page goes on without losing the tab, the place or typed text.
// The page is the real DealPage.tsx drawn by React in a stand-in browser, the old system is the real load() and crm-engine.js,
// the database is a fake in memory with the access rules of each role.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { orFilter } from './or_filter.ts';
import { browser } from './stand_in_browser.ts';

const root = fileURLToPath(new URL('../', import.meta.url)), need = createRequire(import.meta.url), g = globalThis as any;
const js = (code: string) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
const swc = need('next/dist/build/swc'); await swc.loadBindings();
registerHooks({
  resolve(s, c, next) {
    if (s === 'next/link') return js(`import { createElement } from 'react'; export default ({ href, ...p }) => createElement('a', { href, ...p });`);
    if (s === '@/lib/supabase/client') return js('export const createClient = () => globalThis.__sb;');
    if (s === 'react' && c.parentURL?.startsWith('data:')) return next(pathToFileURL(need.resolve('react')).href, c);
    const base = s.startsWith('@/') ? root + s.slice(2) : s.startsWith('./') && c.parentURL?.startsWith('file:') && !c.parentURL.includes('node_modules') ? fileURLToPath(new URL(s, c.parentURL)) : '';
    for (const f of base ? [base, base + '.ts', base + '.tsx'] : []) if (existsSync(f) && statSync(f).isFile()) return next(pathToFileURL(f).href, c);
    return next(s, c);
  },
  load(url, c, next) {
    if (!url.endsWith('.tsx')) return next(url, c);
    const { code } = swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), { jsc: { parser: { syntax: 'typescript', tsx: true }, target: 'es2022', transform: { react: { runtime: 'automatic' } } }, module: { type: 'es6' } });
    return { format: 'module', source: code, shortCircuit: true };
  },
});
const C = await import('../lib/crm/calc.ts');
const { addTimeline, createSync, load } = await import('../lib/crm/sync.ts');
const { CLEAN_UPS, followTimeline } = await import('../lib/crm/timeline.ts');
const { crmOf, isFastPage, readBasics, readDeal, useQuickDeals } = await import('../lib/crm/quick.ts');
const ENGINE = readFileSync(root + 'public/legacy/crm-engine.js', 'utf8');
const ROLES = ['global_admin', 'admin', 'manager', 'rep', 'processor', 'accounting', 'viewer'], MONEY = ['global_admin', 'accounting'];
const TABS = ['overview', 'underwriting', 'documents', 'match', 'submissions', 'offers', 'exchange', 'activity', 'history'];

type Row = Record<string, any>;
const WS = 'ws-1', NOW = Date.now(), DAY = 864e5, ago = (ms: number) => new Date(NOW - ms).toISOString(), OLD = ago(90 * DAY);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, what: string, ms = 5000) => { for (const end = Date.now() + ms; !f(); await sleep(3)) if (Date.now() > end) assert.fail('waited too long for: ' + what); };

// ---------- the fake database, as one person sees it ----------
type Db = { tables: Record<string, Row[]>; access: string; calls: string[]; bytes: number; writes: string[]; answers: string[]; down?: (table: string) => boolean; slow?: (table: string) => number };
const SECRET = 777123;   // every commission, point and PSF in the data holds it
function client(db: Db) {
  const money = MONEY.includes(db.access), me = () => db.tables.members.find((m) => m.id === 'me')!, deal = (id: string) => db.tables.deals.find((d) => d.id === id);
  const mayRead = (d?: Row) => !!d && (me().access === 'rep' ? d.owner_id === 'me' : me().access === 'accounting' ? ['FND', 'RNW'].includes(d.stage) : true);
  const rows = (table: string): Row[] => {
    const t = db.tables[table] || [];
    if (table === 'deals') return t.filter(mayRead);
    if (table === 'fundings' || table === 'activities') return money ? t.filter((r) => mayRead(deal(r.deal_id))) : [];
    if (table === 'fundings_team') return db.tables.fundings.filter((r) => mayRead(deal(r.deal_id))).map((f) => ({ ...f, points: null, commission: null, psf: null, commission_paid: false }));
    if (table === 'activities_team') return db.tables.activities.filter((r) => mayRead(deal(r.deal_id))).map(({ extra: { funding: _f, before: b, after: _a, ...extra }, ...r }) => ({ ...r, body: b ? r.body.split(':')[0] : r.body, extra }));
    return ['submissions', 'offers', 'documents'].includes(table) ? t.filter((r) => mayRead(deal(r.deal_id))) : t;
  };
  const or = (f: string) => {
    const parts = f.split(',').map((p) => p.match(/^extra->>(\w+)\.not\.is\.null$/)?.[1]);
    return parts.every(Boolean) ? (r: Row) => parts.some((k) => r.extra?.[k!] != null) : orFilter(f);
  };
  const from = (table: string) => {
    const q: Row = { tests: [], cols: '*', order: [] }, add = (f: (a: any, b: any) => boolean) => (col: string, v: any) => { q.tests.push((r: Row) => f(r[col], v)); return api; }, no = (op: string) => () => { db.writes.push(`${op} ${table}`); return api; };
    const run = async () => {
      db.calls.push(table); await sleep(db.slow?.(table) ?? 0);
      if (db.down?.(table)) return { data: null, error: { message: 'connection lost' } };
      let out = rows(table).filter((r) => q.tests.every((f: any) => f(r))); const count = out.length;
      out = [...out].sort((a, b) => { for (const [c, up] of q.order) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (up ? 1 : -1); return 0; });
      out = structuredClone(out.slice(q.start || 0, (q.start || 0) + Math.min(q.limit ?? 1000, 1000)));
      if (q.cols !== '*') out = out.map((r) => Object.fromEntries(q.cols.split(',').map((c: string) => { const m = c.match(/^(\w+):(\w+)->(\w+)$/); if (!m) assert.ok(c in r, `${table}.${c}`); return m ? [m[1], r[m[2]]?.[m[3]] ?? null] : [c, r[c]]; })));
      const text = JSON.stringify(out); db.bytes += text.length; db.answers.push(text);
      return { data: q.single ? out[0] : out, error: null, ...(q.count ? { count } : {}) };
    };
    const api: any = { select: (c = '*', o?: Row) => { q.cols = c; q.count = o?.count; return api; }, or: (f: string) => { q.tests.push(or(f)); return api; }, eq: add((a, b) => a === b), gt: add((a, b) => a > b), gte: add((a, b) => a >= b), lt: add((a, b) => a < b), in: add((a, b) => b.includes(a)),
      order: (c: string, o?: Row) => { q.order.push([c, o?.ascending !== false]); return api; }, limit: (n: number) => { q.limit = n; return api; }, range: (a: number, b: number) => { q.start = a; q.limit = b - a + 1; return api; }, single: () => { q.single = true; return api; },
      upsert: no('upsert'), insert: no('insert'), update: no('update'), delete: no('delete'), then: (ok: any, bad: any) => run().then(ok, bad) };
    return api;
  };
  const rpc = async (name: string) => { db.calls.push(name); if (name !== 'deals_page') db.writes.push(name);
    const of = (t: string, id: string) => rows(t).filter((r) => r.deal_id === id), strip = (o: Row, ks: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !ks.includes(k)));
    return { error: null, data: structuredClone({ total: 1, all: 1, rows: rows('deals').map((d) => ({ last: d.updated_at, deal: { ...d, extra: strip(d.extra, ['ai', 'aiHistory', 'sheetNotes', 'matches', 'docCheck', 'sheetFields']) }, offers: of('offers', d.id),
      submissions: of('submissions', d.id).map((s) => ({ ...strip(s, ['note']), extra: { pos: s.extra.pos } })), fundings: of(money ? 'fundings' : 'fundings_team', d.id), documents: of('documents', d.id).map((x) => strip(x, ['extracted'])) })) }) }; };
  return { from, rpc } as any;
}

// ---------- data: every kind of thing a deal page can show ----------
function database(access = 'global_admin'): Db {
  const t: Record<string, Row[]> = { deals: [], submissions: [], offers: [], fundings: [], documents: [], activities: [], tasks: [], conversations: [], intake_items: [], leads: [] };
  const base = (kind: string, more: Row): Row => ({ id: `${kind}-${t[kind].length}`, workspace_id: WS, code: `${kind}${t[kind].length}`, created_at: OLD, updated_at: OLD, ...more, extra: { pos: t[kind].length, ...(more.extra || {}) } });
  const put = (kind: string, more: Row) => { const r = base(kind, more); t[kind].push(r); return r; };
  const deal = (code: string, more: Row) => put('deals', { code, business: 'Biz ' + code, industry: 'Retail', product: 'MCA', amount: 50000, use_of_funds: '', city: 'Miami', state: 'FL', source: 'Renewal', source_raw: '', external_ref: '', stage: 'NEW', owner_id: 'me', agent_name: '',
    contact_name: 'Ann Lee', contact_title: '', contact_phone: '555', contact_email: code + '@x.example', monthly_revenue: null, avg_daily_balance: null, monthly_deposits: null, nsf_count: null, fico: null, tib_months: null, positions: null, financials_confirmed: false, ...more });
  const sub = (d: Row, more: Row) => put('submissions', { deal_id: d.id, lender_id: 'l1', status: 'Submitted', note: '', sheet_row: null, submitted_at: ago(20 * DAY), ...more });
  const offer = (d: Row, more: Row) => put('offers', { deal_id: d.id, lender_id: 'l1', amount: 5000, factor: 1.3, term: 6, frequency: 'Daily', points: 8, status: 'Pending', offered_at: ago(9 * DAY), ...more });
  const fund = (d: Row, more: Row) => put('fundings', { deal_id: d.id, lender_id: 'l1', offer_id: null, amount: 20000, points: SECRET, commission: SECRET, psf: SECRET, commission_paid: true, funded_at: ago(5 * DAY), term_count: 6, term_unit: 'months', payment_freq: 'daily', funding_type: 'renewal', renewal_date: '2027-05-01', marked_by: 'me', marked_at: ago(5 * DAY), rep_id: 'boss', rep_name: '', source: 'manual', ...more });
  const doc = (d: Row, k: string, more: Row = {}) => put('documents', { deal_id: d.id, doc_key: k, received: false, file_name: null, storage_path: null, mime_type: null, size_bytes: null, extracted: null, ...more });
  const file = (d: Row, k: string, more: Row = {}) => doc(d, k, { received: true, file_name: k + '.pdf', storage_path: 'p/' + k, mime_type: 'application/pdf', size_bytes: 9, ...more });
  const act = (d: Row, at: number, body: string, more: Row = {}) => put('activities', { deal_id: d.id, lead_id: null, kind: 'Note', body, actor_id: 'boss', occurred_at: ago(at), ...more });
  const task = (d: Row, title: string, more: Row = {}) => put('tasks', { deal_id: d.id, lead_id: null, title, due_date: ago(-DAY).slice(0, 10), owner_id: 'me', done: false, created_by_workflow: null, ...more });

  // a new deal with almost nothing, one with everything, offers waiting, own document list with extra statements, a closed one
  deal('D-1001', {});
  let d = deal('D-1002', { stage: 'FND', monthly_revenue: 60000, avg_daily_balance: 900, monthly_deposits: 14, nsf_count: 5, fico: 560, tib_months: 40, positions: 2, financials_confirmed: true, external_ref: 'JF-1', use_of_funds: 'Stock', contact_title: 'Owner',
    extra: { tags: ['Renewal'], sheetNotes: 'STATUS: hot\nCall Monday', stageDates: { SUB: ago(30 * DAY), FND: ago(5 * DAY) }, lastIn: { by: 'Gmail', what: 'email', at: ago(3 * DAY) }, docCheck: { complete: false, missing: ['Voided check'], statements: 2, signedApp: true, at: ago(DAY), lastEmail: { subject: 'Papers' } },
      ai: { at: NOW - DAY, uw: { decision: 'borderline', grade: 'C', amount: 30000, maxAdvance: 40000, termMonths: 6, factor: 1.35, daily: 300, basis: 'Two of three statements', reasons: ['NSF days'], conditions: ['Voided check'], next: 'Ask for statement 3', at: NOW - DAY } } } });
  fund(d, {}); fund(d, { funded_at: ago(200 * DAY), lender_id: null, commission_paid: false, rep_id: null, rep_name: 'Outside Rep', source: 'sheet', renewal_date: null, funding_type: 'new', extra: { lender: 'Only a name' } });
  sub(d, { status: 'Approved', note: 'Approved <for> 20k', extra: { gmailStatus: 'Approved', gmail: { subject: 'Yes' }, sentProof: { at: ago(19 * DAY) } } }); sub(d, { lender_id: 'l2', status: 'Declined', note: 'Too many NSFs', sheet_row: 7 }); offer(d, { status: 'Accepted', extra: { note: 'best one', payment: 99 } }); offer(d, { status: 'Revised', lender_id: 'l2' });
  file(d, 'app', { extracted: { type: 'application', signed: true } }); file(d, 'bs1', { extracted: { type: 'bank' } }); file(d, 'bs2'); doc(d, 'bs5'); doc(d, 'vc'); doc(d, 'dl', { received: true });
  task(d, 'Call Ann'); task(d, 'Done already', { done: true }); task(d, 'Late one', { due_date: '2026-10-01', owner_id: 'boss', extra: { deal: 'D-1002' } }); task(d, 'Of another deal', { extra: { deal: 'D-1000' } });
  put('conversations', { deal_id: d.id, lead_id: null, name: 'Ann', phone: '555', extra: { deal: 'D-1002', msgs: [{ t: NOW - 3 * DAY, dir: 'out', ch: 'SMS', text: 'Hello Ann' }, { t: NOW - 2 * DAY, dir: 'in', text: 'Hi & thanks' }] } });
  put('intake_items', { deal_id: d.id, from_name: 'Ann', from_email: 'ann@x.example', subject: 'Statements', kind: 'Documents', body: '', file_names: ['a.pdf'], doc_key: null, status: 'Completed', received_at: ago(4 * DAY), extra: { deal: 'D-1002' } });
  act(d, 6 * DAY, 'Gmail: Re: Papers\nAnn sent two files (Gmail)\nUpdated: documents', { actor_id: null, extra: { gmail: 'm1' } }); act(d, 7 * DAY, 'Gmail: Papers\nFirst mail', { actor_id: null, extra: { gmail: 'm0' } }); act(d, 5 * DAY, 'Moved from Submitted to Funded', { kind: 'Stage' }); act(d, 30 * DAY, 'Moved from New to Submitted (import)', { kind: 'Stage' });
  act(d, 8 * DAY, 'Underwriting: 1 field changed', { kind: 'Underwriting', extra: { diff: [['FICO', '', 560]] } }); act(d, 50 * DAY, 'Pinned note', { extra: { pinned_by: 'boss', pinned_by_name: 'Boss', pinned_at: NOW - DAY, pin_last: { action: 'pin', name: 'Boss', at: NOW - DAY } } }); act(d, 51 * DAY, 'Deleted note', { extra: { deleted: { by: 'boss', name: 'Boss', at: NOW - DAY } } });
  act(d, 4 * DAY, `Funding edited: commission ${SECRET}`, { kind: 'Funding', extra: { funding: 'f', before: { commission: SECRET }, after: {} } }); act(d, 4 * DAY, 'Same moment, second', { extra: { pos: 99 } });
  d = deal('D-1003', { stage: 'OFR', owner_id: 'boss', amount: 0, product: 'Term Loan' }); offer(d, {}); offer(d, { amount: 9000, points: 3, term: 4.5, extra: { termUnit: 'months' } }); act(d, 2 * 3600e3, 'Call back', { kind: 'Call', actor_id: 'me' });
  d = deal('D-1004', { stage: 'DOC', product: 'Own list', monthly_revenue: 20000, tib_months: 14 }); doc(d, 'bs4'); doc(d, 'app', { received: true }); doc(d, 'bs12', { received: true }); for (let i = 0; i < 50; i++) act(d, i * DAY, 'Entry ' + i, { kind: i % 3 ? 'Note' : 'Document' });
  deal('D-1005', { stage: 'NAP', owner_id: null, contact_email: 'd-1002@x.example', extra: { owner: 'gone' } });
  d = deal('D-1006', { stage: 'SUB' }); for (let i = 0; i < 180; i++) act(d, i * 3600e3, 'Long ' + i, { kind: i % 20 === 7 ? 'Stage' : i % 4 ? 'Note' : 'Document', ...(i === 7 ? { body: 'Moved from New to Submitted' } : {}), ...(i === 170 ? { extra: { pinned_by: 'boss', pinned_by_name: 'Boss', pinned_at: NOW - DAY } } : i === 171 || i === 3 ? { extra: { deleted: { by: 'boss', name: 'Boss', at: NOW - DAY } } } : {}) });
  const stage = (key: string, kind: string, position: number, probability: number) => ({ workspace_id: WS, key, name: 'Stage ' + key, kind, probability, position, extra: {} });
  return { access, calls: [], bytes: 0, writes: [], answers: [], tables: { ...t,
    workspaces: [{ id: WS, name: 'Test CRM', initialized_at: OLD, default_points: 6, partner_split: 30, clawback_days: 90, dial_settings: { start: '09:00', end: '19:00', days: [1], lines: 1 }, setup_flags: Object.fromEntries(CLEAN_UPS.map((k: string) => [k, true])), legacy_state: { pdocs: { 'Own list': ['app', 'bs1', 'bs2', 'bs3'] }, extraProducts: ['Own list'] } }],
    members: [{ id: 'me', legacy_key: 'u1', name: 'Mary Ann', color: '#111', access }, { id: 'boss', legacy_key: null, name: 'Boss Person', color: '#222', access: 'global_admin' }, { id: 'gone', legacy_key: 'gone', name: 'Gone', color: '#333', active: false, access: 'rep' }].map((m, i) => ({ workspace_id: WS, active: true, user_id: 'login' + i, role: 'agent', created_at: OLD, extra: { pos: i }, ...m })),
    pipeline_stages: [stage('NEW', 'open', 1, 0.1), stage('CON', 'open', 2, 0.1), stage('APP', 'open', 3, 0.2), stage('DOC', 'open', 4, 0.2), stage('RDY', 'open', 5, 0.3), stage('SUB', 'open', 6, 0.4), stage('REV', 'open', 7, 0.4), stage('OFR', 'open', 8, 0.6), stage('ACC', 'open', 9, 0.8), stage('FND', 'won', 10, 1), stage('NAP', 'lost', 11, 0), stage('ARC', 'lost', 12, 0)],
    lenders: [['l1', 'Beacon', {}], ['l2', 'Álamo', { b2: true, b2Name: 'Alamo B2' }], ['l3', 'Sleepy', {}]].map(([id, name, extra], i) => ({ id, workspace_id: WS, code: 'LN' + i, name, contact: '', email: '', phone: '', portal: '', products: ['MCA', 'Term Loan'], min_amount: 1000, max_amount: i ? null : 30000, min_revenue: 10000, min_fico: 550, min_tib: 6, min_positions: null, max_positions: 3, max_nsf: i ? null : 4, min_adb: null, min_deposits: null, excluded_industries: [], excluded_states: i ? ['FL'] : [], tiers: [], restricted: '', active: i < 2, inactive_reason: '', notes: '', sheet_name: '', stage: 1, funding_days: 2, points: 5, created_at: OLD, extra: { pos: i, ...(extra as Row) } })),
    eligibility_rules: [['fico', '<', '600', 'Manual review'], ['bank', 'is missing', '', 'Needs information'], ['tib', '<', '3', 'Not eligible']].map(([field, op, value, outcome], i) => ({ id: 'r' + i, workspace_id: WS, code: 'R' + i, enabled: i < 2, name: `Rule ${field}`, product: 'All products', field, op, value, outcome, created_at: OLD, extra: { pos: i } })) } };
}

// ---------- the page ----------
/** What is drawn: every element, attribute, text and filled-in box. Buttons that wait are compared apart. */
function drawn(el: any): string {
  if (el.nodeType !== 1) return el.nodeType === 3 ? el.data : '';
  const { setProperty: _s, ...style } = el.style, attrs = Object.entries({ ...el.attrs, ...(Object.keys(style).length ? { style: JSON.stringify(style) } : {}), ...(['INPUT', 'SELECT', 'TEXTAREA'].includes(el.nodeName) ? { now: el.value } : {}) }).filter(([k]) => k !== 'disabled').sort(([a], [b]) => (a < b ? -1 : 1));
  return `\n<${el.nodeName.toLowerCase()}${attrs.map(([k, v]) => ` ${k}="${v}"`).join('')}>${el.kids.map(drawn).join('')}`;
}
/** Leaves out the two lines that say something is still loading, and the client history: it lists other deals, so it comes with the old system. */
const clean = (s: string) => s.replace(/\n<div style="[^\n]*">\n<b>Client history[\s\S]*?(?=\n<div class="card">)/, '').replace(/\n<span role="status"> · Getting ready…/g, '').replace(/\n<small [^>]*role="status"[^>]*> · Client history: Loading…/g, '');
async function page(db: Db, code = 'D-1002', { list = false } = {}) {
  const b = browser(), w = b.window, scrolls: number[] = [], nav: string[] = [], sent: string[] = []; w.location.pathname = '/deals/' + code; w.scrollTo = (_x: number, y: number) => { scrolls.push(y); w.scrollY = y; }; w.__crmNav = (p: string) => nav.push(p);
  w.fetch = async (url: string, o: any) => { sent.push(`${o?.method || 'GET'} ${url}`); return { ok: true, json: async () => ({ notes: [], members: [] }) }; };
  for (const k of ['window', 'document', 'FormData', 'MutationObserver', 'sessionStorage', 'localStorage', 'fetch', 'location', 'history']) Object.defineProperty(g, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
  g.__sb = client(db);
  const { createElement } = await import('react'), { createRoot } = await import('react-dom/client');
  const { DealPage } = await import('../components/pages/DealPage.tsx' as string), { SessionProvider } = await import('../components/auth/SessionProvider.tsx' as string);
  const session = { memberId: 'me', workspaceId: WS, access: db.access, role: ['global_admin', 'admin'].includes(db.access) ? 'owner' : 'agent' };
  const ctx: any = { sb: g.__sb, ws: WS, myMemberId: 'me', role: session.role, access: db.access };
  const at = b.make(); b.body.appendChild(at); const r = createRoot(at as any);
  const draw = (kid: any) => r.render(createElement(SessionProvider, { value: session } as any, kid));
  if (list) {   // the Deals list was open before
    const List = () => createElement('p', null, useQuickDeals(ctx, () => ({ owner: '', stages: null, product: '', search: '', from: '', to: '', since: '', skip: 0, take: 20 })).deals ? 'list' : '…');
    draw(createElement(List)); await until(() => at.textContent === 'list', 'the list'); await sleep(5);
  }
  draw(createElement(DealPage, { id: code, key: code }));
  const all = () => at.all().filter((x: any) => x.nodeType === 1) as any[], find = (s: string) => all().find((x) => x.matches(s));
  const tab = async (k: string) => { b.fire(find(`button[data-v="${k}"]`), 'click'); await until(() => all().some((x) => x.attrs['data-act'] === 'tab' && x.attrs['data-v'] === k && x.attrs.class === 'on'), 'tab ' + k); };
  const t = { b, w, at, all, find, tab, scrolls, nav, sent, text: () => at.textContent as string, html: () => clean(drawn(at)), close: () => r.unmount(), sync: null as any, S: null as any, entries: null as any,
    fast: async () => { await until(() => /Getting ready…/.test(at.textContent), 'the deal'); await sleep(5); }, type(box: any, v: string) { box.focus(); box.typed = v; box.selectionStart = box.selectionEnd = 3; b.fire(box, 'input'); },
    /** The old system arrives, the way DataBoot does it. `hold`: its timeline comes later, with entries(). */ async old(hold = false) {
      const { S, maps, timeline } = await load(ctx) as any, sync: any = createSync(ctx, maps, () => {}), rows = await timeline; let go!: () => void;
      const changed = () => { if (w.__CRM) { w.__CRM.v++; w.dispatchEvent(new w.Event('crm:change')); } };
      sync.prime(S); const follow = followTimeline(hold ? new Promise<any>((ok) => { go = () => ok(rows); }) : Promise.resolve(rows), async () => rows, (x) => addTimeline(w.__CRM?.S ?? S, maps, x), changed);
      if (!hold) await follow.ready;
      w.__CRM_BOOT = { S, floor: {}, persist: (x: any) => sync.persist(x), timeline: follow, now: sync.now, saved: sync.saved, refresh: () => null };
      vm.runInNewContext(ENGINE, w); await until(() => !/Getting ready…/.test(at.textContent), 'the old system'); await sleep(10);
      Object.assign(t, { sync, S, entries: async () => { go(); await follow.ready; await sleep(10); } });
    } };
  return t;
}
const acts = (p: any) => p.all().filter((x: any) => x.attrs['data-act']);

// =====================================================================================
test('every tab looks exactly the same as with the old system, for every role', async () => {
  let compared = 0;
  for (const access of ROLES) for (const code of ['D-1001', 'D-1002', 'D-1003', 'D-1004', 'D-1005']) {
    const db = database(access), p = await page(db, code);
    await until(() => /Getting ready…|Deal not found/.test(p.text()), 'the page'); await sleep(5);
    if (/Deal not found/.test(p.text())) { const was = p.html(); await p.old().catch(() => {}); assert.equal(p.html(), was); assert.ok(access === 'rep' || access === 'accounting'); p.close(); continue; }
    const fast: Row = {}; for (const k of TABS) { await p.tab(k); fast[k] = p.html(); assert.doesNotMatch(p.text().replace('Client history: Loading…', '').replace(/Loading…$/, ''), /Loading/, `${access} ${code} ${k}`); }
    await p.old(); for (const k of TABS) { await p.tab(k); assert.equal(fast[k], p.html(), `${access}, ${code}, ${k}`); compared++; }
    if (code === 'D-1002' && access === 'admin') { await p.tab('overview'); assert.match(p.text(), /Client historyD-1005/); }
    assert.deepEqual(db.writes, []); p.close();
  }
  assert.ok(compared > 200, String(compared));
});

test('without the right to see commissions, none reaches the browser', async () => {
  for (const access of ROLES) { const db = database(access); assert.ok(await readDeal({ sb: client(db), ws: WS, myMemberId: 'me', role: 'agent', access: access as any }, 'D-1002')); assert.equal(db.answers.join().includes(String(SECRET)), MONEY.includes(access), access); }
});

test('buttons that need the old system wait and say so; tabs, filters and links work; then everything works', async () => {
  const db = database(), p = await page(db); await p.fast(); const works = ['tab', 'hist-f']; let waited = 0;
  for (const k of TABS) { await p.tab(k); for (const x of acts(p)) { const a = x.attrs, free = works.includes(a['data-act']) || (a['data-act'] === 'next' && a['data-v'].startsWith('tab:')); assert.equal('disabled' in a, !free, `${k}: ${a['data-act']}`); if (!free) waited++; } for (const f of p.all().filter((x: any) => x.nodeName === 'FORM')) assert.ok(f.all().some((x: any) => x.nodeName === 'BUTTON' && 'disabled' in x.attrs), 'the button of ' + f.id); }
  assert.ok(waited > 60); assert.match(p.text(), /Getting ready…/);
  await p.tab('submissions'); p.b.fire(p.find('a[href^="#lend-"]'), 'click'); assert.deepEqual(p.nav, ['/lend-D-1002-submissions0']);
  await p.tab('overview'); p.b.fire(p.find('button[data-act="next"]'), 'click'); await until(() => /2 offers/.test(p.text()), 'the offers');
  await p.tab('history'); p.b.fire(p.find('button[data-v="imports"]'), 'click'); await sleep(10); assert.equal(p.find('button[data-v="imports"]').attrs.class, 'on');
  await p.old(); assert.equal(p.find('button[data-v="imports"]').attrs.class, 'on', 'the filter stays'); assert.ok(p.find('button[data-v="history"]').attrs.class === 'on', 'the tab stays');
  for (const k of TABS) { await p.tab(k); for (const x of acts(p)) assert.ok(!('disabled' in x.attrs) || x.attrs['data-act'] === 'submit-all', `${k}: ${x.attrs['data-act']}`); }
  assert.deepEqual(db.writes, []); assert.deepEqual(p.sent.filter((x) => !x.startsWith('GET')), []); p.close();
});

test('the switch keeps typed text, the cursor, lists, the place on the page and an open pop-up', async () => {
  const cases: [string, string, string][] = [['activity', 'input[name="text"]', 'Spoke to Ann, she'], ['exchange', 'input[name="text"]', 'Hi Ann'], ['underwriting', 'input[name="revenue"]', '6500'], ['overview', 'textarea', 'Note for @'], ['match', 'input[aria-label="Search lenders"]', 'bea'], ['activity', 'input[type="date"]', '2026-01-02']];
  for (const [k, box, typed] of cases) {
    const db = database(), p = await page(db); await p.fast(); await p.tab(k); const el = p.find(box); p.type(el, typed); await sleep(10); assert.equal(el.value, typed, k + ': typed'); p.w.scrollY = 740; p.scrolls.length = 0;
    await p.old(true); await p.entries(); assert.equal(p.find(box), el, `${k}: the same box`); assert.equal(el.value, typed); assert.equal(p.b.doc.activeElement, el, k); assert.deepEqual([p.w.scrollY, p.scrolls], [740, []], 'not scrolled'); assert.deepEqual(db.writes, []); p.close();
  }
  const p = await page(database()); await p.fast(); await p.tab('activity'); p.b.fire(p.all().filter((x: any) => x.nodeName === 'BUTTON' && x.textContent === 'History' && !x.attrs['data-act'])[1], 'click'); await until(() => /Activity history/.test(p.b.body.textContent), 'the pop-up'); await p.old(); assert.match(p.b.body.textContent, /Activity history/); p.close();
});

test('the old system is ready but its timeline is not: the entries stay, a note can be logged, and nothing is shown twice', async () => {
  const db = database(), p = await page(db); await p.fast(); await p.tab('activity'); const before = p.find('div[class="tl"]').textContent; await p.old(true);
  assert.equal(p.find('div[class="tl"]').textContent, before); assert.doesNotMatch(p.text(), /Loading timeline/); assert.ok('disabled' in p.find('button[title="Edit"]').attrs, 'entries cannot be changed yet');
  const box = p.find('input[name="text"]'); p.type(box, 'Logged just now'); p.b.fire(p.find('form'), 'submit'); await until(() => p.find('div[class="tl"]').textContent.includes('Logged just now'), 'the new entry');
  await p.entries(); const now = p.find('div[class="tl"]').textContent; for (const x of ['Logged just now', 'Pinned note', 'Same moment, second', 'Moved from New to Submitted']) assert.equal(now.split(x).length, 2, x); assert.ok(!('disabled' in p.find('button[title="Edit"]').attrs)); p.close();
});

test('a long timeline: the newest 50, pinned ones on top, "Load more", and the same number stays after the switch', async () => {
  const db = database('manager'), p = await page(db, 'D-1006'); await p.fast(); await p.tab('activity'); const shown = () => [...p.find('div[class="tl"]').textContent.matchAll(/Long (\d+)/g)].map((m: any) => +m[1]), more = () => p.all().find((x: any) => x.nodeName === 'BUTTON' && /Load more|Loading…/.test(x.textContent));
  assert.deepEqual(shown(), [170, ...Array.from({ length: 50 }, (_, i) => i).filter((i) => i !== 3 && i !== 7)]); assert.match(p.text(), /Newest 50 of 180/); assert.match(p.text(), /Deleted \(2\)/); assert.match(p.text(), /Activity178/);
  await p.tab('history'); assert.match(p.text(), /Time in each stageLoading…/); assert.match(p.text(), /Newest 50 of 180/); assert.doesNotMatch(p.text(), /Long 170/); await p.tab('activity');
  db.calls.length = 0; b: { b0(p, more()); await sleep(0); assert.match(more().textContent, /Loading…|Load more/); break b; } await until(() => shown().length === 99, '100 entries'); assert.deepEqual(db.calls, ['activities_team'], 'one request');
  const at100 = shown(); await p.old(); assert.deepEqual(shown().slice(0, 99), at100, 'the same entries are still there'); assert.match(p.text(), /of 178/); p.close();
  const q = await page(db, 'D-1006'); await q.fast(); await q.tab('activity'); const m2 = () => q.all().find((x: any) => x.nodeName === 'BUTTON' && x.textContent === 'Load more');
  db.down = (t) => t === 'activities_team'; b0(q, m2()); await until(() => /Could not load more/.test(q.text()), 'the message'); db.down = undefined; for (const n of [100, 150]) { b0(q, m2()); await until(() => new RegExp(`Newest ${n} of 180`).test(q.text()), n + ' entries'); } b0(q, m2()); await until(() => !m2(), 'the end');
  const fast: Row = {}; for (const k of TABS) { await q.tab(k); fast[k] = q.html(); } await q.old(); for (const k of TABS.filter((x) => !['activity', 'history'].includes(x))) { await q.tab(k); assert.equal(fast[k], q.html(), k); } q.close();
});
const b0 = (p: any, x: any) => p.b.fire(x, 'click');

test('opened from the list: what the list showed is there at once, the rest says "Loading…", then it is complete', async () => {
  const db = database(); db.slow = (t) => (t === 'activities' ? 60 : 0); const p = await page(db, 'D-1002', { list: true }); await sleep(3);
  assert.match(p.text(), /Biz D-1002/); assert.match(p.text(), /D-1002 · Loading…/); assert.match(p.text(), /Pre-screenRulesLoading…/); assert.match(p.text(), /TasksLoading…|Tasks\+ AddLoading…/); assert.match(p.text(), /Loading timeline…/); assert.doesNotMatch(p.text(), /No open tasks|Qualified for/);
  for (const [k, yes, no] of [['submissions', /BeaconLoading…|Loading…/, /Manual/], ['match', /Loading…/, /Guidelines/], ['underwriting', /Claude underwritingLoading…/, /Not run yet/], ['exchange', /Loading…/, /No messages/], ['documents', /Loading…/, /Not processed by AI/], ['activity', /Loading timeline…/, /No activity yet/], ['history', /Loading timeline…/, /No changes/]] as const) { await p.tab(k); assert.match(p.text(), yes, k); assert.doesNotMatch(p.text(), no, k); }
  await p.tab('underwriting'); const box = p.find('input[name="revenue"]'); p.type(box, '123'); await p.fast(); assert.equal(p.find('input[name="revenue"]'), box); assert.equal(box.value, '123'); await p.tab('submissions'); assert.match(p.text(), /Too many NSFs/); p.close();
  const lost = database(); lost.down = (t) => t === 'tasks'; const o = await page(lost, 'D-1002', { list: true }); await until(() => lost.calls.includes('tasks'), 'tasks'); await sleep(30);
  assert.match(o.text(), /Biz D-1002/); assert.match(o.text(), /Loading…/); assert.doesNotMatch(o.text(), /No open tasks/); lost.down = undefined; await o.old(); assert.match(o.text(), /Call Ann/); o.close();
  const other = database('rep'); other.tables.deals.forEach((d) => { d.owner_id = 'boss'; }); const q = await page(other, 'D-1002'); assert.doesNotMatch(q.text(), /Biz D-1002/, 'not what another person\'s list showed'); q.close();
});

test('a failed read: the page waits for the old system and works as before', async () => {
  for (const t of ['deals', 'activities', 'lenders', 'tasks']) {
    const db = database('admin'); db.down = (x) => x === (t === 'activities' ? 'activities_team' : t); const p = await page(db); await until(() => db.calls.includes(t === 'activities' ? 'activities_team' : t), t); await sleep(20); assert.match(p.text(), /^Loading Allstate Fund Pros CRM…$/); db.down = undefined;
    await p.old(); assert.match(p.text(), /Biz D-1002/); await p.tab('activity'); assert.match(p.text(), /Same moment, second/); assert.deepEqual(db.writes, []); p.close();
  }
  const db = database('accounting'); Object.assign(db.tables.deals.find((d) => d.code === 'D-1001')!, { stage: 'FND' });   // funded without a funding: the old system makes one up
  const p = await page(db, 'D-1001'); await until(() => db.calls.includes('activities'), 'the read'); await sleep(20); assert.match(p.text(), /^Loading Allstate/, 'funded without a funding'); p.close();
});

test('a deleted deal, or one this person may not see: the same message as with the old system', async () => {
  for (const [access, code] of [['global_admin', 'D-9999'], ['rep', 'D-1003'], ['accounting', 'D-1001']]) {
    const db = database(access), p = await page(db, code); await until(() => /Deal not found/.test(p.text()), 'the message'); assert.match(p.text(), new RegExp(`There is no deal ${code}\\.`)); const was = p.html();
    p.close(); const o = await page({ ...db, down: () => true, tables: db.tables } as Db, code); void o; o.close(); assert.ok(was.includes('Back to deals'));
  }
  const db = database(), p = await page(db); await p.fast(); db.tables.deals = db.tables.deals.filter((d) => d.code !== 'D-1002'); const { S, maps } = await load({ sb: client(db), ws: WS, myMemberId: 'me', role: 'owner', access: 'global_admin' }) as any; void maps; assert.ok(!S.deals.some((d: any) => d.id === 'D-1002'));
  p.w.__CRM_BOOT = { S, floor: {}, persist() {}, now: (x: string) => x, refresh: () => null }; vm.runInNewContext(ENGINE, p.w); await until(() => /Deal not found/.test(p.text()), 'the message after the switch'); p.close();
});

test('14 small requests, at most 8 at once, only this deal, and no writing', async (t) => {
  const db = database(); let now = 0, most = 0; const sb = client(db), ctx: any = { sb, ws: WS, myMemberId: 'me', role: 'owner', access: 'global_admin' };
  const from = sb.from; sb.from = (x: string) => { const q = from(x), then = q.then; q.then = (ok: any, no: any) => { most = Math.max(most, ++now); return then((r: any) => { now--; return ok(r); }, no); }; return q; };
  const q = (await readDeal(ctx, 'D-1002'))!; assert.deepEqual([...db.calls].sort(), ['activities', 'conversations', 'deals', 'documents', 'eligibility_rules', 'fundings', 'intake_items', 'lenders', 'members', 'offers', 'pipeline_stages', 'submissions', 'tasks', 'workspaces']);
  assert.ok(most <= 8, String(most)); assert.deepEqual(q.S.deals.map((d: any) => d.id), ['D-1002']); assert.deepEqual(q.S.tasks.filter((x: any) => x.deal === 'D-1002').length, 3); assert.deepEqual(db.writes, []); const one = db.bytes; assert.ok(!db.answers.join().includes('Biz D-1003'));
  db.bytes = 0; db.calls.length = 0; await load(ctx).then((x: any) => x.timeline); t.diagnostic(`one deal: 14 requests, ${(one / 1024).toFixed(1)} KB; old system with 6 test deals: ${db.calls.length} requests, ${(db.bytes / 1024).toFixed(1)} KB`);
  db.calls.length = 0; await readDeal(ctx, 'D-1006'); assert.equal(db.calls.length, 15, 'a long timeline: one more, for pinned and deleted entries');
});

test('the helpers and document names are those of the old system, and the old system waits on these pages', async () => {
  const p = await page(database()); await p.fast(); await p.old(); const { S } = await readBasics({ sb: client(database()), ws: WS, myMemberId: 'me', role: 'owner', access: 'global_admin' }, true), crm = crmOf(S), old = p.w.__CRM;
  for (const k of ['app', 'dl', 'vc', 'stips', 'eq', 'tax', 'pl', 'ds', 'ar', 'bs1', 'bs12', 'other']) assert.equal(C.DOCS[k], old.c.DOCS[k], k);
  assert.equal(JSON.stringify(S.lenders), JSON.stringify(old.S.lenders)); assert.equal(JSON.stringify(S.rules), JSON.stringify(old.S.rules)); assert.equal(crm.h.parseDay('2026-12-05'), old.h.parseDay('2026-12-05')); p.close();
  assert.deepEqual(['/deals', '/deals/D-1', '/dealsx', '/', '/tasks'].map(isFastPage), [true, true, false, false, false]);
});
