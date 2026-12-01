const HOUR = 3600000;
const DAY = 24 * HOUR;
const WIB = 7 * HOUR;

// A payout cycle begins Friday at 09:00 WIB and ends at midnight WIB.
export function fridayPayoutWindow(now) {
  if (!Number.isFinite(now)) throw new Error('Invalid payout time');
  const local = new Date(now + WIB);
  if (local.getUTCDay() !== 5 || local.getUTCHours() < 9) return null;
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - WIB;
  return { start: midnight + 9 * HOUR, end: midnight + DAY };
}
