// Unit tests for the Google Sheets + Gmail logic that does not need Google: run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { autoMap, businessKey, date, groupDeals, num, parseLenders, parseSubmissions, product, subStatus, toRows } from '../lib/google/mapping.ts';
import { activityText, addresses, buildIndex, displayName, matchMail } from '../lib/google/match.ts';
import { decrypt, encrypt } from '../lib/google/crypto.ts';

test('token encryption round-trips and detects tampering', () => {
  const key = randomBytes(32);
  const box = encrypt('1//refresh-token', key);
  assert.notEqual(box, '1//refresh-token');
  assert.equal(decrypt(box, key), '1//refresh-token');
  assert.notEqual(encrypt('same', key), encrypt('same', key)); // fresh IV each time
  const parts = box.split('.'); parts[3] = Buffer.from('x' + parts[3]).toString('base64');
  assert.throws(() => decrypt(parts.join('.'), key));
  assert.throws(() => decrypt(box, randomBytes(32)));
});

test('numbers, dates, statuses and products parse like a person would read them', () => {
  assert.equal(num('$25,000'), 25000); assert.equal(num('25k'), 25000); assert.equal(num('1.2M'), 1200000);
  assert.equal(num(''), null); assert.equal(num('n/a'), null);
  assert.equal(new Date(date('12/03/2026')!).getDate(), 3);
  assert.equal(new Date(date('2026-12-03')!).getMonth(), 11);
  assert.equal(new Date(date('12-3-26')!).getFullYear(), 2026);
  assert.equal(date('soon'), null);
  assert.equal(subStatus('DECLINED - too many positions'), 'Declined');
  assert.equal(subStatus('Approved 25k'), 'Approved');
  assert.equal(subStatus('pending stips'), 'In review');
  assert.equal(subStatus(''), 'Submitted');
  assert.equal(product('LOC'), 'Line of Credit'); assert.equal(product('mca'), 'MCA'); assert.equal(product('???'), null);
  assert.equal(businessKey('The Joe’s Pizza, LLC'), businessKey("JOES PIZZA INC"));
});

const GRID = [
  ['SUBMISSION PAGE 2026'],
  ['Business Name', 'Lender', 'Status', 'Notes', 'Date', 'Amount', 'Agent', 'Email', 'FICO'],
  ['Joe’s Pizza LLC', 'Kapitus', 'Approved', 'offer 25k', '12/01/2026', '$30,000', 'Patrick', 'JOE@PIZZA.COM', '640'],
  ['', '', '', '', '', '', '', '', ''],
  ['JOES PIZZA', 'Fundbox', 'declined', 'positions', '12/02/2026', '', '', '', ''],
  ['Acme Roofing', 'Kapitus', 'pending', '', '12/05/2026', '50k', 'Alex', '', '1200'],
  ['', 'Orphan Lender', 'Approved', '', '', '', '', '', ''],
];

test('header row is found and columns are auto-matched', () => {
  const { headers, rows } = toRows(GRID, 2);
  assert.equal(rows.length, 4);                       // blank row skipped
  assert.equal(rows[0].row, 3);                       // real sheet row numbers
  const m = autoMap('submissions', headers);
  assert.equal(m.business, 'Business Name'); assert.equal(m.lender, 'Lender'); assert.equal(m.status, 'Status');
  assert.equal(m.contactEmail, 'Email'); assert.equal(m.fico, 'FICO'); assert.equal(m.date, 'Date');
});

