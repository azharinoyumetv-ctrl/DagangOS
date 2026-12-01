import test from 'node:test';
import assert from 'node:assert/strict';
import { fridayPayoutWindow } from '../src/affiliate-payout-schedule.js';

test('payouts start Friday at 09:00 WIB and stop at midnight', () => {
  const time = Date.parse('2026-12-04T02:00:00Z');
  assert.equal(fridayPayoutWindow(time - 1), null);
  assert.deepEqual(fridayPayoutWindow(time), { start: time, end: Date.parse('2026-12-04T17:00:00Z') });
  assert.equal(fridayPayoutWindow(Date.parse('2026-12-04T16:59:59Z')).start, time);
  assert.equal(fridayPayoutWindow(Date.parse('2026-12-04T17:00:00Z')), null);
  assert.equal(fridayPayoutWindow(time + 24 * 3600000), null);
  assert.throws(() => fridayPayoutWindow(NaN));
});
