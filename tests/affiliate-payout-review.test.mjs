import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { Miniflare } from 'miniflare';
import { proposeAffiliatePayout, reviewAffiliatePayout } from '../src/affiliate-payout-review.js';
import { executeApprovedPayout as productionExecutePayout, reconcilePayout } from '../src/affiliate-payout-execute.js';
import { runAffiliatePayoutBatch } from '../src/affiliate-payout-scheduler.js';
import { findPayout, getPayout } from '../src/affiliate-payout-provider.js';
import { observeAcquisition } from '../src/affiliate-program.js';
import { verifyPayoutFresh } from '../src/affiliate-payout-preflight.js';
import { findInvoice, xenditRequest } from '../src/xendit-payments.js';

const affiliateId = '11111111-1111-4111-8111-111111111111';
const now = Date.parse('2026-11-27T08:00:00.000Z');
const day = 86400000;

// Existing execution tests isolate the final atomic claim from provider reads.
// Dedicated preflight tests exercise how these rows are created.
async function executeApprovedPayout(db,env,id,at,send) {
  await db.prepare(`INSERT INTO affiliate_payout_preflight_checks (payout_id,order_id,checked_at)
    SELECT p.id,s.order_id,s.settlement_verified_at FROM affiliate_payouts p
    JOIN affiliate_acquisitions s ON s.affiliate_id=p.affiliate_id
    JOIN affiliate_ledger c ON c.order_id=s.order_id AND c.kind='commission'
    WHERE p.id=? AND s.settlement_verified_at>0
    ON CONFLICT(payout_id,order_id) DO UPDATE SET checked_at=excluded.checked_at`).bind(id).run();
  return productionExecutePayout(db,env,id,at,send);
}

async function setup(t, withAgreement = true) {
  const stateRoot = resolve('.wrangler');
  await mkdir(stateRoot, { recursive: true });
  const state = await mkdtemp(join(stateRoot, 'payout-review-test-'));
  const worker = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }',
    compatibilityDate: '2026-06-27', d1Databases: ['DB'], d1Persist: state });
  t.after(async () => { await worker.dispose(); if (dirname(resolve(state)) === stateRoot) await rm(state, {recursive: true, force: true}); });
  const db = await worker.getD1Database('DB');
  for (const file of ['0001_affiliate_program.sql','0002_affiliate_attributions.sql','0003_affiliate_payout_policy.sql',
    '0004_affiliate_enrollment.sql','0005_affiliate_reconciliation.sql','0006_affiliate_bank_details.sql','0007_affiliate_payout_review.sql','0008_affiliate_payout_review_audit.sql','0009_affiliate_payout_month.sql','0010_affiliate_payout_completion.sql','0011_affiliate_code_registry.sql','0012_affiliate_review_attestations.sql','0013_affiliate_disputes.sql','0014_affiliate_wait_14_days.sql','0015_affiliate_agreements.sql','0016_affiliate_email_signals.sql','0017_affiliate_payout_preflight.sql','0018_subscription_payment_sessions.sql','0021_affiliate_commission_v2.sql','0022_affiliate_activation_time.sql']) {
    const sql = await readFile(`migrations/${file}`, 'utf8');
    await db.exec(sql.replace(/^--.*$/gm, '').trim().replace(/;\n\n/g, ';\u0000').replace(/\n/g, ' ').replace(/\u0000/g, '\n'));
  }
  // Existing integration fixtures exercise the v1 interval; v2 boundaries have separate checks.
  await db.prepare('UPDATE affiliate_payout_policy SET wait_days=14 WHERE id=1').run();
  await db.prepare('INSERT INTO affiliates (id, code, name, email_hash, access_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(affiliateId, 'PROMOTE01', 'Test', 'email-hash', 'access-hash', now).run();
  if (withAgreement) await db.prepare("INSERT INTO affiliate_agreement_acceptances VALUES (?,'2026-12-01-v2',?,'signup')").bind(affiliateId,now).run();
  await db.prepare('INSERT INTO affiliate_bank_destinations VALUES (?, ?, ?, ?, ?, ?)')
    .bind(affiliateId, 'ID_BCA', '1234', 'ciphertext', 'nonce', now - day).run();
  return db;
}

