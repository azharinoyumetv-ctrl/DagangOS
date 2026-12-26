import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { Miniflare, createFetchMock } from 'miniflare';
import { selection, signReceipt } from '../src/subscription-checkout.js';
import { observeAcquisition } from '../src/affiliate-program.js';
import { findInvoice, xenditRequest } from '../src/xendit-payments.js';
import { recordPaidAccess } from '../src/affiliate-activation.js';
import { proposeAffiliatePayout } from '../src/affiliate-payout-review.js';
import { handleAffiliateOwner, ownerReport, verifyOwnerAccess } from '../src/affiliate-owner.js';

const origin = 'https://dagangos.com';
const ownerId = '11111111-1111-4111-8111-111111111111';
const storeId = '22222222-2222-4222-8222-222222222222';
const signingKey = 'fixture-signing-key';
const paymentUrl = 'https://checkout.xendit.co/web/affiliate-test-only';
const headers = { headers: { 'Content-Type': 'application/json' } };
const migrations = await Promise.all(['0001_affiliate_program.sql', '0002_affiliate_attributions.sql', '0003_affiliate_payout_policy.sql', '0004_affiliate_enrollment.sql', '0005_affiliate_reconciliation.sql', '0006_affiliate_bank_details.sql', '0007_affiliate_payout_review.sql', '0008_affiliate_payout_review_audit.sql', '0009_affiliate_payout_month.sql', '0010_affiliate_payout_completion.sql', '0011_affiliate_code_registry.sql', '0012_affiliate_review_attestations.sql', '0013_affiliate_disputes.sql', '0014_affiliate_wait_14_days.sql', '0015_affiliate_agreements.sql', '0016_affiliate_email_signals.sql', '0017_affiliate_payout_preflight.sql', '0018_subscription_payment_sessions.sql', '0019_affiliate_identity_checks.sql', '0020_affiliate_identity_quota.sql', '0021_affiliate_commission_v2.sql', '0022_affiliate_activation_time.sql']
  .map(file => readFile(`migrations/${file}`, 'utf8')));

async function setup(t, scope, conversionDays = null, bindings = {}) {
  const mock = createFetchMock();
  mock.disableNetConnect();
  const stateRoot = resolve('.wrangler');
  await mkdir(stateRoot, { recursive: true });
  const state = await mkdtemp(join(stateRoot, 'affiliate-test-'));
  const filenames = ['src/subscription-checkout.js', 'src/crm-checkout.js', 'src/affiliate-activation.js', 'src/xendit-payments.js', 'src/affiliate-program.js', 'src/affiliate-identity.js', 'src/subscription-products.js',
    'src/affiliate-payout-review.js', 'src/affiliate-payout-execute.js', 'src/affiliate-payout-schedule.js', 'src/affiliate-payout-provider.js', 'src/affiliate-payout-scheduler.js', 'src/affiliate-payout-preflight.js', 'src/affiliate-terms.js'];
  const worker = new Miniflare({
    modules: [
      { type: 'ESModule', path: resolve('affiliate-test-worker.mjs'), contents: `
        import { handleAffiliate, reconcileAffiliateBatch } from './src/affiliate-program.js';
        import { handleSubscriptionCheckout } from './src/subscription-checkout.js';
        import { runAffiliatePayoutBatch } from './src/affiliate-payout-scheduler.js';
        export default { async fetch(request, env) {
          if (new URL(request.url).pathname === '/__test/reconcile') return Response.json(await reconcileAffiliateBatch(env, Number(new URL(request.url).searchParams.get('now'))));
          if (new URL(request.url).pathname === '/__test/payout') return Response.json(await runAffiliatePayoutBatch(env, Number(new URL(request.url).searchParams.get('now'))));
          return await handleAffiliate(request, env) || await handleSubscriptionCheckout(request, env) || new Response('', {status: 404});
        } };
      ` },
      ...await Promise.all(filenames.map(async path => ({ type: 'ESModule', path: resolve(path), contents: await readFile(path, 'utf8') }))),
    ],
    compatibilityDate: '2026-06-27',
    d1Databases: ['AFFILIATE_DB'],
    d1Persist: state,
    bindings: {
      AFFILIATE_CHECKOUT: 'on', AFFILIATE_ADMIN_TOKEN: 'operator-fixture',
      RESEND_API_KEY: 'mail-fixture',
      AFFILIATE_BANK_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      SUBSCRIPTION_SIGNING_KEY: signingKey, XENDIT_SECRET_KEY: 'gateway-fixture',
      AFFILIATE_XENDIT_KEY: 'affiliate-fixture',
      AFFILIATE_PAYOUT_REVIEW: 'on', AFFILIATE_PAYOUTS: 'on',
      XENDIT_WEBHOOK_TOKEN: 'webhook-fixture', GERAINA_BACKEND_ORIGIN: 'geraina.test', BACKEND_ORIGIN: 'dapuros.test',
      ...bindings,
    },
    fetchMock: mock,
  });
  t.after(async () => {
    await worker.dispose();
    if (dirname(resolve(state)) === stateRoot) await rm(state, { recursive: true, force: true });
  });
  const db = await worker.getD1Database('AFFILIATE_DB');
  // D1 exec expects a complete SQL statement on each line.
  for (const migration of migrations) await db.exec(migration.replace(/^--.*$/gm, '').trim().replace(/;\n\n/g, ';\u0000').replace(/\n/g, ' ').replace(/\u0000/g, '\n'));
  if (scope) await db.prepare("INSERT INTO affiliate_policy VALUES (1, 'pilot-1', ?, 30, ?)").bind(scope, conversionDays).run();
  const fetch = (path, options = {}) => worker.dispatchFetch(origin + path, { redirect: 'manual', ...options });
  const createAccount = (code, email, admin = true) => fetch('/api/affiliate/admin/accounts', {
    method: 'POST', headers: admin ? { Authorization: 'Bearer operator-fixture' } : {},
    body: JSON.stringify({ code, email, name: `${code} <operator entry>` }),
  });
  const enrolled = await createAccount('PROMOTE01', 'affiliate@example.test');
  assert.equal(enrolled.status, 201, await enrolled.clone().text());
  const { accessCode } = await enrolled.json();
  await db.prepare("INSERT INTO affiliate_agreement_acceptances SELECT id,'2026-12-01-v2',?,'signup' FROM affiliates WHERE code='PROMOTE01'").bind(Date.now()).run();
  return { fetch, db, mock, createAccount, accessCode };
}

function cart(module, period, id) {
  return { ...selection(module, 'starter', period), provider: 'xendit', orderId: `DG-${module}-${id.repeat(32)}`, expires: Date.now() + 3600000 };
}

async function submit(fetch, order, cookie, extra = {}) {
  return fetch(`/${order.module}/checkout`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams({ cart: await signReceipt(order, signingKey), access_token: 'authenticated.sandbox-owner.test', ...extra }).toString(),
  });
}

function backend(mock, order, { email = 'merchant@example.test', eligible = true, times = 1, signupAt = new Date(Date.now() - 86400000).toISOString() } = {}) {
  const api = mock.get(`https://${order.module}.test`);
  api.intercept({ path: '/api/subscriptions/orders', method: 'POST' }).reply(200,
    { order_id: order.orderId, amount: order.amount, owner_id: ownerId, store_id: storeId, affiliate_eligible: eligible, affiliate_signup_at: signupAt, email },
    headers).times(times);
  return api;
}

test('one affiliate account serves current and future products and keeps dashboard access private', async t => {
  const { db, fetch, createAccount, accessCode } = await setup(t);
  assert.equal((await createAccount('OTHER123', 'other@example.test', false)).status, 403);
  assert.equal((await createAccount('promote01', 'unique@example.test')).status, 409);
  await db.prepare("INSERT INTO affiliate_products (id, name, destination, mode) VALUES ('future-app', 'Future & App', '/produk', 'subscription')").run();
  const legacy = await fetch('/affiliate');
  assert.equal(legacy.status, 308);
  assert.equal(legacy.headers.get('Location'), '/affiliate-program');
  const landing = await fetch('/affiliate-program');
  assert.equal(landing.headers.get('Referrer-Policy'), 'same-origin');
  const publicPage = await landing.text();
  assert.match(publicPage, /aria-label="Navigasi utama"/);
  const publicFooter = publicPage.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0];
  assert.ok(publicFooter);
  assert.doesNotMatch(publicFooter, /href="\/geraina\/android"/);
  assert.match(publicPage, /href="\/produk">Produk/);
  assert.match(publicPage, /id="cara-kerja"/);
  assert.match(publicPage, /action="\/affiliate-program\/register"/);
  assert.match(publicPage, /Sudah punya akun\? <a href="#masuk">Masuk/);
  assert.match(publicPage, /Kode ini berbeda dari kode afiliasi/);
  assert.match(publicPage, /href="\/affiliate-program\/recover">Lupa kode akses dasbor\?/);
  assert.match(publicPage, /href="\/kebijakan-privasi"/);
  assert.match(publicPage, /Kode akses dasbor/);
  assert.match(publicPage, /Rp 149\.000/);
  assert.match(publicPage, /Jumat/);
  assert.match(publicPage, /masa tunggu.*45 hari/);
  assert.match(publicPage, /Pembayaran diproses setelah peninjauan/);
  const login = await fetch('/affiliate-program/login', { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ access: accessCode }).toString() });
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('Location'), '/affiliate-program');
  assert.match(login.headers.get('Set-Cookie'), /Path=\/affiliate-program;/);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const chooser = await fetch('/affiliate-program/promote01');
  assert.match(await chooser.text(), /Future &amp; App/);
  assert.equal((await fetch('/affiliate/PROMOTE01/laundryos')).status, 404);
  const web = await fetch('/affiliate/PROMOTE01/web');
  assert.equal(new URL(web.headers.get('Location')).origin, 'https://wmp.dagangos.com');
  assert.equal(new URL(web.headers.get('Location')).pathname, '/api/affiliate/referral');
  const dapur = await fetch('/affiliate-program/PROMOTE01/dapuros');
  assert.equal(dapur.headers.get('Location'), `${origin}/dapuros`);
  assert.match(dapur.headers.get('Set-Cookie'), /__Host-dg-ref-dapuros=.*HttpOnly/);
  await fetch('/affiliate/PROMOTE01/geraina', { method: 'HEAD' });
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_visits').first('count'), 2);
  const dashboardResponse = await fetch('/affiliate-program', { headers: { Cookie: cookie } });
  const dashboard = await dashboardResponse.text();
  const dashboardFooter = dashboard.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0];
  assert.ok(dashboardFooter);
  assert.doesNotMatch(dashboardFooter, /href="\/geraina\/android"/);
  assert.match(dashboard, /PROMOTE01 &lt;operator entry&gt;/);
  assert.doesNotMatch(dashboard, /DagangOS Web|LaundryOS|AutoCareOS|SalonOS/);
  assert.doesNotMatch(dashboard, /affiliate-program\/PROMOTE01\/web/);
  assert.match(dashboard, /dagangos\.com\/affiliate-program\/PROMOTE01\/future-app/);
  assert.match(dashboard, /data-copy-for="link-geraina"/);
  assert.doesNotMatch(dashboard, /affiliate@example|merchant@example/);
  assert.equal(dashboardResponse.headers.get('Cache-Control'), 'no-store');
});

test('affiliate landing shows the current referral and payout settings', async t => {
  const { db, fetch } = await setup(t, 'merchant_product', 90);
  await db.prepare('UPDATE affiliate_policy SET referral_days = ?, conversion_days = ? WHERE id = 1').bind(21, 75).run();
  await db.prepare('UPDATE affiliate_payout_policy SET minimum_idr = ?, payout_day = ?, wait_days = ? WHERE id = 1').bind(200000, 20, 45).run();
  const html = await (await fetch('/affiliate-program')).text();
  assert.match(html, /21 \/ 75 hari/);
  assert.match(html, /Tautan berlaku 21 hari/);
  assert.match(html, /Rp 200\.000/);
  assert.match(html, /Jumat/);
  assert.match(html, /masa tunggu.*45 hari/);
});

