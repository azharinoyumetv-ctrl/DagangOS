import { claimPaymentSession, createPaymentSession, findCheckoutPayment, verifiedInvoiceStatus } from './xendit-payments.js';

export const CRM_PLANS = {
  software: { name: 'Software', amount: 3290000, installs: false },
  install: { name: 'Software + Instalasi', amount: 7990000, installs: true },
  setup: { name: 'Software + Setup lengkap', amount: 15990000, installs: true },
};
export const withPpn = price => price + Math.round(price * 11 / 100);
// The lead form key is public by design.
const CRM_FORM = 'https://crm.dagangos.com/api/v1/public/forms/crmf_QCCo54FgMuoMjCPXp4Ozx7IeOIbEhUKE';
const SERVERS = ['Sudah punya server Linux', 'Belum punya, perlu saran'];
const ORDER_ID = /^DG-crm-[a-f0-9]{32}$/;
const ORDERS_PER_HOUR = 5;

const rupiah = value => `Rp${value.toLocaleString('id-ID')}`;

function page(title, text, status = 200, refresh = false) {
  return new Response(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="10">' : ''}<title>${title} — DagangOS CRM</title><link rel="stylesheet" href="/crm.css"></head><body class="crm"><main class="section"><div class="shell crm-order"><h1>${title}</h1>${text}<p><a class="button button--quiet" href="/crm#pesan">Kembali ke DagangOS CRM</a></p></div></main></body></html>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'same-origin' },
  });
}

function parseOrder(form) {
  const text = (key, max) => String(form.get(key) || '').trim().slice(0, max);
  const plan = text('plan', 20);
  if (!Object.hasOwn(CRM_PLANS, plan)) return null;
  const { installs } = CRM_PLANS[plan];
  const order = {
    plan, name: text('name', 80), company: text('company', 120), email: text('email', 120).toLowerCase(),
    phone: text('phone', 30).replace(/[\s().-]/g, ''),
    domain: installs ? text('domain', 120) : '', server: installs ? text('server', 40) : '',
    start: installs ? text('start', 10) : '', note: installs ? text('note', 500) : '',
  };
  const valid = order.name && order.company && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)
    && /^\+?\d{8,15}$/.test(order.phone) && form.get('agree') === 'on' && !form.get('website_url')
    && (!installs || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(order.domain) && SERVERS.includes(order.server));
  return valid ? order : null;
}

async function tellCrm(order, headline) {
  const details = [order.domain, order.server, order.start_date ?? order.start, order.note].filter(Boolean).join('; ');
  await fetch(CRM_FORM, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ name: order.name, phone: order.phone, email: order.email, company: order.company, segment: 'other', consent: false,
      message: `${headline} ${CRM_PLANS[order.plan].name} ${details}`.trim().slice(0, 1000) }),
  }).catch(() => console.error('CRM order notice failed'));
}

