// Integration check against the real Supabase database, signed in as a real owner (RLS applies).
// Google itself is replaced by fixed sheet cells and a fake Gmail API, so no Google keys are needed.
//   TEST_EMAIL=... TEST_PASSWORD_FILE=/path node --experimental-strip-types tests/integration/google-db.mts
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { runImport, type Source } from '../../lib/google/importer.ts';
import { syncGmail } from '../../lib/google/gmail.ts';

const env = Object.fromEntries(readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: process.env.TEST_EMAIL!, password: readFileSync(process.env.TEST_PASSWORD_FILE!, 'utf8').trim() });
if (authErr) throw authErr;
const { data: me } = await sb.from('members').select('id, workspace_id, role').eq('user_id', auth.user!.id).single();
const ws = me!.workspace_id, memberId = me!.id;
console.log('signed in as', me!.role);
const ok = (label: string) => console.log('  ✓', label);

// --- lenders sheet ---
const lsrc = (await sb.from('sheet_sources').insert({ workspace_id: ws, spreadsheet_id: 'TESTSHEETlenders0000000001', spreadsheet_title: 'LENDER CRITERIA test', sheet_name: 'Lenders', kind: 'lenders', header_row: 1,
  mapping: { name: 'Lender', products: 'Products', minFico: 'Min FICO', noStates: 'Restricted States', email: 'Email' } }).select('*').single()).data as Source;
const lgrid = [['Lender', 'Products', 'Min FICO', 'Restricted States', 'Email'], ['Test Capital', 'MCA, LOC', '550', 'CA', 'subs@testcap.example'], ['Second Funding', 'Term', '600', '', '']];
let r = await runImport(sb, ws, memberId, lsrc, lgrid);
assert.equal(r.lendersCreated, 2); assert.equal(r.errors.length, 0); ok('lenders: 2 created');
const tc = (await sb.from('lenders').select('*').eq('workspace_id', ws).eq('name', 'Test Capital').single()).data!;
assert.equal(tc.min_fico, 550); assert.deepEqual(tc.excluded_states, ['CA']); assert.deepEqual(tc.products, ['MCA', 'Line of Credit']); ok('lender criteria saved in the right columns');
r = await runImport(sb, ws, memberId, lsrc, lgrid);
assert.equal(r.skipped, 2); assert.equal(r.created + r.updated, 0); ok('re-import of unchanged lenders: all skipped');

// --- submissions sheet ---
const ssrc = (await sb.from('sheet_sources').insert({ workspace_id: ws, spreadsheet_id: 'TESTSHEETsubs0000000000001', spreadsheet_title: 'SUBMISSION PAGE test', sheet_name: 'Dec', kind: 'submissions', header_row: 1,
  mapping: { business: 'Business', lender: 'Lender', status: 'Status', note: 'Notes', amount: 'Amount', contactEmail: 'Email', date: 'Date' } }).select('*').single()).data as Source;
const grid = [
  ['Business', 'Lender', 'Status', 'Notes', 'Amount', 'Email', 'Date'],
  ['Joe’s Pizza LLC', 'Test Capital', 'pending', '', '$30,000', 'joe@pizza.example', '12/01/2026'],
  ['JOES PIZZA', 'New Lender Co', 'declined', 'positions', '', '', '12/02/2026'],
  ['Acme Roofing', '', '', '', '50k', 'ops@acme.example', ''],
  ['', 'Nobody', 'Approved', '', '', '', ''],
];
r = await runImport(sb, ws, memberId, ssrc, grid);
assert.equal(r.dealsCreated, 2); assert.equal(r.errors.length, 1); assert.equal(r.errors[0].row, 5); ok('submissions: 2 deals created, blank business reported as row 5');
const joe = (await sb.from('deals').select('*').eq('workspace_id', ws).eq('business', 'Joe’s Pizza LLC').single()).data!;
assert.equal(joe.amount, 30000); assert.equal(joe.contact_email, 'joe@pizza.example'); assert.match(joe.code, /^D-\d{4}$/);
const subs = (await sb.from('submissions').select('status, sheet_row, lenders(name)').eq('deal_id', joe.id).order('sheet_row')).data as any[];
assert.deepEqual(subs.map((s) => [s.sheet_row, s.status, s.lenders.name]), [[2, 'In review', 'Test Capital'], [3, 'Declined', 'New Lender Co']]);
ok(`deal ${joe.code} has 2 submissions; unknown lender "New Lender Co" was added`);

