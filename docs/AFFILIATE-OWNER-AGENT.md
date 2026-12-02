# Panduan AI: pemantauan program afiliasi

Panduan ini melengkapi skrip verifikasi afiliasi yang sudah disusun pemilik. Dasbor pemilik dan laporan mesin hanya untuk petugas yang diizinkan; jangan mengungkap token, sesi, dokumen identitas, atau rekening lengkap. Gunakan sumber produksi hanya dengan akses baca yang sah. Uji mutasi hanya pada data sintetis di lingkungan terisolasi.

## Memantau

1. Buka `https://dagangos.com/admin/affiliate` dengan akun Cloudflare Access yang diizinkan. Agen yang memiliki kredensial layanan Access terpisah dapat mengambil `GET https://dagangos.com/admin/affiliate/api/report`; jangan menyimpan kredensial di kode, log, atau pesan. Jika akses belum tersedia, laporkan `BLOCKED` dan minta pemilik memberikan akses yang sesuai.
2. Catat `generated_at`, filter, halaman, jumlah total halaman, dan versi kebijakan yang berlaku. Laporan berhalaman berisi maksimum 25 mitra; kumpulkan seluruh halaman sebelum menyimpulkan peringkat. Pencarian dan filter produk memengaruhi sebagian kolom kinerja, bukan saldo lintas produk. Pengunjung bukan jumlah orang unik; pendaftaran adalah atribusi tersimpan, bukan transaksi berbayar.
3. Untuk Geraina dan DapurOS, periksa kunjungan, pendaftaran, pembelian berbayar, komisi bersih, saldo terhitung, transfer, identitas dan keberadaan rekening. Jangan menyebut saldo terhitung sebagai pasti siap dibayar: sengketa, refund, batas minimum, persetujuan dan pengecekan penyedia masih berlaku.
4. Periksa antrean pembayaran dan kasus refund/sengketa. Laporan ini hanya membaca data, tidak memberikan persetujuan atau mengirim transfer. Jika antrean atau kasus berjumlah 50, daftarnya mungkin terpotong; gunakan sumber resmi untuk pemeriksaan lengkap. Jangan menggunakan log atau input GitHub Actions publik untuk data kasus, identitas, atau rekening. Gunakan kanal internal yang berwenang untuk keputusan, dan jangan tandai verifikasi identitas, rekening atau kotak masuk refund sebagai selesai tanpa bukti aktual.
5. Laporkan `periode/snapshot | mitra | produk | hasil | bukti | risiko atau tindakan`. Tandai `PASS`, `FAIL`, atau `BLOCKED` sesuai bukti. Bedakan pembayaran test dan produksi. Untuk pembayaran produksi, jangan menyimpulkan sukses hanya dari pengiriman ke penyedia; cocokkan status akhirnya.

## Kebijakan dan waktu

Gunakan kebijakan live, bukan asumsi dari contoh data. Saat ini program berlaku untuk Geraina dan DapurOS, satu komisi pembelian pertama yang memenuhi syarat per produk, dan payout setelah validasi minimal 45 hari dengan batas minimum Rp149.000 dan review pada Jumat mulai pukul 09.00 WIB. Tautan rujukan berlaku 30 hari, dan batas pembayaran pertama adalah 90 hari sejak awal trial/pendaftaran yang berlaku. Konfirmasi kebijakan di `/affiliate-program/ketentuan` dan `/kebijakan-refund` sebelum mengambil kesimpulan.

Saat akses berbayar dimulai setelah pembayaran, masa tunggu mengikuti waktu yang lebih akhir antara pembayaran dan aktivasi yang terverifikasi. Data lama tanpa waktu aktivasi yang sah dapat tetap memakai waktu observasi yang lebih konservatif; jangan mengarang tanggal. Kasus refund atau sengketa menahan pembayaran sesuai pemeriksaan resmi. Keputusan refund, verifikasi identitas dan persetujuan transfer tetap menjadi tanggung jawab petugas berwenang.

## Konfigurasi akses pemilik

Rute pemilik adalah `/admin/affiliate` dan laporan bacanya `/admin/affiliate/api/report`. Keduanya menolak semua permintaan sampai aplikasi Cloudflare Access yang mencakup kedua rute telah dibuat, kebijakan akses dipersempit ke identitas pemilik dan agen yang diizinkan, dan konfigurasi berikut dipasang sebagai repository variables untuk deployment: `AFFILIATE_ACCESS_TEAM` berisi issuer `https://<team>.cloudflareaccess.com`, dan `AFFILIATE_ACCESS_AUD` berisi audience aplikasi. Deployment menyalin kedua nilai tersebut ke konfigurasi Worker. JWT Access divalidasi terhadap kunci Cloudflare, issuer, audience, masa berlaku, dan signature; email header saja tidak cukup. Atur akses layanan agen secara terpisah dengan kebijakan Access dan kredensial yang dapat dicabut. Jangan menambahkan autentikasi bypass atau menaruh kredensial di URL.

Sebelum rilis, uji akses anonim ditolak pada kedua rute, pemilik dapat membuka dasbor, agen yang diizinkan dapat membaca laporan, dan pengguna atau agen yang tidak diizinkan ditolak. Pemilik yang berwenang tetap meninjau pembayaran di antrean resmi. Rute ini tidak menyetujui pembayaran, membuat akun, atau mengubah data.
