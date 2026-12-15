import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statementSchedule, isWeekend } from '../lib/nurture/schedule.ts';

const DAY = 864e5;
test('bank-statements sequence: 8 weekday emails, 2+ days apart, max 2 in any 7 days, within 4 weeks', () => {
  // every start day of a week, 10:00 New York
  for (let d = 14; d <= 20; d++) {
    const start = new Date(`2026-12-${d}T15:00:00Z`);
    const plan = statementSchedule(start, 8).map((x) => +x);
    assert.equal(plan.length, 8);
    plan.forEach((t, i) => {
      assert.ok(!isWeekend(t), `weekend send for start ${d}`);
      if (i) assert.ok(t - plan[i - 1] >= 2 * DAY, 'less than 2 days apart');
      assert.ok(plan.filter((x) => x <= t && t - x < 7 * DAY).length <= 2, 'more than 2 in 7 days');
    });
    assert.ok(plan[7] - +start <= 29 * DAY, `longer than 4 weeks for start ${d}`);
  }
});
