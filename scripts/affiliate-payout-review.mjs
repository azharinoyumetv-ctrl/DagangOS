// GitHub Actions supplies the token and actor; neither is accepted from inputs.
const token = process.env.AFFILIATE_ADMIN_TOKEN;
const actor = process.env.GITHUB_ACTOR;
const action = process.env.PAYOUT_ACTION;
const id = (process.env.PAYOUT_ID || '').trim();
const identityVerified = process.env.IDENTITY_VERIFIED === 'true';
const bankOwnershipVerified = process.env.BANK_OWNERSHIP_VERIFIED === 'true';
const refundInboxVerified = process.env.REFUND_INBOX_VERIFIED === 'true';
const disputeId = (process.env.DISPUTE_ID || '').trim();
const reason = (process.env.DISPUTE_REASON || '').trim();
const disputeAction = ['disputes','release_dispute','reverse_dispute'].includes(action);
const refundAction = ['refunds','open_refund','reject_refund','confirm_refund'].includes(action);
const refundOrder = (process.env.REFUND_ORDER_ID || '').trim();
const refundReceived = Date.parse(process.env.REFUND_RECEIVED_AT || '');
if (!token || !/^[a-zA-Z0-9@._-]{1,100}$/.test(actor || '') || !['list', 'approve', 'cancel','check_inbox','disputes','release_dispute','reverse_dispute','refunds','open_refund','reject_refund','confirm_refund'].includes(action)) {
  throw new Error('Payout review is not configured');
}
if (['approve','cancel','check_inbox'].includes(action) && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw new Error('Enter a valid payout ID');
if (action === 'approve' && (!identityVerified || !bankOwnershipVerified || !refundInboxVerified)) throw new Error('Verify identity, bank ownership and the customer refund inbox before approval');
if (action === 'check_inbox' && !refundInboxVerified) throw new Error('Check and record customer refund requests first');
if (['release_dispute','reverse_dispute'].includes(action) && (!/^mi-dspt-[a-zA-Z0-9-]{8,100}$/.test(disputeId)
  || reason.length<10 || reason.length>500 || /[\x00-\x1f\x7f]/.test(reason))) throw new Error('Enter a valid dispute ID and review reason');
if (refundAction && action !== 'refunds' && (!/^DG-[a-z0-9-]+-[a-f0-9]{32}$/.test(refundOrder) || reason.length < 10 || reason.length > 500)) throw new Error('Enter a valid order ID and review reason');
if (action === 'open_refund' && !Number.isFinite(refundReceived)) throw new Error('Enter the time the request was received');
const path=refundAction?'refunds':disputeAction?'disputes':'payouts';
const payload=action==='refunds'?{action:'list'}:refundAction?{action:({open_refund:'open',reject_refund:'rejected',confirm_refund:'refunded'})[action],orderId:refundOrder,receivedAt:refundReceived,reason,reviewer:actor}
  :action==='disputes'?{action:'list'}:disputeAction?{action:action==='release_dispute'?'release':'reverse',id:disputeId,reason,reviewer:actor}
  :action==='list'?{action}:{action,id,reviewer:actor,identityVerified,bankOwnershipVerified,refundInboxVerified};
const response = await fetch(`https://dagangos.com/api/affiliate/admin/${path}`, {
  method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
const body = await response.json().catch(() => ({}));
if (!response.ok) throw new Error(`Review request failed (HTTP ${response.status}): ${body.error || 'unavailable'}`);
if (action === 'refunds') {
  if (!body.cases?.length) console.log('No refund cases awaiting review.');
  for (const item of body.cases || []) console.log(JSON.stringify(item));
} else if (refundAction) console.log(`Refund case ${refundOrder}: ${body.status}`);
else if (action === 'disputes') {
  if (!body.disputes?.length) console.log('No disputes awaiting review.');
  for (const dispute of body.disputes || []) console.log(JSON.stringify(dispute));
} else if (action === 'list') {
  if (!body.payouts?.length) console.log('No payouts awaiting review or processing.');
  for (const payout of body.payouts || []) console.log(JSON.stringify(payout));
} else if (disputeAction) console.log(`Dispute ${disputeId}: ${body.status} (${body.decision})`);
else console.log(`Payout ${id}: ${body.status}`);
