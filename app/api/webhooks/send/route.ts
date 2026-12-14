import { NextResponse, type NextRequest } from 'next/server';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createClient } from '@/lib/supabase/server';
import { devNoAuth } from '@/lib/devNoAuth';

// Sends one CRM event to the workspace's webhooks. Signed in, the endpoint list comes from the
// database (never from the browser). Only public https endpoints are called.
const EVENTS = ['lead.created', 'deal.created', 'deal.stage_changed', 'submission.created', 'offer.received', 'deal.funded'];

function privateIp(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function safeUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw); } catch { return 'not a valid address'; }
  if (u.protocol !== 'https:') return 'only https addresses are allowed';
  if (u.username || u.password) return 'addresses with a login are not allowed';
  try {
    const all = await lookup(u.hostname, { all: true });
    if (!all.length || all.some((x) => privateIp(x.address))) return 'private or local addresses are not allowed';
  } catch { return 'address not found'; }
  return null;
}

export async function POST(req: NextRequest) {
  let body: { event?: string; data?: unknown; urls?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request.' }, { status: 400 }); }
  const event = String(body.event || '');
  if (!EVENTS.includes(event)) return NextResponse.json({ error: 'Unknown event.' }, { status: 400 });

  let urls: string[];
  if (devNoAuth()) {
    urls = (Array.isArray(body.urls) ? body.urls : []).map(String);   // TEMPORARY: no login, data is in this browser
  } else {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (sb as any).rpc('webhook_targets', { ev: event });
    if (error) return NextResponse.json({ error: 'Could not read webhooks.' }, { status: 500 });
    urls = (data || []).map((r: { url: string }) => r.url);
  }

  const payload = JSON.stringify({ event, sent_at: new Date().toISOString(), data: body.data ?? {} });
  const results = await Promise.all([...new Set(urls)].slice(0, 20).map(async (url) => {
    const bad = await safeUrl(url);
    if (bad) return { url, ok: false, status: 0, error: bad };
    try {
      const r = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', 'User-Agent': 'FundingCRM-Webhooks/1.0', 'X-CRM-Event': event }, body: payload, signal: AbortSignal.timeout(8000) });
      return { url, ok: r.ok, status: r.status };
    } catch (e) {
      return { url, ok: false, status: 0, error: (e as Error).name === 'TimeoutError' ? 'timed out' : 'could not connect' };
    }
  }));
  return NextResponse.json({ results });
}