test('submission rows become one deal per business, with errors reported', () => {
  const { headers, rows } = toRows(GRID, 2);
  const { ok, errors } = parseSubmissions(rows, autoMap('submissions', headers));
  assert.deepEqual(errors, [{ row: 7, error: 'No business name' }]);
  assert.equal(ok[0].contact.email, 'joe@pizza.com');
  assert.equal(ok[2].fico, null);                     // 1200 is not a FICO
  const deals = groupDeals(ok);
  assert.equal(deals.length, 2);
  const joe = deals.find((d) => d.business.startsWith('Joe'))!;
  assert.equal(joe.rows.length, 2); assert.equal(joe.stage, 'OFR'); assert.equal(joe.amount, 30000); assert.equal(joe.agent, 'Patrick');
  assert.equal(deals.find((d) => d.business === 'Acme Roofing')!.stage, 'SUB');
  // same content -> same hash (so re-imports skip it); changed content -> new hash
  const again = parseSubmissions(rows, autoMap('submissions', headers)).ok;
  assert.equal(again[0].hash, ok[0].hash);
  const edited = toRows(GRID.map((r, i) => (i === 2 ? [...r.slice(0, 2), 'Declined', ...r.slice(3)] : r)), 2);
  assert.notEqual(parseSubmissions(edited.rows, autoMap('submissions', headers)).ok[0].hash, ok[0].hash);
});

test('a missing business column is a clear error, not a crash', () => {
  const { rows } = toRows(GRID, 2);
  assert.match(parseSubmissions(rows, {}).errors[0].error, /business name/);
});

test('lender criteria rows map to the original field names', () => {
  const grid = [
    ['Lender', 'Products', 'Min FICO', 'Min Revenue', 'Max Positions', 'Restricted States', 'Submission Email', 'Active'],
    ['Kapitus', 'MCA, LOC', '550', '$15k', '3', 'CA, ny, xx', 'subs@example.com', 'yes'],
    ['kapitus', 'MCA', '600', '', '', '', '', ''],
    ['Fundbox', 'Term', '', '', '', '', '', 'no'],
  ];
  const { headers, rows } = toRows(grid, 1);
  const m = autoMap('lenders', headers);
  assert.equal(m.minFico, 'Min FICO'); assert.equal(m.noStates, 'Restricted States'); assert.equal(m.email, 'Submission Email');
  const { ok, errors } = parseLenders(rows, m);
  assert.equal(ok.length, 2); assert.equal(errors.length, 1);  // duplicate name reported
  assert.deepEqual(ok[0].fields.products, ['MCA', 'Line of Credit']);
  assert.equal(ok[0].fields.minFico, 550); assert.equal(ok[0].fields.minRev, 15000); assert.equal(ok[0].fields.maxPos, 3);
  assert.deepEqual(ok[0].fields.noStates, ['CA', 'NY']);
  assert.equal(ok[0].fields.active, true); assert.equal(ok[1].fields.active, false);
  assert.equal('minFico' in ok[1].fields, false);          // blank cells do not wipe CRM values
});

test('emails match leads and deals by contact address, in both directions', () => {
  assert.deepEqual(addresses('"Joe P" <Joe@Pizza.com>, bob@x.io'), ['joe@pizza.com', 'bob@x.io']);
  assert.equal(displayName('"Joe P" <joe@pizza.com>'), 'Joe P');
  const idx = buildIndex([
    { kind: 'deal', id: 'd1', code: 'D-1001', email: 'Joe@Pizza.com' },
    { kind: 'lead', id: 'l1', code: 'L-1', email: 'joe@pizza.com' },
    { kind: 'deal', id: 'd2', code: 'D-1002', email: '' },
  ]);
  const base = { id: 'm1', threadId: 't1', cc: '', subject: 'Bank statements', date: 0, snippet: 'attached', multipart: true };
  const inbound = matchMail({ ...base, from: 'Joe <joe@pizza.com>', to: 'me@broker.com' }, 'me@broker.com', idx);
  assert.equal(inbound.direction, 'in'); assert.equal(inbound.hits.length, 2);
  const outbound = matchMail({ ...base, from: 'me@broker.com', to: 'someone@else.com', cc: 'JOE@pizza.com' }, 'ME@broker.com', idx);
  assert.equal(outbound.direction, 'out'); assert.deepEqual(outbound.hits.map((h) => h.code).sort(), ['D-1001', 'L-1']);
  const stranger = matchMail({ ...base, from: 'spam@x.com', to: 'me@broker.com' }, 'me@broker.com', idx);
  assert.equal(stranger.hits.length, 0);
  assert.equal(activityText({ ...base, from: 'Joe <joe@pizza.com>', to: '' }, 'in', 'joe@pizza.com'), 'Email from Joe: Bank statements\nattached');
});
