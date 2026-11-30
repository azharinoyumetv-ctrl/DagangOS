-- An affiliate awaiting hosted identity verification is inactive. Keep only
-- the provider reference and the acceptance time in DagangOS.
CREATE TABLE IF NOT EXISTS affiliate_identity_checks (
  affiliate_id TEXT PRIMARY KEY REFERENCES affiliates(id),
  provider_session_id TEXT UNIQUE,
  verified_at INTEGER
);
