/* eslint-disable @typescript-eslint/no-explicit-any */
// Gmail (read only) → CRM. Reads message headers and the short preview Gmail provides; never the
// full body, never sends, changes or deletes mail. Matches each email to leads and deals by the
// contact's email address and saves it on that record's timeline. Unmatched emails from outside
// senders that carry attachments go to Intake for someone to file. Each Gmail message is saved once.
import type { SupabaseClient } from '@supabase/supabase-js';
import { activityText, addresses, buildIndex, displayName, matchMail, type MailMeta, type Record_ } from './match.ts';

type Sb = SupabaseClient<any, any, any>;
export type GmailResult = { checked: number; matchedDeals: number; matchedLeads: number; saved: number; toIntake: number; alreadySaved: number; errors: string[]; since: string; at: string };

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function g(token: string, url: string) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gmail said: ${j?.error?.message || r.statusText}`);
  return j;
}

export async function syncGmail(sb: Sb, ws: string, token: string, me: string, sinceMs: number, cap = 300): Promise<GmailResult> {
  const res: GmailResult = { checked: 0, matchedDeals: 0, matchedLeads: 0, saved: 0, toIntake: 0, alreadySaved: 0, errors: [], since: new Date(sinceMs).toISOString(), at: new Date().toISOString() };

  if (!me) me = (await g(token, `${API}/profile`)).emailAddress || '';

  // who can an email belong to: every lead and deal with a contact email
  const [deals, leads] = await Promise.all([
    sb.from('deals').select('id,code,contact_email').eq('workspace_id', ws).neq('contact_email', '').limit(20000),
    sb.from('leads').select('id,code,email').eq('workspace_id', ws).neq('email', '').limit(20000),
  ]);
  if (deals.error) throw new Error('deals: ' + deals.error.message);
  if (leads.error) throw new Error('leads: ' + leads.error.message);
  const index = buildIndex([
    ...(deals.data || []).map((d: any): Record_ => ({ kind: 'deal', id: d.id, code: d.code, email: d.contact_email })),
    ...(leads.data || []).map((l: any): Record_ => ({ kind: 'lead', id: l.id, code: l.code, email: l.email })),
  ]);

  // message ids since the last sync (Gmail's search uses whole seconds)
  const q = `after:${Math.floor(sinceMs / 1000)} -in:chats`;
  const ids: string[] = [];
  let page = '';
  do {
    const j = await g(token, `${API}/messages?maxResults=100&q=${encodeURIComponent(q)}${page ? `&pageToken=${page}` : ''}`);
    for (const m of j.messages || []) ids.push(m.id);
    page = j.nextPageToken || '';
  } while (page && ids.length < cap);

  const acts: any[] = [], intake: any[] = [];
  for (const id of ids.slice(0, cap)) {
    try {
      const m = await g(token, `${API}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`);
      const h = (n: string) => (m.payload?.headers || []).find((x: any) => x.name.toLowerCase() === n.toLowerCase())?.value || '';
      const mail: MailMeta = { id: m.id, threadId: m.threadId, from: h('From'), to: h('To'), cc: h('Cc'), subject: h('Subject'), date: +m.internalDate || Date.now(),
        snippet: String(m.snippet || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), multipart: /multipart\/mixed/i.test(m.payload?.mimeType || '') };
      res.checked++;
      const { direction, hits } = matchMail(mail, me, index);
      for (const hit of hits) {
        if (hit.kind === 'deal') res.matchedDeals++; else res.matchedLeads++;
        acts.push({ workspace_id: ws, code: `gm:${mail.id}:${hit.code}`, ...(hit.kind === 'deal' ? { deal_id: hit.id } : { lead_id: hit.id }),
          kind: 'Email', body: activityText(mail, direction, hit.address), occurred_at: new Date(mail.date).toISOString(),
          extra: { by: '', gmail: { id: mail.id, threadId: mail.threadId, direction, from: mail.from, to: mail.to, subject: mail.subject } } });
      }
      if (!hits.length && direction === 'in' && mail.multipart) {
        intake.push({ workspace_id: ws, code: `gm-${mail.id}`, gmail_message_id: mail.id, from_name: displayName(mail.from), from_email: addresses(mail.from)[0] || '',
          subject: mail.subject || '(no subject)', kind: 'Documents', body: mail.snippet, file_names: [], status: 'Needs association',
          received_at: new Date(mail.date).toISOString(), extra: { source: 'gmail', threadId: mail.threadId } });
      }
    } catch (e: any) { res.errors.push(e.message); if (res.errors.length > 20) break; }
  }

  // save once: rows already saved by an earlier sync are left alone
  for (let i = 0; i < acts.length; i += 500) {
    const part = acts.slice(i, i + 500);
    const { data, error } = await sb.from('activities').upsert(part, { onConflict: 'workspace_id,code', ignoreDuplicates: true }).select('id');
    if (error) res.errors.push('saving emails: ' + error.message);
    else { res.saved += data?.length || 0; res.alreadySaved += part.length - (data?.length || 0); }
  }
  for (let i = 0; i < intake.length; i += 500) {
    const part = intake.slice(i, i + 500);
    const { data, error } = await sb.from('intake_items').upsert(part, { onConflict: 'workspace_id,code', ignoreDuplicates: true }).select('id');
    if (error) res.errors.push('saving to Intake: ' + error.message);
    else res.toIntake += data?.length || 0;
  }
  return res;
}
