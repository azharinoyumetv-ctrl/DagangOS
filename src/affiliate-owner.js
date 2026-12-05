import { availableSql, reviewAffiliatePayout } from './affiliate-payout-review.js';
import { decryptDestination } from './affiliate-payout-execute.js';

const root='/admin/affiliate';
const safeHeaders={'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rupiah=n=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n||0);
function decodeBase64(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw Error('invalid base64');
  const str=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));
  return Uint8Array.from(str,c=>c.charCodeAt(0));
}

// Trust only Cloudflare Access assertions signed for this application. Never
// trust the email header, a decoded-only JWT, or a key URL from the token.
export async function ownerAccessClaims(request,env,fetchKeys=fetch,now=Date.now()) {
  const team=env.AFFILIATE_ACCESS_TEAM, audience=env.AFFILIATE_ACCESS_AUD;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team||'') || !/^[a-f0-9]{64}$/.test(audience||'')) return false;
  const token=request.headers.get('Cf-Access-Jwt-Assertion')||'';
  if(token.length>8192) return false;
  const parts=token.split('.'); if(parts.length!==3) return false;
  try {
    const header=JSON.parse(new TextDecoder().decode(decodeBase64(parts[0])));
    const claims=JSON.parse(new TextDecoder().decode(decodeBase64(parts[1])));
    const audiences=typeof claims.aud==='string' ? [claims.aud] : claims.aud;
    if(header.alg!=='RS256'||typeof header.kid!=='string'||!header.kid || claims.iss!==team || !Array.isArray(audiences) || !audiences.every(a=>typeof a==='string') || !audiences.includes(audience)
      || !Number.isFinite(claims.exp) || claims.exp<=now/1000 || (claims.nbf!==undefined && (!Number.isFinite(claims.nbf)||claims.nbf>now/1000))) return false;
    const response=await fetchKeys(`${team}/cdn-cgi/access/certs`,{signal:AbortSignal.timeout(5000)});
    if(!response.ok) return false;
    const jwks=await response.json();
    const jwk=Array.isArray(jwks.keys) && jwks.keys.find(k=>k.kid===header.kid && k.kty==='RSA' && (!k.alg||k.alg==='RS256') && (!k.use||k.use==='sig'));
    if(!jwk) return false;
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decodeBase64(parts[2]),new TextEncoder().encode(`${parts[0]}.${parts[1]}`)) ? {...claims,aud:audiences} : false;
  } catch { return false; }
}
export async function verifyOwnerAccess(request,env,fetchKeys=fetch,now=Date.now()) {
  return Boolean(await ownerAccessClaims(request,env,fetchKeys,now));
}

