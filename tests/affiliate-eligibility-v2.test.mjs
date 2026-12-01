import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionEligibleAt } from '../src/affiliate-payout-policy.js';

test('payout waits for both payment and the customer refund window', () => {
  const day = 86400000, paid = Date.parse('2026-12-01T00:00:00Z');
  const date = t => new Date(t).toISOString();
  assert.equal(commissionEligibleAt({paidAt: date(paid), accessStartedAt: date(paid)}), paid + 45 * day);
  assert.equal(commissionEligibleAt({paidAt: date(paid), accessStartedAt: date(paid + 5 * day)}), paid + 50 * day);
  assert.equal(commissionEligibleAt({paidAt: date(paid), accessStartedAt: null}), null);
  assert.equal(commissionEligibleAt({paidAt: date(paid), accessStartedAt: date(paid - 1)}), null);
});
