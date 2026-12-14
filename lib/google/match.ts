// Gmail → CRM: find which leads and deals an email belongs to. Pure functions, unit tested.

export type MailMeta = { id: string; threadId: string; from: string; to: string; cc: string; subject: string; date: number; snippet: string; multipart: boolean };

const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/** All addresses in a header such as `"Sam Lee" <sam@x.com>, bob@y.com`, lower-cased. */
export function addresses(header: string): string[] {
  return [...new Set((String(header || '').match(EMAIL) || []).map((a) => a.toLowerCase()))];
}
/** Display name from `"Sam Lee" <sam@x.com>`, else the address. */
export function displayName(header: string): string {
  const m = String(header || '').match(/^\s*"?([^"<]+?)"?\s*</);
  return (m ? m[1] : addresses(header)[0] || '').trim();
}

export type Record_ = { kind: 'deal' | 'lead'; id: string; code: string; email: string };

/**
 * Match one email to CRM records by the contact email on each lead and deal.
 * `me` is the connected Gmail address: mail from me is "sent", other mail is "received".
 * Lender emails do not match merchants, so a lender reply does not land on the wrong deal.
 */
export function matchMail(mail: MailMeta, me: string, index: Map<string, Record_[]>) {
  const from = addresses(mail.from), to = [...addresses(mail.to), ...addresses(mail.cc)];
  const meL = me.toLowerCase();
  const direction: 'in' | 'out' = from.includes(meL) ? 'out' : 'in';
  const others = (direction === 'out' ? to : from).filter((a) => a !== meL);
  const hits = new Map<string, Record_ & { address: string }>();
  for (const a of others) for (const r of index.get(a) || []) hits.set(r.kind + r.id, { ...r, address: a });
  return { direction, others, hits: [...hits.values()] };
}

export function buildIndex(records: Record_[]) {
  const idx = new Map<string, Record_[]>();
  for (const r of records) {
    const e = r.email.trim().toLowerCase();
    if (!e || !e.includes('@')) continue;
    if (!idx.has(e)) idx.set(e, []);
    idx.get(e)!.push(r);
  }
  return idx;
}

/** Text saved on the deal's timeline. */
export function activityText(mail: MailMeta, direction: 'in' | 'out', address: string) {
  const subject = mail.subject.trim() || '(no subject)';
  const head = direction === 'in' ? `Email from ${displayName(mail.from) || address}` : `Email to ${address}`;
  return `${head}: ${subject}${mail.snippet ? `\n${mail.snippet}` : ''}`.slice(0, 2000);
}
