import { fail, google, HttpError, workspaceToken } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { BOOK_ID } from '@/lib/google/fundingBookWrite';
import { canMoney } from '@/lib/crm/access';
import { requireAccess } from '@/lib/crm/serverAccess';

export const maxDuration = 60;

// PSF: the sum of the whole PSF column, and this month's part of it (New York time), from the Funding Book's "2026 Team Funding" tab. Read only.
// Only Global Admin and Accounting get an answer; the check is here on the server, not just on the page.
const TAB = '2026 Team Funding';

export async function GET() {
  try {
    const m = await requireAccess(canMoney, 'PSF is not shown for this login.');
    const admin = adminClient();
    if (!admin) throw new HttpError(503, 'Server key missing.');
    const { token } = await workspaceToken(admin, m.ws);
    const v = await google(token, `https://sheets.googleapis.com/v4/spreadsheets/${BOOK_ID}/values/${encodeURIComponent(`'${TAB}'!A1:Z`)}?valueRenderOption=FORMATTED_VALUE`);
    const rows = (v.values || []) as string[][], head = (rows[0] || []).map((h) => String(h).trim().toUpperCase());
    const cDate = head.indexOf('DATE'), cPsf = head.indexOf('PSF');
    if (cDate < 0 || cPsf < 0) throw new HttpError(502, 'Funding Book: could not find the DATE and PSF columns.');
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()).slice(0, 7);
    let total = 0, monthTotal = 0, withPsf = 0, fundings = 0;
    for (const r of rows.slice(1)) {
      const d = String(r[cDate] || '').trim().match(/^(\d{1,2})[/-]\d{1,2}[/-](\d{2,4})$/);
      if (!d) continue; // only funding rows, so a totals row typed at the bottom is never counted twice
      const psf = parseFloat(String(r[cPsf] || '').replace(/[^0-9.]/g, '')) || 0;
      fundings++; total += psf; if (psf) withPsf++;
      if (`${d[2].length === 2 ? '20' + d[2] : d[2]}-${d[1].padStart(2, '0')}` === month) monthTotal += psf;
    }
    return Response.json({ month, total: Math.round(total * 100) / 100, monthTotal: Math.round(monthTotal * 100) / 100, withPsf, fundings }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (e) { return fail(e); }
}
