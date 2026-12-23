/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { bookAfter } from '@/lib/google/fundingBookAfter';

export const maxDuration = 120;

// Edit a funding by hand (owners only). Runs edit_funding() in the database as the logged-in user: the database
// checks the owner role, saves only the fields sent, works out the renewal date again, marks the funding as a
// manual entry (so the Funding Book sync never overwrites it) and writes what changed to the deal history.
const FIELDS = ['lender', 'amount', 'points', 'psf', 'date', 'term_count', 'term_unit', 'freq', 'type', 'paid', 'rep'];
export async function POST(req: Request) {
  try {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const b = await req.json().catch(() => ({}));
    const code = String(b.code || '');
    if (!code) return Response.json({ error: 'Which funding?' }, { status: 400 });
    const p: Record<string, unknown> = {};
    for (const k of FIELDS) if (b.changes && k in b.changes) p[k] = b.changes[k];
    if (p.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.date))) return Response.json({ error: 'Pick the funded date.' }, { status: 400 });
    const { data, error } = await (sb as any).rpc('edit_funding', { p_code: code, p });
    if (error) return Response.json({ error: error.message }, { status: error.code === '42501' ? 403 : 400 });
    bookAfter(user.id); // the same change goes to the Funding Book row
    return Response.json(data);
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
