CREATE TABLE IF NOT EXISTS affiliate_identity_starts (
  id TEXT PRIMARY KEY,
  affiliate_id TEXT NOT NULL REFERENCES affiliates(id),
  period TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE INDEX IF NOT EXISTS affiliate_identity_starts_period ON affiliate_identity_starts (period);
CREATE INDEX IF NOT EXISTS affiliate_identity_starts_pending ON affiliate_identity_starts (affiliate_id, started_at)
  WHERE finished_at IS NULL;
