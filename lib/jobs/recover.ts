/* eslint-disable @typescript-eslint/no-explicit-any */
// Recovery for sends and drafts that a stopped job left half-done. Gmail itself is the judge, so an email is
// never sent twice and never lost. No '@/' imports here, so the tests can load this file directly.

export const STUCK_MS = 10 * 60_000;
type Found = { id: string; threadId?: string } | null;

/**
 * Nurture emails left "sending" for 10+ minutes (the job stopped during or right after the send):
 * found in Gmail Sent → marked sent; not there → back to approved, so it goes out exactly once.
 * If Gmail cannot be asked right now, the email stays "sending" and is checked again next run.
 */
export async function recoverSending(sb: any, ws: string, findSent: (to: string, subject: string, afterMs: number) => Promise<Found>) {
  const out = { checked: 0, markedSent: 0, requeued: 0, errors: [] as string[] };
  const { data: stuck } = await sb.from('nurture_emails').select('*').eq('workspace_id', ws).eq('status', 'sending')
    .lt('updated_at', new Date(Date.now() - STUCK_MS).toISOString()).limit(50);
  for (const e of (stuck || []) as any[]) {
    out.checked++;
    try {
      const { data: m } = await sb.from('nurture_merchants').select('id, email').eq('id', e.merchant_id).maybeSingle();
      if (!m?.email) { await sb.from('nurture_emails').update({ status: 'failed', error: 'Stopped while sending and the merchant has no email' }).eq('id', e.id).eq('status', 'sending'); continue; }
      const hit = await findSent(m.email, e.subject, Date.parse(e.updated_at) - 2 * 60_000);
      if (hit) {
        const at = new Date().toISOString();
        await sb.from('nurture_emails').update({ status: 'sent', gmail_message_id: hit.id, gmail_thread_id: hit.threadId ?? null, sent_at: at, error: null }).eq('id', e.id).eq('status', 'sending');
        await sb.from('nurture_events').upsert({ workspace_id: ws, merchant_id: m.id, gmail_message_id: hit.id, gmail_thread_id: hit.threadId ?? null, direction: 'out', subject: e.subject, body: e.body, occurred_at: at },
          { onConflict: 'workspace_id,gmail_message_id', ignoreDuplicates: true });
        await sb.from('nurture_merchants').update({ last_contact_at: at }).eq('id', m.id);
        out.markedSent++;
      } else {
        await sb.from('nurture_emails').update({ status: 'approved', error: 'A run stopped while sending; not in Gmail Sent, so it will be sent again' }).eq('id', e.id).eq('status', 'sending');
        out.requeued++;
      }
    } catch (err) { out.errors.push(`${e.subject}: ${(err as Error).message}`); } // Gmail not reachable: stays "sending", checked next run
  }
  return out;
}

/**
 * Lender document replies left "drafting" for 10+ minutes: a draft already in the lender's thread → marked
 * replied (and its task closed); no draft → back to open, so the next run writes it once.
 */
export async function recoverDrafting(sb: any, ws: string, findDraft: (threadId: string, afterMs: number) => Promise<Found>) {
  const out = { checked: 0, markedReplied: 0, reopened: 0, errors: [] as string[] };
  const { data: stuck } = await sb.from('stip_requests').select('*').eq('workspace_id', ws).eq('status', 'drafting')
    .lt('drafting_at', new Date(Date.now() - STUCK_MS).toISOString()).limit(50);
  for (const s of (stuck || []) as any[]) {
    out.checked++;
    try {
      const hit = s.gmail_thread_id ? await findDraft(s.gmail_thread_id, Date.parse(s.drafting_at) - 2 * 60_000) : null;
      if (hit) {
        const at = new Date().toISOString();
        await sb.from('stip_requests').update({ status: 'replied', closed_at: at }).eq('id', s.id).eq('status', 'drafting');
        if (s.task_id) await sb.from('tasks').update({ done: true, done_at: at }).eq('id', s.task_id);
        out.markedReplied++;
      } else {
        await sb.from('stip_requests').update({ status: 'open', drafting_at: null }).eq('id', s.id).eq('status', 'drafting');
        out.reopened++;
      }
    } catch (err) { out.errors.push(`${s.subject}: ${(err as Error).message}`); }
  }
  return out;
}

/** Gmail lookups used by the two recoveries. */
export function gmailFinders(token: string) {
  const get = async (path: string) => {
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gmail said: ${j?.error?.message || r.statusText}`);
    return j;
  };
  return {
    findSent: async (to: string, subject: string, afterMs: number): Promise<Found> => {
      const qy = `in:sent to:${to} subject:"${subject.replace(/"/g, '')}" after:${Math.floor(afterMs / 1000)}`;
      const j = await get(`messages?maxResults=1&q=${encodeURIComponent(qy)}`);
      return j.messages?.[0] ? { id: j.messages[0].id, threadId: j.messages[0].threadId } : null;
    },
    findDraft: async (threadId: string, afterMs: number): Promise<Found> => {
      const j = await get(`threads/${threadId}?format=minimal`);
      // the stip reply used to be a draft and is now sent: either one in the thread after the claim counts
      const d = ((j.messages || []) as any[]).find((x) => ((x.labelIds || []).includes('DRAFT') || (x.labelIds || []).includes('SENT')) && +x.internalDate >= afterMs);
      return d ? { id: d.id, threadId } : null;
    },
  };
}
