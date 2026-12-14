// Calls the running app's Google routes as a signed-in owner (cookie made by @supabase/ssr itself).
//   TEST_EMAIL=... TEST_PASSWORD_FILE=/path node --experimental-strip-types tests/integration/google-routes.mts
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createServerClient } from '@supabase/ssr';

const env = Object.fromEntries(readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
let jar: { name: string; value: string }[] = [];
const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => jar, setAll: (l) => { jar = l.map(({ name, value }) => ({ name, value })); } } });
const { error } = await sb.auth.signInWithPassword({ email: process.env.TEST_EMAIL!, password: readFileSync(process.env.TEST_PASSWORD_FILE!, 'utf8').trim() });
if (error) throw error;
const cookie = jar.map((c) => `${c.name}=${c.value}`).join('; ');
const base = 'http://localhost:3000';
const get = (p: string) => fetch(base + p, { headers: { cookie }, redirect: 'manual' });
const post = (p: string, b: unknown) => fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(b), redirect: 'manual' });
const ok = (s: string) => console.log('  ✓', s);

let r = await get('/api/google/status'); const st = await r.json();
assert.equal(r.status, 200); assert.equal(st.configured, false); assert.deepEqual(st.missing, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_KEY']);
assert.equal(st.connection, null); assert.equal(st.sources.length, 2); assert.ok(!JSON.stringify(st).includes('refresh_token'));
ok('status: not configured, names the 3 missing settings, no token in the reply, 2 saved sheets');
r = await get('/api/google/connect');
assert.equal(r.status, 307); assert.match(decodeURIComponent(r.headers.get('location')!), /not set up on the server yet/); ok('Connect without keys explains instead of failing');
if (!process.env.READY) {
  r = await post('/api/google/sheets/import', { sourceId: st.sources[0].id });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /Open the CRM once first/); ok('import refused until the workspace is set up');
} else {
  r = await post('/api/google/sheets/import', { sourceId: st.sources[0].id });
  assert.equal(r.status, 503); assert.match((await r.json()).error, /not set up on the server/); ok('after setup: import says Google keys are missing');
  r = await post('/api/google/gmail/sync', {});
  assert.equal(r.status, 503); ok('after setup: Gmail read says Google keys are missing');
}
r = await post('/api/google/sheets/inspect', { link: 'not a link' });
assert.equal(r.status, 400); assert.match((await r.json()).error, /does not look like a Google Sheets link/); ok('bad link gets a plain-words error');
r = await post('/api/google/sheets/source', { link: 'https://docs.google.com/spreadsheets/d/TESTSHEETsubs0000000000001/edit', sheetName: 'Dec', kind: 'submissions', mapping: { lender: 'Lender', evil: 'x' } });
assert.equal(r.status, 400); assert.match((await r.json()).error, /business name/); ok('saving a sheet without the business column is refused');
r = await get('/google');
assert.equal(r.status, 200); assert.match(await r.text(), /Google Sheets &amp; Gmail/); ok('Google page renders for the owner');
console.log('ROUTES PASSED');
