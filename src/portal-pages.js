import { portalInformationDocuments } from './portal-information.js';

const art = name => `/assets/atelier/${name}.webp`;
const retail = {
  logo: "/assets/brand/geraina-icon.png",
  id: 'retail', name: 'Geraina POS', industry: 'Retail', href: '/geraina', room: 'geraina-interior', model: 'retail-model', object: 'retail-object',
  summary: 'Kasir dan inventori toko.', description: 'Untuk minimarket, toko kelontong, dan toko khusus yang mencatat transaksi dan mengelola persediaan setiap hari.',
  steps: [
    ['Catat penjualan', 'Pindai barcode atau cari barang di kasir Geraina POS, lalu catat pembayaran.', art('geraina-interior')],
    ['Perbarui stok', 'Periksa sisa persediaan setelah transaksi tercatat.', '/product-media/geraina/showcase-desktop-web-inventory.webp'],
    ['Tinjau laporan', 'Lihat hasil penjualan toko untuk periode yang Anda pilih.', '/product-media/geraina/showcase-desktop-web-reports.webp'],
  ],
};
const kitchen = {
  logo: "/assets/brand/dapuros-icon.png",
  id: 'restoran', name: 'DapurOS', industry: 'Restoran &amp; F&amp;B', href: '/dapuros', room: 'dapur-interior', model: 'kitchen-model', object: 'kitchen-object',
  summary: 'Pesanan dan operasional dapur.', description: 'Untuk restoran, kedai, dan kafe yang mengatur pesanan meja, antrean dapur, dan stok bahan.',
  steps: [
    ['Terima pesanan', 'Catat pilihan menu dan catatan pelanggan di kasir.', art('dapur-interior')],
    ['Siapkan di dapur', 'Tim dapur melihat antrean dan memperbarui status pesanan di layar dapur.', '/product-media/dapuros/screens/desktop-dapur.webp'],
    ['Tinjau laporan', 'Lihat ringkasan penjualan restoran.', '/product-media/dapuros/screens/desktop-reports.webp'],
  ],
};
const webWorkflowMedia = '/product-media/dagangos-web';
const web = {
  logo: "/assets/brand/dagangosweb-icon.png",
  id: 'website', name: 'DagangOS Web', industry: 'Website bisnis', href: 'https://wmp.dagangos.com/id', room: 'web-interior', model: 'web-model', object: 'web-object',
  summary: 'Website untuk bisnis Anda.', description: 'Untuk bisnis jasa &amp; merek lokal yang membutuhkan halaman resmi berisi layanan, informasi usaha, dan kontak.',
  steps: [
    ['Kenalkan bisnis', 'Siapkan profil usaha, foto, dan informasi yang dibutuhkan pengunjung situs Anda.', art('web-interior')],
    ['Tampilkan layanan', 'Kelompokkan produk atau layanan agar pelanggan mudah membandingkan pilihan.',
      `${webWorkflowMedia}/solusi-katalog.webp`, {
        alt: 'Katalog DagangOS Web menampilkan paket Launch Website dan Company Profile.',
        width: 1500,
        height: 1009,
        mobile: { src: `${webWorkflowMedia}/solusi-katalog-ponsel.webp`, width: 538, height: 795 },
        href: 'https://wmp.dagangos.com/id/catalog',
        linkLabel: 'Lihat contoh katalog layanan',
      }],
    ['Kelola website', 'Kelola halaman dan pantau tayangan, pesanan, dan konversi dari dasbor DagangOS Web.',
      `${webWorkflowMedia}/solusi-dasbor.webp`, {
        alt: 'Dasbor demo DagangOS Web dengan ringkasan tayangan halaman, pesanan, pendapatan, dan konversi.',
        width: 2160,
        height: 1256,
        mobile: { src: `${webWorkflowMedia}/solusi-dasbor-ponsel.webp`, width: 645, height: 1142 },
        caption: 'Dasbor DagangOS Web dengan data contoh.',
        href: 'https://demo.dagangos.com/id/demo?package=business_website',
        linkLabel: 'Coba dasbor demo',
      }],
  ],
};
const crm = {
  logo: '/assets/brand/dagangos-icon.png', image: '/assets/crm/inbox.png',
  id: 'penjualan', name: 'DagangOS CRM', industry: 'Penjualan &amp; layanan pelanggan', href: '/crm',
  summary: 'Lead WhatsApp dan tim penjualan.', description: 'Untuk bisnis yang menerima pertanyaan lewat WhatsApp, website, atau email dan ingin setiap calon pelanggan ditindaklanjuti dari server sendiri.',
  steps: [
    ['Terima lead', 'Pesan WhatsApp, email, dan formulir website masuk ke satu kotak masuk.', '/assets/crm/inbox.png'],
    ['Kelola peluang', 'Pindahkan setiap peluang dari tahap pertama sampai menjadi pelanggan.', '/assets/crm/deals.png'],
    ['Tinjau laporan', 'Pantau jumlah lead, peluang, dan tugas tim penjualan.', '/assets/crm/dashboard.png'],
  ],
};
const buildings = [retail, kitchen, web];
const products = [...buildings, crm];
const upcoming = [
  ['laundryos', 'LaundryOS', 'Laundry', 'Penerimaan, pencucian, dan serah terima pesanan.'],
  ['autocareos', 'AutoCareOS', 'Otomotif', 'Pekerjaan servis, suku cadang, dan status kendaraan.'],
  ['salonos', 'SalonOS', 'Salon', 'Reservasi, jadwal staf, layanan, dan transaksi.'],
];
const pageTitles = {
  '/': 'DagangOS — Ekosistem Operasional Bisnis', '/produk': 'Produk', '/solusi': 'Solusi',
  '/industri': 'Industri', '/tentang': 'Tentang Kami', '/sumber-daya': 'Sumber Daya',
};

