import { checkConnections, fail, ownerContext, WORKSPACE_MAILBOX } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';

export const maxDuration = 60;

// Owner only, READ ONLY: where each submission's status comes from, and whether the Google connections work.
// gmail = confirmed by the lender's own email; sheet = came from the old Google Sheet import; manual = set by hand.
// Nothing is changed or deleted here (user, 12/18: no changes without approval).
export async function GET() {
  try {
    const ctx = await ownerContext();
    const sb = adminClient();
    const subs: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('submissions').select('code, status, sheet_row, extra, deal_id, lender_id').eq('workspace_id', ctx.ws).range(from, from + 999);
      if (error) throw new Error(error.message);
      subs.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const { data: deals } = await sb.from('deals').select('id, code, business').eq('workspace_id', ctx.ws);
    const { data: lenders } = await sb.from('lenders').select('id, name').eq('workspace_id', ctx.ws);
    const dm = new Map((deals || []).map((d: any) => [d.id, d])), lm = new Map((lenders || []).map((l: any) => [l.id, l.name])); // eslint-disable-line @typescript-eslint/no-explicit-any
    const src = (s: any) => (s.extra?.gmailStatus && s.extra.gmailStatus === s.status ? 'gmail' : s.sheet_row != null ? 'sheet' : 'manual'); // eslint-disable-line @typescript-eslint/no-explicit-any
    const count: Record<string, Record<string, number>> = { gmail: {}, sheet: {}, manual: {} };
    const notGmail: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    let sentProof = 0, gmailNews = 0;
    for (const s of subs) {
      const k = src(s); count[k][s.status] = (count[k][s.status] || 0) + 1;
      if (s.extra?.sentProof) sentProof++;
      if (s.extra?.gmailAt) gmailNews++;
      if (k !== 'gmail' && notGmail.length < 3000) { const d: any = dm.get(s.deal_id); notGmail.push({ deal: d?.code, business: d?.business, lender: lm.get(s.lender_id), status: s.status, source: k, gmailSeen: !!s.extra?.gmailAt }); } // eslint-disable-line @typescript-eslint/no-explicit-any
    }
    return Response.json({ mailbox: WORKSPACE_MAILBOX, connections: await checkConnections(sb, ctx.ws), total: subs.length, bySource: count, withSentProof: sentProof, withAnyGmailNews: gmailNews, notGmailConfirmed: notGmail });
  } catch (e) { return fail(e); }
}
