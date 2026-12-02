// Product backends independently verify payment before reporting activation.
// Older backends and historical orders can lack an authoritative timestamp.
export async function recordPaidAccess(db, module, orderId, result, now = Date.now()) {
  if (!db || !result?.response?.ok || result.data?.activation !== 'active' || result.data?.status !== 'paid') return;
  const raw = result.data.activated_at;
  const parsed = typeof raw === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? Date.parse(raw) : NaN;
  const activated = Number.isFinite(parsed) && parsed <= now ? new Date(parsed).toISOString() : null;
  const observed = new Date(now).toISOString();
  await db.prepare(`UPDATE affiliate_acquisitions SET
    paid_access_observed_at=COALESCE(paid_access_observed_at,?),
    paid_access_activated_at=CASE WHEN ? IS NOT NULL AND ?>=paid_at
      THEN COALESCE(paid_access_activated_at,?) ELSE paid_access_activated_at END
    WHERE order_id=? AND product_id=? AND paid_at IS NOT NULL`)
    .bind(observed,activated,activated,activated,orderId,module).run();
}