// someone edits the deal in the CRM, then the sheet changes
await sb.from('deals').update({ amount: 45000 }).eq('id', joe.id);
grid[1][2] = 'Approved'; grid[1][3] = 'offer 25k';
r = await runImport(sb, ws, memberId, ssrc, grid);
assert.equal(r.skipped, 2); assert.equal(r.updated, 1); assert.equal(r.dealsCreated, 0); ok('re-import: 1 changed row updated, 2 unchanged skipped, no duplicate deals');
const joe2 = (await sb.from('deals').select('amount').eq('id', joe.id).single()).data!;
assert.equal(joe2.amount, 45000); ok('amount typed in the CRM was not overwritten by the sheet');
const sub2 = (await sb.from('submissions').select('status, note').eq('deal_id', joe.id).eq('sheet_row', 2).single()).data!;
assert.deepEqual(sub2, { status: 'Approved', note: 'offer 25k' }); ok('changed submission row updated in place');
const subCount = (await sb.from('submissions').select('id', { count: 'exact', head: true }).eq('deal_id', joe.id)).count;
assert.equal(subCount, 2); ok('still exactly 2 submissions (no duplicates)');

// --- Gmail with a fake Gmail API ---
const msgs: Record<string, any> = {
  m1: { id: 'm1', threadId: 't1', internalDate: String(Date.now() - 3600e3), snippet: 'Here are my statements', payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Joe <joe@pizza.example>' }, { name: 'To', value: 'owner@broker.example' }, { name: 'Subject', value: 'Bank statements' }] } },
  m2: { id: 'm2', threadId: 't2', internalDate: String(Date.now() - 1800e3), snippet: 'Following up', payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'owner@broker.example' }, { name: 'To', value: 'ops@acme.example' }, { name: 'Subject', value: 'Your application' }] } },
  m3: { id: 'm3', threadId: 't3', internalDate: String(Date.now() - 900e3), snippet: 'see attached', payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'New Merchant <new@unknown.example>' }, { name: 'To', value: 'owner@broker.example' }, { name: 'Subject', value: 'Application docs' }] } },
  m4: { id: 'm4', threadId: 't4', internalDate: String(Date.now() - 600e3), snippet: 'newsletter', payload: { mimeType: 'text/html', headers: [{ name: 'From', value: 'news@spam.example' }, { name: 'To', value: 'owner@broker.example' }, { name: 'Subject', value: 'Deals!' }] } },
};
const realFetch = globalThis.fetch;
const calls: string[] = [];
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url);
  if (!u.startsWith('https://gmail.googleapis.com/')) return realFetch(url, init);
  calls.push((init?.method || 'GET') + ' ' + u.replace(/\?.*/, ''));
  const body = u.includes('/messages?') ? { messages: Object.keys(msgs).map((id) => ({ id })) } : msgs[u.match(/messages\/(\w+)/)![1]];
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

let g = await syncGmail(sb, ws, 'fake-token', 'owner@broker.example', Date.now() - 864e5);
assert.equal(g.checked, 4); assert.equal(g.errors.length, 0, g.errors.join('; '));
assert.equal(g.saved, 2); assert.equal(g.toIntake, 1); ok('Gmail: 4 checked, 2 saved to deals, 1 unknown sender with attachment sent to Intake, newsletter ignored');
assert.ok(calls.every((c) => c.startsWith('GET ')), 'only GET requests to Gmail'); ok('Gmail was only read (GET requests only)');
const acts = (await sb.from('activities').select('body, extra, deal_id').eq('workspace_id', ws).eq('kind', 'Email').order('occurred_at')).data as any[];
assert.equal(acts[0].deal_id, joe.id); assert.match(acts[0].body, /^Email from Joe: Bank statements/); assert.equal(acts[1].extra.gmail.direction, 'out');
ok('emails are on the right deals, in and out');
g = await syncGmail(sb, ws, 'fake-token', 'owner@broker.example', Date.now() - 864e5);
assert.equal(g.saved, 0); assert.equal(g.alreadySaved, 2); assert.equal(g.toIntake, 0); ok('second Gmail read saved nothing new (no duplicates)');
const intake = (await sb.from('intake_items').select('from_email, status, gmail_message_id').eq('workspace_id', ws)).data as any[];
assert.deepEqual(intake.map((i) => [i.from_email, i.status, i.gmail_message_id]), [['new@unknown.example', 'Needs association', 'm3']]); ok('Intake item waiting to be filed');
globalThis.fetch = realFetch;

console.log('ALL PASSED');
