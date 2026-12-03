import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('public review workflow cannot collect or print private payout details', async () => {
  const workflow = await readFile(new URL('../.github/workflows/affiliate-payout-review.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /\binputs\s*:/);
  assert.doesNotMatch(workflow, /\bsecrets\s*\.|AFFILIATE_ADMIN_TOKEN|scripts\/affiliate-payout-review/);
  assert.match(workflow, /public workflow cannot be used for affiliate review/i);
});