export async function ownerReport(db,params=new URLSearchParams(),now=Date.now()) {
  const policy=await db.prepare('SELECT minimum_idr,wait_days FROM affiliate_payout_policy WHERE id=1').first();
  if(!policy || !Number.isInteger(policy.wait_days)) throw Error('policy unavailable');
  const paidBy=new Date(now-policy.wait_days*86400000).toISOString();
  const q=(params.get('q')||'').trim().slice(0,80);
  const page=Math.min(100000,Math.max(1,Number.parseInt(params.get('page')||'1',10)||1));
  const exceptionsPage=Math.min(1000,Math.max(1,Number.parseInt(params.get('exceptions_page')||'1',10)||1));
  const product=['geraina','dapuros'].includes(params.get('product'))?params.get('product'):'';
  const period=['30','90','365'].includes(params.get('period'))?params.get('period'):'';
  const from=period?now-Number(period)*86400000:0;
  const fromIso=new Date(from).toISOString();
  const search=`%${q.replace(/[\\%_]/g,'\\$&')}%`;
  const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
  const [summary, affiliates, total, products, payouts, cases]=await db.batch([
    db.prepare(`SELECT (SELECT COUNT(*) FROM affiliates) AS affiliates,
      (SELECT COUNT(*) FROM affiliate_attributions WHERE product_id IN ('geraina','dapuros')) AS signups,
      (SELECT COUNT(*) FROM affiliate_acquisitions WHERE affiliate_id IS NOT NULL AND state IN ('paid','settled') AND product_id IN ('geraina','dapuros')) AS paid_orders,
      (SELECT COALESCE(SUM(amount),0) FROM affiliate_ledger WHERE product_id IN ('geraina','dapuros')) AS net_commission,
      (SELECT COUNT(*) FROM affiliate_refund_cases WHERE status='open') AS open_refunds,
      (SELECT COUNT(*) FROM affiliate_payouts WHERE status IN ('proposed','approved','submitted','unknown')) AS open_payouts,
      (SELECT COUNT(*) FROM affiliate_disputes d WHERE d.status IN ('ACTION_REQUIRED','UNDER_REVIEW') OR (d.status='LOST' AND NOT EXISTS (SELECT 1 FROM affiliate_dispute_reviews r WHERE r.dispute_id=d.id AND r.provider_updated_at=d.updated_at))) AS open_disputes`),
    stmt(`SELECT a.id,a.code,a.name,a.active,a.created_at,
      (SELECT COUNT(*) FROM affiliate_visits v WHERE v.affiliate_id=a.id AND v.product_id IN ('geraina','dapuros') AND v.visited_at>=? AND (?='' OR v.product_id=?)) AS visits,
      (SELECT COUNT(*) FROM affiliate_attributions t WHERE t.affiliate_id=a.id AND t.product_id IN ('geraina','dapuros') AND t.saved_at>=? AND (?='' OR t.product_id=?)) AS signups,
      (SELECT COUNT(*) FROM affiliate_acquisitions s WHERE s.affiliate_id=a.id AND s.product_id IN ('geraina','dapuros') AND s.state IN ('paid','settled') AND s.paid_at>=? AND (?='' OR s.product_id=?)) AS paid_orders,
      (SELECT COALESCE(SUM(l.amount),0) FROM affiliate_ledger l WHERE l.affiliate_id=a.id AND l.product_id IN ('geraina','dapuros') AND l.recorded_at>=? AND (?='' OR l.product_id=?)) AS net_commission,
      ${availableSql} AS available_balance,
      (SELECT COALESCE(SUM(p.amount),0) FROM affiliate_payouts p WHERE p.affiliate_id=a.id AND p.status='succeeded') AS paid_out,
      EXISTS(SELECT 1 FROM affiliate_identity_checks i WHERE i.affiliate_id=a.id AND i.verified_at IS NOT NULL) AS identity_verified,
      EXISTS(SELECT 1 FROM affiliate_bank_destinations b WHERE b.affiliate_id=a.id) AS bank_on_file
      FROM affiliates a WHERE (a.name LIKE ? ESCAPE '\\' OR a.code LIKE ? ESCAPE '\\')
      ORDER BY paid_orders DESC, signups DESC, a.created_at DESC LIMIT 25 OFFSET ?`,from,product,product,from,product,product,fromIso,product,product,from,product,product,paidBy,search,search,(page-1)*25),
    stmt("SELECT COUNT(*) AS count FROM affiliates a WHERE (a.name LIKE ? ESCAPE '\\' OR a.code LIKE ? ESCAPE '\\')",search,search),
    db.prepare(`SELECT p.id,p.name,(SELECT COUNT(*) FROM affiliate_attributions t WHERE t.product_id=p.id) AS signups,
      (SELECT COUNT(*) FROM affiliate_acquisitions s WHERE s.product_id=p.id AND s.affiliate_id IS NOT NULL AND s.state IN ('paid','settled')) AS paid_orders,
      (SELECT COALESCE(SUM(l.amount),0) FROM affiliate_ledger l WHERE l.product_id=p.id) AS net_commission
      FROM affiliate_products p WHERE p.id IN ('geraina','dapuros') ORDER BY p.name`),
    stmt(`SELECT p.id,p.amount,p.status,p.created_at,p.bank_code,p.last_four,a.name,a.code
      FROM affiliate_payouts p JOIN affiliates a ON a.id=p.affiliate_id
      WHERE p.status IN ('proposed','approved','submitted','unknown') ORDER BY p.created_at DESC,p.id DESC LIMIT 51 OFFSET ?`,(exceptionsPage-1)*50),
    stmt(`SELECT 'refund' AS type,r.order_id AS case_id,r.status,r.order_id,r.received_at AS at,a.code AS affiliate_code,s.product_id
      FROM affiliate_refund_cases r JOIN affiliate_acquisitions s ON s.order_id=r.order_id LEFT JOIN affiliates a ON a.id=s.affiliate_id WHERE r.status='open'
      UNION ALL SELECT 'dispute',d.id,d.status,d.order_id,d.updated_at,a.code,s.product_id FROM affiliate_disputes d
      JOIN affiliate_acquisitions s ON s.order_id=d.order_id LEFT JOIN affiliates a ON a.id=s.affiliate_id
      WHERE d.status IN ('ACTION_REQUIRED','UNDER_REVIEW') OR (d.status='LOST' AND NOT EXISTS (SELECT 1 FROM affiliate_dispute_reviews r WHERE r.dispute_id=d.id AND r.provider_updated_at=d.updated_at))
      ORDER BY at DESC,type ASC,case_id ASC LIMIT 51 OFFSET ?`,(exceptionsPage-1)*50),
  ]);
  return {generated_at:new Date(now).toISOString(),policy:{wait_days:policy.wait_days,minimum_idr:policy.minimum_idr,payout_schedule:'Friday 09:00 WIB'},
    summary:summary.results[0],filters:{q,product,period,page},pagination:{page,page_size:25,total:total.results[0].count},
    affiliates:affiliates.results,products:products.results,payouts:payouts.results.slice(0,50),cases:cases.results.slice(0,50),
    exceptions_pagination:{page:exceptionsPage,page_size:50,has_more_payouts:payouts.results.length>50,has_more_cases:cases.results.length>50}};
}

