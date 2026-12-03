# Affiliate payout operations

This repository is public. GitHub Actions inputs and logs are not an appropriate place for affiliate identities, bank details, order references, or case reasons. The former Actions review workflow is disabled and displays a notice only. Its existing historical runs are not removed by this change; assess their exposure separately.

## Private payout review

Open the owner dashboard at `https://dagangos.com/admin/affiliate` using the authorized Cloudflare Access identity. The payout queue shows masked account digits. Select the proposed payout's review control to display its full destination in a private, non-cached page. Independently verify the affiliate's identity, ownership of that **exact** bank destination, and the customer refund inbox before confirming those checks and approving. A name and four digits alone do not prove ownership. Never attest to a check without evidence. Do not copy bank details into logs, chat or tickets.

Approval reserves a specific payout and bank snapshot; it is not confirmation that a transfer has been sent or succeeded. The scheduler rechecks eligibility, destination, settlement, refunds and disputes before processing. Bank changes, a refund, or an unresolved dispute can hold or invalidate a payout. Review the provider's final status before reporting payment as complete.

The dashboard's approval control requires a verified owner Access session and `AFFILIATE_OWNER_EMAIL` to match the signed identity. It remains disabled if that configuration is missing. Agent access is separate and read-only. Do not give the agent the operator credential or allow it to approve payouts.

## Refunds, disputes and cancellation

The owner can cancel a proposed or approved payout from its private review page before processing starts. Cancellation applies to that proposal only: the scheduler may create a new proposal if the balance remains eligible, and that new proposal requires review and approval. Cancellation and approval are recorded in the review history. Once a payout has entered processing, investigate its provider status instead of submitting a replacement.

The dashboard displays open refund and dispute cases but does not decide them. Authorized staff must handle these decisions through a private, approved operations channel using the existing operator API. Do not submit case details through GitHub Actions. A lost dispute stays held pending an authorized decision; do not reverse a full commission for a partial chargeback without a justified decision. Log the actual evidence and reason in the private review record.

## Timing and uncertain outcomes

Use the current policy stored in `affiliate_payout_policy` and the published affiliate terms. The current program has a minimum Rp149,000 balance, at least 45 days of validation subject to the later applicable paid-access/refund boundary, and Friday processing from 09:00 WIB after review. The amount shown as available in the owner report can still be subject to holds and preflight checks.

An `unknown` transfer status means the provider outcome is uncertain. Do not create a replacement payment. The scheduled reconciliation looks up the original provider reference; investigate with the provider if the result remains unresolved. Failed or reversed payouts must be reviewed under current rules before a later attempt.

## Testing

Exercise approvals, cancellation, refund and dispute holds, eligibility, provider retries and payout reconciliation with synthetic accounts and a test provider. Do not use a real payout as an end-to-end test. See `AFFILIATE-VERIFICATION-AGENT.md` for the full evidence checklist.