test('affiliate dashboard reconciles earnings, holds, payout reservations and completed payments privately', async t => {
  const {db, fetch, accessCode, createAccount} = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  await createAccount('OTHER987', 'another@example.test');
  const otherId = await db.prepare("SELECT id FROM affiliates WHERE code = 'OTHER987'").first('id');
  const now = Date.now(), day = 86400000;
  async function sale(id, owner, amount, age, state='settled', product='geraina') {
    const paidAt = state === 'requested' ? null : new Date(now-age*day).toISOString();
    await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,paid_access_observed_at)
      VALUES (?,?,?,?,?,?,'pilot','starter','monthly',249000,249000,224100,?,?,?,?)`)
      .bind(id,id,product,`owner-${id}`,`store-${id}`,owner,now,state,paidAt,paidAt).run();
    if (amount !== null) await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,?,'commission',?,?)")
      .bind(id,owner,product,amount,now).run();
  }
  await sale('test-matured',affiliateId,200000,60);
  await sale('test-waiting',affiliateId,30000,10,'settled','dapuros');
  await sale('test-reversed',affiliateId,10000,70,'reversed');
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES ('test-reversed',?,'geraina','reversal',-10000,?)").bind(affiliateId,now).run();
  await sale('test-unsettled',affiliateId,null,2,'paid');
  await sale('other-private-order',otherId,900000,45);
  await db.prepare("INSERT INTO affiliate_attributions (owner_id,product_id,affiliate_id,source,policy_version,saved_at,expires_at) VALUES (?,'geraina',?,'signup_code','pilot',?,?)")
    .bind('attributed-owner',affiliateId,now,now+day).run();
  await db.prepare("INSERT INTO affiliate_bank_destinations VALUES (?,'ID_BCA','6789','cipher','nonce',?)").bind(affiliateId,now).run();
  const insertPayout = (id, owner, amount, status) => db.prepare(`INSERT INTO affiliate_payouts
    (id,affiliate_id,amount,bank_code,last_four,encrypted_details,nonce,destination_updated_at,created_at,status)
    VALUES (?,?,?,'ID_BCA','6789','cipher','nonce',?,?,?)`).bind(id,owner,amount,now,now,status).run();
  await insertPayout('paid-test',affiliateId,50000,'succeeded');
  await insertPayout('review-test',affiliateId,40000,'proposed');
  await insertPayout('other-private-payout',otherId,70000,'succeeded');
  const login = await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const html = await (await fetch('/affiliate-program',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(html, /Total komisi tercatat<\/span><strong>Rp 230\.000/);
  assert.match(html, /Dalam masa tunggu<\/span><strong>Rp 30\.000/);
  assert.match(html, /Saldo untuk peninjauan<\/span><strong>Rp 110\.000/);
  assert.match(html, /Pembayaran dalam proses<\/span><strong>Rp 40\.000/);
  assert.match(html, /Sudah dibayar<\/span><strong>Rp 50\.000/);
  assert.match(html, /1 rujukan akun pernah tersimpan/);
  assert.match(html, /Menunggu penyelesaian pembayaran/);
  assert.match(html, /Dibatalkan \/ dikembalikan/);
  assert.match(html, /Menunggu peninjauan/);
  assert.match(html, /Transfer berhasil/);
  assert.match(html, /Tidak perlu meminta penarikan/);
  assert.match(html, /BCA ···· 6789/);
  assert.doesNotMatch(html, /other-private-order|other-private-payout|900\.000/);
  await db.prepare("UPDATE affiliate_payouts SET status='approved',reviewed_at=?,reviewer='fixture' WHERE id='review-test'").bind(now).run();
  await db.prepare("UPDATE affiliate_payouts SET status='unknown' WHERE id='review-test'").run();
  const uncertain = await (await fetch('/affiliate-program',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(uncertain,/Saldo untuk peninjauan<\/span><strong>Rp 110\.000/);
  assert.match(uncertain,/Status transfer sedang diperiksa/);
});

test('affiliate dashboard carries a post-payment reversal forward without displaying a negative withdrawable balance', async t => {
  const {db,fetch,accessCode} = await setup(t,'merchant_product',90);
  const id = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now=Date.now(),paidAt=new Date(now-31*86400000).toISOString();
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES ('reversed-order','scope','geraina','owner','store',?,'pilot','starter','monthly',149000,149000,134100,?,'reversed',?)`).bind(id,now,paidAt).run();
  await db.prepare("INSERT INTO affiliate_ledger VALUES ('reversed-order',?,'geraina','commission',14900,NULL,?)").bind(id,now).run();
  await db.prepare("INSERT INTO affiliate_ledger VALUES ('reversed-order',?,'geraina','reversal',-14900,NULL,?)").bind(id,now).run();
  await db.prepare(`INSERT INTO affiliate_payouts (id,affiliate_id,amount,bank_code,last_four,encrypted_details,nonce,destination_updated_at,created_at,status)
    VALUES ('paid',?,14900,'ID_BCA','1234','cipher','nonce',?,?,'succeeded')`).bind(id,now,now).run();
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const html=await (await fetch('/affiliate-program',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(html,/Saldo untuk peninjauan<\/span><strong>Rp 0/);
  assert.match(html,/Saldo untuk peninjauan masih kurang Rp 14\.900/);
});

test('recent activity includes new unpaid orders even when older paid activity fills the history', async t => {
  const {db,fetch,accessCode} = await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now=Date.now(),paidAt=new Date(now-40*86400000).toISOString();
  for (let i=0;i<21;i++) {
    const order=`old-paid-${i}`;
    await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
      VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`)
      .bind(order,order,`owner-${i}`,`store-${i}`,id,now,paidAt).run();
  }
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state)
    VALUES ('new-unpaid','new-unpaid','geraina','new-owner','new-store',?,'pilot','starter','monthly',149000,149000,134100,?,'requested')`).bind(id,now).run();
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const html=await (await fetch('/affiliate-program',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(html,/new-unpaid/);
  assert.match(html,/Menunggu pembayaran/);
  assert.doesNotMatch(html,/old-paid-0</);
});

test('affiliates can customize a code without losing history or breaking old referrals', async t => {
  const {db,fetch,mock,accessCode,createAccount} = await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  await createAccount('OTHER987','other@example.test');
  // Recreate the populated pre-migration database, then prove the upgrade
  // backfills existing codes and can be rerun without losing their ownership.
  for (const name of ['affiliate_code_before_insert','affiliate_code_after_insert','affiliate_code_before_update','affiliate_code_after_update']) {
    await db.exec(`DROP TRIGGER ${name}`);
  }
  await db.exec('DROP TABLE affiliate_code_registry');
  const upgrade=(await readFile('migrations/0011_affiliate_code_registry.sql','utf8')).replace(/^--.*$/gm,'').trim().replace(/;\n\n/g,';\u0000').replace(/\n/g,' ').replace(/\u0000/g,'\n');
  await db.exec(upgrade);
  await db.exec(upgrade);
  assert.equal(await db.prepare('SELECT affiliate_id FROM affiliate_code_registry WHERE code = ?').bind('PROMOTE01').first('affiliate_id'),id);
  const now=Date.now();
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES ('prior-order','prior','geraina','prior','prior',?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`).bind(id,now,new Date(now).toISOString()).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES ('prior-order',?,'geraina','commission',14900,?)").bind(id,now).run();
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const change=(code,customHeaders={}) => fetch('/affiliate-program/kode',{method:'POST',headers:{Origin:origin,Cookie:cookie,...customHeaders},body:new URLSearchParams({code}).toString()});
  assert.equal((await fetch('/affiliate-program/kode',{method:'POST',headers:{Origin:origin},body:'code=MYSHOP88'})).status,401);
  assert.equal((await change('MYSHOP88',{Origin:'https://evil.test'})).status,403);
  assert.equal((await change('bad-code')).status,400);
  assert.equal((await change('dashboard')).status,400);
  const brand = await change('dagangos');
  assert.equal(brand.status,400);
  assert.match(await brand.text(), /dicadangkan untuk DagangOS/);
  assert.equal((await createAccount('DAGANGOS','brand@example.test')).status,400);
  const duplicate = await change('other987');
  assert.equal(duplicate.status,409);
  assert.match(await duplicate.text(), /sudah digunakan/);
  assert.equal(await db.prepare('SELECT code FROM affiliates WHERE id = ?').bind(id).first('code'),'PROMOTE01');
  const changed=await change('myshop88');
  assert.equal(changed.status,200);
  assert.match(await changed.text(),/MYSHOP88/);
  assert.equal(await db.prepare('SELECT code FROM affiliates WHERE id = ?').bind(id).first('code'),'MYSHOP88');
  assert.equal(await db.prepare("SELECT SUM(amount) AS total FROM affiliate_ledger WHERE affiliate_id = ?").bind(id).first('total'),14900);
  const dashboard=await (await fetch('/affiliate-program',{headers:{Cookie:cookie}})).text();
  assert.match(dashboard,/Ubah kode afiliasi/);
  assert.match(dashboard,/affiliate-program\/MYSHOP88\/geraina/);
  assert.match(dashboard,/Rp 14\.900/);
  for(const code of ['PROMOTE01','MYSHOP88']){
    for(const product of ['geraina','dapuros']){
      const link=await fetch(`/affiliate-program/${code}/${product}`);
      assert.equal(link.status,303);
      assert.equal(link.headers.get('Location'),`${origin}/${product}`);
      const lookup=await fetch(`/api/affiliate/signup?product=${product}`,{headers:{'X-Affiliate-Code':code.toLowerCase()}});
      // The product signup forms require the validated code to match the one
      // the customer typed, including when it is a previous affiliate code.
      assert.deepEqual(await lookup.json(),{available:true,code});
    }
  }
  mock.get('https://geraina.test').intercept({path:'/api/auth/me',method:'GET'}).reply(200,
    {id:ownerId,role:'Owner',current_module:'geraina',is_store_owner:true,plan:'trial',email:'merchant@example.test',affiliate_signup_at:new Date(now-1000).toISOString()},headers).times(2);
  const claim=code=>fetch('/api/affiliate/signup?product=geraina',{method:'POST',headers:{Origin:origin,Authorization:'Bearer authenticated.sandbox-owner.test','X-Affiliate-Code':code}});
  assert.deepEqual(await (await claim('PROMOTE01')).json(),{available:true,code:'PROMOTE01'});
  // A different affiliate's code cannot overwrite an existing attribution.
  assert.deepEqual(await (await claim('OTHER987')).json(),{available:true,code:'MYSHOP88'});
  assert.equal(await db.prepare('SELECT affiliate_id FROM affiliate_attributions WHERE owner_id = ? AND product_id = ?').bind(ownerId,'geraina').first('affiliate_id'),id);
  assert.equal((await createAccount('PROMOTE01','different@example.test')).status,409);
  assert.equal((await createAccount('MYSHOP88','different@example.test')).status,409);
  for(const [product,code,letter] of [['geraina','PROMOTE01','e'],['dapuros','MYSHOP88','f']]){
    const order=cart(product,'monthly',letter); backend(mock,order);
    const quote=await (await submit(fetch,order,'',{affiliate_code:code})).text();
    assert.match(quote,/MYSHOP88/);
    assert.equal(await db.prepare('SELECT affiliate_id FROM affiliate_attributions WHERE owner_id = ? AND product_id = ?').bind(ownerId,product).first('affiliate_id'),id);
  }
  assert.equal((await change('PROMOTE01')).status,200);
  assert.equal((await fetch('/affiliate-program/MYSHOP88/geraina')).status,303);
  const other=(await db.prepare("SELECT id FROM affiliates WHERE code = 'OTHER987'").first('id'));
  await assert.rejects(db.prepare('UPDATE affiliates SET code = ? WHERE id = ?').bind('MYSHOP88',other).run());
});

test('dashboard filters and exports the same affiliate history beyond the first page', async t => {
  const {db,fetch,accessCode,createAccount} = await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  await createAccount('OTHER987','other@example.test');
  const other=await db.prepare("SELECT id FROM affiliates WHERE code = 'OTHER987'").first('id');
  const now=Date.now();
  for(let i=0;i<25;i++){
    const order=`DG-${i%2?'dapuros':'geraina'}-${String(i).padStart(32,'0')}`;
    await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state)
      VALUES (?,?,?,?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'requested')`)
      .bind(order,order,i%2?'dapuros':'geraina',`owner-${i}`,`store-${i}`,id,now).run();
  }
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state)
    VALUES ('private-other-order','other','geraina','other','other',?,'pilot','starter','monthly',149000,149000,134100,?,'requested')`).bind(other,now).run();
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const post = (path,values,requestOrigin=origin) => fetch(path,{method:'POST',headers:{Origin:requestOrigin,Cookie:cookie},body:new URLSearchParams(values).toString()});
  const filtered=await post('/affiliate-program/dashboard',{product:'dapuros',state:'requested'});
  const html=await filtered.text();
  assert.equal(filtered.status,200);
  assert.match(html,/12 aktivitas/);
  assert.match(html,/DG-dapuros-00000000000000000000000000000023/);
  assert.doesNotMatch(html,/DG-geraina-00000000000000000000000000000024|private-other-order/);
  const second=await post('/affiliate-program/dashboard',{activity_page:'2'});
  const secondHtml=await second.text();
  assert.match(secondHtml,/25 aktivitas · Halaman 2 dari 2/);
  assert.match(secondHtml,/DG-geraina-00000000000000000000000000000000/);
  const csv=await post('/affiliate-program/export/aktivitas',{product:'dapuros',state:'requested'});
  const text=await csv.text();
  assert.equal(csv.status,200);
  assert.match(csv.headers.get('Content-Type'),/text\/csv/);
  assert.equal(csv.headers.get('Cache-Control'),'no-store');
  assert.equal(text.trim().split('\r\n').length,13);
  assert.doesNotMatch(text,/geraina|private-other-order/i);
  assert.equal((await post('/affiliate-program/export/aktivitas',{},'https://evil.test')).status,403);
  assert.equal((await fetch('/affiliate-program/export/aktivitas',{method:'POST',headers:{Origin:origin},body:''})).status,401);
});

test('CSV streams all history safely across multiple chunks', async t => {
  const {db,fetch,accessCode} = await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now=Date.now();
  await db.prepare("UPDATE affiliate_products SET name = '=formula' WHERE id = 'geraina'").run();
  const insert=db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'requested')`);
  for(let start=0;start<205;start+=50){
    const batch=[];
    for(let i=start;i<Math.min(start+50,205);i++){
      const order=`bulk-${String(i).padStart(4,'0')}`;
      batch.push(insert.bind(order,order,order,order,id,now));
    }
    await db.batch(batch);
  }
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const response=await fetch('/affiliate-program/export/aktivitas',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:''});
  const lines=(await response.text()).trim().split('\r\n');
  assert.equal(lines.length,206);
  assert.match(lines[1],/"'=formula","bulk-0204"/);
  assert.match(lines[205],/"bulk-0000"/);
});