async function commission(db, number, amount, paidAt, product = 'geraina', order = `order-${number}`) {
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id, scope_key, product_id, owner_id, store_id,
    affiliate_id, policy_version, tier, period, list_amount, monthly_amount, charged_amount, quote_expires, state, paid_at, paid_access_observed_at)
    VALUES (?, ?, ?, ?, ?, ?, 'policy', 'starter', 'monthly', 149000, 149000, 134100, ?, 'settled', ?, ?)`)
    .bind(order, order, product, `owner-${number}`, `store-${number}`, affiliateId, now, new Date(paidAt).toISOString(), new Date(paidAt).toISOString()).run();
  await db.prepare(`INSERT INTO affiliate_ledger (order_id, affiliate_id, product_id, kind, amount, recorded_at)
    VALUES (?, ?, ?, 'commission', ?, ?)`).bind(order, affiliateId, product, amount, now).run();
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ? WHERE order_id = ?').bind(now, order).run();
  return order;
}

test('the 14-day policy migration is idempotent and does not overwrite a later policy change', async t => {
  const db=await setup(t);
  assert.equal(await db.prepare('SELECT wait_days FROM affiliate_payout_policy WHERE id=1').first('wait_days'),14);
  await db.prepare('UPDATE affiliate_payout_policy SET wait_days=30 WHERE id=1').run();
  const sql=await readFile('migrations/0014_affiliate_wait_14_days.sql','utf8');
  await db.exec(sql.replace(/^--.*$/gm,'').trim().replace(/;\n\n/g,';\u0000').replace(/\n/g,' ').replace(/\u0000/g,'\n'));
  assert.equal(await db.prepare('SELECT wait_days FROM affiliate_payout_policy WHERE id=1').first('wait_days'),30);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_policy_changes').first('n'),1);
});

test('only matured commission above the threshold can be reserved, and concurrent proposals cannot duplicate it', async t => {
  const db = await setup(t);
  await commission(db, 1, 148999, now - 15 * day);
  await commission(db, 2, 50000, now - 13 * day);
  assert.equal(await proposeAffiliatePayout(db, affiliateId, now), null);
  await commission(db, 3, 1, now - 14 * day, 'dapuros');
  const results = await Promise.all([proposeAffiliatePayout(db, affiliateId, now), proposeAffiliatePayout(db, affiliateId, now)]);
  assert.equal(results.filter(Boolean).length, 1);
  const row = await db.prepare('SELECT amount, status, last_four FROM affiliate_payouts').first();
  assert.deepEqual(row, { amount: 149000, status: 'proposed', last_four: '1234' });
  assert.equal(await reviewAffiliatePayout(db, results.find(Boolean), 'owner', 'approve', now), false);
  assert.equal(await reviewAffiliatePayout(db, results.find(Boolean), 'owner', 'approve', now,
    {identityVerified:true,bankOwnershipVerified:false}), false);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_payout_review_attestations').first('n'),0);
  assert.equal(await reviewAffiliatePayout(db, results.find(Boolean), 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  assert.deepEqual(await db.prepare('SELECT reviewer,identity_verified,bank_ownership_verified FROM affiliate_payout_review_attestations').first(),
    {reviewer:'owner',identity_verified:1,bank_ownership_verified:1});
  await assert.rejects(db.prepare('DELETE FROM affiliate_payout_review_attestations').run());
  assert.equal(await reviewAffiliatePayout(db, results.find(Boolean), 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), false);
  await assert.rejects(db.prepare("UPDATE affiliate_payouts SET status = 'succeeded' WHERE id = ?").bind(results.find(Boolean)).run());
});

test('v2 waits 45 days after observed access and holds an open refund', async t => {
  const db = await setup(t);
  await db.prepare('UPDATE affiliate_payout_policy SET wait_days=45 WHERE id=1').run();
  const order = await commission(db, 7, 149000, now - 45 * day);
  assert.equal(await proposeAffiliatePayout(db, affiliateId, now - 1), null);
  await db.prepare("INSERT INTO affiliate_refund_cases VALUES (?,?, 'open', ?, 'reviewer', 'refund requested')").bind(order,now-1,now-1).run();
  assert.equal(await proposeAffiliatePayout(db, affiliateId, now), null);
  await db.prepare("UPDATE affiliate_refund_cases SET status='rejected' WHERE order_id=?").bind(order).run();
  assert.ok(await proposeAffiliatePayout(db, affiliateId, now));
});

test('payout approval requires the affiliate to accept the current agreement', async t => {
  const db=await setup(t,false);
  await commission(db,1,149000,now-15*day);
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  const checks={identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true};
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,checks),false);
  await db.prepare("INSERT INTO affiliate_agreement_acceptances VALUES (?,'2026-12-01-v2',?,'dashboard')").bind(affiliateId,now).run();
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,checks),true);
});

test('existing v1 affiliates can still have earned commissions reviewed', async t => {
  const db=await setup(t,false);
  await db.prepare("INSERT INTO affiliate_agreement_acceptances VALUES (?,'2026-11-17-v1',?,'signup')").bind(affiliateId,now).run();
  await commission(db,1,149000,now-50*day);
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
});

test('payout preflight replaces stale evidence and fails closed on provider problems', async t => {
  const db=await setup(t),order=await commission(db,1,149000,now-15*day);
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  const env={XENDIT_SECRET_KEY:'fixture',AFFILIATE_XENDIT_KEY:'fixture'};
  const fresh=async()=>db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at=? WHERE order_id=?').bind(Date.now(),order).run();
  const empty=async()=>({data:[],pagination:{has_more:false,next_cursor:null}});
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile:fresh,list:empty}),{ok:true});
  // Simulate an interrupted invocation after checking but before claiming.
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile:async()=>{throw Error('offline');},list:empty}),{ok:false,reason:'provider_unavailable'});
  assert.equal(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('settlement_verified_at'),0);
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile:async()=>{},list:empty}),{ok:false,reason:'payment_unverified'});
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile:fresh,list:async()=>({data:[],pagination:{has_more:true}})}),{ok:false,reason:'disputes_unverified'});
  const dispute={id:'mi-dspt-12345678',reference_id:order,payment_id:'py-test',status:'ACTION_REQUIRED',updated_at:'2026-11-17T01:00:00Z'};
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile:fresh,list:async()=>({data:[dispute],pagination:{has_more:false}})}),{ok:true});
  assert.equal(await db.prepare('SELECT status FROM affiliate_disputes WHERE id=?').bind(dispute.id).first('status'),'ACTION_REQUIRED');
});

test('a payout with more than one batch of sales can finish its checks', async t => {
  const db=await setup(t);
  for(let i=0;i<13;i++) await commission(db,i,14900,now-15*day);
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  let calls=0;
  const reconcile=async (_db,_env,sale)=>{calls++;await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at=? WHERE order_id=?').bind(Date.now(),sale.order_id).run();};
  const list=async()=>({data:[],pagination:{has_more:false}});
  const env={XENDIT_SECRET_KEY:'x',AFFILIATE_XENDIT_KEY:'y'};
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile,list}),{ok:false,reason:'checking'});
  assert.equal(calls,12);
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile,list:async()=>{throw Error('provider offline');}}),{ok:false,reason:'provider_unavailable'});
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_payout_preflight_checks WHERE payout_id=?').bind(id).first('n'),12);
  assert.deepEqual(await verifyPayoutFresh(db,env,id,now,{reconcile,list}),{ok:true});
  assert.equal(calls,14);
});

test('dispute preflight falls back once to the payment key when the affiliate key lacks access', async t => {
  const db=await setup(t);
  await commission(db,1,74500,now-15*day);
  await commission(db,2,74500,now-15*day);
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  const original=globalThis.fetch, keys=[];
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async (_url,options)=>{
    const key=atob(options.headers.Authorization.slice(6)).slice(0,-1); keys.push(key);
    return new Response(JSON.stringify(key==='affiliate' ? {error:'forbidden'} : {data:[],pagination:{has_more:false}}),{status:key==='affiliate'?403:200});
  };
  const reconcile=async (_db,_env,sale)=>db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at=? WHERE order_id=?').bind(Date.now(),sale.order_id).run();
  assert.deepEqual(await verifyPayoutFresh(db,{XENDIT_SECRET_KEY:'payment',AFFILIATE_XENDIT_KEY:'affiliate'},id,now,{reconcile}),{ok:true});
  assert.deepEqual(keys,['affiliate','payment','payment']);
});

test('opt-in fresh payout preflight reads settled sandbox payments and disputes',
  {skip:process.env.AFFILIATE_REAL_PREFLIGHT !== '1',timeout:120000}, async t => {
  const key=process.env.XENDIT_API_SANDBOX||'';
  if(!key.startsWith('xnd_development_')) throw Error('Development key required');
  const db=await setup(t), env={XENDIT_SECRET_KEY:key,AFFILIATE_XENDIT_KEY:key};
  for(const [product,list,paid] of [['geraina',149000,134100],['dapuros',249000,224100]]) {
    const {reference:order}=JSON.parse(await readFile(`tmp/affiliate-sandbox-invoice-va-${product}.json`,'utf8'));
    const invoice=await findInvoice(env,order);
    const query=new URLSearchParams({types:'PAYMENT',reference_id:order,currency:'IDR',limit:'10'});
    const transactions=await xenditRequest(env,`/transactions?${query}`);
    assert.equal(transactions.has_more,false);
    const matching=transactions.data.filter(x=>x.reference_id===order);
    assert.equal(matching.length,1);assert.equal(matching[0].settlement_status,'SETTLED');
    await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state)
      VALUES (?,?,?,?,?,?,'pilot','starter','monthly',?,?,?,?, 'requested')`).bind(order,order,product,order,order,affiliateId,list,list,paid,Date.now()).run();
    await observeAcquisition(db,await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(),invoice,matching[0]);
  }
  // These provider invoices have no product activation record: use a simulated
  // observation only in this isolated D1 fixture and advance the test clock.
  await db.prepare('UPDATE affiliate_acquisitions SET paid_access_observed_at=paid_at WHERE paid_access_observed_at IS NULL').run();
  const future=Date.now()+46*day;
  await db.prepare('UPDATE affiliate_payout_policy SET minimum_idr=1, wait_days=45 WHERE id=1').run();
  const id=await proposeAffiliatePayout(db,affiliateId,future);
  assert.ok(id);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',future,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  assert.deepEqual(await verifyPayoutFresh(db,env,id,future),{ok:true});
});

