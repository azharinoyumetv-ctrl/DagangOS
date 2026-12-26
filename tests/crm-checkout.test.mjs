import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { CRM_PLANS, handleCrmCheckout, settleCrmOrder, withPpn } from '../src/crm-checkout.js';

const payUrl = 'https://checkout.xendit.co/web/crm-fixture';

async function setup(t) {
  const sql = new DatabaseSync(':memory:');
  for (const file of ['0018_subscription_payment_sessions', '0023_crm_orders']) sql.exec(await readFile(`migrations/${file}.sql`, 'utf8'));
  const db = { prepare: query => ({ bind: (...args) => ({
    run: async () => ({ meta: { changes: Number(sql.prepare(query).run(...args).changes) } }),
    first: async () => sql.prepare(query).get(...args) || null,
  }) }) };
  const sessions = [], leads = [], state = { status: 'ACTIVE' };
  t.mock.method(globalThis, 'fetch', async (address, request = {}) => {
    const url = new URL(address), body = JSON.parse(request.body || '{}');
    if (url.hostname === 'crm.dagangos.com') { leads.push(body); return Response.json({ ok: true }); }
    if (url.pathname === '/sessions') sessions.push(body);
    const index = url.pathname === '/sessions' ? sessions.length - 1 : 0;
    const id = 'ps-' + index.toString(16).padStart(24, '0');
    const sent = sessions[index];
    const shared = { payment_session_id: id, reference_id: sent.reference_id, amount: sent.amount, currency: 'IDR', session_type: 'PAY', mode: 'PAYMENT_LINK' };
    const ref = { payment_id: 'py-' + '1'.repeat(36), payment_request_id: 'pr-' + '2'.repeat(36), business_id: 'biz' };
    if (url.pathname.startsWith('/v3/payments/')) return Response.json({ ...ref, reference_id: sent.reference_id, currency: 'IDR', request_amount: sent.amount, status: 'SUCCEEDED', captures: [{ capture_amount: sent.amount, capture_timestamp: '2026-12-26T10:00:00Z' }] });
    return Response.json({ ...shared, ...(state.status === 'COMPLETED' ? ref : {}), status: state.status, payment_link_url: payUrl });
  });
  return { sql, sessions, leads, state, env: { AFFILIATE_DB: db, XENDIT_SECRET_KEY: 'local-only' } };
}

const buyer = { plan: 'install', name: 'Budi Contoh', company: 'PT Contoh', email: 'budi@example.com', phone: '+62 812-3456-7890', domain: 'crm.contoh.co.id', server: 'Sudah punya server Linux', agree: 'on' };
const post = (env, fields = {}, origin = 'https://dagangos.com') => handleCrmCheckout(new Request('https://dagangos.com/crm/checkout', {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...buyer, ...fields }),
}), env);

test('the server sets the price, saves the order and redirects to payment', async t => {
  const { env, sql, sessions, leads } = await setup(t);
  const response = await post(env, { amount: '1' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('Location'), payUrl);
  assert.equal(sessions[0].amount, 8868900);
  assert.equal(withPpn(CRM_PLANS.software.amount), 3651900);
  assert.equal(withPpn(CRM_PLANS.setup.amount), 17748900);
  assert.match(sessions[0].reference_id, /^DG-crm-[a-f0-9]{32}$/);
  assert.match(sessions[0].success_return_url, /^https:\/\/dagangos\.com\/crm\/order\?receipt=DG-crm-/);
  assert.equal(sql.prepare('SELECT phone, plan, paid_at FROM crm_orders').get().phone, '+6281234567890');
  assert.match(leads[0].message, /DG-crm-/);
  assert.equal(leads[0].consent, false);
});

test('bad input, foreign origins and bots never create a payment', async t => {
  const { env, sessions } = await setup(t);
  for (const fields of [{ plan: 'free' }, { email: 'no' }, { phone: '1' }, { agree: '' }, { domain: '' }, { server: 'x' }, { website_url: 'spam' }]) {
    assert.equal((await post(env, fields)).status, 400, JSON.stringify(fields));
  }
  assert.equal((await post(env, {}, 'https://evil.example')).status, 403);
  assert.equal((await post(env, { plan: 'software', domain: '', server: '' })).status, 303);
  assert.equal(sessions.length, 1);
});

test('one email cannot create unlimited orders', async t => {
  const { env } = await setup(t);
  for (let n = 0; n < 5; n++) assert.equal((await post(env)).status, 303);
  assert.equal((await post(env)).status, 429);
});

test('only a provider-verified payment marks the order paid, and tells the CRM once', async t => {
  const { env, sql, leads, state } = await setup(t);
  await post(env);
  const orderId = sql.prepare('SELECT order_id FROM crm_orders').get().order_id;
  const view = () => handleCrmCheckout(new Request(`https://dagangos.com/crm/order?receipt=${orderId}`), env);
  assert.match(await (await view()).text(), /Menunggu pembayaran/);
  state.status = 'COMPLETED';
  const html = await (await view()).text();
  assert.match(html, /Pembayaran terkonfirmasi/);
  assert.doesNotMatch(html, /Budi|budi@/);
  await settleCrmOrder(env, orderId);
  assert.equal(leads.filter(lead => lead.message.startsWith('LUNAS')).length, 1);
  assert.equal((await handleCrmCheckout(new Request('https://dagangos.com/crm/order?receipt=nope'), env)).status, 404);
});

test('prices shown on the page match what is charged', async () => {
  const html = await readFile('public/marketing/crm.html', 'utf8');
  for (const [id, plan] of Object.entries(CRM_PLANS)) {
    assert.ok(html.includes(`value="${id}" data-price="${plan.amount}"`), id);
    assert.ok(html.includes(`Rp${plan.amount.toLocaleString('id-ID')}`), id);
  }
});

test('the order form links the licence and refund terms page', async () => {
  const [form, terms, routes] = await Promise.all(['public/marketing/crm.html', 'public/marketing/crm-terms.html', 'src/index.js'].map(file => readFile(file, 'utf8')));
  assert.match(form, /name="agree"[^>]*><span>[^<]*<a href="\/crm\/ketentuan"/);
  assert.match(terms, /Refund dan pembatalan/);
  assert.ok(routes.includes("'/crm/ketentuan': '/marketing/crm-terms.html'"));
});
