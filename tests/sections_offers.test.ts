import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlockSubmissions, groupDeals, type SheetRow } from '../lib/google/mapping.ts';
import { parseOfferText } from '../lib/google/offers.ts';

const H = ['DATE', 'DEAL:', 'LENDER', 'APPROVED', 'DECLINED'];
const row = (n: number, v: string[]): SheetRow => ({ row: n, cells: Object.fromEntries(H.map((h, i) => [h, v[i] ?? ''])) });

test('closed sections of the submission sheet move deals to the matching stage', () => {
  const rows = [
    row(2, ['12-01-2026', 'ACME LLC', 'MANTIS', '', '']),
    row(3, ['Patrick', '', 'KICK', '', '']),
    row(4, ['', 'KILLED IN FINALS']),
    row(5, ['12-02-2026', 'J&E Q TRANSPORTATION LLC', 'MANTIS', '', 'declined']),
    row(6, ['', 'OFFER NOT ACCEPTED']),
    row(7, ['12-03-2026', 'LOVE STORY WEDDINGS LLC', 'CFG', 'APPROVED 12-03-26 — $20,000 / 60 daily x $450', '']),
    row(8, ['NOT APPROVED']),
    row(9, ['12-04-2026', 'LOVE STORY WEDDINGS LLC', 'GENUINE', '', 'declined']),
    row(10, ['12-04-2026', 'MAMMAS CAFE', 'GENUINE', '', 'declined']),
  ];
  const { ok, errors } = parseBlockSubmissions(rows);
  assert.equal(errors.length, 0);
  const by = Object.fromEntries(groupDeals(ok).map((g) => [g.business, g]));
  assert.equal(by['ACME LLC'].closed, null);
  assert.equal(by['J&E Q TRANSPORTATION LLC'].stage, 'KIF');
  assert.equal(by['LOVE STORY WEDDINGS LLC'].stage, 'ONA');   // offer not accepted beats not approved
  assert.equal(by['MAMMAS CAFE'].stage, 'NAP');
  assert.ok(!ok.some((r) => r.source === 'KILLED IN FINALS'));  // headings are not read as a lead source
  assert.match(ok.find((r) => r.business === 'LOVE STORY WEDDINGS LLC' && r.lender === 'CFG')!.offerText!, /\$20,000/);
});

test('a revised offer wins over the first one', () => {
  const o = parseOfferText(`PRE-APPROVED 12-08-26 (Mantis)\n• $25,000\n• 93 daily x $399\n• Payback $36,750 (factor 1.47)\nREVISED PRE-APPROVAL 12-11-26 — $25,000 / $36,750 payback; option 1 $399 daily x 93; option 2 $1,750 weekly x 21.`)!;
  assert.deepEqual([o.amount, o.payments, o.frequency, o.payment], [25000, 21, 'Weekly', 1750]);
  const c = parseOfferText('OFFER 12-14-26 — $10,000, 30 days; payment, payback and fees not specified.')!;
  assert.deepEqual([c.amount, c.payments, c.frequency], [10000, 30, 'Daily']);
  assert.equal(parseOfferText('SUBMITTED 12-02-26 — awaiting decision'), null);
});