test('earnings trend uses recorded ledger events and the selected period without changing lifetime totals', async t => {
  const {db,fetch,accessCode}=await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now=Date.now(), old=now-200*86400000;
  await db.prepare('UPDATE affiliates SET created_at = ? WHERE id = ?').bind(old-86400000,id).run();
  for(const [order,recorded,amount] of [['trend-old',old,10000],['trend-now',now-1000,20000]]){
    await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
      VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`)
      .bind(order,order,order,order,id,now,new Date(recorded).toISOString()).run();
    await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',?,?)").bind(order,id,amount,recorded).run();
  }
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const render=months=>fetch('/affiliate-program/dashboard',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:new URLSearchParams({months}).toString()});
  const three=await (await render('3')).text(), twelve=await (await render('12')).text();
  assert.match(three,/Total komisi tercatat<\/span><strong>Rp 30\.000/);
  assert.match(twelve,/Total komisi tercatat<\/span><strong>Rp 30\.000/);
  const chart = html => html.match(/<section id="tren"[\s\S]*?<\/section>/)?.[0] || '';
  assert.doesNotMatch(chart(three),/Rp 10\.000/);
  assert.match(chart(twelve),/Rp 10\.000/);
  assert.match(three,/Komisi bersih dicatat per bulan/);
});

test('successful payout records are private and printable without exposing bank account numbers', async t => {
  const {db,fetch,accessCode,createAccount}=await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const otherResult=await createAccount('OTHER987','other@example.test');
  const otherAccess=(await otherResult.json()).accessCode;
  const now=Date.now(),payoutId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',pendingId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  for(const [pid,status] of [[payoutId,'succeeded'],[pendingId,'proposed']]){
    await db.prepare(`INSERT INTO affiliate_payouts (id,affiliate_id,amount,bank_code,last_four,encrypted_details,nonce,destination_updated_at,created_at,status,completed_at)
      VALUES (?, ?,149000,'ID_BCA','7890','cipher','nonce',?,?,?,?)`).bind(pid,id,now,now,status,status==='succeeded'?now:null).run();
  }
  const login=async access=>{const r=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access}).toString()});return r.headers.get('Set-Cookie').split(';')[0]};
  const cookie=await login(accessCode), otherCookie=await login(otherAccess);
  assert.equal((await fetch(`/affiliate-program/pembayaran/${payoutId}`)).status,401);
  assert.equal((await fetch(`/affiliate-program/pembayaran/${payoutId}`,{headers:{Cookie:otherCookie}})).status,404);
  assert.equal((await fetch(`/affiliate-program/pembayaran/${pendingId}`,{headers:{Cookie:cookie}})).status,404);
  const receipt=await fetch(`/affiliate-program/pembayaran/${payoutId}`,{headers:{Cookie:cookie}});
  const text=await receipt.text();
  assert.equal(receipt.status,200);
  assert.equal(receipt.headers.get('Cache-Control'),'no-store');
  assert.match(text,/Rp 149\.000/);
  assert.match(text,/BCA ···· 7890/);
  assert.match(text,/bukan faktur pajak/);
  assert.match(text,/data-print-receipt/);
  assert.doesNotMatch(text,/encrypted_details|provider_id/);
  const exported=await fetch('/affiliate-program/export/pembayaran',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:'payout_state=succeeded'});
  const csv=await exported.text();
  assert.equal(exported.status,200);
  assert.match(csv,/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
  assert.doesNotMatch(csv,/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb|cipher|nonce/);
});

test('email verification creates an affiliate once and can recover dashboard access', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
  const messages = [];
  mock.get('https://api.resend.com').intercept({ path: '/emails', method: 'POST' }).reply(options => {
    messages.push(new Response(options.body).json());
    return { statusCode: 200, data: { id: 'email-fixture' }, responseOptions: headers };
  }).times(2);
  const register = () => fetch('/affiliate-program/register', { method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.10' },
    body: new URLSearchParams({ name: 'Mitra Testing', email: 'test@example.test',agreement:'yes',agreement_version:'2026-12-01-v2' }).toString() });
  const initialRegistration = await register();
  assert.equal(initialRegistration.status, 200, `${await initialRegistration.clone().text()} mocked messages=${messages.length}`);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliates').first('count'), 1);
  const link = new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]);
  const verify = link.pathname;
  assert.equal((await fetch(verify)).status, 200);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliates').first('count'), 1);
  const verifyBody = new URLSearchParams({token: verify.split('/').pop()}).toString();
  assert.equal((await fetch('/affiliate-program/verify', { method: 'POST', headers: { Origin: 'https://evil.test' }, body: verifyBody })).status, 403);
  const created = await fetch('/affiliate-program/verify', { method: 'POST', headers: { Origin: origin }, body: verifyBody });
  assert.equal(created.status, 200);
  const body = await created.text();
  assert.match(body, /data-copy-for="new-access"/);
  assert.match(body, /Kode akses berbeda dari kode afiliasi/);
  const code = body.match(/Kode afiliasi Anda: <strong>([A-F0-9]+)<\/strong>/)[1];
  assert.deepEqual(await db.prepare(`SELECT agreement.version, agreement.source FROM affiliate_agreement_acceptances agreement
    JOIN affiliates a ON a.id=agreement.affiliate_id WHERE a.code=?`).bind(code).first(),
    {version:'2026-12-01-v2',source:'signup'});
  const oldCookie = created.headers.get('Set-Cookie').split(';')[0];
  assert.match(await (await fetch('/affiliate-program', { headers: { Cookie: oldCookie } })).text(), new RegExp(code));
  assert.equal((await fetch('/affiliate-program/verify', { method: 'POST', headers: { Origin: origin }, body: verifyBody })).status, 410);
  assert.equal((await register()).status, 200);
  const recovery = new URL((await messages[1]).text.match(/https:\/\/\S+/)[0]).pathname;
  const recovered = await fetch('/affiliate-program/verify', { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({token: recovery.split('/').pop()}).toString() });
  assert.equal(recovered.status, 200);
  assert.match(await recovered.text(), new RegExp(code));
  assert.match(await (await fetch('/affiliate-program', { headers: { Cookie: oldCookie } })).text(), /Kode akses dasbor/);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliates').first('count'), 2);
  mock.assertNoPendingInterceptors();
});

test('hosted identity approval is required before a new affiliate can use referrals', async t => {
  const workflowId = '11111111-2222-4333-8444-555555555555';
  const sessionId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const { fetch, db, mock, accessCode } = await setup(t, 'merchant_product', 90, {
    AFFILIATE_IDENTITY_REQUIRED: 'on', DIDIT_AFFILIATE_WORKFLOW_ID: workflowId, DIDIT_AFFILIATE_API_KEY: 'identity-fixture',
  });
  const messages = [];
  mock.get('https://api.resend.com').intercept({ path: '/emails', method: 'POST' }).reply(options => {
    messages.push(new Response(options.body).json());
    return { statusCode: 200, data: { id: 'mail-fixture' }, responseOptions: headers };
  });
  const legacyLogin = await fetch('/affiliate-program/login', {
    method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ access: accessCode }).toString(),
  });
  assert.equal(legacyLogin.status, 303);
  const signUp = await fetch('/affiliate-program/register', {
    method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.20' },
    body: new URLSearchParams({ name: 'Application Test', email: 'kyc@example.test', agreement: 'yes', agreement_version: '2026-12-01-v2' }).toString(),
  });
  assert.equal(signUp.status, 200, `${await signUp.clone().text()} mocked messages=${messages.length}`);
  const token = new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]).pathname.split('/').pop();
  const emailVerified = await fetch('/affiliate-program/verify', {
    method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ token }).toString(),
  });
  const identityPath = '/affiliate-program/identitas';
  assert.equal(emailVerified.status, 303);
  assert.equal(emailVerified.headers.get('Location'), identityPath);
  const cookie = emailVerified.headers.get('Set-Cookie').split(';')[0];
  const account = await db.prepare('SELECT id, code, active FROM affiliates WHERE name=?').bind('Application Test').first();
  assert.equal(account.active, 0);
  const lookup = () => fetch('/api/affiliate/signup?product=geraina', { headers: { 'X-Affiliate-Code': account.code } });
  const referralLink = `/affiliate-program/${account.code}/geraina`;
  assert.equal((await (await lookup()).json()).code, null);
  assert.equal((await fetch(referralLink, { method: 'HEAD' })).status, 404);
  assert.equal((await fetch('/affiliate-program', { headers: { Cookie: cookie } })).headers.get('Location'), identityPath);
  assert.equal((await fetch(identityPath)).status, 303);
  const identity = (action, site = origin) => fetch(identityPath, {
    method: 'POST', headers: { Origin: site, Cookie: cookie }, body: new URLSearchParams({ action }).toString(),
  });
  assert.equal((await identity('continue', 'https://other.test')).status, 403);
  assert.match(await (await fetch(identityPath + '?status=Approved', { headers: { Cookie: cookie } })).text(), /Mulai verifikasi identitas/);

  const didit = mock.get('https://verification.didit.me');
  const hosted = 'https://verify.didit.me/id/session/fixtureToken';
  const session = { session_id: sessionId, vendor_data: account.id, workflow_id: workflowId };
  const identityRequests = [];
  didit.intercept({ path: '/v3/session/', method: 'POST' }).reply(options => {
    identityRequests.push(new Response(options.body).json());
    return { statusCode: 201, data: { ...session, url: hosted }, responseOptions: headers };
  });
  const started = await identity('continue');
  assert.equal(started.headers.get('Location'), hosted, `status=${started.status}, provider requests=${identityRequests.length}`);
  assert.deepEqual(await identityRequests[0], {
    workflow_id: workflowId, vendor_data: account.id, callback: origin + identityPath, callback_method: 'initiator', language: 'id',
  });
  const decision = response => didit.intercept({ path: `/v3/session/${sessionId}/decision/`, method: 'GET' })
    .reply(200, { ...session, session_kind: 'user', environment: 'live', ...response }, headers);
  decision({ status: 'In Progress', session_url: hosted });
  assert.equal((await identity('continue')).headers.get('Location'), hosted);
  decision({ status: 'In Review' });
  const reviewing = await (await identity('check')).text();
  assert.match(reviewing, /Verifikasi Anda sedang ditinjau/);
  assert.doesNotMatch(reviewing, /Lanjutkan verifikasi/);
  decision({ status: 'Declined' });
  assert.match(await (await identity('check')).text(), /Verifikasi identitas Anda ditolak/);
  assert.equal((await (await lookup()).json()).code, null);
  const approvedDecision = {
    status: 'Approved', id_verifications: [{ status: 'Approved', full_name: 'Verified Test', document_number: 'fixture-id-should-not-persist' }],
    face_matches: [{ status: 'Approved' }], liveness_checks: [{ status: 'Approved' }],
  };
  decision({ ...approvedDecision, vendor_data: 'different-application' });
  assert.equal((await identity('check')).status, 503);
  decision({ ...approvedDecision, environment: 'sandbox' });
  assert.equal((await identity('check')).status, 503);
  decision({ ...approvedDecision, liveness_checks: [] });
  assert.match(await (await identity('check')).text(), /belum dapat mengonfirmasi semua pemeriksaan/);
  assert.equal((await (await lookup()).json()).code, null);
  decision({ ...approvedDecision, liveness_checks: [{ status: 'In Review' }] });
  assert.match(await (await identity('check')).text(), /belum dapat mengonfirmasi semua pemeriksaan/);
  assert.equal((await (await lookup()).json()).code, null);
  decision(approvedDecision);
  const activated = await identity('check');
  assert.equal(activated.status, 200);
  assert.match(await activated.text(), /Identitas terverifikasi/);
  assert.equal((await (await lookup()).json()).code, account.code);
  assert.equal((await fetch(referralLink, { method: 'HEAD' })).status, 303);
  assert.deepEqual(await db.prepare('SELECT active, name FROM affiliates WHERE id=?').bind(account.id).first(), { active: 1, name: 'Verified Test' });
  const stored = await db.prepare('SELECT * FROM affiliate_identity_checks WHERE affiliate_id=?').bind(account.id).first();
  assert.deepEqual(Object.keys(stored).sort(), ['affiliate_id', 'provider_session_id', 'verified_at']);
  assert.equal(stored.provider_session_id, sessionId);
  assert.ok(stored.verified_at);
  assert.match(await (await fetch('/affiliate-program', { headers: { Cookie: cookie } })).text(), /Dasbor Afiliasi/);
  mock.assertNoPendingInterceptors();
});

test('affiliate identity quota limits new Didit sessions while allowing existing sessions to finish', async t => {
  const workflowId = '11111111-2222-4333-8444-555555555555';
  const sessionId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const hosted = 'https://verify.didit.me/id/session/quotaFixture';
  const { fetch, db, mock, createAccount } = await setup(t, 'merchant_product', 90, {
    AFFILIATE_IDENTITY_REQUIRED: 'on', DIDIT_AFFILIATE_WORKFLOW_ID: workflowId, DIDIT_AFFILIATE_API_KEY: 'identity-fixture',
  });
  const applicant = async code => {
    const { accessCode } = await (await createAccount(code, `${code}@example.test`)).json();
    const id = await db.prepare('UPDATE affiliates SET active = 0 WHERE code = ? RETURNING id').bind(code).first('id');
    await db.prepare('INSERT INTO affiliate_identity_checks (affiliate_id) VALUES (?)').bind(id).run();
    return {
      id,
      identity: action => fetch('/affiliate-program/identitas', {
        method: 'POST', headers: { Origin: origin, Cookie: `__Secure-dg-affiliate=${accessCode}` },
        body: new URLSearchParams({ action }).toString(),
      }),
    };
  };
  const applicants = [await applicant('QUOTAFIRST'), await applicant('QUOTASECOND')];
  const jakarta = new Date(Date.now() + 7 * 3600000);
  const period = jakarta.toISOString().slice(0, 7);
  const previous = new Date(Date.UTC(jakarta.getUTCFullYear(), jakarta.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  await db.batch(Array.from({ length: 49 }, (_, i) => db.prepare(
    'INSERT INTO affiliate_identity_starts VALUES (?, ?, ?, ?, ?)',
  ).bind(`seed-${i}`, applicants[0].id, i < 24 ? period : previous, 1, 2)));

  const didit = mock.get('https://verification.didit.me');
  didit.intercept({ path: '/v3/session/', method: 'POST' }).reply(201, async options => {
    const { vendor_data } = await new Response(options.body).json();
    return { url: hosted, session_id: sessionId, workflow_id: workflowId, vendor_data };
  }, headers);
  const outcomes = await Promise.all(applicants.map(account => account.identity('continue')));
  assert.deepEqual(outcomes.map(response => response.status).sort(), [303, 429]);
  const winner = applicants[outcomes.findIndex(response => response.status === 303)];
  const nextApplicant = applicants[outcomes.findIndex(response => response.status === 429)];
  assert.match(await outcomes.find(response => response.status === 429).text(), /tanggal 1 bulan depan/);
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM affiliate_identity_starts WHERE period = ?').bind(period).first('total'), 25);

  const boundSession = { session_id: sessionId, session_kind: 'user', workflow_id: workflowId, vendor_data: winner.id, environment: 'live' };
  const diditDecision = response => didit.intercept({ path: `/v3/session/${sessionId}/decision/`, method: 'GET' })
    .reply(200, { ...boundSession, ...response }, headers);
  diditDecision({ status: 'In Progress', session_url: hosted });
  assert.equal((await winner.identity('continue')).headers.get('Location'), hosted);
  diditDecision({ status: 'Expired' });
  assert.equal((await winner.identity('continue')).status, 429);
  diditDecision({
    status: 'Approved', id_verifications: [{ status: 'Approved', full_name: 'Verified Test' }],
    face_matches: [{ status: 'Approved' }], liveness_checks: [{ status: 'Approved' }],
  });
  assert.match(await (await winner.identity('check')).text(), /Identitas terverifikasi/);

  await db.prepare('UPDATE affiliate_identity_starts SET period = ? WHERE period = ?').bind(previous, period).run();
  didit.intercept({ path: '/v3/session/', method: 'POST' }).reply(503, {}, headers);
  assert.equal((await nextApplicant.identity('continue')).status, 503);
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM affiliate_identity_starts WHERE period = ?').bind(period).first('total'), 1);

  const { promise: requested, resolve: onRequest } = Promise.withResolvers();
  const { promise: releaseResponse, resolve: sendResponse } = Promise.withResolvers();
  didit.intercept({ path: '/v3/session/', method: 'POST' }).reply(201, async () => {
    onRequest();
    await releaseResponse;
    return { url: hosted, session_id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', workflow_id: workflowId, vendor_data: nextApplicant.id };
  }, headers);
  const firstClick = nextApplicant.identity('continue');
  await Promise.race([requested, firstClick.then(() => assert.fail('Didit request did not start'))]);
  try {
    assert.equal((await nextApplicant.identity('continue')).headers.get('Location'), '/affiliate-program/identitas');
  } finally {
    sendResponse();
  }
  assert.equal((await firstClick).headers.get('Location'), hosted);
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM affiliate_identity_starts WHERE period = ?').bind(period).first('total'), 2);
  mock.assertNoPendingInterceptors();
});

test('existing affiliates can accept versioned terms without losing their account or earnings', async t => {
  const {fetch,db,createAccount}=await setup(t,'merchant_product',90);
  const terms=await fetch('/affiliate-program/ketentuan/2026-12-01-v2');
  assert.equal(terms.status,200);assert.match(await terms.text(),/minimal 45 hari/);
  const withoutAgreement=await fetch('/affiliate-program/register',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.42'},
    body:new URLSearchParams({name:'Mitra',email:'mitra@example.test'}).toString()});
  assert.equal(withoutAgreement.status,400);
  const account=await (await createAccount('LEGACY99','legacy@example.test')).json();
  const id=await db.prepare("SELECT id FROM affiliates WHERE code='LEGACY99'").first('id');
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES ('legacy-order','legacy-order','geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`)
    .bind(ownerId,storeId,id,Date.now(),new Date().toISOString()).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES ('legacy-order',?,'geraina','commission',14900,?)").bind(id,Date.now()).run();
  const login=await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:account.accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  assert.match(await (await fetch('/affiliate-program',{headers:{Cookie:cookie}})).text(),/Baca dan setujui ketentuan/);
  const accept=(site,version)=>fetch('/affiliate-program/agreement/accept',{method:'POST',headers:{Origin:site,Cookie:cookie},body:new URLSearchParams({version}).toString()});
  assert.equal((await accept('https://evil.test','2026-12-01-v2')).status,403);
  assert.equal((await accept(origin,'outdated')).status,400);
  assert.equal((await accept(origin,'2026-12-01-v2')).status,303);
  assert.equal((await accept(origin,'2026-12-01-v2')).status,303);
  assert.deepEqual(await db.prepare('SELECT version,source FROM affiliate_agreement_acceptances WHERE affiliate_id=?').bind(id).first(),
    {version:'2026-12-01-v2',source:'dashboard'});
  await assert.rejects(db.prepare('DELETE FROM affiliate_agreement_acceptances WHERE affiliate_id=?').bind(id).run());
  const dashboard=await (await fetch('/affiliate-program',{headers:{Cookie:cookie}})).text();
  assert.match(dashboard,/LEGACY99/);assert.match(dashboard,/Rp 14\.900/);
});

test('expired signup requests and their consent drafts can be cleaned up safely', async t => {
  const {fetch,db,mock}=await setup(t,'merchant_product',90);
  mock.get('https://api.resend.com').intercept({path:'/emails',method:'POST'}).reply(200,{id:'fixture-mail'},headers).times(2);
  const register=email=>fetch('/affiliate-program/register',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.88'},
    body:new URLSearchParams({name:'Test',email,agreement:'yes',agreement_version:'2026-12-01-v2'}).toString()});
  assert.equal((await register('old@example.test')).status,200);
  await db.prepare('UPDATE affiliate_verification_requests SET expires_at=?').bind(Date.now()-2*86400000).run();
  assert.equal((await register('new@example.test')).status,200);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_verification_requests').first('n'),1);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_signup_agreements').first('n'),1);
  mock.assertNoPendingInterceptors();
});