async function createOrder(request, env) {
  const url = new URL(request.url);
  if (request.headers.get('Origin') !== url.origin) return page('Permintaan ditolak', '<p>Kirim pesanan dari halaman DagangOS CRM.</p>', 403);
  const raw = await request.text();
  if (raw.length > 8000) return page('Data terlalu besar', '<p>Persingkat catatan Anda.</p>', 413);
  const order = parseOrder(new URLSearchParams(raw));
  if (!order) return page('Data belum lengkap', '<p>Periksa paket, nama, perusahaan, email, nomor WhatsApp, data instalasi, dan persetujuan.</p>', 400);
  const db = env.AFFILIATE_DB;
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM crm_orders WHERE email = ? AND created_at > ?').bind(order.email, Date.now() - 3600000).first();
  if (recent.n >= ORDERS_PER_HOUR) return page('Terlalu banyak pesanan', '<p>Coba lagi dalam satu jam atau hubungi contact@dagangos.com.</p>', 429);
  const orderId = `DG-crm-${crypto.randomUUID().replaceAll('-', '')}`;
  const { name } = CRM_PLANS[order.plan];
  const amount = withPpn(CRM_PLANS[order.plan].amount);
  await db.prepare('INSERT INTO crm_orders (order_id, plan, amount, name, company, email, phone, domain, server, start_date, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(orderId, order.plan, amount, order.name, order.company, order.email, order.phone, order.domain, order.server, order.start, order.note, Date.now()).run();
  await claimPaymentSession(db, orderId);
  const cart = { module: 'crm', orderId, amount, description: `DagangOS CRM — ${name}` };
  const paymentUrl = await createPaymentSession(env, cart, order.email, orderId, 'DagangOS CRM');
  await tellCrm(order, `Pesanan baru ${orderId}:`);
  return new Response(null, { status: 303, headers: { Location: paymentUrl, 'Cache-Control': 'no-store' } });
}

export async function settleCrmOrder(env, orderId) {
  const db = env.AFFILIATE_DB;
  const order = ORDER_ID.test(orderId) && await db.prepare('SELECT * FROM crm_orders WHERE order_id = ?').bind(orderId).first();
  if (!order) return null;
  if (order.paid_at) return { order, status: 'paid' };
  const cart = { module: 'crm', orderId, amount: order.amount, paymentSession: true };
  const invoice = await findCheckoutPayment(env, cart);
  const status = verifiedInvoiceStatus(invoice, cart);
  if (status === 'paid') {
    const saved = await db.prepare('UPDATE crm_orders SET paid_at = ? WHERE order_id = ? AND paid_at IS NULL').bind(invoice.paid_at, orderId).run();
    if (saved.meta.changes === 1) await tellCrm(order, `LUNAS ${orderId}:`);
  }
  return { order, status, paymentUrl: invoice?.invoice_url };
}

async function showOrder(url, env) {
  const orderId = url.searchParams.get('receipt') || '';
  const result = await settleCrmOrder(env, orderId).catch(() => ({ status: 'unverified' }));
  if (!result) return page('Pesanan tidak ditemukan', '<p>Gunakan tautan asli setelah checkout.</p>', 404);
  const summary = result.order ? `<p>${CRM_PLANS[result.order.plan].name}<br><strong>${rupiah(result.order.amount)}</strong><br>Sudah termasuk PPN</p>` : '';
  const views = {
    paid: ['Pembayaran terkonfirmasi', 'Tim kami akan menghubungi Anda lewat WhatsApp atau email.'],
    pending: ['Menunggu pembayaran', 'Pembayaran belum terkonfirmasi.'],
    failed: ['Pembayaran tidak selesai', 'Silakan buat pesanan baru.'],
  };
  const [title, text] = views[result.status] || ['Status belum dapat diverifikasi', 'Jangan membayar ulang. Muat ulang halaman ini sebentar lagi.'];
  const resume = result.status === 'pending' && result.paymentUrl ? `<p><a class="button" href="${result.paymentUrl}">Lanjutkan pembayaran</a></p>` : '';
  return page(title, `<p>${text}</p>${summary}<p>Nomor pesanan<br><strong>${orderId}</strong></p>${resume}`, 200, result.status === 'pending');
}

export async function handleCrmCheckout(request, env) {
  const url = new URL(request.url);
  if (!['/crm/checkout', '/crm/order'].includes(url.pathname)) return null;
  const creating = url.pathname === '/crm/checkout';
  if (request.method !== (creating ? 'POST' : 'GET')) return page('Metode tidak didukung', '<p>Buka formulir pesanan.</p>', 405);
  if (!env.AFFILIATE_DB || !env.XENDIT_SECRET_KEY) return page('Pembayaran belum tersedia', '<p>Hubungi contact@dagangos.com.</p>', 503);
  try {
    return creating ? await createOrder(request, env) : await showOrder(url, env);
  } catch {
    console.error('CRM checkout failed');
    return page('Pembayaran belum dapat dibuat', '<p>Belum ada biaya yang ditagih. Coba lagi atau hubungi contact@dagangos.com.</p>', 502);
  }
}