test('review fails after a destination change or commission reversal and cancellation releases the reservation', async t => {
  const db = await setup(t);
  const order = await commission(db, 1, 149000, now - 31 * day);
  const id = await proposeAffiliatePayout(db, affiliateId, now);
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ? WHERE affiliate_id = ?').bind('changed', affiliateId).run();
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), false);
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ? WHERE affiliate_id = ?').bind('ciphertext', affiliateId).run();
  await db.prepare(`INSERT INTO affiliate_ledger (order_id, affiliate_id, product_id, kind, amount, recorded_at)
    VALUES (?, ?, 'geraina', 'reversal', -149000, ?)`).bind(order, affiliateId, now).run();
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), false);
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'cancel', now), true);
  assert.equal(await proposeAffiliatePayout(db, affiliateId, now), null);
  await assert.rejects(db.prepare('DELETE FROM affiliate_payouts WHERE id = ?').bind(id).run());
});

test('execution requires approval and Friday, claims once, and preserves an unknown outcome', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day);
  const key = new Uint8Array(32);
  const iv = new Uint8Array(12);
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(affiliateId)}, cryptoKey,
    new TextEncoder().encode(JSON.stringify({name:'Test Owner', number:'1234567890'})));
  const hex = value => Buffer.from(value).toString('hex');
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ?, nonce = ? WHERE affiliate_id = ?')
    .bind(hex(cipher), hex(iv), affiliateId).run();
  const id = await proposeAffiliatePayout(db, affiliateId, now);
  const env = { AFFILIATE_PAYOUTS:'on', AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'), AFFILIATE_XENDIT_KEY:'fixture' };
  let requests = 0;
  const send = async (credential, payout) => { requests++; assert.equal(credential, 'fixture');
    assert.equal(payout.reference, `affiliate-${id}`); assert.equal(payout.amount, 149000);
    assert.equal(payout.accountName, 'Test Owner'); assert.equal(payout.accountNumber, '1234567890');
    throw new Error('network outcome unknown'); };
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_approved'});
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  await db.prepare('DELETE FROM affiliate_payout_preflight_checks WHERE payout_id=?').bind(id).run();
  assert.deepEqual(await productionExecutePayout(db, env, id, now, send), {status:'not_eligible'});
  assert.equal(requests,0);
  assert.deepEqual(await executeApprovedPayout(db, env, id, now - day, send), {status:'not_due'});
  const results = await Promise.all([executeApprovedPayout(db, env, id, now, send), executeApprovedPayout(db, env, id, now, send)]);
  assert.equal(requests, 1);
  assert.ok(results.some(result => result.status === 'unknown'));
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id = ?').bind(id).first('status'), 'unknown');
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_approved'});
});