test('dedicated email recovery preserves the affiliate account, earnings and bank details', async t => {
  const { fetch, db, mock, accessCode } = await setup(t, 'merchant_product', 90);
  const affiliate = await db.prepare("SELECT id, code, name, email_hash, created_at FROM affiliates WHERE code = 'PROMOTE01'").first();
  const orderId = `DG-geraina-${'a'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES (?,?,'geraina',?,?,?,'pilot-1','starter','monthly',149000,149000,134100,?,'settled',?)`)
    .bind(orderId,'geraina:fixture-owner',ownerId,storeId,affiliate.id,Date.now()+1000,new Date().toISOString()).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)")
    .bind(orderId,affiliate.id,Date.now()).run();
  await db.prepare("INSERT INTO affiliate_visits (id,affiliate_id,product_id,visited_at) VALUES (?,?, 'geraina',?)")
    .bind('33333333-3333-4333-8333-333333333333',affiliate.id,Date.now()).run();
  await db.prepare("INSERT INTO affiliate_bank_destinations VALUES (?,'ID_BCA','1234','fixture','fixture',?)").bind(affiliate.id,Date.now()).run();
  const before = await db.prepare("SELECT id, code, name, email_hash, created_at FROM affiliates WHERE id = ?").bind(affiliate.id).first();
  const login = await fetch('/affiliate-program/login', {method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const oldCookie = login.headers.get('Set-Cookie').split(';')[0];
  const messages = [];
  mock.get('https://api.resend.com').intercept({path:'/emails',method:'POST'}).reply(options => {
    messages.push(new Response(options.body).json());
    return {statusCode:200,data:{id:'email-fixture'},responseOptions:headers};
  });
  const recover = email => fetch('/affiliate-program/recover',{method:'POST',
    headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.22'},body:new URLSearchParams({email}).toString()});
  const form = await (await fetch('/affiliate-program/recover')).text();
  assert.match(form, /Pemulihan tidak membuat akun baru/);
  const unknown = await recover('missing@example.test');
  const sent = await recover('AFFILIATE@example.test');
  assert.equal(unknown.status,200);
  assert.equal(await unknown.text(),await sent.text());
  assert.equal(messages.length,1);
  const recoveryPath = new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]).pathname;
  const recoveryToken = recoveryPath.split('/').pop();
  assert.equal((await fetch(`/affiliate-program/verify/${recoveryToken}`)).status,410);
  assert.equal((await fetch(recoveryPath)).status,200);
  const body = new URLSearchParams({token:recoveryToken}).toString();
  assert.equal((await fetch('/affiliate-program/recover/verify',{method:'POST',headers:{Origin:'https://evil.test'},body})).status,403);
  const restored = await fetch('/affiliate-program/recover/verify',{method:'POST',headers:{Origin:origin},body});
  assert.equal(restored.status,200);
  assert.match(await restored.text(), /Kode afiliasi Anda tetap <strong>PROMOTE01<\/strong>/);
  assert.equal((await fetch('/affiliate-program/recover/verify',{method:'POST',headers:{Origin:origin},body})).status,410);
  assert.deepEqual(await db.prepare("SELECT id, code, name, email_hash, created_at FROM affiliates WHERE id = ?").bind(affiliate.id).first(),before);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliates').first('n'),1);
  assert.equal(await db.prepare('SELECT SUM(amount) AS n FROM affiliate_ledger WHERE affiliate_id = ?').bind(affiliate.id).first('n'),14900);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_visits WHERE affiliate_id = ?').bind(affiliate.id).first('n'),1);
  assert.equal(await db.prepare('SELECT last_four FROM affiliate_bank_destinations WHERE affiliate_id = ?').bind(affiliate.id).first('last_four'),'1234');
  const dashboard = await (await fetch('/affiliate-program',{headers:{Cookie:restored.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(dashboard,/PROMOTE01/);
  assert.match(dashboard,/Rp 14\.900/);
  assert.doesNotMatch(await (await fetch('/affiliate-program',{headers:{Cookie:oldCookie}})).text(),/Halo, PROMOTE01/);
  mock.assertNoPendingInterceptors();
});

test('recovery rejects expired links and never creates accounts for unknown or inactive emails', async t => {
  const {fetch, db, mock} = await setup(t, 'merchant_product', 90);
  const messages = [];
  mock.get('https://api.resend.com').intercept({path:'/emails',method:'POST'}).reply(options => {
    messages.push(new Response(options.body).json());
    return {statusCode:200,data:{id:'email-fixture'},responseOptions:headers};
  }).times(2);
  const recover = email => fetch('/affiliate-program/recover',{method:'POST',
    headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.24'},body:new URLSearchParams({email}).toString()});
  assert.equal((await recover('affiliate@example.test')).status,200);
  const path = new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]).pathname;
  await db.prepare('UPDATE affiliate_verification_requests SET expires_at = ?').bind(Date.now()-1).run();
  assert.equal((await fetch(path)).status,410);
  assert.equal((await fetch('/affiliate-program/recover/verify',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({token:path.split('/').pop()}).toString()})).status,410);
  assert.equal((await recover('affiliate@example.test')).status,200);
  const pendingPath = new URL((await messages[1]).text.match(/https:\/\/\S+/)[0]).pathname;
  await db.prepare("UPDATE affiliates SET active = 0 WHERE code = 'PROMOTE01'").run();
  assert.equal((await fetch('/affiliate-program/recover/verify',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({token:pendingPath.split('/').pop()}).toString()})).status,403);
  const inactive = await recover('affiliate@example.test');
  const unknown = await recover('nobody@example.test');
  assert.equal(await inactive.text(),await unknown.text());
  assert.equal(messages.length,2);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliates').first('n'),1);
  mock.assertNoPendingInterceptors();
});

test('enrollment rejects cross-site requests, expired links, and repeated email requests', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
  const messages = [];
  mock.get('https://api.resend.com').intercept({ path: '/emails', method: 'POST' }).reply(options => {
    messages.push(new Response(options.body).json());
    return { statusCode: 200, data: { id: 'email-fixture' }, responseOptions: headers };
  }).times(3);
  const registration = originHeader => fetch('/affiliate-program/register', { method: 'POST',
    headers: { Origin: originHeader, 'CF-Connecting-IP': '192.0.2.11' },
    body: new URLSearchParams({ name: 'Partner', email: 'partner@example.test',agreement:'yes',agreement_version:'2026-12-01-v2' }).toString() });
  assert.equal((await registration('https://evil.test')).status, 403);
  for (let i = 0; i < 3; i++) assert.equal((await registration(origin)).status, 200);
  assert.equal((await registration(origin)).status, 429);
  const verification = new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]).pathname;
  const visit = await fetch(verification);
  assert.equal(visit.headers.get('Referrer-Policy'), 'origin');
  await db.prepare('UPDATE affiliate_verification_requests SET expires_at = ?').bind(Date.now() - 1).run();
  assert.equal((await fetch(verification)).status, 410);
  assert.equal((await fetch('/affiliate-program/verify', { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({token: verification.split('/').pop()}).toString() })).status, 410);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliates').first('count'), 1);
  mock.assertNoPendingInterceptors();
});

test('bank destination is encrypted and saved only after same-session email verification', async t => {
  const { fetch, db, mock, accessCode } = await setup(t, 'merchant_product', 90);
  const login = await fetch('/affiliate-program/login', {method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const messages=[];
  mock.get('https://api.resend.com').intercept({path:'/emails',method:'POST'}).reply(options=>{
    messages.push(new Response(options.body).json());
    return {statusCode:200,data:{id:'test'},responseOptions:headers};
  });
  const before=await (await fetch('/affiliate-program',{headers:{Cookie:cookie}})).text();
  assert.match(before, /<optgroup label="Bank syariah">/);
  assert.match(before, /<option value="ID_BSI">Bank Syariah Indonesia \(BSI\)<\/option>/);
  assert.match(before, /<option value="ID_MUAMALAT">Bank Muamalat<\/option>/);
  assert.match(before, /<option value="ID_BCA_SYR">BCA Syariah<\/option>/);
  const fields={email:'affiliate@example.test',bank:'ID_BSI',account_name:'Ayu Test',account_number:'1234567890'};
  const submitBank=(fields,cookieValue=cookie)=>fetch('/affiliate-program/bank',{method:'POST',
    headers:{Origin:origin,Cookie:cookieValue},body:new URLSearchParams(fields).toString()});
  assert.equal((await submitBank({...fields,email:'other@example.test'})).status,400);
  assert.equal((await submitBank({...fields,bank:'ID_GOPAY'})).status,400);
  assert.equal((await submitBank(fields)).status,200);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_bank_destinations').first('count'),0);
  const pending=await db.prepare('SELECT * FROM affiliate_bank_change_requests').first();
  assert.doesNotMatch(JSON.stringify(pending),/1234567890|Ayu Test/);
  const link=new URL((await messages[0]).text.match(/https:\/\/\S+/)[0]).pathname;
  assert.equal((await fetch(link)).status,401);
  const confirmBody=new URLSearchParams({token:link.split('/').pop()}).toString();
  assert.equal((await fetch('/affiliate-program/bank/verify',{method:'POST',headers:{Origin:'https://evil.test',Cookie:cookie},body:confirmBody})).status,403);
  const confirm=()=>fetch('/affiliate-program/bank/verify',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:confirmBody});
  assert.equal((await confirm()).status,200);
  assert.equal((await confirm()).status,410);
  const row=await db.prepare('SELECT * FROM affiliate_bank_destinations').first();
  assert.equal(row.bank_code,'ID_BSI');assert.equal(row.last_four,'7890');
  assert.doesNotMatch(JSON.stringify(row),/1234567890|Ayu Test/);
  const key=await crypto.subtle.importKey('raw',new Uint8Array(32),'AES-GCM',false,['decrypt']);
  const decrypted=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(row.nonce,'hex'),additionalData:new TextEncoder().encode(row.affiliate_id)},key,Buffer.from(row.encrypted_details,'hex'));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decrypted)),{name:'Ayu Test',number:'1234567890'});
  const dashboard=await (await fetch('/affiliate-program',{headers:{Cookie:cookie}})).text();
  assert.match(dashboard,/Bank Syariah Indonesia \(BSI\) ···· 7890/);
  assert.match(dashboard, /<option value="ID_BSI" selected>/);
  mock.assertNoPendingInterceptors();
});

test('Geraina annual checkout verifies the offer, creates one invoice, and records one settled commission and reversal', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product');
  const order = cart('geraina', 'yearly', 'a');
  const referral = await fetch('/affiliate/PROMOTE01/geraina');
  const cookie = referral.headers.get('Set-Cookie').split(';')[0];
  const api = backend(mock, order, { times: 3 });
  const quote = await submit(fetch, order, cookie);
  assert.equal(quote.status, 200);
  const html = await quote.text();
  assert.match(html, /Rp 1\.490\.000/);
  assert.match(html, /Rp 1\.341\.000/);
  assert.match(html, />Lanjut ke pembayaran<\/button>/);
  const confirm_referral = html.match(/name="confirm_referral" value="([^"]+)"/)[1];
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_acquisitions').first('count'), 0);
  api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers).times(2);
  const xendit = mock.get('https://api.xendit.co');
  xendit.intercept({ path: '/v2/invoices', method: 'POST' }).reply(201,
    { external_id: order.orderId, amount: 1341000, currency: 'IDR', invoice_url: paymentUrl }, headers);
  const continued = await submit(fetch, order, cookie, { confirm_referral });
  assert.equal(continued.status, 303, await continued.clone().text());
  assert.equal(continued.headers.get('Location'), paymentUrl);
  const retry = await submit(fetch, order, cookie, { confirm_referral });
  assert.match(retry.headers.get('Location'), /^\/geraina\/order\?/);
  const receipt = new URL(retry.headers.get('Location'), origin).searchParams.get('receipt');
  const invoicePath = `/v2/invoices?external_id=${order.orderId}&limit=10`;
  const paidAt = '2026-11-15T02:00:00.000Z';
  const invoice = { external_id: order.orderId, amount: 1341000, paid_amount: 1341000, currency: 'IDR', paid_at: paidAt };
  const check = () => fetch('/api/subscriptions/payment-status', { method: 'POST', body: JSON.stringify({ receipt }) });
  xendit.intercept({ path: invoicePath }).reply(200, [{ ...invoice, status: 'PAID' }], headers);
  assert.deepEqual(await (await check()).json(), {
    orderId: order.orderId, module: 'geraina', tier: 'starter', period: 'yearly', amount: 1341000,
    ownerId, storeId, status: 'paid', paidAt, paymentUrl: null, acquisition: true, baseAmount: 1490000,
  });
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_ledger').first('count'), 0);
  xendit.intercept({ path: invoicePath }).reply(200, [{ ...invoice, status: 'SETTLED' }], headers).times(10);
  for (const result of await Promise.all(Array.from({ length: 10 }, check))) assert.equal((await result.json()).status, 'paid');
  assert.deepEqual((await db.prepare('SELECT kind, amount FROM affiliate_ledger').all()).results, [{ kind: 'commission', amount: 134100 }]);
  xendit.intercept({ path: invoicePath }).reply(200, [{ ...invoice, status: 'REFUNDED' }], headers);
  assert.equal((await (await check()).json()).status, 'refunded');
  xendit.intercept({ path: invoicePath }).reply(200, [{ ...invoice, status: 'SETTLED' }], headers);
  assert.equal((await (await check()).json()).status, 'refunded');
  assert.deepEqual((await db.prepare('SELECT kind, amount FROM affiliate_ledger ORDER BY kind').all()).results,
    [{ kind: 'commission', amount: 134100 }, { kind: 'reversal', amount: -134100 }]);
  mock.assertNoPendingInterceptors();
});

test('a self-referral stays full price and the global acquisition slot blocks a concurrent product checkout', async t => {
  const { fetch, db, mock } = await setup(t, 'global');
  const self = await fetch('/affiliate/PROMOTE01/dapuros');
  const cookie = self.headers.get('Set-Cookie').split(';')[0];
  const order = cart('dapuros', 'monthly', 'a');
  const other = cart('geraina', 'monthly', 'b');
  const api = backend(mock, order, { email: 'Affiliate@example.test' });
  backend(mock, other);
  api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers);
  mock.get('https://api.xendit.co').intercept({ path: '/v2/invoices', method: 'POST' })
    .reply(201, { external_id: order.orderId, amount: 249000, currency: 'IDR', invoice_url: paymentUrl }, headers);
  assert.equal((await submit(fetch, order, cookie)).headers.get('Location'), paymentUrl);
  assert.equal((await submit(fetch, other, '')).status, 409);
  assert.deepEqual(await db.prepare('SELECT affiliate_id, charged_amount FROM affiliate_acquisitions').first(),
    { affiliate_id: null, charged_amount: 249000 });
  mock.assertNoPendingInterceptors();
});

