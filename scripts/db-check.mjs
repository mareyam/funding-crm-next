// npm run db:check — confirms the app can reach Supabase and that anonymous visitors see nothing.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  .split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const tables = ['workspaces','members','pipeline_stages','lenders','leads','deals','offers','fundings','documents','tasks','calendar_items'];
let bad = 0;
for (const t of tables) {
  const { data, error } = await sb.from(t).select('*').limit(1);
  const ok = error ? /permission denied/i.test(error.message) : data.length === 0;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${t.padEnd(16)} ${error ? 'blocked: ' + error.message : data.length + ' rows visible'}`);
}
const { error: authErr } = await sb.auth.getSession();
console.log(authErr ? 'FAIL auth ' + authErr.message : 'ok   auth service reachable');
process.exit(bad || authErr ? 1 : 0);
