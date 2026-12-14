// Proves lib/crm/calc.ts gives the same answers as the original app. The original functions are cut
// straight out of public/legacy/crm-engine.js (a copy of the original index.html code) and run in a
// sandbox on the same data as the new functions: hundreds of generated deals, lenders and dates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as C from '../lib/crm/calc.ts';

// values from the sandbox are a different JS realm; compare as plain data
const same = (a: unknown, b: unknown, msg?: string) => assert.deepEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)), msg);

const SRC = readFileSync(new URL('../public/legacy/crm-engine.js', import.meta.url), 'utf8');
const grab = (start: string, end: string) => {
  const i = SRC.indexOf(start); if (i < 0) throw new Error('original code not found: ' + start);
  if (SRC.indexOf(start, i + 1) >= 0) throw new Error('original code found twice: ' + start);
  const j = SRC.indexOf(end, i); if (j < 0) throw new Error('end not found for ' + start);
  return SRC.slice(i, j + end.length);
};
const ORIGINAL = [
  grab('const money=n=>', ';'), grab('const short=n=>', '};'), grab('const rng=l=>', "'Any'"), grab('const lstg=l=>', '||99'),
  grab('const posTxt=l=>', "' open positions')"), grab('const startDay=t=>', '};'), grab('const parseDay=s=>', '};'), grab('const docsFor=p=>', ':b};'),
  grab('const stage=id=>', ';'), grab('const sIdx=id=>', ';'), grab('const open=d=>', ';'), grab('const need=d=>', ';'), grab('const missing=d=>', ';'),
  grab('const last=d=>', ';'), grab('const stalled=d=>', ';'), grab('const PAPER=', "7+ D']];"), grab('function paper(d)', 'on file)\')}}'),
  grab('function fit(d,l)', 'ok:pass===c.length}}'), grab('const matches=d=>', 'b.l.points-a.l.points);'),
  grab('const bestOffer=d=>', '[0];'), grab('const estComm=d=>', '/100)};'),
  grab('function rval(f,d)', '+x[f]||0}'), grab('function ruleHit(r,d)', 'return false}'), grab('function preScreen(d)', "'b-bad'}[v]}}"),
].join('\n');