test('common Gmail aliases cannot earn self-referral discounts, while other domains keep distinct addresses', async t => {
  const {fetch,db,mock,createAccount}=await setup(t,'merchant_product',90);
  assert.equal((await createAccount('GMAIL123','Fi.Rst@gmail.com')).status,201);
  const referral=await fetch('/affiliate/GMAIL123/geraina');
  const cookie=referral.headers.get('Set-Cookie').split(';')[0];
  const order=cart('geraina','monthly','a');
  const api=backend(mock,order,{email:'first+merchant@googlemail.com',times:2});
  api.intercept({path:`/api/subscriptions/orders/${order.orderId}/reference`,method:'POST'}).reply(200,{ok:true},headers);
  mock.get('https://api.xendit.co').intercept({path:'/v2/invoices',method:'POST'}).reply(201,
    {external_id:order.orderId,amount:149000,currency:'IDR',invoice_url:paymentUrl},headers);
  const selfQuote=await submit(fetch,order,cookie);
  assert.equal(selfQuote.status,200);
  assert.match(await selfQuote.text(),/Kode afiliasi tidak dapat digunakan/);
  assert.equal((await submit(fetch,order,cookie,{proceed_without_referral:'yes'})).headers.get('Location'),paymentUrl);
  assert.deepEqual(await db.prepare('SELECT affiliate_id,charged_amount FROM affiliate_acquisitions WHERE order_id=?').bind(order.orderId).first(),
    {affiliate_id:null,charged_amount:149000});
  assert.equal((await createAccount('OTHER123','first@other.example')).status,201);
  const next=cart('dapuros','monthly','b');
  const nextReferral=await fetch('/affiliate/OTHER123/dapuros');
  backend(mock,next,{email:'first+merchant@other.example'});
  const quote=await submit(fetch,next,nextReferral.headers.get('Set-Cookie').split(';')[0]);
  assert.equal(quote.status,200);
  assert.match(await quote.text(),/Rp 224\.100/);
  mock.assertNoPendingInterceptors();
});

test('DapurOS uses its own list price and QR reconciliation requires matching settlement evidence', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product');
  const { headers: referralHeaders } = await fetch('/affiliate/PROMOTE01/dapuros');
  const cookie = referralHeaders.get('Set-Cookie').split(';')[0];
  const order = cart('dapuros', 'monthly', 'b');
  const api = backend(mock, order, { times: 2 });
  const quote = await (await submit(fetch, order, cookie)).text();
  assert.match(quote, /Rp 224\.100/);
  const confirm_referral = quote.match(/name="confirm_referral" value="([^"]+)"/)[1];
  api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers);
  const xendit = mock.get('https://api.xendit.co');
  xendit.intercept({ path: '/v2/invoices', method: 'POST' })
    .reply(201, { external_id: order.orderId, amount: 224100, currency: 'IDR', invoice_url: paymentUrl }, headers);
  assert.equal((await submit(fetch, order, cookie, { confirm_referral })).headers.get('Location'), paymentUrl);
  xendit.intercept({ path: `/v2/invoices?external_id=${order.orderId}&limit=10` }).reply(200, [{
    external_id: order.orderId, amount: 224100, paid_amount: 224100, currency: 'IDR', status: 'PAID', paid_at: '2026-11-15T02:00:00.000Z',
  }], headers).times(2);
  const reconcile = () => fetch('/api/affiliate/admin/reconcile', {
    method: 'POST', headers: { Authorization: 'Bearer operator-fixture' },
    body: JSON.stringify({ orderId: order.orderId, verifySettlement: true }),
  });
  const query = `/transactions?types=PAYMENT&reference_id=${order.orderId}&currency=IDR&limit=10`;
  const transaction = { id: 'txn_qr_fixture', reference_id: order.orderId, type: 'PAYMENT', currency: 'IDR',
    amount: 224100, cashflow: 'MONEY_IN', status: 'SUCCESS', settlement_status: 'SETTLED',
    refund_status:'NONE',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0 };
  const affiliateAuth = { authorization: `Basic ${Buffer.from('affiliate-fixture:').toString('base64')}` };
  xendit.intercept({ path: query, headers: affiliateAuth }).reply(200, { has_more: false, data: [{ ...transaction, amount: 1 }] }, headers);
  assert.equal((await (await reconcile()).json()).acquisitionState, 'paid');
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_ledger').first('count'), 0);
  xendit.intercept({ path: query, headers: affiliateAuth }).reply(200, { has_more: false, data: [transaction] }, headers);
  assert.equal((await (await reconcile()).json()).acquisitionState, 'settled');
  assert.deepEqual(await db.prepare('SELECT kind, amount, provider_reference FROM affiliate_ledger').first(),
    { kind: 'commission', amount: 24900, provider_reference: 'txn_qr_fixture' });
  mock.assertNoPendingInterceptors();
});

for (const [module, amount, commission] of [['geraina', 134100, 14900], ['dapuros', 224100, 24900]]) {
  test(`${module} Payment Session checkout grants access only on verified capture and credits settled commission once`, async t => {
    const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
    const referral = await fetch(`/affiliate/PROMOTE01/${module}`);
    const cookie = referral.headers.get('Set-Cookie').split(';')[0];
    const order = { ...cart(module, 'monthly', 'c'), paymentSession: true };
    const api = backend(mock, order, { times: 3 });
    const quote = await (await submit(fetch, order, cookie)).text();
    const confirm_referral = quote.match(/name="confirm_referral" value="([^"]+)"/)[1];
    api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers).times(2);
    const gateway = mock.get('https://api.xendit.co');
    const sessionId = `ps-${'c'.repeat(24)}`;
    const hosted = `https://checkout.xendit.co/sessions/${sessionId}`;
    const paymentId = 'py-11111111-1111-4111-8111-111111111111';
    const requestId = 'pr-22222222-2222-4222-8222-222222222222';
    const session = { payment_session_id: sessionId, reference_id: order.orderId, amount, currency: 'IDR',
      business_id: 'business-fixture', session_type: 'PAY', mode: 'PAYMENT_LINK', status: 'ACTIVE', payment_link_url: hosted };
    let createPayload;
    gateway.intercept({ path: '/sessions', method: 'POST' }).reply(201, async ({ body }) => {
      createPayload = await new Response(body).json();
      return session;
    }, headers);
    const start = await submit(fetch, order, cookie, { confirm_referral });
    assert.equal(start.status, 303, await start.clone().text());
    assert.equal(start.headers.get('Location'), hosted);
    assert.equal(createPayload.reference_id, order.orderId);
    assert.equal(createPayload.amount, amount);
    assert.equal(createPayload.session_type, 'PAY');
    assert.equal(createPayload.mode, 'PAYMENT_LINK');
    assert.equal(createPayload.currency, 'IDR');
    assert.equal(createPayload.success_return_url, createPayload.cancel_return_url);
    assert.equal(new URL(createPayload.success_return_url).pathname, `/${module}/order`);
    const retry = await submit(fetch, order, cookie, { confirm_referral });
    const orderPage = new URL(retry.headers.get('Location'), origin);
    assert.equal(orderPage.pathname, `/${module}/order`);
    const receipt = orderPage.searchParams.get('receipt');
    const status = () => fetch('/api/subscriptions/payment-status', { method: 'POST', body: JSON.stringify({ receipt }) });
    const sessionPath = `/sessions/${sessionId}`;
    gateway.intercept({ path: sessionPath }).reply(200, session, headers);
    assert.equal((await (await status()).json()).paymentUrl, hosted);
    const sessionPaid = { ...session, status: 'COMPLETED', payment_id: paymentId, payment_request_id: requestId };
    const paidAt = new Date().toISOString();
    const paymentRef = `${order.orderId}_TP8KnobUB_`;
    const capture = { payment_id: paymentId, payment_request_id: requestId, business_id: session.business_id, reference_id: paymentRef,
      status: 'SUCCEEDED', currency: 'IDR', request_amount: amount, captures: [{ capture_amount: amount, capture_timestamp: paidAt }] };
    const paymentPath = { path: `/v3/payments/${paymentId}`, headers: { 'api-version': '2024-11-11' } };
    gateway.intercept({ path: sessionPath }).reply(200, sessionPaid, headers).times(5);
    gateway.intercept(paymentPath).reply(200, { ...capture, request_amount: 1 }, headers);
    assert.equal((await (await status()).json()).status, 'unverified');
    gateway.intercept(paymentPath).reply(200, capture, headers).times(4);
    assert.equal((await (await status()).json()).status, 'paid');
    const webhook = (id, token, idField = 'payment_session_id') => fetch('/api/subscriptions/webhook', {
      method: 'POST', headers: { 'x-callback-token': token },
      body: JSON.stringify({ event: 'payment_session.completed', data: { reference_id: order.orderId, [idField]: id } }),
    });
    assert.equal((await webhook(sessionId, 'bad')).status, 403);
    assert.equal((await webhook('incorrect-session', 'webhook-fixture')).status, 200);
    let reconcilePayload;
    api.intercept({ path: '/api/subscriptions/reconcile', method: 'POST' }).reply(200, async ({ body }) => {
      reconcilePayload = await new Response(body).json();
      return { status: 'paid', activation: 'active' };
    }, headers);
    assert.equal((await webhook(sessionId, 'webhook-fixture', module === 'geraina' ? 'id' : 'payment_session_id')).status, 200);
    assert.deepEqual(reconcilePayload, { orderId: order.orderId });
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM affiliate_ledger').first('n'), 0);
    const reconcile = () => fetch('/api/affiliate/admin/reconcile', {
      method: 'POST', headers: { Authorization: 'Bearer operator-fixture' },
      body: JSON.stringify({ orderId: order.orderId, verifySettlement: true }),
    });
    const query = `/transactions?types=PAYMENT&product_id=${paymentId}&currency=IDR&limit=10`;
    const transaction = { id: 'txn_checkout_session', reference_id: paymentRef, product_id: paymentId, type: 'PAYMENT',
      amount, currency: 'IDR', status: 'SUCCESSFUL', cashflow: 'MONEY_IN', refund_status: 'NONE',
      amount_refunded_successfully: 0, reversal_status: 'NONE', reversal_amount_successful: 0 };
    gateway.intercept({ path: query }).reply(200, { has_more: false, data: [{ ...transaction, settlement_status: 'PENDING' }] }, headers);
    assert.equal((await (await reconcile()).json()).acquisitionState, 'paid');
    gateway.intercept({ path: query }).reply(200, { has_more: false, data: [{ ...transaction, settlement_status: 'SETTLED' }] }, headers).times(2);
    assert.equal((await (await reconcile()).json()).acquisitionState, 'settled');
    assert.equal((await (await reconcile()).json()).acquisitionState, 'settled');
    assert.deepEqual((await db.prepare('SELECT kind, amount, provider_reference FROM affiliate_ledger').all()).results,
      [{ kind: 'commission', amount: commission, provider_reference: transaction.id }]);
    mock.assertNoPendingInterceptors();
  });
}