test('execution rechecks bank changes after approval and records a successful transfer once', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day, 'dapuros');
  const key = new Uint8Array(32), iv = new Uint8Array(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']),
    new TextEncoder().encode(JSON.stringify({name:'Owner', number:'1234567890'})));
  const hex = value => Buffer.from(value).toString('hex');
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ?, nonce = ? WHERE affiliate_id = ?')
    .bind(hex(cipher), hex(iv), affiliateId).run();
  const id = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  const env = { AFFILIATE_PAYOUTS:'on', AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'), AFFILIATE_XENDIT_KEY:'fixture' };
  let calls = 0;
  const send = async () => { calls++; return {id:'disb-fixture-1234', status:'SUCCEEDED'}; };
  await db.prepare('UPDATE affiliate_bank_destinations SET updated_at = updated_at + 1 WHERE affiliate_id = ?').bind(affiliateId).run();
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_eligible'});
  assert.equal(calls, 0);
  await db.prepare('UPDATE affiliate_bank_destinations SET updated_at = updated_at - 1 WHERE affiliate_id = ?').bind(affiliateId).run();
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?').bind(now - 7200001).run();
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_eligible'});
  assert.equal(calls, 0);
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?').bind(now).run();
  await db.prepare('UPDATE affiliate_acquisitions SET reconciled_at = ?').bind(now + 1).run();
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_eligible'});
  await db.prepare('UPDATE affiliate_acquisitions SET reconciled_at = ?').bind(now).run();
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'succeeded'});
  assert.deepEqual(await db.prepare('SELECT status, provider_id FROM affiliate_payouts WHERE id = ?').bind(id).first(),
    {status:'succeeded', provider_id:'disb-fixture-1234'});
  assert.deepEqual(await executeApprovedPayout(db, env, id, now, send), {status:'not_approved'});
  assert.equal(calls, 1);
  assert.equal(await proposeAffiliatePayout(db, affiliateId, now), null);
});

