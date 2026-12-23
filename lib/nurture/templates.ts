// The 9 nurture sequences (user, 12/23): 7 emails each, on workdays 1, 3, 5, 7, 9, 11 and 14. Fixed text, no AI.
// Pure code (no server parts), so the screens, the sender and Marketing can all use it.
import { TEMPLATE_TEXT } from './templateText.ts';

export type TemplateEmail = { step: number; day: number; subject: string; body: string };
export type Sequence = { key: string; name: string; emails: TemplateEmail[] };
export type Fill = Record<string, string>;

export const WORKDAYS = [1, 3, 5, 7, 9, 11, 14];
/** Folder key of each sequence, by its name in the templates. */
const KEYS: Record<string, string> = {
  'Offer follow-up': 'offer', 'Get bank statements': 'statements', 'Missing Bank Statements': 'stage_docs', 'Offer Not Accepted': 'stage_ona',
  'In Underwriting': 'stage_review', 'Offer Accepted': 'stage_accepted', 'Funded': 'stage_funded', 'Renewal follow-up': 'renewal', 'New Lender Outreach': 'lender_outreach',
};
export const FOOTER = '[Your name]\nAllstate Fund Pros | [Phone]\n[Business address] | [Unsubscribe link]';

const isItem = (l: string) => /^(\* |\d+\. )/.test(l);

/** Paragraphs are one blank line apart; the lines of a list stay together. */
function bodyOf(lines: string[]) {
  let out = '', prev = '';
  for (const l of lines) {
    if (!l.trim()) continue;
    out += (out ? (isItem(prev) && isItem(l) ? '\n' : '\n\n') : '') + l;
    prev = l;
  }
  return out;
}

function parse(text: string): Sequence[] {
  const out: Sequence[] = [];
  let lines: string[] | null = null;
  const close = () => { if (lines) { const e = out[out.length - 1].emails; e[e.length - 1].body = bodyOf(lines); } lines = null; };
  for (const l of text.split('\n')) {
    const name = l.match(/^\d+\. (.+)$/)?.[1];
    if (name && KEYS[name]) { close(); out.push({ key: KEYS[name], name, emails: [] }); continue; }
    const day = l.match(/^Day (\d+): (.+)$/);
    if (day) { close(); const e = out[out.length - 1].emails; e.push({ step: e.length + 1, day: +day[1], subject: day[2], body: '' }); lines = []; continue; }
    lines?.push(l); // text before the first "Day" line is a note for us, not part of an email
  }
  close();
  return out;
}

export const SEQUENCES: Sequence[] = parse(TEMPLATE_TEXT);
export const sequence = (key: string) => SEQUENCES.find((s) => s.key === key) || null;

/** [brackets] that are the same for everyone: saved once on the Nurture page. The others come from the deal (FROM_DEAL) or are typed in the email. */
export const SHARED: { key: string; label: string; hint?: string }[] = [
  { key: 'Your name', label: 'Your name' }, { key: 'Phone', label: 'Phone' }, { key: 'Business address', label: 'Business address' },
  { key: 'Unsubscribe link', label: 'Unsubscribe link', hint: 'https://… or mailto:…' }, { key: 'Upload link', label: 'Upload link', hint: 'https://…' },
  { key: 'Review link', label: 'Review link', hint: 'https://…' }, { key: '3', label: 'Months of bank statements', hint: '3' },
  { key: 'Range', label: 'Typical request' }, { key: 'Industries', label: 'Common industries' }, { key: 'States', label: 'Main states' }, { key: 'Number of deals', label: 'Average monthly volume' },
];

const BRACKET = /\[([^[\]\n]{1,80})\]/g;
/** Puts the saved values in place of their [brackets]. A bracket without a value stays. */
export const applyFill = (text: string, fill: Fill) => text.replace(BRACKET, (all, k: string) => (Object.hasOwn(fill, k) && fill[k].trim() ? fill[k].trim() : all));
/** The [brackets] still to be filled in. An email with any of these is never approved or sent. */
export const unfilled = (...texts: string[]) => [...new Set(texts.flatMap((t) => [...t.matchAll(BRACKET)].map((m) => m[0])))];

/** The steps of a folder's workflow: 7 emails with the footer, and the workdays between them. */
export function templateSteps(key: string) {
  const mails = sequence(key)?.emails || [];
  return mails.flatMap((e, i) => [
    ...(i ? [{ kind: 'wait' as const, subject: '', body: '', wait_minutes: (e.day - mails[i - 1].day) * 1440, workdays: true }] : []),
    { kind: 'email' as const, subject: e.subject, body: `${e.body}\n\n${FOOTER}`, wait_minutes: 0, workdays: false },
  ]);
}

/** An email that begins like this goes out word for word. Any other one gets the greeting and signature added. */
export const isExact = (body: string) => /^\s*Hi \{FIRST-NAME\},/.test(body);
/** Filled in for each person from their deal when the email is sent. */
export const FROM_DEAL = ['[Missing months]', '[Outstanding items]'];
/** What stops a workflow from being approved: [brackets] in its emails that nobody filled in yet. */
export const openBrackets = (steps: { kind: string; subject: string; body: string }[], fill: Fill) =>
  steps.flatMap((s, i) => (s.kind === 'email' && isExact(s.body) ? [{ step: i + 1, open: unfilled(applyFill(s.subject, fill), applyFill(s.body, fill)).filter((b) => !FROM_DEAL.includes(b)) }] : [])).filter((x) => x.open.length);

/** The text for one person. open = what could not be filled in: the email must not go out then. */
export function personalize(subject: string, body: string, to: { name?: string; business?: string; lender?: string }, fill: Fill) {
  const tags: Record<string, string> = { 'FIRST-NAME': (to.name || '').trim().split(/\s+/)[0] || 'there', BUSINESS: (to.business || '').trim() || 'your business', LENDER: (to.lender || '').trim() };
  const open = isExact(body) ? unfilled(applyFill(subject, fill), applyFill(body, fill)) : [];
  if (/\{LENDER\}/.test(subject + body) && !tags.LENDER) open.push('{LENDER}');
  // brackets first: a business name that has brackets in it is never read as one of ours
  const put = (t: string) => (isExact(body) ? applyFill(t, fill) : t).replace(/\{(FIRST-NAME|BUSINESS|LENDER)\}/g, (all, k: string) => tags[k] || all);
  return { subject: put(subject), body: put(body), open };
}

/** Who a sequence is written for: lenders, deals (its emails list what is missing on the deal), or anyone who is not a lender. */
export function audienceOf(key: string): 'lenders' | 'deals' | 'anyone' {
  if (key === 'lender_outreach') return 'lenders';
  return templateSteps(key).some((s) => FROM_DEAL.some((b) => (s.subject + s.body).includes(b))) ? 'deals' : 'anyone';
}