const renkaiSite = 'https://renkaistudio.cloud/';
const arrow = '<span class="arrow" aria-hidden="true">↗</span>';
function productGallery() {
  return `<div class="gallery">${products.map(p => `<a id="${p.name.toLowerCase().replace(/ /g, '-')}" class="exhibit" href="${p.href}">
    <div class="display-case">${p.image ? `<img class="product-shot" src="${p.image}" width="1024" height="1024" alt="">` : `<img src="${art(p.model)}" srcset="${art(p.model + '-480')} 480w, ${art(p.model)} 1024w" sizes="(max-width:700px) 40vw, (min-width:1500px) 360px, 24vw" width="1024" height="1024" alt="">`}</div>
    <div class="exhibit-caption"><h2>${p.name}</h2><p>${p.summary}</p><span class="text-link">Lihat produk ${arrow}</span></div>
  </a>`).join('')}</div>`;
}
function headquarters(sizes) {
  return `<img src="${art('dagangos-headquarters')}" srcset="${art('dagangos-headquarters-900')} 900w, ${art('dagangos-headquarters')} 1774w" sizes="${sizes}" width="1774" height="887" alt="Gedung DagangOS dengan logo di fasad, toko Geraina di kiri, dapur DapurOS di kanan, dan studio DagangOS Web di lantai atas." fetchpriority="high">`;
}
function productSign(product) {
  const wordmark = product.logo.replace('-icon.png', '-wordmark.webp');
  return `<span class="product-sign"><img class="sign-logo" src="${wordmark}" alt="${product.name}"><img class="sign-lettering" src="${wordmark}" alt=""></span>`;
}
function roomSurface(product, photo = '') {
  return `<div class="scene-surface">${photo}${productSign(product)}</div>`;
}
function pavilion(title, description, action = '') {
  return `<section class="pavilion"><div class="pavilion-inner"><div class="pavilion-copy"><h1>${title}</h1><p>${description}</p>${action}</div>
    <div class="pavilion-stage" data-pavilion><div class="scene-film"><div class="scene-shot" data-overview>${headquarters('(max-width:700px) 100vw, (min-width:1860px) 1302px, 70vw')}
    <canvas hidden aria-hidden="true"></canvas></div>
    ${buildings.map(p => `<div class="scene-shot" data-room="${p.room}" hidden>${roomSurface(p)}</div>`).join('')}</div>
    <div class="scene-controls" role="group" aria-label="Sudut pandang" hidden>
    ${['DagangOS', ...buildings.map(p => p.name)].map((label,i) => `<button type="button" data-view="${i}" aria-pressed="${i === 0}">${label}</button>`).join('')}
    <button type="button" class="motion-switch" aria-label="Jeda animasi" title="Jeda animasi"></button></div></div></div></section>`;
}
function home() {
  return pavilion('Satu ekosistem untuk bisnis Indonesia.', 'DagangOS menyatukan kasir toko, operasional restoran, website bisnis, dan CRM penjualan Anda.', `<a class="primary" href="/produk">Jelajahi Produk ${arrow}</a>`)
    + `<section class="shell section"><div class="section-head"><h2>Jelajahi ekosistem</h2><a class="text-link" href="/solusi">Lihat alur kerja ${arrow}</a></div>
      <div class="product-links">${products.map(p => `<a href="${p.href}"><span class="model-stage"><img ${p.image ? `class="product-shot" src="${p.image}"` : `src="${art(p.object)}"`} loading="lazy" alt=""></span><div><h3>${p.name}</h3><p>${p.summary}</p></div>${arrow}</a>`).join('')}</div>
      <article class="renkai-feature" id="renkai-studio" aria-labelledby="renkai-title">
        <img class="renkai-art" src="${art('renkai-crosscut')}" width="1672" height="941" alt="" loading="lazy">
        <div class="renkai-copy">
          <p class="renkai-status">Segera hadir</p>
          <h3 id="renkai-title">Renkai Studio</h3>
          <p>Server game untuk bermain bersama.</p>
          <a href="${renkaiSite}" class="renkai-link">Kunjungi Renkai Studio ${arrow}</a>
        </div>
      </article>
      <div class="upcoming"><strong>Aplikasi dalam pengembangan</strong>${upcoming.map(([id, name]) => `<span id="${id}">${name}</span>`).join('')}</div></section>
      <section class="shell section section-head"><div><h2>Program Afiliasi</h2><p>Bantu pelaku usaha menemukan aplikasi yang tepat.</p></div><a href="/affiliate-program" class="text-link">Kenali Program Afiliasi ${arrow}</a></section>`;
}
function catalog() {
  return `<section class="shell section catalog"><h1>Produk DagangOS</h1><p class="lede">Kelola toko, restoran, website, dan penjualan.</p><h2 class="catalog-available">Tersedia sekarang</h2>${productGallery()}
      <nav aria-label="Unduhan Android" class="catalog-downloads"><a class="text-link" href="/geraina/android">Geraina untuk Android ${arrow}</a><a class="text-link" href="/dapuros/android">DapurOS untuk Android ${arrow}</a></nav>
      <section class="catalog-upcoming"><h2>Segera hadir</h2><ul>${upcoming.map(([id, name, , description]) => `<li id="${id}"><h3>${name}</h3><p>${description}</p></li>`).join('')}</ul></section></section>`;
}
// Links are real Worker routes, including when scripting or transitions are disabled.
function solution(params) {
  const product = products.find(p => p.id === params.get('bidang')) || retail;
  const selectedStep = ['1','2','3'].indexOf(params.get('langkah'));
  const index = Math.max(0, selectedStep);
  const step = product.steps[index];
  const [label, , image, example] = step;
  const dimensions = example ? ` width="${example.width}" height="${example.height}"` : '';
  const photo = `<img src="${image}"${dimensions} alt="${example?.alt ?? `${label} · ${product.name}`}">`;
  let visual;
  if (example) {
    visual = `<figure class="work-visual web-example"><picture><source media="(max-width: 700px)" srcset="${example.mobile.src}" width="${example.mobile.width}" height="${example.mobile.height}">${photo}</picture>${example.caption ? `<figcaption>${example.caption}</figcaption>` : ''}</figure>`;
  } else if (image === art(product.room)) {
    visual = `<figure class="work-visual" data-room="${product.room}">${roomSurface(product, photo)}</figure>`;
  } else {
    visual = `<figure class="work-visual software">${photo}</figure>`;
  }
  const url = (p, i) => `/solusi?bidang=${p.id}&amp;langkah=${i + 1}`;
  return `<section class="shell section workflow" data-interactive><h1>Alur kerja bisnis</h1><p class="lede">Pilih jenis usaha, lalu pilih langkah untuk melihat cara kerjanya.</p>
    <nav class="choices room-choices" aria-label="Bidang usaha">${products.map(p => `<a data-choice href="${url(p, 0)}" ${p === product ? 'aria-current="true"' : ''}><span class="choice-logo"><img src="${p.logo}" width="64" height="64" alt=""></span><span class="choice-name">${p === kitchen ? 'Restoran' : p.industry}<small>${p.name}</small></span></a>`).join('')}</nav>
    <div class="work-spread"><div class="work-controls"><ol class="steps">${product.steps.map(([label, description], i) => `<li><a data-choice href="${url(product, i)}" ${i === index ? 'aria-current="step"' : ''}><span class="step-number">0${i+1}</span><b>${label}</b><small>${description}</small></a></li>`).join('')}</ol>
    <a href="${example?.href ?? product.href}" class="text-link">${example?.linkLabel ?? `Lihat ${product.name}`} ${arrow}</a></div>
    ${visual}</div>
    <div class="chapter-track" aria-hidden="true">${product.steps.map((_, i) => `<i class="${index === i ? 'lit' : ''}"></i>`).join('')}</div></section>`;
}
function industry(params) {
  const items = [...products, ...upcoming.map(([id, name, industry, description]) => ({ id, name, industry, description }))];
  const current = items.find(p => p.id === params.get('bidang')) || retail;
  return `<section class="shell section" data-interactive><h1>Industri</h1><p class="lede">Temukan aplikasi sesuai jenis usaha dan pekerjaan harian tim Anda.</p><div class="directory"><nav class="industry-list" aria-label="Pilih industri">${items.map(p => `<a data-choice href="/industri?bidang=${p.id}" ${p === current ? 'aria-current="true"' : ''}>${p.industry}${p.href ? arrow : '<small>Segera hadir</small>'}</a>`).join('')}</nav>
    <article class="industry-detail">${current.room ? `<img class="industry-art" src="${art(current.room)}" alt="">` : current.image ? `<img class="industry-art" src="${current.image}" alt="">` : `<div class="future-product"><img src="/assets/brand/${current.id}-icon.png" alt=""></div>`}
    <div class="section-head"><h2>${current.name}</h2>${current.href ? `<a class="text-link" href="${current.href}">Lihat produk ${arrow}</a>` : '<strong>Segera hadir</strong>'}</div><p>${current.description}</p></article></div></section>`;
}
function about() {
  return `<section class="company-hero">${headquarters('(max-width:700px) 100vw, (min-width:1600px) 1040px, 65vw')}<div><p class="eyebrow">Tentang Kami</p><h1>Dibangun untuk bisnis Indonesia.</h1></div></section>`
    + `<section class="shell section"><h2>PT DagangOS Digital Indonesia</h2><p class="lede">Subang, Jawa Barat</p><div class="section-head"><p>Kami mengembangkan ekosistem produk digital DagangOS untuk bisnis Indonesia. Geraina POS membantu toko mengelola kasir dan stok, DapurOS menghubungkan pesanan dengan dapur, DagangOS Web membantu usaha membangun dan mengelola situsnya, dan DagangOS CRM membantu tim penjualan menindaklanjuti setiap calon pelanggan.</p><a class="text-link" href="/kontak">Hubungi kami ${arrow}</a></div><p><a class="text-link" href="${renkaiSite}">Renkai Studio</a> mengembangkan server game dan ruang bermain bersama sebagai bagian dari DagangOS.</p></section>`;
}
function resources() {
  const groups = [
    ['Paket dan unduhan', 'Bandingkan fitur dan harga, atau unduh aplikasi Android.', [['/geraina/pricing','Harga Geraina POS'], ['/dapuros/pricing','Harga DapurOS'], [web.href + '/pricing','Harga DagangOS Web'], ['/crm#harga','Harga DagangOS CRM'], ['/geraina/android','Geraina untuk Android'], ['/dapuros/android','DapurOS untuk Android']]],
    ['Dapatkan bantuan', 'Sebutkan nama produk dan jelaskan kendala Anda agar tim kami bisa membantu.', [['/kontak','Kanal kontak resmi'], ['mailto:contact@dagangos.com','contact@dagangos.com'], ['mailto:support@dagangos.com','Email dukungan']]],
    ['Pembayaran dan kebijakan', 'Baca ketentuan layanan, pengelolaan data pribadi, dan pengembalian dana.', [['/syarat-ketentuan','Syarat &amp; Ketentuan'], ['/kebijakan-privasi','Kebijakan Privasi'], ['/kebijakan-refund','Refund &amp; Pembatalan']]],
  ];
  return `<section class="shell section resource-spread"><div><h1>Sumber Daya</h1><div class="resource-list">${groups.map(([title, intro, links]) => `<section><h2>${title}</h2><p>${intro}</p>${links.map(([href, name]) => `<a href="${href}"><span>${name}</span>${arrow}</a>`).join('')}</section>`).join('')}</div></div><img src="${art('retail-terminal')}" alt="Terminal kasir di meja toko"></section>`;
}
const routes = { '/': home, '/produk': catalog, '/solusi': solution, '/industri': industry, '/tentang': about, '/sumber-daya': resources };
const descriptions = {
  '/': 'DagangOS menyatukan produk digital untuk operasional bisnis Indonesia.', '/produk': 'Pilih produk untuk retail, restoran, website bisnis, atau CRM penjualan.',
  '/solusi': 'Jelajahi aktivitas, alur kerja, data, dan kontrol bisnis di DagangOS.', '/industri': 'Geraina melayani retail, DapurOS melayani restoran, DagangOS Web membangun kehadiran digital, dan DagangOS CRM mengelola penjualan.',
  '/tentang': 'Mengenal PT DagangOS Digital Indonesia.', '/sumber-daya': 'Akses harga, aplikasi Android, dan kontak resmi DagangOS.',
};
export function portalPage(path, params) {
  if (Object.hasOwn(routes, path)) return {
    title: path === '/' ? pageTitles[path] : pageTitles[path] + ' — DagangOS',
    description: descriptions[path], markup: routes[path](params),
  };
  if (!Object.hasOwn(portalInformationDocuments, path)) return null;
  const info = portalInformationDocuments[path];
  const image = { '/syarat-ketentuan': 'terms', '/kebijakan-privasi': 'privacy', '/kebijakan-refund': 'refund' }[path];
  if (!image) return { ...info, markup: info.details };
  return { ...info, markup: `<div class="street-band"></div><section class="shell legal-reader"><nav class="contents" aria-label="Daftar isi">${info.contents}</nav><div><header class="info-title"><div>${info.content}</div><img src="${art(image + '-detail')}" alt=""></header>${info.details}</div></section>` };
}