test('an approved payout is held when the provider reports a refund in progress', async t => {
  const db=await setup(t);
  const paidAt=now-31*day;
  const order=await commission(db,1,149000,paidAt);
  const key=new Uint8Array(32), iv=new Uint8Array(12);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']),new TextEncoder().encode(JSON.stringify({name:'Test Owner',number:'1234567890'})));
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details=?,nonce=? WHERE affiliate_id=?')
    .bind(Buffer.from(cipher).toString('hex'),Buffer.from(iv).toString('hex'),affiliateId).run();
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  const invoice={external_id:order,amount:134100,paid_amount:134100,currency:'IDR',status:'SETTLED',paid_at:new Date(paidAt).toISOString()};
  const transaction={id:'txn-refund-test',reference_id:order,type:'PAYMENT',currency:'IDR',amount:134100,cashflow:'MONEY_IN',
    status:'SUCCESSFUL',settlement_status:'SETTLED',refund_status:'PENDING',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0};
  await observeAcquisition(db,await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(),invoice,transaction);
  let sends=0;
  const env={AFFILIATE_PAYOUTS:'on',AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'),AFFILIATE_XENDIT_KEY:'fixture'};
  const send=async()=>{sends++;return {id:'disb-fixture-1234',status:'SUCCEEDED'};};
  assert.deepEqual(await executeApprovedPayout(db,env,id,now,send),{status:'not_eligible'});
  assert.equal(sends,0);
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id=?').bind(id).first('status'),'approved');
});

test('an approved payout cannot be sent while an affiliate dispute is unresolved', async t => {
  const db=await setup(t),order=await commission(db,1,149000,now-15*day);
  const key=new Uint8Array(32),iv=new Uint8Array(12);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']),new TextEncoder().encode(JSON.stringify({name:'Test',number:'1234567890'})));
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details=?,nonce=? WHERE affiliate_id=?')
    .bind(Buffer.from(cipher).toString('hex'),Buffer.from(iv).toString('hex'),affiliateId).run();
  const id=await proposeAffiliatePayout(db,affiliateId,now);
  assert.equal(await reviewAffiliatePayout(db,id,'owner','approve',now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}),true);
  await db.prepare("INSERT INTO affiliate_disputes VALUES ('dispute-fixture',?,'payment-fixture','ACTION_REQUIRED',?,NULL,?)").bind(order,now,now).run();
  const env={AFFILIATE_PAYOUTS:'on',AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'),AFFILIATE_XENDIT_KEY:'fixture'};
  let sends=0;const send=async()=>{sends++;return {id:'disb-fixture-1234',status:'SUCCEEDED'};};
  assert.deepEqual(await executeApprovedPayout(db,env,id,now,send),{status:'not_eligible'});
  assert.equal(sends,0);
  await db.prepare("UPDATE affiliate_disputes SET status='WON' WHERE id='dispute-fixture'").run();
  assert.deepEqual(await executeApprovedPayout(db,env,id,now,send),{status:'succeeded'});
  assert.equal(sends,1);
});

test('an uncertain transfer is reconciled by reference without submitting a second payment', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day);
  const id = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, id, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  await db.prepare("UPDATE affiliate_payouts SET status = 'unknown' WHERE id = ?").bind(id).run();
  const row = await db.prepare('SELECT * FROM affiliate_payouts WHERE id = ?').bind(id).first();
  const find = async (_key, query) => {
    assert.equal(query.reference, `affiliate-${id}`);
    return {id:'disb-fixture-1234', status:'SUCCEEDED'};
  };
  assert.deepEqual(await reconcilePayout(db, 'fixture', row, () => { throw new Error('unexpected ID lookup'); }, find), {status:'succeeded'});
  assert.deepEqual(await db.prepare('SELECT status, provider_id FROM affiliate_payouts WHERE id = ?').bind(id).first(),
    {status:'succeeded', provider_id:'disb-fixture-1234'});
});