// A small deterministic random generator so failures can be reproduced.
function rand(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
const PRODUCTS = ['MCA', 'Line of Credit', 'Term Loan', 'Equipment Financing', 'SBA Loan', 'Invoice Factoring', 'Custom Product'];
const STAGES = [['NEW', 'open', .05], ['CON', 'open', .1], ['APP', 'open', .2], ['DOC', 'open', .25], ['RDY', 'open', .35], ['SUB', 'open', .45], ['REV', 'open', .5],
  ['OFR', 'open', .7], ['ACC', 'open', .9], ['FND', 'won', 1], ['DEC', 'lost', 0], ['WDR', 'lost', 0]].map(([id, type, prob]) => ({ id, name: id + ' name', type, prob }));
const DOCS = ['app', 'bs1', 'bs2', 'bs3', 'dl', 'vc', 'tax', 'pl', 'ds', 'eq', 'ar'];
const IND = ['Restaurant', 'Trucking', 'Construction', 'Retail', 'Cannabis'];
const STATES = ['NY', 'CA', 'TX', 'FL', 'NJ'];

function makeState(seed: number, now: number) {
  const r = rand(seed), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)], maybe = <T,>(v: T, p = 0.8) => (r() < p ? v : null);
  const team = [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }];
  const lenders = Array.from({ length: 40 }, (_, i) => ({
    id: 'LN' + i, name: 'Lender ' + i, products: PRODUCTS.filter(() => r() < 0.5), minAmt: maybe(Math.round(r() * 50) * 1000, 0.7), maxAmt: maybe(Math.round(r() * 500) * 1000, 0.6),
    minRev: Math.round(r() * 60) * 1000, minFico: pick([0, 500, 550, 600, 650, 700]), minTib: pick([0, 3, 6, 12, 24]), maxPos: pick([1, 2, 3, 5, 99]),
    minPos: maybe(pick([0, 1, 2]), 0.3), noInd: IND.filter(() => r() < 0.2), noStates: STATES.filter(() => r() < 0.15), maxNsf: pick([null, '', 0, 3, 5, 10, undefined]),
    minAdb: maybe(pick([0, 1000, 5000]), 0.4), minDeposits: maybe(pick([0, 3, 5]), 0.3), tiers: r() < 0.4 ? ['A', 'B', 'C', 'D'].filter(() => r() < 0.5) : undefined,
    points: Math.round(r() * 10), stage: maybe(pick([1, 2, 3]), 0.5), active: r() < 0.9 ? undefined : false,
  }));
  const deals = Array.from({ length: 150 }, (_, i) => {
    const product = pick(PRODUCTS), funded = r() < 0.2;
    const offers = Array.from({ length: Math.floor(r() * 4) }, () => ({ lender: pick(lenders).id, amount: Math.round(r() * 200) * 500, points: Math.round(r() * 12 * 10) / 10, status: pick(['Pending', 'Pending', 'Declined', 'Accepted']) }));
    const amt = Math.round(r() * 300) * 1000;
    return {
      id: 'D-' + (1001 + i), business: 'Biz ' + i, product, amount: amt, industry: pick(IND), state: pick(STATES), stage: funded ? 'FND' : pick(STAGES).id, owner: pick(team).id,
      created: now - Math.floor(r() * 120) * C.DAY, source: pick(['Website', 'Referral partner', 'Google Ads']),
      fin: r() < 0.1 ? undefined : { revenue: maybe(Math.round(r() * 120) * 1000), adb: maybe(Math.round(r() * 20) * 500), deposits: maybe(Math.floor(r() * 30)), nsf: maybe(Math.floor(r() * 10)),
        fico: maybe(450 + Math.floor(r() * 400)), tib: maybe(Math.floor(r() * 120)), positions: maybe(Math.floor(r() * 6)) },
      docs: Object.fromEntries(DOCS.filter(() => r() < 0.6).map((k) => [k, true])),
      offers, act: r() < 0.3 ? [] : [{ t: now - Math.floor(r() * 10 * 24) * 3600e3 }],
      funding: funded ? { lender: pick(lenders).id, amount: amt, date: now - Math.floor(r() * 400) * C.DAY, points: 8, commission: Math.round(amt * 8 / 100), paid: r() < 0.5, clawback: r() < 0.1 ? { t: now } : undefined } : null,
      subs: [],
    };
  });
  return { deals, lenders, team, stages: STAGES, leads: Array.from({ length: 30 }, () => ({ created: now - Math.floor(r() * 5) * C.DAY })),
    tasks: Array.from({ length: 30 }, () => ({ done: r() < 0.3, due: new Date(now + (Math.floor(r() * 20) - 10) * C.DAY).toISOString().slice(0, 10) })),
    settings: { defPoints: pick([5, 6, undefined]), partnerSplit: 30, clawDays: 90 }, pdocs: r() < 0.5 ? { 'Custom Product': ['app', 'bs1', 'tax'] } : undefined };
}

