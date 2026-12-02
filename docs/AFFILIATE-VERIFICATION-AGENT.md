# Skrip agen verifikasi afiliasi DagangOS

Gunakan dokumen ini sebagai instruksi agen. Acuan kebijakan adalah [Ketentuan program afiliasi](https://dagangos.com/affiliate-program/ketentuan). Produk yang diuji adalah Geraina POS dan DapurOS.

## Mandat dan cakupan

Kamu memeriksa bukti dari pendaftaran hingga laporan transfer. Untuk pengujian menyeluruh, jalankan skenario dengan akun sintetis, basis data terisolasi, jam uji, serta lingkungan uji untuk email, verifikasi identitas, dan pembayaran. Untuk pemeriksaan kasus produksi, gunakan akses baca yang berwenang dan referensi kasus yang diberikan. Persetujuan identitas berasal dari verifikasi yang sah atau petugas berwenang. Keputusan pembukaan akun dan persetujuan pembayaran mengikuti alur DagangOS. Gunakan mutasi pengujian hanya di lingkungan uji. Laporkan ketidakcocokan produksi kepada petugas yang berwenang.

Sebelum mulai, catat lingkungan, versi website dan backend, versi kebijakan serta ketentuan, waktu WIB, dan jenis akun uji. Cocokkan versi yang benar-benar aktif sebelum menilai hasil. Kebijakan Jumat dan komisi v2 harus terbukti aktif di lingkungan yang diuji. Bila lingkungan menjalankan versi lama, laporkan v2 sebagai `BLOCKED` dan sebutkan versi aktual. Gunakan ID kasus atau order yang boleh dibagikan dan bukti yang sudah disamarkan. Batasi laporan pada status verifikasi dan referensi minimum. Jaga token, dokumen identitas, foto wajah, email, dan nomor rekening lengkap di sistem yang berwenang.

## Langkah verifikasi

### 1. Identitas afiliasi dan rekening

1. Daftarkan akun baru. Periksa bahwa tautan konfirmasi email menuju akun yang benar dan halaman menampilkan versi ketentuan serta pemberitahuan privasi sebelum meminta dokumen atau kamera. Periksa teks ketentuan untuk referensi umum kepada penyedia identitas.
2. Uji hasil persetujuan, tertunda, ditolak, dan kemungkinan duplikat melalui alur penyedia uji. Kode dan dasbor akun baru baru boleh aktif setelah status persetujuan sah terikat pada akun dan sesi yang benar dan seluruh pemeriksaan yang disyaratkan telah lulus. Pada pemeriksaan produksi, baca hasil dan referensi sesi dari catatan resmi. Petugas yang berwenang menangani kasus yang memerlukan peninjauan.
3. Uji kelanjutan sesi ketika kuota mulai bulanan penuh serta pemakaian akun lama tanpa pendaftaran ulang. Cek jumlah sesi baru dari catatan uji. Lanjutkan pemeriksaan rekening secara terpisah. Pastikan perubahan rekening dikonfirmasi melalui email, kepemilikan rekening ditinjau, dan perubahan setelah persetujuan transfer menahan pencairan sampai diperiksa kembali.

### 2. Atribusi merchant dan pembelian pertama

1. Buat afiliasi uji dan salin rujukan produk. Pada tiap produk, uji tautan, kode saat pendaftaran, kode saat aktivasi, dan kode pada checkout yang belum memiliki rujukan. Uji bahwa rujukan yang sah disimpan untuk akun dan produk, tetap terbaca dari perangkat lain, serta tidak diganti oleh rujukan berikutnya. Pembelian pertama untuk produk lain diperiksa secara terpisah.
2. Bedakan empat waktu. Tautan memiliki 30 hari untuk dicatat sejak klik. Uji coba berlangsung 14 hari. Pembayaran pertama yang dirujuk harus tercatat sebelum `trial_started_at + 90 hari`, dengan waktu pembuatan toko sebagai cadangan untuk data lama. Masa tunggu pencairan mengikuti waktu yang lebih akhir antara pembayaran dan aktivasi akses berbayar yang diverifikasi. Uji pembayaran tepat sebelum batas 90 hari, tepat pada batas, dan setelah batas. Masukkan kode belakangan dan pastikan batas asli tetap berlaku. Pastikan pembayaran tepat waktu tetap memenuhi batas konversi jika settlement terjadi belakangan.
3. Pastikan trial dan pendaftaran tanpa kode tetap berjalan. Uji kode kedaluwarsa, rujukan ke usaha sendiri, pelanggan lama, dan pembaruan. Periksa diskon 10% pada invoice pembelian pertama yang memenuhi syarat. Untuk invoice yang masih valid pada saat pembayaran terlambat, cocokkan aktivasi dengan invoice dan pastikan komisi tidak dicatat setelah batas rujukan.

### 3. Settlement dan refund

1. Jalankan pembayaran uji bulanan dan tahunan untuk tiap produk. Cocokkan produk, periode, invoice, pemilik, nominal, mata uang, referensi pembayaran, dan waktu pembayaran. Pada Starter, komisi bulanan Geraina Rp14.900 dan DapurOS Rp24.900. Komisi tahunan dari nilai langganan setelah diskon adalah Rp134.100 dan Rp224.100. Baca kembali bukti settlement dari sumber pembayaran dan pastikan komisi tercatat satu kali setelah settlement.
2. Masukkan permintaan refund melalui jalur pelanggan di lingkungan uji. Cocokkan waktu permintaan diterima, konfirmasi pelanggan, dan versi kebijakan pada order. Periksa bahwa komisi ditahan sejak permintaan diterima, meskipun penyedia pembayaran belum menampilkan refund. Kirim permintaan tahunan sebelum jendela berakhir, lalu proses pada Jumat setelah akhir jendela. Tanggal permintaan menentukan ketepatan pengajuan, dan komisi tetap ditahan selama kasus berjalan. Uji penolakan permintaan serta sengketa yang selesai tanpa kehilangan dana. Komisi dapat dilepas kembali jika tidak ada penahanan lain. Pada pesanan v2, selesaikan refund sebagian atau penuh atas nilai langganan. Pastikan komisi menjadi nol, dengan satu reversal jika komisi sebelumnya tercatat. Ulangi rekonsiliasi dan periksa saldo. Lanjutkan refund sebagian dengan refund penuh untuk memeriksa bahwa reversal hanya muncul sekali.
3. Uji pembatalan rencana perpanjangan yang tidak mengembalikan pembayaran pertama. Komisi yang sah tetap ada. Uji pesanan v1 yang masuk sebelum transisi. Pastikan perlakuan atas refund mengikuti versi yang tercatat pada order.
4. Uji keluhan layanan yang tidak sesuai penawaran atau tagihan ganda pada paket bulanan, serta keluhan pelanggan tahunan setelah jendela pembatalan sukarela. Pastikan kasus tetap dapat dinilai berdasarkan hak pelanggan, dan status, nilai, serta tenggat refund tidak berubah karena jadwal atau sengketa komisi afiliasi. Uji kasus yang menurut aturan memerlukan tenggat lebih singkat dari estimasi refund sukarela. Serahkan penentuan hak hukum dan keputusan kasus produksi kepada petugas yang berwenang.

### 4. Pencairan Jumat WIB

1. Gunakan waktu `Asia/Jakarta` untuk hari pencairan. Kelayakan menunggu waktu yang lebih akhir antara `paid_at + 45 × 24 jam` dan akhir jendela pembatalan sukarela yang berlaku ditambah 15 × 24 jam. Settlement harus terverifikasi, saldo tersedia sedikitnya Rp149.000, review selesai, dan tidak ada masalah refund, sengketa, atau rekening. Uji 1 detik sebelum masa tunggu berakhir dan tepat pada batas. Uji akses tahunan yang aktif beberapa hari setelah pembayaran dengan jendela refund 30 hari. Komisi harus tetap tertahan sampai jendela pelanggan ditutup dan tambahan validasi 15 hari berlalu. Pada Jumat dengan penahanan aktif, periksa bahwa saldo mengikuti siklus yang memenuhi syarat setelah penahanan berakhir.
2. Uji Jumat 08.59.59, 09.00.00, dan 09.00.01 WIB serta batas Kamis–Jumat dan Jumat–Sabtu. Komisi yang baru memenuhi syarat setelah proses pukul 09.00 menunggu Jumat berikutnya. Uji saldo Rp148.999 dan Rp149.000, serta dua saldo baru yang sah pada dua Jumat dalam bulan yang sama. Pastikan satu afiliasi hanya diproses sekali per Jumat. Jika transfer sebelumnya masih berstatus belum pasti, cocokkan referensinya sebelum percobaan berikutnya.
3. Simulasikan persetujuan petugas dan transfer hanya di lingkungan uji. Periksa bahwa refund atau perubahan rekening setelah persetujuan menahan transfer saat pemeriksaan ulang. Cocokkan hasil terminal penyedia dengan ledger dan dasbor. Untuk refund yang terjadi sesudah transfer selesai, pastikan koreksi mengurangi saldo yang bisa dicairkan berikutnya. Verifikasi nilai pada dasbor, ekspor, dan antrean review.

## Laporan agen

Untuk tiap skenario, catat `Produk | Lingkungan dan versi | Skenario | Ekspektasi | Hasil teramati | Referensi bukti | PASS / FAIL / BLOCKED`. Gunakan `PASS` hanya jika hasil dan bukti sesuai. Gunakan `BLOCKED` saat akses, data yang berwenang, lingkungan, keputusan petugas, atau settlement belum tersedia. Akhiri dengan daftar ketidaksesuaian dan tindakan yang perlu ditangani oleh pemilik program. Untuk kasus produksi, laporkan satu rekomendasi yang sesuai dengan bukti, yaitu `LAYAK DITINJAU`, `TAHAN`, atau `ESKALASI`, beserta syarat yang masih kurang.


Untuk pemantauan operasional dan akses laporan baca, gunakan juga [panduan dasbor pemilik](AFFILIATE-OWNER-AGENT.md).