test('an approval can be cancelled before sending and both decisions remain in the audit history', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day);
  const id = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, id, 'reviewer1', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  assert.equal(await reviewAffiliatePayout(db, id, 'reviewer2', 'cancel', now + 1000), true);
  assert.deepEqual((await db.prepare('SELECT action, reviewer FROM affiliate_payout_review_events WHERE payout_id = ? ORDER BY id')
    .bind(id).all()).results, [{action:'approved', reviewer:'reviewer1'}, {action:'cancelled', reviewer:'reviewer2'}]);
  await assert.rejects(db.prepare('DELETE FROM affiliate_payout_review_events WHERE payout_id = ?').bind(id).run());
});

test('a second successful payout is held until the following Friday', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day);
  const key = new Uint8Array(32), iv = new Uint8Array(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']),
    new TextEncoder().encode(JSON.stringify({name:'Owner', number:'1234567890'})));
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ?, nonce = ? WHERE affiliate_id = ?')
    .bind(Buffer.from(cipher).toString('hex'), Buffer.from(iv).toString('hex'), affiliateId).run();
  const env = { AFFILIATE_PAYOUTS:'on', AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'), AFFILIATE_XENDIT_KEY:'fixture' };
  let sends = 0;
  const send = async () => ({id:`disb-fixture-${++sends}-1234`, status:'SUCCEEDED'});
  const first = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, first, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  assert.deepEqual(await executeApprovedPayout(db, env, first, now, send), {status:'succeeded'});
  await commission(db, 2, 149000, now - 31 * day, 'dapuros');
  const second = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, second, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  assert.deepEqual(await executeApprovedPayout(db, env, second, now, send), {status:'not_eligible'});
  assert.equal(sends, 1);
  const nextMonth = Date.parse('2026-12-04T08:00:00.000Z');
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?').bind(nextMonth).run();
  assert.deepEqual(await executeApprovedPayout(db, env, second, nextMonth, send), {status:'not_eligible'});
  await db.prepare('INSERT INTO affiliate_refund_inbox_checks VALUES (?,?,?)').bind(second,nextMonth,'owner').run();
  assert.deepEqual(await executeApprovedPayout(db, env, second, nextMonth, send), {status:'succeeded'});
  assert.equal(sends, 2);
});

