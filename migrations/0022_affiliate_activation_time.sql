-- Preserve the independently verified product activation time separately
-- from the later time at which DagangOS first observed access.
ALTER TABLE affiliate_acquisitions ADD COLUMN paid_access_activated_at TEXT;

CREATE TRIGGER affiliate_paid_access_activation_immutable
BEFORE UPDATE OF paid_access_activated_at ON affiliate_acquisitions
WHEN OLD.paid_access_activated_at IS NOT NULL AND NEW.paid_access_activated_at IS NOT OLD.paid_access_activated_at
BEGIN
  SELECT RAISE(ABORT, 'Paid access activation is immutable');
END;