test('provider SUCCESSFUL transaction only credits after settlement and becomes payout-verifiable', async t => {
  const { db } = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const order = `DG-geraina-${'e'.repeat(32)}`, now = Date.now();
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id, scope_key, product_id, owner_id, store_id, affiliate_id, policy_version, tier, period,
      list_amount, monthly_amount, charged_amount, quote_expires, state)
    VALUES (?, ?, 'geraina', ?, ?, ?, 'pilot-1', 'starter', 'monthly', 149000, 149000, 134100, ?, 'requested')`)
    .bind(order, `scope:${order}`, ownerId, storeId, affiliateId, now).run();
  const invoice = {external_id:order, amount:134100, paid_amount:134100, currency:'IDR', status:'PAID', paid_at:new Date(now).toISOString()};
  const transaction = {id:'txn_fixture', reference_id:order, type:'PAYMENT', currency:'IDR', amount:134100,
    cashflow:'MONEY_IN', status:'SUCCESSFUL', settlement_status:'PENDING',
    refund_status:'NONE',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0};
  let acquisition = await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id = ?').bind(order).first();
  await observeAcquisition(db, acquisition, invoice, transaction);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_ledger').first('n'), 0);
  acquisition = await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id = ?').bind(order).first();
  await observeAcquisition(db, acquisition, invoice, {...transaction, settlement_status:'SETTLED'});
  assert.equal(await db.prepare('SELECT amount FROM affiliate_ledger WHERE order_id = ?').bind(order).first('amount'), 14900);
  assert.ok(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id = ?').bind(order).first('settlement_verified_at'));
});

test('v2 annual commission uses the paid annual amount and a reviewed refund reverses it once', async t => {
  const {db, fetch} = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const order = `DG-geraina-${'f'.repeat(32)}`, now = Date.now();
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,commission_version)
    VALUES (?,?,'geraina',?,?,?,'pilot-1','starter','yearly',1490000,149000,1341000,?,'requested','v2')`)
    .bind(order,order,ownerId,storeId,affiliateId,now).run();
  const invoice={external_id:order,amount:1341000,paid_amount:1341000,currency:'IDR',status:'PAID',paid_at:new Date(now).toISOString()};
  const transaction={id:'txn-v2',reference_id:order,type:'PAYMENT',currency:'IDR',amount:1341000,cashflow:'MONEY_IN',status:'SUCCESSFUL',settlement_status:'SETTLED',refund_status:'NONE',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0};
  await observeAcquisition(db, await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(), invoice, transaction);
  assert.equal(await db.prepare("SELECT amount FROM affiliate_ledger WHERE order_id=? AND kind='commission'").bind(order).first('amount'),134100);
  const action = body => fetch('/api/affiliate/admin/refunds',{method:'POST',headers:{Authorization:'Bearer operator-fixture','Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await action({action:'open',orderId:order,receivedAt:now,reviewer:'owner',reason:'Customer refund requested'})).status,200);
  assert.equal((await action({action:'refunded',orderId:order,reviewer:'owner',reason:'Subscription refund confirmed'})).status,200);
  assert.equal(await db.prepare("SELECT amount FROM affiliate_ledger WHERE order_id=? AND kind='reversal'").bind(order).first('amount'),-134100);
  assert.equal((await action({action:'refunded',orderId:order,reviewer:'owner',reason:'Subscription refund confirmed'})).status,409);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM affiliate_ledger WHERE order_id=? AND kind='reversal'").bind(order).first('n'),1);
});

test('verified activation corrects a late observation without resetting the affiliate wait', async t => {
  const {db}=await setup(t,'merchant_product',90);
  const affiliate=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(), day=86400000, paid=new Date(now-80*day).toISOString();
  const observed=new Date(now-2*day).toISOString(), activated=new Date(now-50*day).toISOString();
  const order=`DG-geraina-${'a'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,paid_access_observed_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?,?)`)
    .bind(order,order,ownerId,storeId,affiliate,now,paid,observed).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',149000,?)").bind(order,affiliate,now).run();
  await db.prepare("INSERT INTO affiliate_bank_destinations VALUES (?,'ID_BCA','1234','cipher','nonce',?)").bind(affiliate,now).run();
  assert.equal(await proposeAffiliatePayout(db,affiliate,now),null);
  const result=activated_at=>({response:{ok:true},data:{status:'paid',activation:'active',activated_at}});
  await recordPaidAccess(db,'geraina',order,result(new Date(now+day).toISOString()),now);
  await recordPaidAccess(db,'geraina',order,result(new Date(now-90*day).toISOString()),now);
  assert.equal(await db.prepare('SELECT paid_access_activated_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('paid_access_activated_at'),null);
  await recordPaidAccess(db,'geraina',order,result(activated),now);
  assert.ok(await proposeAffiliatePayout(db,affiliate,now));
  await recordPaidAccess(db,'geraina',order,result(new Date(now-48*day).toISOString()),now);
  const saved=await db.prepare('SELECT paid_access_activated_at,paid_access_observed_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first();
  assert.deepEqual(saved,{paid_access_activated_at:activated,paid_access_observed_at:observed});
});

test('DapurOS records its verified activation and preserves unknown historical dates', async t => {
  const {db}=await setup(t,'merchant_product',90);
  const affiliate=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(),day=86400000,paid=new Date(now-60*day).toISOString(), activated=new Date(now-50*day).toISOString();
  const order=`DG-dapuros-${'b'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES (?,?,'dapuros',?,?,?,'pilot','starter','monthly',249000,249000,224100,?,'settled',?)`)
    .bind(order,order,ownerId,storeId,affiliate,now,paid).run();
  const response={response:{ok:true},data:{status:'paid',activation:'active',activated_at:null}};
  await recordPaidAccess(db,'geraina',order,response,now);
  assert.equal(await db.prepare('SELECT paid_access_observed_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('paid_access_observed_at'),null);
  await recordPaidAccess(db,'dapuros',order,response,now);
  assert.equal(await db.prepare('SELECT paid_access_activated_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('paid_access_activated_at'),null);
  response.data.activated_at=activated;
  await recordPaidAccess(db,'dapuros',order,response,now);
  assert.equal(await db.prepare('SELECT paid_access_activated_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('paid_access_activated_at'),activated);
});

test('a provider refund in progress prevents a previously verified commission from being paid out', async t => {
  const {db}=await setup(t,'merchant_product',90);
  const affiliateId=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(), paidAt=new Date(now-40*86400000).toISOString(), order=`DG-geraina-${'f'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,settlement_verified_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?,?)`)
    .bind(order,order,ownerId,storeId,affiliateId,now,paidAt,now-1000).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)")
    .bind(order,affiliateId,now).run();
  const invoice={external_id:order,amount:134100,paid_amount:134100,currency:'IDR',status:'SETTLED',paid_at:paidAt};
  const transaction={id:'txn-refund-fixture',reference_id:order,type:'PAYMENT',currency:'IDR',amount:134100,cashflow:'MONEY_IN',
    status:'SUCCESSFUL',settlement_status:'SETTLED',refund_status:'PENDING',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0};
  for (const changed of [{}, {refund_status:'PARTIAL',amount_refunded_successfully:10000},
    {refund_status:undefined}, {refund_status:'NONE',reversal_status:'PENDING'}]) {
    await observeAcquisition(db,await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(),invoice,{...transaction,...changed});
    assert.equal(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('settlement_verified_at'),0);
  }
  await observeAcquisition(db,await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(),invoice,{...transaction,refund_status:'NONE'});
  assert.ok(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('settlement_verified_at'));
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_ledger WHERE order_id=?').bind(order).first('n'),1);
});

test('a completed annual partial refund preserves the first-month commission, while a full refund reverses it', async t => {
  const {db}=await setup(t,'merchant_product',90);
  const affiliateId=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(),paidAt=new Date(now-15*86400000).toISOString(),order=`DG-geraina-${'a'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','yearly',1490000,149000,1341000,?,'settled',?)`)
    .bind(order,order,ownerId,storeId,affiliateId,now,paidAt).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)")
    .bind(order,affiliateId,now).run();
  const invoice={external_id:order,amount:1341000,paid_amount:1341000,currency:'IDR',status:'SETTLED',paid_at:paidAt};
  const transaction={id:'txn-annual-refund',reference_id:order,type:'PAYMENT',currency:'IDR',amount:1341000,cashflow:'MONEY_IN',
    status:'SUCCESSFUL',settlement_status:'SETTLED',refund_status:'PARTIAL',amount_refunded_successfully:500000,reversal_status:'NONE',reversal_amount_successful:0};
  const observe=async change=>observeAcquisition(db,await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first(),invoice,{...transaction,...change});
  assert.equal((await observe({})).status,'paid');
  assert.ok(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('settlement_verified_at'));
  assert.deepEqual((await db.prepare('SELECT kind,amount FROM affiliate_ledger WHERE order_id=?').bind(order).all()).results,[{kind:'commission',amount:14900}]);
  assert.equal((await observe({refund_status:'FULL',amount_refunded_successfully:1341000})).status,'refunded');
  assert.equal((await observe({refund_status:'FULL',amount_refunded_successfully:1341000})).status,'refunded');
  assert.deepEqual((await db.prepare('SELECT kind,amount FROM affiliate_ledger WHERE order_id=? ORDER BY kind').bind(order).all()).results,
    [{kind:'commission',amount:14900},{kind:'reversal',amount:-14900}]);
});

test('opt-in paid development invoice is matched to the affiliate ledger without early commission',
  { skip: process.env.AFFILIATE_SANDBOX_PAID_E2E !== '1' }, async t => {
  const sandboxKey = process.env.XENDIT_API_SANDBOX || '';
  if (!sandboxKey.startsWith('xnd_development_')) throw new Error('Development-mode key required');
  const { orderId } = JSON.parse(await readFile('tmp/affiliate-sandbox-checkout.json', 'utf8'));
  const env = { XENDIT_SECRET_KEY: sandboxKey };
  const invoice = await findInvoice(env, orderId);
  const query = new URLSearchParams({types:'PAYMENT', reference_id:orderId, currency:'IDR', limit:'10'});
  const transactions = await xenditRequest(env, `/transactions?${query}`);
  assert.equal(invoice.status, 'PAID');
  assert.equal(transactions.has_more, false);
  assert.equal(transactions.data.length, 1);
  const transaction = transactions.data[0];
  assert.equal(transaction.reference_id, orderId);
  assert.equal(transaction.amount, 134100);
  const { db } = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id, scope_key, product_id, owner_id, store_id, affiliate_id, policy_version, tier, period,
      list_amount, monthly_amount, charged_amount, quote_expires, state)
    VALUES (?, ?, 'geraina', ?, ?, ?, 'pilot-1', 'starter', 'monthly', 149000, 149000, 134100, ?, 'requested')`)
    .bind(orderId, `scope:${orderId}`, ownerId, storeId, affiliateId, Date.now()).run();
  await observeAcquisition(db, await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id = ?').bind(orderId).first(), invoice, transaction);
  const sale = await db.prepare('SELECT state FROM affiliate_acquisitions WHERE order_id = ?').bind(orderId).first();
  if (transaction.settlement_status === 'PENDING') {
    assert.equal(sale.state, 'paid');
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM affiliate_ledger').first('n'), 0);
  } else if (['SETTLED','EARLY_SETTLED'].includes(transaction.settlement_status)) {
    assert.equal(sale.state, 'settled');
    assert.equal(await db.prepare('SELECT amount FROM affiliate_ledger').first('amount'), 14900);
  } else throw new Error('Unexpected settlement status');
});

test('provider-confirmed disputes hold payouts and stale or unauthenticated events cannot restore an old status', async t => {
  const {fetch,db,mock}=await setup(t,'merchant_product',90);
  const affiliateId=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(),order=`DG-geraina-${'b'.repeat(32)}`,id='mi-dspt-12345678-aaaa-bbbb-cccc-123456789012';
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,settlement_verified_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?,?)`)
    .bind(order,order,ownerId,storeId,affiliateId,now,new Date(now-15*86400000).toISOString(),now).run();
  const send=(token='webhook-fixture')=>fetch('/api/affiliate/webhooks/disputes',{method:'POST',headers:{'x-callback-token':token},
    body:JSON.stringify({event:'dispute.action_required',id})});
  assert.equal((await send('wrong-token')).status,403);
  const dashboardTest=await fetch('/api/affiliate/webhooks/disputes',{method:'POST',headers:{'x-callback-token':'webhook-fixture'},
    body:JSON.stringify({event:'DISPUTE_ACTION_REQUIRED',id,reference_id:'ref-123456',currency:'USD'})});
  assert.deepEqual(await dashboardTest.json(),{status:'not_applicable'});
  const payload={id,reference_id:order,payment_id:'py-fixture',currency:'IDR',status:'ACTION_REQUIRED',updated_at:'2026-11-17T01:00:00.000Z'};
  const provider=mock.get('https://api.xendit.co');
  provider.intercept({path:`/v1/disputes/${id}`}).reply(200,{...payload,reference_id:'unrelated-project'},headers);
  assert.deepEqual(await (await send()).json(),{status:'not_applicable'});
  provider.intercept({path:`/v1/disputes/${id}`}).reply(200,{...payload,reference_id:`DG-geraina-${'c'.repeat(32)}`},headers);
  assert.equal((await send()).status,503);
  provider.intercept({path:`/v1/disputes/${id}`}).reply(200,{...payload,status:'PENDING_ACTION'},headers);
  assert.equal((await send()).status,200);
  assert.equal(await db.prepare('SELECT status FROM affiliate_disputes WHERE id=?').bind(id).first('status'),'ACTION_REQUIRED');
  assert.equal(await db.prepare('SELECT settlement_verified_at FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('settlement_verified_at'),0);
  provider.intercept({path:`/v1/disputes/${id}`}).reply(200,{...payload,status:'WON',updated_at:'2026-11-17T02:00:00.000Z'},headers);
  assert.equal((await send()).status,200);
  provider.intercept({path:`/v1/disputes/${id}`}).reply(200,payload,headers);
  assert.equal((await send()).status,200);
  assert.equal(await db.prepare('SELECT status FROM affiliate_disputes WHERE id=?').bind(id).first('status'),'WON');
  const auth=key=>({authorization:`Basic ${Buffer.from(`${key}:`).toString('base64')}`});
  provider.intercept({path:`/v1/disputes/${id}`,headers:auth('affiliate-fixture')}).reply(403,{error:'forbidden'},headers);
  provider.intercept({path:`/v1/disputes/${id}`,headers:auth('gateway-fixture')})
    .reply(200,{...payload,status:'LOST',updated_at:'2026-11-17T03:00:00.000Z'},headers);
  assert.equal((await send()).status,200);
  assert.equal(await db.prepare('SELECT status FROM affiliate_disputes WHERE id=?').bind(id).first('status'),'LOST');
  const admin=(body,token='operator-fixture')=>fetch('/api/affiliate/admin/disputes',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify(body)});
  assert.equal((await admin({action:'list'},'wrong')).status,403);
  assert.equal((await (await admin({action:'list'})).json()).disputes.length,1);
  assert.equal((await admin({action:'release',id,reviewer:'owner',reason:'short'})).status,400);
  assert.equal((await admin({action:'release',id,reviewer:'owner',reason:'Reviewed the provider outcome'})).status,200);
  assert.equal((await admin({action:'release',id,reviewer:'owner',reason:'Reviewed the provider outcome'})).status,409);
  assert.equal((await (await admin({action:'list'})).json()).disputes.length,0);
  await assert.rejects(db.prepare('DELETE FROM affiliate_dispute_reviews WHERE dispute_id=?').bind(id).run());
  await assert.rejects(db.prepare('DELETE FROM affiliate_disputes WHERE id=?').bind(id).run());
  mock.assertNoPendingInterceptors();
});

test('finance can reverse a commission once after reviewing a lost dispute', async t => {
  const {fetch,db}=await setup(t,'merchant_product',90);
  const affiliateId=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(), order=`DG-geraina-${'c'.repeat(32)}`, id='mi-dspt-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`)
    .bind(order,order,ownerId,storeId,affiliateId,now,new Date(now-15*86400000).toISOString()).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)").bind(order,affiliateId,now).run();
  await db.prepare("INSERT INTO affiliate_disputes VALUES (?,?,'py-fixture','ACTION_REQUIRED',?,NULL,?)").bind(id,order,now,now).run();
  const review=()=>fetch('/api/affiliate/admin/disputes',{method:'POST',headers:{Authorization:'Bearer operator-fixture'},
    body:JSON.stringify({action:'reverse',id,reviewer:'finance',reason:'Full chargeback confirmed by provider'})});
  assert.equal((await review()).status,409);
  await db.prepare("UPDATE affiliate_disputes SET status='LOST',updated_at=updated_at+1 WHERE id=?").bind(id).run();
  assert.equal((await review()).status,200);
  assert.equal((await review()).status,409);
  assert.deepEqual((await db.prepare('SELECT kind,amount FROM affiliate_ledger WHERE order_id=? ORDER BY kind').bind(order).all()).results,
    [{kind:'commission',amount:14900},{kind:'reversal',amount:-14900}]);
  assert.equal(await db.prepare('SELECT state FROM affiliate_acquisitions WHERE order_id=?').bind(order).first('state'),'reversed');
});

test('scheduled reconciliation retries paid sales independently and records a settled commission once', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now = Date.now();
  const insert = db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id, scope_key, product_id, owner_id, store_id, affiliate_id, policy_version, tier, period,
     list_amount, monthly_amount, charged_amount, quote_expires, state)
    VALUES (?, ?, 'geraina', ?, ?, ?, 'pilot-1', 'starter', 'monthly', 149000, 149000, 134100, ?, 'paid')`);
  const orders = ['a', 'b'].map(letter => `DG-geraina-${letter.repeat(32)}`);
  for (const order of orders) await insert.bind(order, `scope:${order}`, ownerId, storeId, affiliateId, now + 10000).run();
  const xendit = mock.get('https://api.xendit.co');
  const path = order => `/v2/invoices?external_id=${order}&limit=10`;
  const transactionPath = order => `/transactions?types=PAYMENT&reference_id=${order}&currency=IDR&limit=10`;
  const invoice = { external_id: orders[0], amount: 134100, paid_amount: 134100, currency: 'IDR', status: 'SETTLED', paid_at: new Date(now).toISOString() };
  xendit.intercept({ path: path(orders[0]) }).reply(200, [invoice], headers);
  xendit.intercept({ path: transactionPath(orders[0]) }).reply(200, {has_more: false, data: []}, headers);
  xendit.intercept({ path: path(orders[1]) }).reply(500, {error: 'temporary'}, headers);
  assert.deepEqual(await (await fetch(`/__test/reconcile?now=${now}`)).json(), {checked: 2, failed: 1});
  assert.deepEqual((await db.prepare('SELECT order_id, kind, amount FROM affiliate_ledger').all()).results,
    [{order_id: orders[0], kind: 'commission', amount: 14900}]);
  assert.equal(await db.prepare('SELECT state FROM affiliate_acquisitions WHERE order_id = ?').bind(orders[1]).first('state'), 'paid');
  assert.deepEqual(await (await fetch(`/__test/reconcile?now=${now + 1000}`)).json(), {checked: 0, failed: 0});
  xendit.intercept({ path: path(orders[0]) }).reply(200, [invoice], headers);
  xendit.intercept({ path: path(orders[1]) }).reply(200, [{...invoice, external_id: orders[1]}], headers);
  for (const order of orders) xendit.intercept({ path: transactionPath(order) }).reply(200, {has_more: false, data: []}, headers);
  assert.deepEqual(await (await fetch(`/__test/reconcile?now=${now + 3600001}`)).json(), {checked: 2, failed: 0});
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_ledger').first('count'), 2);
  mock.assertNoPendingInterceptors();
});

test('scheduled reconciliation reverses a commission when a settled transaction is reversed', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now = Date.now();
  const order = `DG-geraina-${'c'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id, scope_key, product_id, owner_id, store_id, affiliate_id, policy_version, tier, period,
      list_amount, monthly_amount, charged_amount, quote_expires, state, paid_at)
    VALUES (?, ?, 'geraina', ?, ?, ?, 'pilot-1', 'starter', 'monthly', 149000, 149000, 134100, ?, 'settled', ?)`)
    .bind(order, `scope:${order}`, ownerId, storeId, affiliateId, now + 10000, new Date(now - 86400000).toISOString()).run();
  await db.prepare(`INSERT INTO affiliate_ledger (order_id, affiliate_id, product_id, kind, amount, provider_reference, recorded_at)
    VALUES (?, ?, 'geraina', 'commission', 14900, 'txn_fixture', ?)`)
    .bind(order, affiliateId, now - 86400000).run();
  const xendit = mock.get('https://api.xendit.co');
  xendit.intercept({ path: `/v2/invoices?external_id=${order}&limit=10` }).reply(200, [{
    external_id: order, amount: 134100, paid_amount: 134100, currency: 'IDR', status: 'SETTLED',
    paid_at: new Date(now - 86400000).toISOString(),
  }], headers);
  xendit.intercept({ path: `/transactions?types=PAYMENT&reference_id=${order}&currency=IDR&limit=10` }).reply(200, {
    has_more: false, data: [{ id: 'txn_fixture', reference_id: order, type: 'PAYMENT', currency: 'IDR',
      amount: 134100, cashflow: 'MONEY_IN', status: 'REVERSED', settlement_status: 'SETTLED' }],
  }, headers);
  assert.deepEqual(await (await fetch(`/__test/reconcile?now=${now}`)).json(), { checked: 1, failed: 0 });
  assert.deepEqual((await db.prepare('SELECT kind, amount FROM affiliate_ledger ORDER BY kind').all()).results,
    [{kind: 'commission', amount: 14900}, {kind: 'reversal', amount: -14900}]);
  mock.assertNoPendingInterceptors();
});

test('a full payment reversal after payout is reconciled once and carried as a balance adjustment', async t => {
  const {fetch, db, accessCode} = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now = Date.now(), paidAt = new Date(now - 40 * 86400000).toISOString();
  const order = `DG-geraina-${'e'.repeat(32)}`;
  await db.prepare(`INSERT INTO affiliate_acquisitions
    (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?)`)
    .bind(order, `scope:${order}`, ownerId, storeId, affiliateId, now, paidAt).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)")
    .bind(order, affiliateId, now).run();
  await db.prepare(`INSERT INTO affiliate_payouts (id,affiliate_id,amount,bank_code,last_four,encrypted_details,nonce,destination_updated_at,created_at,status)
    VALUES ('paid-fixture',?,14900,'ID_BCA','1234','cipher','nonce',?,?,'succeeded')`).bind(affiliateId,now,now).run();
  const invoice = {external_id:order, amount:134100, paid_amount:134100, currency:'IDR', status:'SETTLED', paid_at:paidAt};
  const transaction = {id:'txn-reversed', reference_id:order, type:'PAYMENT', currency:'IDR', amount:134100,
    cashflow:'MONEY_IN', status:'REVERSED', settlement_status:'SETTLED'};
  const acquisition = await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id=?').bind(order).first();
  for (let i=0;i<2;i++) assert.equal((await observeAcquisition(db, acquisition, invoice, transaction)).status, 'refunded');
  assert.deepEqual((await db.prepare('SELECT kind,amount FROM affiliate_ledger WHERE order_id=? ORDER BY kind').bind(order).all()).results,
    [{kind:'commission',amount:14900},{kind:'reversal',amount:-14900}]);
  const login = await fetch('/affiliate-program/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({access:accessCode}).toString()});
  const html = await (await fetch('/affiliate-program',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}})).text();
  assert.match(html,/Saldo untuk peninjauan<\/span><strong>Rp 0/);
  assert.match(html,/Saldo untuk peninjauan masih kurang Rp 14\.900/);
});

test('payout flow: settled Geraina and DapurOS commissions, authenticated review, scheduled transfer and status reconciliation', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 90);
  const affiliateId = await db.prepare("SELECT id FROM affiliates WHERE code = 'PROMOTE01'").first('id');
  const now = Date.now();
  const local = new Date(now + 7 * 3600000);
  const payoutNow = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate() - (local.getUTCDay()+2)%7,8);
  await db.prepare('UPDATE affiliate_payout_policy SET payout_day = ? WHERE id = 1')
    .bind(new Date(payoutNow + 7 * 3600000).getUTCDate()).run();
  const iv = new Uint8Array(12), keyBytes = new Uint8Array(32);
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const encrypted = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(affiliateId)}, key,
    new TextEncoder().encode(JSON.stringify({name: 'Test Affiliate', number: '1234567890'})));
  const hex = value => Buffer.from(value).toString('hex');
  await db.prepare('INSERT INTO affiliate_bank_destinations VALUES (?, ?, ?, ?, ?, ?)')
    .bind(affiliateId, 'ID_BCA', '7890', hex(encrypted), hex(iv), payoutNow - 86400000).run();
  for (let i = 0; i < 10; i++) {
    const product = i % 2 ? 'dapuros' : 'geraina', order = `DG-${product}-${i.toString(16).repeat(32)}`;
    await db.prepare(`INSERT INTO affiliate_acquisitions
      (order_id, scope_key, product_id, owner_id, store_id, affiliate_id, policy_version, tier, period,
      list_amount, monthly_amount, charged_amount, quote_expires, state)
      VALUES (?, ?, ?, ?, ?, ?, 'pilot-1', 'starter', 'monthly', 149000, 149000, 134100, ?, 'requested')`)
      .bind(order, `scope:${order}`, product, ownerId, storeId, affiliateId, payoutNow).run();
    const invoice = { external_id: order, id: `invoice-${i}`, amount: 134100, paid_amount: 134100, currency: 'IDR',
      status: 'SETTLED', paid_at: new Date(payoutNow - 50 * 86400000).toISOString() };
    await observeAcquisition(db, await db.prepare('SELECT * FROM affiliate_acquisitions WHERE order_id = ?').bind(order).first(), invoice,
      { id: `txn-${i}`, reference_id: order, type: 'PAYMENT', currency: 'IDR', amount: 134100,
        cashflow: 'MONEY_IN', status: 'SUCCESS', settlement_status: 'SETTLED',
        refund_status:'NONE',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0 });
  }
  // Seed verified settlement as of the simulated payout day.
  await db.prepare('UPDATE affiliate_acquisitions SET settlement_verified_at = ?, paid_access_observed_at = paid_at').bind(payoutNow).run();
  const run = () => fetch(`/__test/payout?now=${payoutNow}`);
  assert.deepEqual(await (await run()).json(), {prepared: 1, executed: 0, failed: 0});
  const admin = body => fetch('/api/affiliate/admin/payouts', { method: 'POST',
    headers: {Authorization: 'Bearer operator-fixture'}, body: JSON.stringify(body) });
  assert.equal((await fetch('/api/affiliate/admin/payouts', {method: 'POST', body:'{}'})).status, 403);
  const list = await (await admin({action: 'list'})).json();
  assert.equal(list.payouts.length, 1);
  assert.equal(list.payouts[0].amount, 149000);
  assert.equal(list.payouts[0].accountName, 'Test Affiliate');
  assert.equal(list.payouts[0].destinationCurrent,true);
  assert.ok(list.payouts[0].reviewNotes.some(note=>note.toLowerCase().includes('verify identity')));
  const id = list.payouts[0].id;
  await db.prepare('UPDATE affiliate_bank_destinations SET updated_at=updated_at+1 WHERE affiliate_id=?').bind(affiliateId).run();
  const changedBank=await (await admin({action:'list'})).json();
  assert.equal(changedBank.payouts[0].destinationCurrent,false);
  assert.ok(changedBank.payouts[0].reviewNotes.some(note=>note.includes('Bank destination changed')));
  await db.prepare('UPDATE affiliate_bank_destinations SET updated_at=updated_at-1 WHERE affiliate_id=?').bind(affiliateId).run();
  assert.equal((await admin({action:'approve', id, reviewer:'owner'})).status, 400);
  assert.equal((await admin({action:'approve', id, reviewer:'owner', identityVerified:true, bankOwnershipVerified:true, refundInboxVerified:true})).status, 200);
  await db.prepare('INSERT INTO affiliate_refund_inbox_checks VALUES (?,?,?)').bind(id,payoutNow,'owner').run();
  const approved=await (await admin({action:'list'})).json();
  assert.equal(approved.payouts[0].checksRemaining,10);
  assert.ok(approved.payouts[0].reviewNotes.some(note=>note.includes('provider checks')));
  const provider = mock.get('https://api.xendit.co');
  for(let i=0;i<10;i++) {
    const product=i%2?'dapuros':'geraina',order=`DG-${product}-${i.toString(16).repeat(32)}`;
    const invoice={external_id:order,id:`invoice-${i}`,amount:134100,paid_amount:134100,currency:'IDR',status:'SETTLED',paid_at:new Date(payoutNow-50*86400000).toISOString()};
    const transaction={id:`txn-${i}`,reference_id:order,type:'PAYMENT',currency:'IDR',amount:134100,cashflow:'MONEY_IN',status:'SUCCESS',settlement_status:'SETTLED',refund_status:'NONE',amount_refunded_successfully:0,reversal_status:'NONE',reversal_amount_successful:0};
    provider.intercept({path:`/v2/invoices?external_id=${order}&limit=10`}).reply(200,[invoice],headers);
    provider.intercept({path:`/transactions?types=PAYMENT&reference_id=${order}&currency=IDR&limit=10`}).reply(200,{data:[transaction],has_more:false},headers);
    provider.intercept({path:`/v1/disputes?search=${order}&limit=100`}).reply(200,{data:[],pagination:{has_more:false,next_cursor:null}},headers);
  }
  const payout = { id: 'disb-test-payout-1234', reference_id: `affiliate-${id}`, currency: 'IDR', amount: 149000, status: 'REQUESTED' };
  provider.intercept({path:'/v2/payouts', method:'POST'}).reply(200, payout, headers);
  provider.intercept({path:'/v2/payouts/disb-test-payout-1234', method:'GET'}).reply(200, {...payout, status:'SUCCEEDED'}, headers);
  assert.deepEqual(await (await run()).json(), {prepared: 0, executed: 1, failed: 0});
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id = ?').bind(id).first('status'), 'submitted');
  assert.deepEqual(await (await fetch(`/__test/payout?now=${payoutNow + 3600001}`)).json(), {prepared: 0, executed: 0, failed: 0});
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id = ?').bind(id).first('status'), 'succeeded');
  assert.equal(await db.prepare('SELECT SUM(amount) FROM affiliate_ledger').first('SUM(amount)'), 149000);
  mock.assertNoPendingInterceptors();
});

test('a trial referral follows the verified owner to a different browser and stays tied to its product', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 30);
  const referral = await fetch('/affiliate/PROMOTE01/geraina');
  const cookie = referral.headers.get('Set-Cookie').split(';')[0];
  const path = '/api/affiliate/signup?product=geraina';
  const preview = await fetch(path, { headers: { Cookie: cookie } });
  assert.deepEqual(await preview.json(), { available: true, code: 'PROMOTE01' });
  const claim = headers => fetch(path, { method: 'POST', headers: { Origin: origin, Cookie: cookie, ...headers } });
  assert.equal((await claim({})).status, 401);
  const started = new Date(Date.now() - 86400000).toISOString();
  mock.get('https://geraina.test').intercept({ path: '/api/auth/me', method: 'GET' }).reply(200,
    { id: ownerId, role: 'Owner', current_module: 'geraina', is_store_owner: true, plan: 'trial', email: 'merchant@example.test', affiliate_signup_at: started }, headers);
  assert.deepEqual(await (await claim({ Authorization: 'Bearer authenticated.sandbox-owner.test' })).json(),
    { available: true, code: 'PROMOTE01' });
  const stored = await db.prepare('SELECT owner_id, product_id, source, expires_at FROM affiliate_attributions').first();
  assert.deepEqual(stored, { owner_id: ownerId, product_id: 'geraina', source: 'signup_link', expires_at: Date.parse(started) + 30 * 86400000 });
  const geraina = cart('geraina', 'yearly', 'a');
  const dapur = cart('dapuros', 'monthly', 'b');
  backend(mock, geraina);
  backend(mock, dapur);
  const gerainaQuote = await (await submit(fetch, geraina)).text();
  assert.match(gerainaQuote, /Kode afiliasi <strong>PROMOTE01<\/strong> diterapkan/);
  assert.match(gerainaQuote, /Rp 1\.341\.000/);
  const dapurQuote = await (await submit(fetch, dapur)).text();
  assert.match(dapurQuote, /Punya kode afiliasi\?/);
  assert.doesNotMatch(dapurQuote, /PROMOTE01|Rp 224\.100/);
  mock.assertNoPendingInterceptors();
});

test('a code entered after the conversion window cannot restart that window', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 30);
  const order = cart('dapuros', 'monthly', 'd');
  backend(mock, order, { signupAt: new Date(Date.now() - 31 * 86400000).toISOString() });
  const response = await submit(fetch, order, '', { affiliate_code: 'PROMOTE01' });
  const html = await response.text();
  assert.doesNotMatch(html, /Rp 224\.100/);
  assert.match(html, /Masa berlaku kode afiliasi sudah berakhir/);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_attributions').first('count'), 0);
  mock.assertNoPendingInterceptors();
});

test('settlement after the saved referral deadline does not create commission', async t => {
  const { fetch, db, mock } = await setup(t, 'merchant_product', 30);
  const order = cart('dapuros', 'monthly', 'e');
  const api = backend(mock, order, { times: 2 });
  const quote = await (await submit(fetch, order, '', { affiliate_code: 'PROMOTE01' })).text();
  const confirm_referral = quote.match(/name="confirm_referral" value="([^"]+)"/)[1];
  api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers);
  mock.get('https://api.xendit.co').intercept({ path: '/v2/invoices', method: 'POST' }).reply(201,
    { external_id: order.orderId, amount: 224100, currency: 'IDR', invoice_url: paymentUrl }, headers);
  assert.equal((await submit(fetch, order, '', { confirm_referral })).status, 303);
  const deadline = await db.prepare('SELECT expires_at FROM affiliate_attributions').first('expires_at');
  const acquisition = await db.prepare('SELECT * FROM affiliate_acquisitions').first();
  await observeAcquisition(db, acquisition, { external_id: order.orderId, amount: 224100, paid_amount: 224100,
    currency: 'IDR', status: 'SETTLED', paid_at: new Date(deadline + 1).toISOString() });
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_ledger').first('count'), 0);
  mock.assertNoPendingInterceptors();
});

test('first checkout lets the owner claim a valid code once and shows the new total before payment', async t => {
  const { fetch, db, mock, createAccount } = await setup(t, 'merchant_product', 30);
  assert.equal((await createAccount('ANOTHER01', 'another@example.test')).status, 201);
  const order = cart('dapuros', 'monthly', 'c');
  const api = backend(mock, order, { times: 5 });
  const review = await (await submit(fetch, order)).text();
  assert.match(review, /name="affiliate_code"/);
  assert.match(review, /Rp 249\.000/);
  const invalid = await (await submit(fetch, order, '', { affiliate_code: 'INVALID01' })).text();
  assert.match(invalid, /Kode afiliasi tidak dapat digunakan/);
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_attributions').first('count'), 0);
  const quote = await (await submit(fetch, order, '', { affiliate_code: 'promote01' })).text();
  assert.match(quote, /PROMOTE01/);
  assert.match(quote, /Rp 224\.100/);
  const repeat = await (await submit(fetch, order, '', { affiliate_code: 'ANOTHER01' })).text();
  assert.match(repeat, /PROMOTE01/);
  assert.doesNotMatch(repeat, /ANOTHER01/);
  assert.equal(await db.prepare('SELECT source FROM affiliate_attributions').first('source'), 'checkout_code');
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM affiliate_acquisitions').first('count'), 0);
  const confirm_referral = quote.match(/name="confirm_referral" value="([^"]+)"/)[1];
  api.intercept({ path: `/api/subscriptions/orders/${order.orderId}/reference`, method: 'POST' }).reply(200, { ok: true }, headers);
  mock.get('https://api.xendit.co').intercept({ path: '/v2/invoices', method: 'POST' })
    .reply(201, { external_id: order.orderId, amount: 224100, currency: 'IDR', invoice_url: paymentUrl }, headers);
  assert.equal((await submit(fetch, order, '', { confirm_referral })).headers.get('Location'), paymentUrl);
  assert.equal(await db.prepare('SELECT charged_amount FROM affiliate_acquisitions').first('charged_amount'), 224100);
  mock.assertNoPendingInterceptors();
});

test('owner report counts each product without multiplying visits, sales or ledger entries', async t => {
  const {db}=await setup(t,'merchant_product',90);
  const id=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(), order=`DG-geraina-${'d'.repeat(32)}`, paid=new Date(now-60*86400000).toISOString();
  for(let i=0;i<3;i++) await db.prepare('INSERT INTO affiliate_visits VALUES (?,?,?,?)').bind(`visit-${i}`,id,'geraina',now).run();
  await db.prepare("INSERT INTO affiliate_attributions VALUES (?,?,?,NULL,'signup_code','pilot',?,?)").bind(ownerId,'geraina',id,now,now+86400000).run();
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,paid_access_observed_at)
    VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?,?)`).bind(order,order,ownerId,storeId,id,now,paid,paid).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',14900,?)").bind(order,id,now).run();
  const report=await ownerReport(db,new URLSearchParams(),now);
  assert.equal(report.summary.signups,1);assert.equal(report.summary.paid_orders,1);assert.equal(report.summary.net_commission,14900);
  assert.equal(report.affiliates[0].visits,3);assert.equal(report.affiliates[0].signups,1);assert.equal(report.affiliates[0].paid_orders,1);
  assert.equal(report.affiliates[0].net_commission,14900);assert.equal(report.affiliates[0].available_balance,14900);
  const filtered=await ownerReport(db,new URLSearchParams({product:'dapuros'}),now);
  assert.equal(filtered.affiliates[0].paid_orders,0);assert.equal(filtered.affiliates[0].available_balance,14900);
  const recent=await ownerReport(db,new URLSearchParams({period:'30'}),now);
  assert.equal(recent.affiliates[0].paid_orders,0);assert.equal(recent.affiliates[0].visits,3);
  assert.equal(recent.affiliates[0].available_balance,14900);
  const absent=await ownerReport(db,new URLSearchParams({q:'missing'}),now);assert.equal(absent.pagination.total,0);
});