test('a payout completed in a later Friday cycle blocks another payout in that cycle', async t => {
  const db = await setup(t);
  await commission(db, 1, 149000, now - 31 * day);
  const key = new Uint8Array(32), iv = new Uint8Array(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']),
    new TextEncoder().encode(JSON.stringify({name:'Owner', number:'1234567890'})));
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ?, nonce = ? WHERE affiliate_id = ?')
    .bind(Buffer.from(cipher).toString('hex'), Buffer.from(iv).toString('hex'), affiliateId).run();
  const env = {AFFILIATE_PAYOUTS:'on', AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'), AFFILIATE_XENDIT_KEY:'fixture'};
  const first = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, first, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  assert.deepEqual(await executeApprovedPayout(db, env, first, now, async () => ({id:'disb-delayed-1234', status:'REQUESTED'})), {status:'submitted'});
  const submitted = await db.prepare('SELECT * FROM affiliate_payouts WHERE id = ?').bind(first).first();
  const decFirst = Date.parse('2026-12-04T07:00:00.000Z');
  assert.deepEqual(await reconcilePayout(db, 'fixture', submitted, async () => ({id:'disb-delayed-1234', status:'SUCCEEDED'}), undefined, decFirst), {status:'succeeded'});
  await commission(db, 2, 149000, now - 31 * day, 'dapuros');
  const second = await proposeAffiliatePayout(db, affiliateId, now);
  assert.equal(await reviewAffiliatePayout(db, second, 'owner', 'approve', now,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  const dec25 = Date.parse('2026-12-04T08:00:00.000Z');
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?').bind(dec25).run();
  await db.prepare('INSERT INTO affiliate_refund_inbox_checks VALUES (?,?,?)').bind(second,dec25,'owner').run();
  let sends = 0;
  const send = async () => { sends++; return {id:'disb-next-1234', status:'SUCCEEDED'}; };
  assert.deepEqual(await executeApprovedPayout(db, env, second, dec25, send), {status:'not_eligible'});
  const jan25 = Date.parse('2026-12-11T08:00:00.000Z');
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?').bind(jan25).run();
  await db.prepare('INSERT INTO affiliate_refund_inbox_checks VALUES (?,?,?)').bind(second,jan25,'owner').run();
  assert.deepEqual(await executeApprovedPayout(db, env, second, jan25, send), {status:'succeeded'});
  assert.equal(sends, 1);
});

test('opt-in Xendit development-mode payout from local review through provider read-back', { skip: process.env.AFFILIATE_SANDBOX_E2E !== '1' }, async t => {
  const sandboxKey = process.env.XENDIT_API_SANDBOX || '';
  if (!sandboxKey.startsWith('xnd_development_')) throw new Error('A development-mode credential is required');
  const { reference: order } = JSON.parse(await readFile('tmp/affiliate-sandbox-invoice-va-geraina.json', 'utf8'));
  const invoice = await findInvoice({XENDIT_SECRET_KEY:sandboxKey}, order);
  assert.equal(invoice.status, 'SETTLED');
  const simulatedFriday = now + 70 * day;
  const originalNow = Date.now;
  Date.now = () => simulatedFriday;
  t.after(() => { Date.now = originalNow; });
  const db = await setup(t);
  await db.prepare('UPDATE affiliate_payout_policy SET wait_days=45 WHERE id=1').run();
  await commission(db, 1, 149000, Date.parse(invoice.paid_at), 'geraina', order);
  const key = new Uint8Array(32), iv = new Uint8Array(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(affiliateId)},
    await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']),
    new TextEncoder().encode(JSON.stringify({name:'DagangOS Test', number:'1234567890'})));
  await db.prepare('UPDATE affiliate_bank_destinations SET encrypted_details = ?, nonce = ? WHERE affiliate_id = ?')
    .bind(Buffer.from(cipher).toString('hex'), Buffer.from(iv).toString('hex'), affiliateId).run();
  const env = {AFFILIATE_DB:db, AFFILIATE_PAYOUT_REVIEW:'on', AFFILIATE_PAYOUTS:'on',
    AFFILIATE_BANK_KEY:Buffer.from(key).toString('base64'), AFFILIATE_XENDIT_KEY:sandboxKey, XENDIT_SECRET_KEY:sandboxKey};
  assert.equal((await runAffiliatePayoutBatch({...env, AFFILIATE_PAYOUTS:'off'}, simulatedFriday)).prepared, 1);
  const id = await db.prepare("SELECT id FROM affiliate_payouts WHERE status = 'proposed'").first('id');
  assert.equal(await reviewAffiliatePayout(db, id, 'sandbox-reviewer', 'approve', simulatedFriday,{identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true}), true);
  const result = await runAffiliatePayoutBatch(env, simulatedFriday);
  assert.equal(result.executed, 1);
  assert.equal(result.failed, 0);
  const row = await db.prepare('SELECT * FROM affiliate_payouts WHERE id = ?').bind(id).first();
  assert.ok(['submitted', 'succeeded'].includes(row.status));
  assert.ok(row.provider_id);
  const params = {id:row.provider_id, reference:`affiliate-${id}`, amount:149000};
  const byId = await getPayout(sandboxKey, params);
  const byReference = await findPayout(sandboxKey, params);
  assert.equal(byId.id, byReference.id);
  assert.equal(byId.amount, 149000);
});