export function renderOwnerDashboard(report) {
  const {summary:s,filters:f,pagination:p}=report;
  const rows=report.affiliates.map(a=>`<tr><td><strong>${escape(a.name)}</strong><small>${escape(a.code)} · ${a.active?'Aktif':'Tidak aktif'}</small></td><td>${a.visits}</td><td>${a.signups}</td><td>${a.paid_orders}</td><td>${escape(rupiah(a.net_commission))}</td><td>${escape(rupiah(a.available_balance))}</td><td>${escape(rupiah(a.paid_out))}</td><td>${a.identity_verified?'Terverifikasi':'Perlu dicek'} · ${a.bank_on_file?'Rekening ada':'Belum ada rekening'}</td></tr>`).join('');
  const payouts=report.payouts.map(p=>`<tr><td>${escape(p.name)}<small>${escape(p.code)}</small></td><td>${escape(rupiah(p.amount))}</td><td>${escape(p.status)}</td><td>${escape(p.bank_code)} ···· ${escape(p.last_four)}</td><td><code>${escape(p.id)}</code>${['proposed','approved'].includes(p.status)?`<form method="post" action="${root}/payout-review"><input type="hidden" name="id" value="${escape(p.id)}"><button name="action" value="details">Periksa pembayaran</button></form>`:''}</td></tr>`).join('');
  const cases=report.cases.map(c=>`<tr><td>${escape(c.type)}</td><td>${escape(c.status)}</td><td>${escape(c.affiliate_code||'—')}</td><td>${escape(c.product_id)}</td><td><code>${escape(c.order_id)}</code></td></tr>`).join('');
  const product=report.products.map(p=>`<div class="product"><strong>${escape(p.name)}</strong><span>${p.signups} pendaftaran · ${p.paid_orders} pembelian</span><b>${escape(rupiah(p.net_commission))}</b></div>`).join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dasbor pemilik afiliasi · DagangOS</title><style>
  :root{color-scheme:dark;font-family:Inter,system-ui,sans-serif;background:#071020;color:#eaf0ff}*{box-sizing:border-box}body{margin:0}header{border-bottom:1px solid #293650;background:#0b1426}header div,main{max-width:1440px;margin:auto;padding:24px 32px}header div{display:flex;justify-content:space-between;align-items:center}header b{font-size:20px}a{color:#9db9ff}h1{font-size:clamp(32px,4vw,50px);margin:12px 0}h2{font-size:20px;margin:0 0 10px}p,small{color:#9aabc5;line-height:1.6}small{display:block}main{padding-top:40px}.eyebrow{color:#89e7b7;letter-spacing:.15em;font-size:12px;font-weight:700;text-transform:uppercase}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:28px 0}.card,section,.product{background:#101d32;border:1px solid #2a3b55;border-radius:18px;padding:22px}.card span{display:block;color:#a9bad2;font-size:14px}.card strong{display:block;font-size:30px;margin-top:12px}.columns{display:grid;grid-template-columns:2fr 1fr;gap:18px;margin-bottom:18px}.product{margin-top:12px;padding:16px;display:grid;gap:6px}.product span{font-size:13px;color:#a9bad2}section{margin-bottom:18px}.table{overflow:auto}table{width:100%;border-collapse:collapse;min-width:760px;text-align:left}th,td{padding:14px 12px;border-bottom:1px solid #293a55;font-size:14px}th{color:#a9bad2;font-weight:500}code{font-size:11px;color:#b8c7dd}form{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}input,select,button{font:inherit;color:inherit;background:#0a1729;border:1px solid #3b5070;border-radius:9px;padding:10px}button{background:#5269e9;border:0;cursor:pointer}nav{display:flex;gap:20px;align-items:center}footer{padding:15px 0;color:#9aabc5;font-size:13px}@media(max-width:850px){.grid{grid-template-columns:repeat(2,1fr)}.columns{grid-template-columns:1fr}header div,main{padding-left:18px;padding-right:18px}}@media(max-width:450px){.grid{grid-template-columns:1fr 1fr}.card{padding:16px}.card strong{font-size:23px}nav{display:none}}
  </style></head><body><header><div><b>Dagang<span style="color:#88a7ff">OS</span> / Afiliasi</b><nav><a href="#afiliasi">Mitra</a><a href="#review">Review</a><a href="/affiliate-program">Program publik ↗</a></nav></div></header><main><span class="eyebrow">Dasbor pemilik</span><h1>Pantau pertumbuhan mitra.</h1><p>Rujukan, komisi dan hal yang perlu diperiksa, dalam satu tempat. Ringkasan dan hasil produk menunjukkan data sepanjang waktu.</p>
  <div class="grid"><div class="card"><span>Mitra terdaftar</span><strong>${s.affiliates}</strong></div><div class="card"><span>Pendaftaran dirujuk</span><strong>${s.signups}</strong></div><div class="card"><span>Pembelian berbayar</span><strong>${s.paid_orders}</strong></div><div class="card"><span>Komisi bersih tercatat</span><strong>${escape(rupiah(s.net_commission))}</strong></div></div>
  <div class="columns"><section id="review"><h2>Perlu perhatian</h2><p>${s.open_refunds} refund terbuka · ${s.open_disputes} sengketa memerlukan pemeriksaan · ${report.payouts.length} pembayaran terbuka (maksimum 50 ditampilkan).</p><p>Periksa identitas, kepemilikan rekening dan permintaan refund melalui kanal internal yang berwenang sebelum menyetujui pembayaran. Jangan memasukkan data sensitif ke log publik.</p></section><section><h2>Hasil per produk</h2>${product}</section></div>
  <section id="afiliasi"><h2>Kinerja mitra</h2><p>Saldo memenuhi masa tunggu, tetapi masih dapat tertahan oleh sengketa atau pemeriksaan pembayaran. Filter produk dan periode memengaruhi kunjungan, pendaftaran, pembelian dan komisi. Saldo dan pembayaran tetap total sepanjang waktu. Setiap angka mengikuti tanggal kejadian masing-masing; angka tersebut bukan kohor konversi.</p><form method="post" action="${root}#afiliasi"><label>Cari nama atau kode <input name="q" value="${escape(f.q)}" maxlength="80"></label><label>Produk <select name="product"><option value="">Semua produk</option><option value="geraina" ${f.product==='geraina'?'selected':''}>Geraina</option><option value="dapuros" ${f.product==='dapuros'?'selected':''}>DapurOS</option></select></label><label>Periode <select name="period"><option value="">Sepanjang waktu</option><option value="30" ${f.period==='30'?'selected':''}>30 hari terakhir</option><option value="90" ${f.period==='90'?'selected':''}>90 hari terakhir</option><option value="365" ${f.period==='365'?'selected':''}>365 hari terakhir</option></select></label><button>Tampilkan</button></form><div class="table"><table><thead><tr><th>Mitra</th><th>Kunjungan</th><th>Daftar</th><th>Berbayar</th><th>Komisi bersih</th><th>Saldo terhitung</th><th>Dibayar</th><th>Identitas & rekening</th></tr></thead><tbody>${rows||'<tr><td colspan="8">Belum ada mitra yang sesuai.</td></tr>'}</tbody></table></div><form method="post" action="${root}#afiliasi"><input type="hidden" name="q" value="${escape(f.q)}"><input type="hidden" name="product" value="${escape(f.product)}"><input type="hidden" name="period" value="${escape(f.period)}"><span>Halaman ${p.page} · ${p.total} mitra</span>${p.page>1?`<button name="page" value="${p.page-1}">Sebelumnya</button>`:''} ${(p.page*p.page_size)<p.total?`<button name="page" value="${p.page+1}">Selanjutnya</button>`:''}</form></section>
  <section><h2>Antrean pembayaran</h2><div class="table"><table><thead><tr><th>Mitra</th><th>Jumlah</th><th>Status</th><th>Rekening</th><th>Referensi</th></tr></thead><tbody>${payouts||'<tr><td colspan="5">Tidak ada pembayaran terbuka.</td></tr>'}</tbody></table></div></section><section><h2>Refund & sengketa</h2><div class="table"><table><thead><tr><th>Jenis</th><th>Status</th><th>Kode mitra</th><th>Produk</th><th>Referensi pesanan</th></tr></thead><tbody>${cases||'<tr><td colspan="5">Tidak ada kasus terbuka.</td></tr>'}</tbody></table></div></section><footer>Diperbarui ${escape(report.generated_at)} · Data hanya untuk petugas berwenang.</footer></main></body></html>`;
}

export async function handleAffiliateOwner(request,env) {
  const url=new URL(request.url);
  const isAgent=url.pathname==='/api/affiliate/agent/report';
  if(!isAgent && url.pathname!==root && url.pathname!==`${root}/api/report` && url.pathname!==`${root}/payout-review`) return null;
  if(isAgent) {
    if(!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405,headers:{...safeHeaders,Allow:'GET, HEAD'}});
    const agentAudience=env.AFFILIATE_AGENT_ACCESS_AUD, agentClient=env.AFFILIATE_AGENT_ACCESS_CLIENT_ID;
    if(!/^[a-f0-9]{64}$/.test(env.AFFILIATE_ACCESS_AUD||'') || !/^[a-f0-9]{64}$/.test(agentAudience||'') || agentAudience===env.AFFILIATE_ACCESS_AUD || !/^[a-f0-9]{32}\.access$/.test(agentClient||'')) return new Response('Akses tidak tersedia atau tidak diizinkan.',{status:403,headers:safeHeaders});
    const agentClaims=await ownerAccessClaims(request,{...env,AFFILIATE_ACCESS_AUD:agentAudience});
    if(!agentClaims || agentClaims.type!=='app' || agentClaims.sub!=='' || agentClaims.common_name!==agentClient || agentClaims.aud.includes(env.AFFILIATE_ACCESS_AUD)) return new Response('Akses tidak tersedia atau tidak diizinkan.',{status:403,headers:safeHeaders});
    if(!env.AFFILIATE_DB) return new Response('Laporan belum tersedia.',{status:503,headers:safeHeaders});
    try {
      const params=new URLSearchParams(url.searchParams);params.delete('q');
      const data=await ownerReport(env.AFFILIATE_DB,params);
      const output={generated_at:data.generated_at,policy:data.policy,summary:data.summary,filters:{product:data.filters.product,period:data.filters.period,page:data.filters.page},pagination:data.pagination,exceptions_pagination:data.exceptions_pagination,products:data.products,affiliates:data.affiliates.map(a=>({id:a.id,active:a.active,visits:a.visits,signups:a.signups,paid_orders:a.paid_orders,net_commission:a.net_commission})),payouts:data.payouts.map(p=>({id:p.id,amount:p.amount,status:p.status,created_at:p.created_at})),cases:data.cases.map(c=>({type:c.type,case_id:c.case_id,status:c.status,order_id:c.order_id,product_id:c.product_id,at:c.at})),limitations:{payouts_and_cases:'50 per page; request exceptions_page until both has_more values are false',snapshot_consistency:'pages may change between requests'}};
      return new Response(request.method==='HEAD'?null:JSON.stringify(output),{headers:{...safeHeaders,'Content-Type':'application/json; charset=utf-8'}});
    } catch { return new Response('Laporan belum tersedia.',{status:503,headers:safeHeaders}); }
  }
  const isApi=url.pathname.endsWith('/api/report');
  const isReview=url.pathname.endsWith('/payout-review');
  if(isReview ? request.method!=='POST' : !['GET','HEAD'].includes(request.method) && !(request.method==='POST' && !isApi)) return new Response('Method not allowed',{status:405,headers:{...safeHeaders,Allow:isReview?'POST':isApi?'GET, HEAD':'GET, HEAD, POST'}});
  const claims=await ownerAccessClaims(request,env);
  if(!claims || claims.common_name || (env.AFFILIATE_AGENT_ACCESS_AUD && claims.aud.includes(env.AFFILIATE_AGENT_ACCESS_AUD))) return new Response('Akses tidak tersedia atau tidak diizinkan.',{status:403,headers:safeHeaders});
  if(!env.AFFILIATE_DB) return new Response('Dasbor belum tersedia.',{status:503,headers:safeHeaders});
  try {
    let params=new URLSearchParams(url.searchParams);
    params.delete('q');
    if(request.method==='POST') {
      if(request.headers.get('Origin')!==url.origin || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return new Response('Permintaan tidak valid.',{status:403,headers:safeHeaders});
      const body=await request.text();
      if(body.length>4096) return new Response('Permintaan terlalu besar.',{status:413,headers:safeHeaders});
      params=new URLSearchParams(body);
      if(isReview) {
        const owner=(env.AFFILIATE_OWNER_EMAIL||'').toLowerCase();
        if(!owner || typeof claims.email!=='string' || claims.email.toLowerCase()!==owner || claims.common_name || claims.service_token_id) return new Response('Persetujuan hanya untuk pemilik.',{status:403,headers:safeHeaders});
        const payoutId=params.get('id');
        if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(payoutId||'')) return new Response('Permintaan tidak valid.',{status:400,headers:safeHeaders});
        if(params.get('action')==='details') {
          if(!env.AFFILIATE_BANK_KEY) return new Response('Rincian pembayaran belum tersedia.',{status:503,headers:safeHeaders});
          const payout=await env.AFFILIATE_DB.prepare("SELECT p.*,a.name,a.code FROM affiliate_payouts p JOIN affiliates a ON a.id=p.affiliate_id WHERE p.id=? AND p.status IN ('proposed','approved')").bind(payoutId).first();
          if(!payout) return new Response('Pembayaran tidak ditemukan atau telah berubah.',{status:409,headers:safeHeaders});
          const destination=await decryptDestination(env.AFFILIATE_BANK_KEY,payout);
          const approveForm=payout.status==='proposed'?`<p>Pastikan identitas, kepemilikan rekening yang lengkap ini, dan kotak masuk refund diperiksa secara independen. Persetujuan tidak berarti transfer sudah berhasil.</p><form method="post" action="${root}/payout-review"><input type="hidden" name="id" value="${escape(payout.id)}"><label><input type="checkbox" name="identity" value="yes" required> Identitas diperiksa</label><label><input type="checkbox" name="bank" value="yes" required> Kepemilikan rekening ini diperiksa</label><label><input type="checkbox" name="refund" value="yes" required> Permintaan refund diperiksa</label><button name="action" value="approve">Setujui untuk diproses</button></form>`:'<p>Pembayaran telah disetujui dan masih dapat dibatalkan sebelum diproses.</p>';
          const html=`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Periksa pembayaran · DagangOS</title><style>body{font:16px system-ui;background:#071020;color:#eaf0ff;max-width:650px;margin:48px auto;padding:0 20px}a{color:#9db9ff}section{background:#101d32;border:1px solid #2a3b55;border-radius:16px;padding:24px}label{display:block;margin:16px 0}button{background:#5269e9;color:white;border:0;border-radius:8px;padding:12px;cursor:pointer}p{line-height:1.6}code{overflow-wrap:anywhere}</style></head><body><a href="${root}#review">← Kembali ke dasbor</a><h1>Periksa pembayaran</h1><section><p><strong>${escape(payout.name)}</strong> · ${escape(payout.code)}</p><p>Jumlah: <strong>${escape(rupiah(payout.amount))}</strong></p><p>Rekening tujuan: ${escape(payout.bank_code)}<br>Nama: ${escape(destination.accountName)}<br>Nomor: <code>${escape(destination.accountNumber)}</code></p>${approveForm}<form method="post" action="${root}/payout-review"><input type="hidden" name="id" value="${escape(payout.id)}"><p>Pembatalan hanya berlaku untuk usulan ini. Usulan baru dapat dibuat otomatis jika saldo masih memenuhi syarat; usulan baru tetap memerlukan peninjauan dan persetujuan.</p><label><input type="checkbox" name="cancel_confirm" value="yes" required> Saya ingin membatalkan pembayaran ini sebelum diproses</label><button name="action" value="cancel">Batalkan pembayaran</button></form></section></body></html>`;
          return new Response(html,{headers:{...safeHeaders,'Content-Type':'text/html; charset=utf-8'}});
        }
        if(params.get('action')==='cancel') {
          if(params.get('cancel_confirm')!=='yes') return new Response('Konfirmasi pembatalan diperlukan.',{status:400,headers:safeHeaders});
          const cancelled=await reviewAffiliatePayout(env.AFFILIATE_DB,payoutId,owner,'cancel',Date.now());
          if(!cancelled) return new Response('Pembayaran berubah atau sudah diproses.',{status:409,headers:safeHeaders});
          return new Response(null,{status:303,headers:{...safeHeaders,Location:`${root}#review`}});
        }
        if(params.get('action')!=='approve' || params.get('identity')!=='yes' || params.get('bank')!=='yes' || params.get('refund')!=='yes') return new Response('Pemeriksaan belum lengkap.',{status:400,headers:safeHeaders});
        const checks={identityVerified:true,bankOwnershipVerified:true,refundInboxVerified:true};
        const approved=await reviewAffiliatePayout(env.AFFILIATE_DB,params.get('id'),owner,'approve',Date.now(),checks);
        if(!approved) return new Response('Pembayaran berubah atau belum memenuhi syarat.',{status:409,headers:safeHeaders});
        return new Response(null,{status:303,headers:{...safeHeaders,Location:`${root}#review`}});
      }
    }
    const report=await ownerReport(env.AFFILIATE_DB,params);
    return new Response(request.method==='HEAD'?null:isApi?JSON.stringify(report):renderOwnerDashboard(report),{headers:{...safeHeaders,'Content-Type':isApi?'application/json; charset=utf-8':'text/html; charset=utf-8'}});
  } catch { return new Response('Data dasbor belum tersedia.',{status:503,headers:safeHeaders}); }
}
