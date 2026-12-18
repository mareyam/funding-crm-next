/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null);
const int = (v: any) => (num(v) === null ? null : Math.round(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

/** Statement numbers worked out the same way every time from the figures Claude copied off each statement:
 *  revenue per month = printed total deposits minus the listed non-revenue credits; then plain averages over the
 *  full months (a month-to-date statement only counts when there is nothing else). NSF = latest month.
 *  Balance (user's formula, 12/19): Average Monthly Ending Balance = total ending balances / number of months.
 *  Positions: only MCA-style debits (daily or weekly), once per lender; monthly consumer loans don't count. */
export function statementNumbers(r: any) {
  const seen = new Set<string>();
  const months = (Array.isArray(r?.months) ? r.months : []).filter((m: any) => /^\d{4}-\d{2}$/.test(String(m?.month)) && num(m?.total_deposits) !== null)
    .map((m: any) => {
      const ex = (Array.isArray(m.excluded) ? m.excluded : []).reduce((a: number, x: any) => a + Math.abs(num(x?.amount) || 0), 0);
      const adb = num(m.avg_daily_balance) ?? (num(m.beginning_balance) !== null && num(m.ending_balance) !== null ? (m.beginning_balance + m.ending_balance) / 2 : null);
      return { ...m, revenue: r2(Math.max(0, m.total_deposits - ex)), avg_daily_balance: adb === null ? null : r2(adb) };
    })
    .filter((m: any) => { const k = m.month + ':' + m.total_deposits; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a: any, b: any) => a.month.localeCompare(b.month));
  // several accounts in one month are added together
  const byMonth = new Map<string, any>();
  for (const m of months) {
    const o = byMonth.get(m.month);
    byMonth.set(m.month, o ? { ...o, revenue: o.revenue + m.revenue, deposit_count: (o.deposit_count || 0) + (m.deposit_count || 0), avg_daily_balance: (o.avg_daily_balance || 0) + (m.avg_daily_balance || 0), ending_balance: num(o.ending_balance) !== null || num(m.ending_balance) !== null ? (num(o.ending_balance) || 0) + (num(m.ending_balance) || 0) : null, nsf: (o.nsf || 0) + (m.nsf || 0), negative_days: Math.max(o.negative_days || 0, m.negative_days || 0), partial: o.partial && m.partial } : m);
  }
  const all = [...byMonth.values()], full = all.filter((m) => !m.partial), use = full.length ? full : all;
  const ends = use.map((m) => num(m.ending_balance)).filter((x): x is number => x !== null);
  const revenue = avg(use.map((m) => m.revenue)), adb = ends.length ? avg(ends) : avg(use.map((m) => m.avg_daily_balance).filter((x: any) => num(x) !== null));
  const dep = avg(use.map((m) => num(m.deposit_count)).filter((x): x is number => x !== null));
  const last = all[all.length - 1];
  const lenders = new Set((Array.isArray(r?.positions) ? r.positions : []).filter((p: any) => ['daily', 'weekly'].includes(String(p?.frequency || '').toLowerCase())).map((p: any) => String(p?.lender || '').toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean));
  return {
    months: all,
    revenue: revenue === null ? num(r?.monthly_revenue) : r2(revenue),
    adb: adb === null ? num(r?.avg_daily_balance) : r2(adb),
    deposits: dep === null ? int(r?.deposits_per_month) : Math.round(dep),
    nsf: last ? (int(last.nsf) || 0) + (int(last.negative_days) || 0) : int(r?.nsf),
    positions: lenders.size ? lenders.size : Array.isArray(r?.positions) && r.months?.length ? 0 : null,
  };
}
