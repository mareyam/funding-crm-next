/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';
import { bookAfter } from '@/lib/google/fundingBookAfter';

export const maxDuration = 120;

// Mark Funded. Runs mark_funded() in the database as the logged-in user: the database checks that
// this person may mark deals funded (members.can_fund), saves the funding, moves the deal to Funded,
// locks the stage, adds the Renewals tag for renewals, works out the renewal date and logs who did it.
// Then, in the background, a PSF email that came before is matched and the funding is written to the Funding Book (Google Sheet).
export async function POST(req: Request) {
  try {
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Please log in again.' }, { status: 401 });
    const b = await req.json().catch(() => ({}));
    const date = String(b.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'Pick the funded date.' }, { status: 400 });
    const { data, error } = await (sb as any).rpc('mark_funded', {
      p_deal: String(b.deal || ''), p_lender: String(b.lender || ''), p_amount: Number(b.amount), p_funded: date,
      p_points: Number(b.points), p_term_count: Math.round(Number(b.termCount)), p_term_unit: String(b.termUnit || ''),
      p_freq: String(b.freq || ''), p_type: String(b.type || ''), p_rep: b.rep ? String(b.rep).slice(0, 90) : null,
      p_psf: b.psf === undefined || b.psf === null || b.psf === '' ? null : Number(b.psf),
    });
    if (error) return Response.json({ error: error.message }, { status: error.code === '42501' ? 403 : 400 });
    bookAfter(user.id, String(b.deal || ''));
    return Response.json(data);
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
