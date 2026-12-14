import { NextResponse } from 'next/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@/lib/supabase/server';
import { devNoAuth } from '@/lib/devNoAuth';

// Starting records (lenders and deals copied from the original HTML file) for a brand-new workspace.
// They used to be in the public JavaScript file, readable by anyone. Now only the owner of a workspace
// that has not been set up yet gets them. The file is private and not in Git; without it, a new
// workspace simply starts empty.
const EMPTY = { SHEET_LENDERS: [], IMPORT_DEALS: [], IMPORT_DEALS2: { deals: [], extra: [] }, IMPORT_DEALS3: { deals: [], extra: [] } };

function readSeed() {
  try {
    const text = readFileSync(path.join(process.cwd(), 'data', 'legacy-seed.cjs'), 'utf8');
    const mod = { exports: {} as unknown };
    new Function('module', 'exports', text)(mod, mod.exports);   // our own file, written from the original app
    return mod.exports;
  } catch { return EMPTY; }
}

export async function GET() {
  if (!devNoAuth()) {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const { data: m } = await sb.from('members').select('workspace_id, role').eq('user_id', user.id).eq('active', true).maybeSingle();
    if (!m || m.role !== 'owner') return NextResponse.json({ error: 'Only the owner sets up a workspace.' }, { status: 403 });
    const { data: w } = await sb.from('workspaces').select('initialized_at').eq('id', m.workspace_id).single();
    if (w?.initialized_at) return NextResponse.json(EMPTY, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  return NextResponse.json(readSeed(), { headers: { 'Cache-Control': 'private, no-store' } });
}
