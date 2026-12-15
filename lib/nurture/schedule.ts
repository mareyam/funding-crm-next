// Send dates for Sequence 2 ("Get bank statements"): weekdays only (New York time), at least 2 days apart,
// never more than 2 emails in any 7 days, 8 emails over about 4 weeks. Pure function: no server code.
const DAY = 864e5;
const nyWeekday = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date(t));
export const isWeekend = (t: number) => ['Sat', 'Sun'].includes(nyWeekday(t));
const weekday = (t: number) => { while (isWeekend(t)) t += DAY; return t; };

export function statementSchedule(start: Date | number, count = 8): Date[] {
  const out: number[] = [];
  let t = weekday(+start);
  for (let k = 0; k < count; k++) {
    if (k > 0) t = weekday(out[k - 1] + (k % 2 === 1 ? 3 : 4) * DAY);
    // at most 2 in any 7 days, at least 2 days after the last one
    while (out.filter((x) => t - x < 7 * DAY).length >= 2 || (out.length && t - out[out.length - 1] < 2 * DAY)) t = weekday(t + DAY);
    out.push(t);
  }
  return out.map((x) => new Date(x));
}
