// PSF from the team's own emails: what an email says, and which funding it belongs to. No network or database here, so it can be tested.
export type PsfFund = { id: string; day: string; psf: number | null; amount: number; linked: boolean };
export type PsfVerdict = { to: 'use' | 'confirm' | 'review' | 'waiting' | 'expired'; funding?: string; why: string };

const TEAM = /@allstatefundpros\.com\b/i;
const DAY = 864e5;
export const nyDay = (t: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t));
const gap = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY); // a - b, in days
const usd = (n: number) => '$' + n.toLocaleString('en-US');

/** "PSF | BUSINESS NAME" sent by the team: "Signed PSF amounting to $750." A lender's own fee is never read. Replies and forwards are ignored. */
export function readPsf(m: { from: string; subject: string; text: string }): { business: string; amount: number | null } | null {
  const s = String(m.subject || '').match(/^\s*PSF\s*\|\s*(.+?)\s*$/i);
  if (!s || !TEAM.test(m.from)) return null;
  const a = String(m.text || '').match(/\bPSF\s+(?:amounting\s+to|amount\s*(?:of|is|:)?|of)\s*:?\s*\$?\s*([\d,]+(?:\.\d{1,2})?)(?!\s*%)/i);
  const n = a ? parseFloat(a[1].replace(/,/g, '')) : NaN;
  return { business: s[1], amount: n > 0 ? n : null };
}

/** Jotform Sign says the wire / ACH authorization form was canceled: the business name, else null. */
export function readCanceled(m: { from: string; subject: string }): string | null {
  if (!/@([\w-]+\.)*jotformsign\.com\b/i.test(m.from)) return null;
  return String(m.subject || '').match(/^\s*Your\s+(?:WIRE|ACH)\s+AUTHORIZATION\s+FORM\s*:\s*(.+?)\s+has been cancell?ed/i)?.[1] || null;
}

/** Which funding a signed PSF belongs to. Saved only when exactly one fits; anything unclear is for a person.
 *  The merchant signs around the day of funding: up to 30 days before it, or up to 7 days after it. */
export function matchPsf(e: { amount: number; sentAt: string }, funds: PsfFund[], today: string): PsfVerdict {
  const sent = nyDay(e.sentAt);
  const near = funds.filter((f) => !f.linked && gap(sent, f.day) <= 7 && gap(f.day, sent) <= 30);
  const blank = near.filter((f) => f.psf === null), same = near.filter((f) => f.psf !== null && Math.abs(f.psf - e.amount) < 0.01);
  if (blank.length === 1 && !same.length) {
    if (e.amount > blank[0].amount) return { to: 'review', why: `PSF ${usd(e.amount)} is more than the funded amount` };
    return { to: 'use', funding: blank[0].id, why: '' };
  }
  if (blank.length) return { to: 'review', why: 'More than one funding could match this PSF' };
  if (same.length) return { to: 'confirm', funding: same[0].id, why: 'Already on the funding' };
  if (near.length) return { to: 'review', why: `The funding already has PSF ${usd(near[0].psf!)}, the email says ${usd(e.amount)}` };
  if (funds.some((f) => !f.linked && f.psf === null && gap(sent, f.day) > 7 && gap(sent, f.day) <= 30)) return { to: 'review', why: 'The deal was funded more than a week before this PSF email' };
  return gap(today, sent) > 30 ? { to: 'expired', why: 'Not funded within 30 days' } : { to: 'waiting', why: '' };
}
