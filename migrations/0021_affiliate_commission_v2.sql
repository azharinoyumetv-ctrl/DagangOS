-- Snapshot commission rules at order creation; old orders retain v1.
ALTER TABLE affiliate_acquisitions ADD COLUMN commission_version TEXT NOT NULL DEFAULT 'v1' CHECK (commission_version IN ('v1','v2'));
ALTER TABLE affiliate_acquisitions ADD COLUMN paid_access_observed_at TEXT;
ALTER TABLE affiliate_payout_review_attestations ADD COLUMN refund_inbox_verified INTEGER NOT NULL DEFAULT 0 CHECK (refund_inbox_verified IN (0,1));

CREATE TRIGGER affiliate_commission_version_immutable
BEFORE UPDATE OF commission_version ON affiliate_acquisitions
BEGIN
  SELECT RAISE(ABORT, 'Commission version is immutable');
END;

CREATE TRIGGER affiliate_paid_access_observation_immutable
BEFORE UPDATE OF paid_access_observed_at ON affiliate_acquisitions
WHEN OLD.paid_access_observed_at IS NOT NULL AND NEW.paid_access_observed_at IS NOT OLD.paid_access_observed_at
BEGIN
  SELECT RAISE(ABORT, 'Paid access observation is immutable');
END;

CREATE TABLE affiliate_refund_cases (
  order_id TEXT PRIMARY KEY REFERENCES affiliate_acquisitions(order_id),
  received_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','rejected','refunded')),
  updated_at INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE affiliate_refund_case_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES affiliate_acquisitions(order_id),
  status TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  reason TEXT NOT NULL
);
CREATE TABLE affiliate_refund_inbox_checks (
  payout_id TEXT NOT NULL REFERENCES affiliate_payouts(id),
  checked_at INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  PRIMARY KEY (payout_id,checked_at)
);
CREATE TRIGGER affiliate_refund_inbox_checks_no_update BEFORE UPDATE ON affiliate_refund_inbox_checks
BEGIN SELECT RAISE(ABORT, 'Refund checks are immutable'); END;
CREATE TRIGGER affiliate_refund_inbox_checks_no_delete BEFORE DELETE ON affiliate_refund_inbox_checks
BEGIN SELECT RAISE(ABORT, 'Refund checks are immutable'); END;
CREATE TRIGGER affiliate_refund_events_no_update BEFORE UPDATE ON affiliate_refund_case_events
BEGIN SELECT RAISE(ABORT, 'Refund audit entries are immutable'); END;
CREATE TRIGGER affiliate_refund_events_no_delete BEFORE DELETE ON affiliate_refund_case_events
BEGIN SELECT RAISE(ABORT, 'Refund audit entries are immutable'); END;

UPDATE affiliate_payout_policy SET wait_days = 45 WHERE id = 1 AND wait_days < 45;