test('affiliate exception pagination includes every refund and payout once', async t => {
  const {db}=await setup(t,'merchant_product',90), now=Date.now();
  const statements=[];
  for(let i=0;i<51;i++){
    const id=`pagination-affiliate-${i}`,order=`pagination-order-${i}`;
    statements.push(db.prepare('INSERT INTO affiliates(id,code,name,email_hash,access_hash,created_at) VALUES(?,?,?,?,?,?)').bind(id,`PAG${i}`,`Fixture ${i}`,`email-${i}`,`access-${i}`,now));
    statements.push(db.prepare(`INSERT INTO affiliate_acquisitions(order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state) VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'reserved')`).bind(order,order,ownerId,storeId,id,now));
    statements.push(db.prepare("INSERT INTO affiliate_refund_cases(order_id,received_at,status,updated_at,reviewer,reason) VALUES (?,?,'open',?,'fixture','fixture')").bind(order,now,now));
    statements.push(db.prepare("INSERT INTO affiliate_payouts(id,affiliate_id,amount,bank_code,last_four,encrypted_details,nonce,destination_updated_at,created_at,status) VALUES (?,?,1,'TEST','0000','fixture','fixture',?,?,'proposed')").bind(`pagination-payout-${i}`,id,now,now));
  }
  await db.batch(statements);
  const a=await ownerReport(db,new URLSearchParams({exceptions_page:'1'}),now);
  const b=await ownerReport(db,new URLSearchParams({exceptions_page:'2'}),now);
  assert.equal(a.cases.length,50);assert.equal(b.cases.length,1);assert.equal(a.exceptions_pagination.has_more_cases,true);assert.equal(b.exceptions_pagination.has_more_cases,false);
  assert.equal(a.payouts.length,50);assert.equal(b.payouts.length,1);assert.equal(a.exceptions_pagination.has_more_payouts,true);assert.equal(b.exceptions_pagination.has_more_payouts,false);
  assert.equal(new Set([...a.cases,...b.cases].map(c=>c.case_id)).size,51);
  assert.equal(new Set([...a.payouts,...b.payouts].map(p=>p.id)).size,51);
});

