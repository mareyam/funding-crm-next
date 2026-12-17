// Split a lender line's note into the two sheet columns:
//   D "where it stands" (SUBMITTED 12-15-26 — emailed …, PORTAL ATTEMPTED …, or the newest Gmail update)
//   E "the lender's answer / decline reason" (DECLINED …, INELIGIBLE …, APPROVED …, or a Gmail reply that declines / approves)
// Notes come from the submission sheet ("SUBMITTED … — DECLINED …") and from Gmail ("12/17/26 3:04 PM — … (Gmail)").
const ANSWER = /^(DECLINED|DECLINE|INELIGIBLE|NOT ACCEPTED|NOT A FIT|NO PREQUALIFIED|NO OFFERS?|APPROVED|APPROVAL|OFFER|COUNTER|PASS(ED)?|WITHDRAWN|FUNDED|CONTRACT)/i;
const ANSWER_WORDS = /\b(declin|ineligib|not (a )?fit|cannot (fund|approve)|pass(ed)? on|approv|offer|contract|funded)/i;
const GMAIL = /^(\d{1,2}\/\d{1,2}\/\d{2})[^—]*— (.*?)( \(Gmail\))?$/;

export function subColumns(status: string, note: string, sentAt?: number): { d: string; e: string } {
  const parts: { t: string; answer: boolean }[] = [];
  for (const line of String(note || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
    const g = line.match(GMAIL);
    if (g) { const t = `${g[1].replace(/\//g, '-')} — ${g[2]}`; parts.push({ t, answer: ANSWER_WORDS.test(g[2]) }); continue; }
    // sheet notes join the two cells with " — " before an ALL-CAPS status word
    for (const p of line.split(/ — (?=[A-Z][A-Z ]{3,}\b)/).map((x) => x.trim()).filter(Boolean)) parts.push({ t: p, answer: ANSWER.test(p) });
  }
  const last = <T,>(a: T[]) => a[a.length - 1];
  const sent = parts.filter((p) => !p.answer), ans = parts.filter((p) => p.answer);
  const day = sentAt ? new Date(sentAt).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: '2-digit' }).replace(/\//g, '-') : '';
  let d = last(sent)?.t || '';
  if (!d) d = status === 'In review' ? `IN REVIEW${day ? ' — sent ' + day : ''}` : `SUBMITTED${day ? ' ' + day : ''}`;
  let e = last(ans)?.t || '';
  if (!e && (status === 'Declined' || status === 'Approved')) e = status.toUpperCase();
  return { d, e };
}
