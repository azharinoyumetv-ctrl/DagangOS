# Geraina and DapurOS affiliate verification

Updated 23 November 2026 (JST).

- The live payout policy uses a 14-day hold and a Rp149,000 minimum. Reviewed payouts are scheduled for the 25th of each month in Western Indonesian Time. The [D1 migration and deployment verification](https://github.com/azharinoyumetv-ctrl/DagangOS/actions/runs/45039378931) includes a policy check and public smoke tests.
- An isolated Geraina and DapurOS journey exercised referral attribution through trial, commission review, and a Xendit test-mode payout that reached `SUCCEEDED`. Customer invoice and settlement responses in that journey used fixtures. Separate hosted card checkouts for each product settled in Xendit test mode.
- A settled Xendit test-mode QRIS payment produced a dispute that moved from `ACTION_REQUIRED` to `LOST`. The payout preflight read the provider's dispute and held the approved payout in an isolated database. The test then recorded a finance release decision. It used seeded invoice records and a stub transfer.
- Xendit's sample dispute webhook received HTTP 200 from the live service. The sample verified callback delivery and authentication using a sample order reference.
- Complete a continuous test from hosted checkout through the provider webhook, settlement, commission, review, and successful payout. Live bank delivery remains unverified. Finance still verifies affiliate identity and bank ownership independently. The [legal review draft](AFFILIATE-LEGAL-REVIEW-DRAFT.md) records the open terms review.

## Hosted verification rollout

Hosted identity verification is gated by `AFFILIATE_IDENTITY_REQUIRED`. When enabled, a new self-service applicant confirms their email, completes a hosted Didit session, and returns to check the result. DagangOS requires an approved ID, liveness, and face-match decision from the registered session before enabling the referral code and dashboard. The affiliate record receives the verified name. The verification table stores the session reference and approval time.

For a preview with its own database, apply migration `0019`, set `DIDIT_AFFILIATE_API_KEY` as a secret, and set `DIDIT_AFFILIATE_WORKFLOW_ID` to the published workflow ID. Set `DIDIT_AFFILIATE_ENVIRONMENT` to `sandbox` and `DIDIT_AFFILIATE_SANDBOX_HOST` to the preview hostname before enabling `AFFILIATE_IDENTITY_REQUIRED`. Use simulated approved, declined and duplicate scenarios. Production only activates accounts using a live decision.

For production, use a DagangOS-owned Didit application and allow the DagangOS callback domain. Publish a user workflow with document verification for Indonesian identity documents, selfie liveness, and face match. Set duplicate-face and duplicate-user rules to Review or Decline. Review the processing terms, privacy notice, and retention settings for the hosted service before enabling live applications. Existing affiliates continue to use their current accounts, and finance still verifies ownership of the payout destination.