function original(S: unknown, now: number) {
  const ctx: Record<string, unknown> = { S, DAY: C.DAY, Date: class extends Date { static now() { return now; } } };
  vm.createContext(ctx);
  vm.runInContext(ORIGINAL + '\n;globalThis.O={money,short,docsFor,stage,sIdx,open,missing,stalled,paper,fit,matches,bestOffer,estComm,ruleHit,preScreen};', ctx);
  return ctx.O as any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

test('the original code was found and loads', () => {
  const O = original({ stages: [], settings: {}, lenders: [], deals: [] }, Date.now());
  assert.equal(typeof O.fit, 'function');
  assert.equal(O.money(1234.5), C.money(1234.5));
});

for (const seed of [1, 2, 3, 42, 2026]) {
  test(`same answers as the original on generated data (seed ${seed})`, () => {
    const now = new Date(2026, 11, 12, 15).getTime() + seed * 7 * C.DAY;
    const S = makeState(seed, now) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const O = original(S, now);
    let checks = 0;
    for (const v of [0, 999, 9999, 10000, 15400, 999999, 1e6, 2.5e6, -5, 'x']) { assert.equal(C.short(v), O.short(v)); assert.equal(C.money(v), O.money(v)); }
    for (const p of PRODUCTS) same(C.docsFor(S, p), O.docsFor(p));
    for (const d of S.deals) {
      same(C.paper(d), O.paper(d), `paper ${d.id}`);
      same(C.missing(S, d), O.missing(d), `missing ${d.id}`);
      assert.equal(C.stalled(S, d, now), O.stalled(d), `stalled ${d.id}`);
      assert.equal(C.isOpen(S, d), O.open(d));
      same(C.bestOffer(d), O.bestOffer(d), `bestOffer ${d.id}`);
      assert.equal(C.estComm(S, d), O.estComm(d), `estComm ${d.id}`);
      for (const l of S.lenders) { same(C.fit(d, l), O.fit(d, l), `fit ${d.id} x ${l.id}`); checks++; }
      same(C.matches(S, d).map((m) => [m.l.id, m.f.score]), O.matches(d).map((m: any) => [m.l.id, m.f.score]), `ranking ${d.id}`); // eslint-disable-line @typescript-eslint/no-explicit-any
    }
    assert.ok(checks >= 6000);
  });
}

test('dashboard figures use the original formulas', () => {
  const now = new Date(2026, 11, 12, 15).getTime();
  const S = makeState(7, now) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const O = original(S, now);
  const od = S.deals.filter(O.open);
  const f = C.homeFigures(S, now);
  assert.equal(f.pipeline, od.reduce((a: number, d: any) => a + d.amount, 0)); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(f.weightedCommission, od.reduce((a: number, d: any) => a + O.estComm(d) * O.stage(d.stage).prob, 0)); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(f.stalled, od.filter(O.stalled).length);
  assert.equal(f.missingDocsDeals, od.filter((d: any) => O.missing(d).length && O.sIdx(d.stage) >= O.sIdx('APP')).length); // eslint-disable-line @typescript-eslint/no-explicit-any
  const c = C.commissionFigures(S, now);
  assert.equal(c.pipelineEstimate, f.weightedCommission);
  for (const row of c.byDeal) assert.equal(row.net, row.gross - row.split);
});

test('commission formula: amount x points / 100, rounded', () => {
  assert.equal(C.commission(13000, 12), 1560);   // the example used when the database was set up
  assert.equal(C.commission(25000, 7.5), 1875);
  assert.equal(C.commission(10001, 3.3), 330);
});

test('eligibility pre-screen gives the same results as the original', () => {
  const now = new Date(2026, 11, 12, 15).getTime();
  const r = rand(99), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  for (const seed of [3, 11, 19]) {
    const S = makeState(seed, now) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    S.rules = Array.from({ length: 40 }, (_, i) => {
      const field = pick(Object.keys(C.RFIELDS)), op = pick(C.OPS);
      const value = field === 'industry' ? pick(['Construction', 'Trucking, Retail', 'Restaurant']) : field === 'state' ? pick(['CA', 'NY, FL', 'TX']) : String(pick([0, 1, 2, 3, 550, 600, 6, 12, 10000, 50000]));
      return { id: 'r' + i, on: r() < 0.85, name: 'Rule ' + i, product: pick(['All products', ...PRODUCTS]), field, op, value, then: pick(C.THEN) };
    });
    const O = original(S, now);
    for (const d of S.deals) {
      for (const rule of S.rules) assert.equal(C.ruleHit(rule, d), O.ruleHit(rule, d), `rule ${rule.id} on ${d.id}`);
      const a = C.preScreen(S, d), b = O.preScreen(d);
      same({ ...a, hits: a.hits.map((h: any) => h.id) }, { ...b, hits: b.hits.map((h: any) => h.id) }, `preScreen ${d.id}`); // eslint-disable-line @typescript-eslint/no-explicit-any
    }
  }
});