test('owner access requires a signed, unexpired Cloudflare assertion for the configured application', async () => {
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='test-key';jwk.alg='RS256';jwk.use='sig';
  const team='https://example.cloudflareaccess.com',aud='a'.repeat(64), now=Date.now();
  const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=async overrides=>{const h=enc({alg:'RS256',kid:'test-key'}), p=enc({iss:team,aud:[aud],exp:Math.floor(now/1000)+60,...overrides});
    const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(`${h}.${p}`));return `${h}.${p}.${Buffer.from(sig).toString('base64url')}`;};
  const request=value=>new Request('https://dagangos.com/admin/affiliate',{headers:value?{'Cf-Access-Jwt-Assertion':value}:{}});
  const keys=async()=>Response.json({keys:[jwk]});const env={AFFILIATE_ACCESS_TEAM:team,AFFILIATE_ACCESS_AUD:aud};
  assert.equal(await verifyOwnerAccess(request(await token({})),env,keys,now),true);
  assert.equal(await verifyOwnerAccess(request(await token({aud})),env,keys,now),true);
  assert.equal(await verifyOwnerAccess(request(await token({aud:`${aud}extra`})),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({aud:[aud,42]})),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({aud:['wrong']})),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({iss:'https://other.cloudflareaccess.com'})),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({nbf:Math.floor(now/1000)+60})),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({exp:Math.floor(now/1000)-1})),env,keys,now),false);
  const signed=await token({});
  const altered=signed.replace(/^[^.]+\.[^.]+/,`${enc({alg:'RS256',kid:'test-key'})}.${enc({iss:team,aud:[aud],exp:Math.floor(now/1000)+120})}`);
  assert.equal(await verifyOwnerAccess(request(altered),env,keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({})),{...env,AFFILIATE_ACCESS_TEAM:'https://evil.example'},keys,now),false);
  assert.equal(await verifyOwnerAccess(request(await token({})),env,async()=>Response.json({keys:[]}),now),false);
});

test('owner dashboard and agent report reject anonymous access and protect rendered names', async t => {
  const {db}=await setup(t,'merchant_product',90);
  await db.prepare("UPDATE affiliates SET name='<script>alert(1)</script>' WHERE code='PROMOTE01'").run();
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='owner-test';jwk.alg='RS256';
  const team='https://example.cloudflareaccess.com', aud='b'.repeat(64), enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const first=enc({alg:'RS256',kid:'owner-test'});
  const issue=async claims=>{const second=enc({iss:team,aud:[aud],exp:Math.floor(Date.now()/1000)+60,...claims});
    const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(`${first}.${second}`));
    return `${first}.${second}.${Buffer.from(signature).toString('base64url')}`;};
  const token=await issue({email:'owner@example.test'}), agentAud='c'.repeat(64), agentClient='d'.repeat(32)+'.access', agentToken=await issue({type:'app',sub:'',common_name:agentClient,aud:[agentAud]});
  const original=globalThis.fetch;globalThis.fetch=async url=>{assert.equal(url,`${team}/cdn-cgi/access/certs`);return Response.json({keys:[jwk]});};
  t.after(()=>{globalThis.fetch=original;});
  const env={AFFILIATE_DB:db,AFFILIATE_ACCESS_TEAM:team,AFFILIATE_ACCESS_AUD:aud,AFFILIATE_AGENT_ACCESS_AUD:agentAud,AFFILIATE_AGENT_ACCESS_CLIENT_ID:agentClient,AFFILIATE_OWNER_EMAIL:'owner@example.test'};
  const get=(path,auth=true)=>handleAffiliateOwner(new Request(`https://dagangos.com${path}`,{headers:auth?{'Cf-Access-Jwt-Assertion':token}:{}}),env);
  assert.equal((await get('/admin/affiliate',false)).status,403);
  assert.equal((await get('/admin/affiliate/api/report',false)).status,403);
  const page=await get('/admin/affiliate');assert.equal(page.status,200);assert.equal(page.headers.get('Cache-Control'),'no-store, private');assert.equal(page.headers.get('Referrer-Policy'),'same-origin');
  const html=await page.text();assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>alert/);
  const report=await get('/admin/affiliate/api/report');assert.equal(report.status,200);assert.equal((await report.json()).summary.affiliates,1);
  const search=await handleAffiliateOwner(new Request('https://dagangos.com/admin/affiliate',{method:'POST',headers:{'Cf-Access-Jwt-Assertion':token,Origin:'https://dagangos.com','Content-Type':'application/x-www-form-urlencoded'},body:'q=does-not-exist'}),env);
  assert.match(await search.text(),/Belum ada mitra yang sesuai/);
  const foreign=await handleAffiliateOwner(new Request('https://dagangos.com/admin/affiliate',{method:'POST',headers:{'Cf-Access-Jwt-Assertion':token,Origin:'https://evil.example','Content-Type':'application/x-www-form-urlencoded'},body:'q=x'}),env);
  assert.equal(foreign.status,403);
  const agentGet=async(auth,method='GET')=>handleAffiliateOwner(new Request('https://dagangos.com/api/affiliate/agent/report',{method,headers:auth?{'Cf-Access-Jwt-Assertion':auth}:{}}),env);
  assert.equal((await agentGet()).status,403);
  assert.equal((await agentGet(token)).status,403);
  assert.equal((await agentGet(await issue({type:'app',sub:'',common_name:'e'.repeat(32)+'.access',aud:[agentAud]}))).status,403);
  assert.equal((await agentGet(await issue({type:'app',sub:'',common_name:agentClient,aud:[agentAud,aud]}))).status,403);
  assert.equal((await agentGet(agentToken,'POST')).status,405);
  assert.equal((await agentGet(await issue({type:'app',sub:'',common_name:agentClient,aud:agentAud}))).status,200);
  const machine=await agentGet(agentToken);assert.equal(machine.status,200);
  const machineReport=await machine.json();
  assert.deepEqual(Object.keys(machineReport.affiliates[0]).sort(),['active','id','net_commission','paid_orders','signups','visits']);
  assert.equal((await handleAffiliateOwner(new Request('https://dagangos.com/admin/affiliate',{headers:{'Cf-Access-Jwt-Assertion':agentToken}}),env)).status,403);
  const review=async(auth,origin,body)=>handleAffiliateOwner(new Request('https://dagangos.com/admin/affiliate/payout-review',{method:'POST',headers:{'Cf-Access-Jwt-Assertion':auth,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body}),env);
  const checks='action=approve&id=11111111-1111-4111-8111-111111111111&identity=yes&bank=yes&refund=yes';
  assert.equal((await review(agentToken,'https://dagangos.com',checks)).status,403);
  assert.equal((await review(token,'https://evil.example',checks)).status,403);
  assert.equal((await review(token,'https://dagangos.com','action=approve')).status,400);
  assert.equal((await review(await issue({email:'other@example.test'}),'https://dagangos.com',checks)).status,403);
  assert.equal((await review(await issue({email:'owner@example.test',service_token_id:'fixture'}),'https://dagangos.com',checks)).status,403);
  assert.equal((await review(token,'https://dagangos.com',checks)).status,409);
  const affiliate=await db.prepare("SELECT id FROM affiliates WHERE code='PROMOTE01'").first('id');
  const now=Date.now(), paid=new Date(now-100*86400000).toISOString(), order='DG-geraina-'+'b'.repeat(32);
  const bankKey=new Uint8Array(32),iv=new Uint8Array(12);
  const encryptionKey=await crypto.subtle.importKey('raw',bankKey,'AES-GCM',false,['encrypt']);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(affiliate)},encryptionKey,new TextEncoder().encode(JSON.stringify({name:'Synthetic Holder',number:'1234561234'})));
  env.AFFILIATE_BANK_KEY=Buffer.from(bankKey).toString('base64');
  await db.prepare("INSERT INTO affiliate_bank_destinations VALUES (?,'ID_BCA','1234',?,?,?)").bind(affiliate,Buffer.from(ciphertext).toString('hex'),Buffer.from(iv).toString('hex'),now).run();
  await db.prepare(`INSERT INTO affiliate_acquisitions (order_id,scope_key,product_id,owner_id,store_id,affiliate_id,policy_version,tier,period,list_amount,monthly_amount,charged_amount,quote_expires,state,paid_at,paid_access_observed_at) VALUES (?,?,'geraina',?,?,?,'pilot','starter','monthly',149000,149000,134100,?,'settled',?,?)`).bind(order,order,ownerId,storeId,affiliate,now,paid,paid).run();
  await db.prepare("INSERT INTO affiliate_ledger (order_id,affiliate_id,product_id,kind,amount,recorded_at) VALUES (?,?,'geraina','commission',149000,?)").bind(order,affiliate,now).run();
  const payoutId=await proposeAffiliatePayout(db,affiliate,now);assert.ok(payoutId);
  const agentPayouts=(await (await agentGet(agentToken)).json()).payouts;
  assert.deepEqual(Object.keys(agentPayouts[0]).sort(),['amount','created_at','id','status']);
  const detail=await review(token,'https://dagangos.com',`action=details&id=${payoutId}`);
  assert.equal(detail.status,200);assert.equal(detail.headers.get('Cache-Control'),'no-store, private');
  assert.match(await detail.text(),/Synthetic Holder[\s\S]*1234561234/);
  assert.equal((await review(agentToken,'https://dagangos.com',`action=details&id=${payoutId}`)).status,403);
  assert.equal((await review(agentToken,'https://dagangos.com',`action=approve&id=${payoutId}&identity=yes&bank=yes&refund=yes`)).status,403);
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id=?').bind(payoutId).first('status'),'proposed');
  const approved=await review(token,'https://dagangos.com',`action=approve&id=${payoutId}&identity=yes&bank=yes&refund=yes`);
  assert.equal(approved.status,303);
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id=?').bind(payoutId).first('status'),'approved');
  const approvedDetails=await review(token,'https://dagangos.com',`action=details&id=${payoutId}`);
  assert.equal(approvedDetails.status,200);
  const approvedHtml=await approvedDetails.text();
  assert.match(approvedHtml,/Batalkan pembayaran/);
  assert.match(approvedHtml,/Usulan baru dapat dibuat otomatis/);
  assert.doesNotMatch(approvedHtml,/Setujui untuk diproses/);
  assert.equal((await review(token,'https://dagangos.com',`action=cancel&id=${payoutId}`)).status,400);
  assert.equal((await review(agentToken,'https://dagangos.com',`action=cancel&id=${payoutId}&cancel_confirm=yes`)).status,403);
  assert.equal((await review(token,'https://evil.example',`action=cancel&id=${payoutId}&cancel_confirm=yes`)).status,403);
  assert.equal((await review(token,'https://dagangos.com',`action=cancel&id=${payoutId}&cancel_confirm=yes`)).status,303);
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id=?').bind(payoutId).first('status'),'cancelled');
  assert.deepEqual((await db.prepare('SELECT action FROM affiliate_payout_review_events WHERE payout_id=? ORDER BY id').bind(payoutId).all()).results.map(r=>r.action),['approved','cancelled']);
  assert.equal((await review(token,'https://dagangos.com',`action=cancel&id=${payoutId}&cancel_confirm=yes`)).status,409);
  const proposedAgain=await proposeAffiliatePayout(db,affiliate,Date.now());assert.ok(proposedAgain);
  assert.equal((await review(token,'https://dagangos.com',`action=cancel&id=${proposedAgain}&cancel_confirm=yes`)).status,303);
  const submitting=await proposeAffiliatePayout(db,affiliate,Date.now());assert.ok(submitting);
  assert.equal((await review(token,'https://dagangos.com',`action=approve&id=${submitting}&identity=yes&bank=yes&refund=yes`)).status,303);
  await db.prepare("UPDATE affiliate_payouts SET status='submitted' WHERE id=?").bind(submitting).run();
  assert.equal((await review(token,'https://dagangos.com',`action=cancel&id=${submitting}&cancel_confirm=yes`)).status,409);
  assert.equal(await db.prepare('SELECT status FROM affiliate_payouts WHERE id=?').bind(submitting).first('status'),'submitted');
});
