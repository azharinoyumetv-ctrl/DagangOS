const company = 'PT DagangOS Digital Indonesia';
const email = '<a href="mailto:contact@dagangos.com">contact@dagangos.com</a>';
const legalPages = [
  ['/syarat-ketentuan', 'Syarat &amp; Ketentuan'],
  ['/kebijakan-privasi', 'Kebijakan Privasi'],
  ['/kebijakan-refund', 'Refund &amp; Pembatalan'],
];

function legalDocument(pathname, title, description, content) {
  const sections = [...content.matchAll(/<section><h2>(.*?)<\/h2>([\s\S]*?)<\/section>/g)];
  const intro = content.split('<section>')[0];
  const label = heading => heading.replace(/^\d+\.\s*/, '');
  return {
    title: `${title} — DagangOS`,
    description,
    content: `<h1>${title}</h1>`,
    contents: `<strong>${title}</strong>${sections.map(([, heading], i) => `<a href="#bagian-${i+1}">${label(heading)}</a>`).join('')}`,
    details: `<article class="information-prose policy-sections">${sections.map(([, heading, body], i) => `<details id="bagian-${i+1}"><summary>${heading}</summary><div>${body}</div></details>`).join('')}
      <div class="policy-intro">${intro}<p>Pertanyaan mengenai kebijakan ini dapat dikirim ke ${email}.</p></div></article>
      <nav class="legal-nav" aria-label="Dokumen legal">${legalPages.map(([href, name]) => `<a href="${href}"${href === pathname ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</nav>`,
  };
}

export const portalInformationDocuments = {
  '/kontak': {
    title: 'Kontak — DagangOS',
    description: 'Hubungi PT DagangOS Digital Indonesia melalui email atau WhatsApp untuk informasi produk, dukungan, dan kerja sama.',
    details: `<section class="contact-cover" aria-label="Kanal kontak resmi"><div><h1>Kontak</h1><p class="lede">Hubungi tim DagangOS untuk informasi produk, dukungan layanan, atau kerja sama.</p><div class="contact-rail">
      <a href="mailto:contact@dagangos.com"><i aria-hidden="true">✉</i> contact@dagangos.com</a>
      <a href="https://wa.me/628999155182"><i aria-hidden="true">☏</i> WhatsApp</a>
      <address><i aria-hidden="true">⌖</i> Subang, Jawa Barat</address></div></div>
      <img src="/assets/atelier/merchant-street.webp" alt="Deretan toko, restoran, dan studio"></section>
    <section class="shell information-links"><h2>Temukan layanan yang Anda butuhkan.</h2><div class="information-link-list"><a href="/geraina">Geraina POS <span>Retail ↗</span></a><a href="/dapuros">DapurOS <span>Restoran &amp; F&amp;B ↗</span></a><a href="https://wmp.dagangos.com/">DagangOS Web <span>Website &amp; platform ↗</span></a><a href="/crm">DagangOS CRM <span>Penjualan ↗</span></a></div></section>
    <section class="shell information-links"><h2>Informasi legal</h2><p>Pelajari ketentuan layanan, penggunaan data pribadi, dan kebijakan pembatalan kami.</p><nav class="legal-nav" aria-label="Dokumen legal">${legalPages.map(([href, label]) => `<a href="${href}">${label} ↗</a>`).join('')}</nav></section>`,
  },
  '/syarat-ketentuan': legalDocument(
    '/syarat-ketentuan',
    'Syarat dan Ketentuan',
    'Ketentuan penggunaan situs dan layanan dalam ekosistem PT DagangOS Digital Indonesia.',
    `<p>Situs dagangos.com memperkenalkan ekosistem produk dan layanan ${company} ("DagangOS" atau "kami"), termasuk Geraina POS, DapurOS, DagangOS Web, dan DagangOS CRM. Dengan menggunakan situs atau memesan layanan, Anda menyetujui ketentuan yang berlaku untuk layanan tersebut.</p>
    <section><h2>1. Layanan dan ruang lingkup</h2><p>Fitur, harga, periode langganan, hasil kerja, jadwal, dan cakupan dukungan mengikuti paket, pesanan, proposal, atau ruang lingkup kerja yang disetujui. Permintaan di luar cakupan tersebut dapat memerlukan persetujuan tertulis dan biaya tambahan.</p><p>Ketentuan khusus produk atau perjanjian tertulis berlaku untuk layanan terkait. Untuk proyek website dan platform, baca juga <a href="https://wmp.dagangos.com/id/site/terms">ketentuan DagangOS Web</a>.</p></section>
    <section><h2>2. Tanggung jawab pengguna</h2><p>Anda wajib memberikan informasi yang akurat, menjaga keamanan akun dan kredensial, serta memiliki hak dan izin atas konten, data, domain, dan materi yang Anda berikan. Layanan tidak boleh digunakan untuk kegiatan melanggar hukum, penyalahgunaan, atau tindakan yang mengganggu keamanan sistem.</p></section>
    <section><h2>3. Biaya dan pembayaran</h2><p>Biaya, pajak, tahap pembayaran, serta periode bulanan atau tahunan mengikuti paket, proposal, atau invoice terkait. Biaya pihak ketiga dan pemeliharaan opsional hanya termasuk apabila disebutkan secara tegas. Keterlambatan pembayaran dapat mengakibatkan pembatasan akses atau penundaan pekerjaan sesuai ketentuan layanan.</p><p>Pembatalan dan pengembalian dana mengikuti <a href="/kebijakan-refund">Kebijakan Refund dan Pembatalan</a>.</p></section>
    <section><h2>4. Data dan hak perangkat lunak</h2><p>Anda tetap memiliki data bisnis dan materi yang Anda berikan. Hak penggunaan perangkat lunak, hasil proyek, infrastruktur, serta pengalihan kode sumber mengikuti paket atau perjanjian tertulis terkait. DagangOS tetap memiliki kode sumber, template, metode, dan kekayaan intelektualnya kecuali disepakati lain secara tertulis.</p></section>
    <section><h2>5. Layanan pihak ketiga</h2><p>Integrasi pembayaran, hosting, domain, komunikasi, dan AI bergantung pada penyedia masing-masing. Penggunaan layanan tersebut tunduk pada ketentuan, biaya, kebijakan privasi, dan ketersediaan penyedia terkait. Akun dan kredensial pihak ketiga yang Anda kelola menjadi tanggung jawab Anda.</p></section>
    <section><h2>6. Keamanan, ketersediaan, dan kerahasiaan</h2><p>Kami menggunakan langkah yang wajar untuk menjaga keamanan dan keandalan layanan. Tidak ada layanan online yang selalu tanpa gangguan atau risiko. Kewajiban pencadangan dan dukungan mengikuti perjanjian layanan. Informasi bisnis nonpublik digunakan untuk menjalankan layanan yang disepakati dan dilindungi dengan kehati-hatian yang wajar.</p></section>
    <section><h2>7. Batasan tanggung jawab dan penghentian</h2><p>Sejauh diizinkan hukum yang berlaku, DagangOS tidak bertanggung jawab atas kerugian tidak langsung, insidental, konsekuensial, atau kehilangan keuntungan akibat penggunaan layanan atau sistem pihak ketiga. Akses dapat ditangguhkan untuk melindungi keamanan, mematuhi hukum, atau menangani pelanggaran material dan pembayaran yang terlambat.</p><p>Pengakhiran layanan mengikuti paket atau perjanjian yang disetujui. Kewajiban pembayaran, kerahasiaan, kepemilikan, dan batasan tanggung jawab tetap berlaku setelah penghentian.</p></section>
    <section><h2>8. Perubahan ketentuan</h2><p>Ketentuan situs dapat diperbarui untuk penggunaan di masa mendatang. Ketentuan material proyek tetap mengikuti proposal atau perjanjian yang telah disetujui.</p></section>`,
  ),
  '/kebijakan-privasi': legalDocument(
    '/kebijakan-privasi',
    'Kebijakan Privasi',
    'Cara DagangOS menangani data pribadi dari pengunjung situs, pertanyaan produk, dan layanan terkait.',
    `<p>${company} menghormati privasi Anda. Kebijakan ini menjelaskan penanganan data pribadi melalui situs dagangos.com dan komunikasi terkait produk kami. Penggunaan produk juga mengikuti kebijakan yang berlaku pada layanan tersebut, termasuk <a href="https://wmp.dagangos.com/id/site/privacy">Kebijakan Privasi DagangOS Web</a>.</p>
    <section><h2>1. Data yang kami kumpulkan</h2><p>Kami dapat menerima nama, email, nomor telepon, informasi bisnis, kebutuhan layanan, isi percakapan atau pertanyaan dukungan, serta informasi penagihan yang Anda berikan. Informasi teknis dapat mencakup alamat IP, perangkat, browser, sesi, dan peristiwa keamanan.</p></section>
    <section><h2>2. Penggunaan data</h2><p>Data digunakan untuk menanggapi pertanyaan, menyiapkan proposal, menyediakan dan mendukung layanan, memproses pembayaran yang disepakati, menjaga keamanan, mencegah penyalahgunaan, meningkatkan situs, dan memenuhi kewajiban hukum.</p></section>
    <section><h2>3. Pembagian data dan penyedia layanan</h2><p>Kami dapat membagikan data kepada penyedia yang membantu menjalankan situs dan layanan, penyedia integrasi yang Anda minta, atau apabila diwajibkan hukum. Kami tidak menjual data pribadi.</p><p>Penyedia hosting, pembayaran, komunikasi, analitik, dan AI dapat memproses data sesuai ketentuan mereka, termasuk di negara tempat mereka beroperasi, dengan perlindungan yang sesuai apabila diwajibkan hukum. Pertanyaan yang dikirim melalui chat dukungan dapat diproses oleh penyedia layanan AI; hindari mengirim kata sandi, API key, atau informasi pembayaran sensitif melalui chat.</p></section>
    <section><h2>4. Keamanan dan penyimpanan</h2><p>Kami menggunakan langkah teknis dan organisasi yang wajar untuk melindungi data. Informasi disimpan selama diperlukan untuk tujuan layanan, menjalankan kerja sama, menyelesaikan sengketa, serta memenuhi kewajiban hukum dan akuntansi.</p></section>
    <section><h2>5. Pilihan dan hak Anda</h2><p>Sesuai hukum yang berlaku, Anda dapat meminta akses, koreksi, penghapusan, atau pembatasan penggunaan data, serta menarik persetujuan jika pemrosesan didasarkan pada persetujuan. Kirim permintaan ke ${email}. Kami mungkin perlu memverifikasi identitas Anda sebelum memprosesnya.</p></section>
    <section><h2>6. Cookie dan teknologi serupa</h2><p>Situs dan produk kami dapat menggunakan cookie atau penyimpanan browser untuk sesi, keamanan, preferensi, dan operasi dasar. Anda dapat mengelolanya melalui pengaturan browser; menonaktifkan teknologi yang esensial dapat memengaruhi fungsi layanan.</p></section>
    <section><h2>7. Anak-anak dan pembaruan kebijakan</h2><p>Layanan kami tidak ditujukan untuk anak-anak. Jangan memberikan data pribadi anak kecuali Anda berwenang dan data tersebut diperlukan untuk layanan yang disepakati. Kebijakan ini dapat diperbarui dari waktu ke waktu.</p></section>`,
  ),
  '/kebijakan-refund': legalDocument(
    '/kebijakan-refund',
    'Kebijakan Refund dan Pembatalan',
    'Ketentuan pembatalan dan evaluasi pengembalian dana untuk layanan dan proyek DagangOS.',
    `<p>Pilih ketentuan sesuai produk yang Anda gunakan. Ketentuan pada pesanan dan hak pelanggan berdasarkan hukum tetap berlaku.</p>
    <section><h2>1. Geraina dan DapurOS</h2><p>Ketentuan berikut berlaku untuk langganan modul SaaS.</p><ul><li><strong>Bulanan:</strong> tidak ada refund prorata untuk pembatalan sukarela. Pelanggan dapat membatalkan agar tidak ditagihkan pada periode berikutnya.</li><li><strong>Tahunan:</strong> untuk pembatalan sukarela yang diminta dalam 30 hari sejak akses berbayar dimulai, pelanggan dapat meminta pengembalian jumlah yang dibayarkan, dikurangi biaya pemrosesan pembayaran yang berlaku. Kami akan menyampaikan rincian perhitungannya sebelum pelanggan mengonfirmasi.</li><li><strong>Setelah 30 hari:</strong> pembatalan sukarela tidak mendapat pengembalian untuk sisa periode. Akses tetap tersedia hingga akhir masa berbayar dan pelanggan dapat menghentikan perpanjangan berikutnya.</li></ul><p>Keluhan mengenai layanan yang bermasalah, tagihan yang keliru, dan hak pelanggan berdasarkan hukum dinilai secara terpisah. Ketentuan pada pesanan yang berlaku saat pembelian tetap dihormati.</p><p>Untuk pertanyaan atau permintaan, hubungi <a href="mailto:billing@dagangos.com">billing@dagangos.com</a>. Refund yang disetujui diproses ke metode pembayaran asal dalam 14–21 hari kerja. Bank atau penyedia pembayaran dapat memerlukan waktu penyelesaian tambahan.</p></section>
    <section><h2>2. DagangOS Web dan WMP</h2><p>Ketentuan pembatalan untuk paket website, pemasangan, modul tambahan, dan proyek kustom tersedia dalam <a href="https://wmp.dagangos.com/id/site/refund">Kebijakan Pembatalan dan Pengembalian Dana WMP</a>.</p></section>
    <section><h2>3. DagangOS CRM</h2><p>Pembelian lisensi, instalasi, dan setup DagangOS CRM mengikuti <a href="/crm/ketentuan">Ketentuan Lisensi, Dukungan, dan Refund DagangOS CRM</a>.</p></section>
    <section><h2>3. Program Afiliasi</h2><p>Ketentuan komisi dan pembayaran afiliasi tersedia pada <a href="/affiliate-program">halaman Program Afiliasi</a>.</p></section>`,
  ),
};
