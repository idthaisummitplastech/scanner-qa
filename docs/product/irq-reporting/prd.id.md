# Dokumen kebutuhan produk

Pelaporan IRQ untuk System-QGate | Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Draft - belum disetujui untuk implementasi

## 1. Masalah dan tujuan

Operator saat ini mencatat hasil inspeksi melalui formulir dengan bagian part yang berulang. File Excel menyimpan respons, referensi part, proses konversi, dan catatan inspeksi gabungan. Fitur yang diminta harus memungkinkan operator melaporkan beberapa part dalam satu alur yang mudah dipahami, kemudian menyediakan laporan kualitas yang akurat dan dapat difilter bagi staff serta administrator di aplikasi System-QGate yang sudah ada.

Keberhasilan berarti pelaporan beberapa part yang efisien, pemilihan part tanpa ambiguitas, pengiriman yang dapat ditelusuri, metrik kualitas yang disetujui, serta terjaganya perilaku scanner/SOP, media, workstation, autentikasi, dan log scan existing.

## 2. Kebutuhan terkonfirmasi dan bukti

- C01: Lanjutkan proyek scanner-quality / System-QGate existing; jangan membuat aplikasi pengganti.
- C02: Gunakan React, Vite, dan TypeScript; Node.js, Express, dan TypeScript; PostgreSQL melalui package (`pg` sudah tersedia); serta ExcelJS.
- C03: Sediakan level operator, staff, dan admin. Rincian batas izin perlu ditinjau.
- C04: Sediakan field bisnis yang terlihat pada dua gambar formulir. Formulir lengkap, percabangan bersyarat, dan seluruh pilihan dropdown belum diberikan.
- C05: Izinkan beberapa baris part per pengiriman pada waktu pelaporan yang tidak menentu. Contoh: part A memiliki 12 OK, 2 NG, 1 repair; part B memiliki 10 OK, 3 NG, 2 repair.
- C06: Sediakan pilihan part yang dapat dicari dari katalog Excel dan pemilihan melalui barcode.
- C07: Buat dashboard modern dan aksesibel yang terinspirasi laporan referensi. Kesetaraan persis bergantung pada akses terhadap tampilan, metrik, dan konfigurasi sumbernya.
- C08: English menjadi bahasa awal fitur baru, dengan terjemahan Bahasa Indonesia lengkap dan pemilih bahasa yang menyimpan preferensi serta dapat digunakan melalui keyboard.
- C09: Lindungi perilaku existing dan perubahan pengguna; cegah aksi duplikat, terutama saat retry dan pergantian bahasa.

## 3. Pengguna dan usulan izin

User story: sebagai operator, saya mengisi informasi inspeksi bersama sekali lalu melaporkan beberapa part tanpa kehilangan pekerjaan. Sebagai staff, saya meninjau tren kualitas dan menelusuri total ke catatan sumber yang diizinkan. Sebagai administrator, saya mengelola akun, referensi yang disetujui, dan akses sambil mempertahankan fungsi administrasi saat ini.

Matriks berikut adalah usulan yang bergantung pada Q08 dan Q15. Akses fitur baru ditolak secara default sampai diberikan secara eksplisit; role staff tidak boleh otomatis mewarisi hak administrator.

| Tindakan | Operator | Staff | Admin |
| --- | --- | --- | --- |
| Membuat laporan inspeksi | Identitas sendiri dan lingkup penugasan | Hanya jika diizinkan eksplisit | Hanya jika diizinkan eksplisit |
| Melihat riwayat laporan | Laporan sendiri dalam lingkup penugasan | Lingkup plant/area yang ditugaskan | Lingkup administrasi yang diizinkan |
| Melihat dashboard/ekspor IRQ | Ringkasan sendiri jika disetujui | Lingkup pelaporan yang ditugaskan | Lingkup pelaporan yang diizinkan |
| Mengoreksi/membatalkan catatan tersimpan | Mengajukan koreksi | Usulan kewenangan koreksi | Usulan kewenangan dengan audit |
| Mengelola pengguna dan role | Tidak | Tidak | Ya, kontrol admin existing dipertahankan |
| Memelihara katalog part/pilihan | Tidak | Usulan akses baca | Usulan pemeliharaan yang disetujui |
| Fitur scanner SOP/media/workstation existing | Pertahankan aturan saat ini | Tidak ada hak baru secara default | Pertahankan aturan saat ini |

Plant, area kerja, dan supplier/manufacturer merupakan konsep berbeda. Label GIIC pada laporan KIIC tidak memberikan akses GIIC. Atribusi menggunakan ID pengguna yang login; nama inspector historis tidak otomatis dibuat menjadi akun. Pelaporan atas nama inspector lain merupakan keputusan requester (Q09).

## 4. Lingkup dan pengecualian

Usulan rilis awal: input IRQ, review dan penyimpanan batch beberapa part, riwayat sendiri/sesuai lingkup, dashboard staff dengan drilldown, penambahan role pada administrasi, impor master data terkendali, layar baru bilingual, bukti audit, dan ekspor Excel berdasarkan filter.

Lingkup bersyarat: rincian jenis defect dan Pareto (Q16), migrasi histori (Q17), alur koreksi (Q15), draft tersimpan (Q14), scan kamera (Q11), dan template ekspor (Q19). Konfirmasikan sebelum menganggapnya sebagai pekerjaan yang telah disepakati.

Di luar lingkup tanpa persetujuan baru: mengganti dashboard scan saat ini; menulis ulang scanner publik atau pemutaran media; redesain/lokalisasi UI global; mengubah perhitungan log scan lama; deployment; perubahan data produksi; layanan terjemahan eksternal; sinkronisasi offline umum; implementasi SSO/MFA baru; memperbaiki temuan audit historis yang tidak terkait.

## 5. Kebutuhan fungsional bernomor

- FR01 Identitas dan akses: gunakan login, MFA, dan kewajiban ganti password existing. Terapkan role, plant/area, dan kepemilikan laporan pada setiap API serta ekspor baru; menyembunyikan menu saja tidak cukup. Tolak ID inspector atau lingkup yang dipalsukan.
- FR02 Konteks inspeksi: catat Tanggal Kerja, Shift Kerja, Nama Inspector, Jenis Inspeksi, dan Area Kerja. Bedakan tanggal kerja dari waktu pengiriman server. Pertahankan konteks saat menambah baris; pergantian area harus menandai part yang tidak sesuai tanpa diam-diam menghapus input.
- FR03 Data referensi: gunakan ID stabil dan status aktif untuk part/pilihan. Siapkan usulan data awal dari Excel melalui preview, validasi, penyelesaian konflik, dan commit eksplisit. Simpan part number sebagai teks, termasuk nol di depan dan tanda baca. Jangan menganggap pengamatan historis sebagai daftar pilihan yang lengkap.
- FR04 Pemilihan part: combobox yang dapat dicari menampilkan part number, deskripsi, model, dan konteks. Pencarian server membatasi hasil. Barcode menggunakan lookup read-only terpisah dari endpoint scan SOP. Satu hasil aktif yang cocok persis dan diizinkan memilih part; nol hasil mempertahankan baris dengan petunjuk sesuai bahasa; beberapa hasil mewajibkan pemilihan. Jangan menebak dengan mengambil hasil pertama.
- FR05 Baris berulang: setiap baris mencatat Metode Pemeriksaan, Part Number, Total OK, Total NG, Total OK Hasil Perbaikan Langsung, dan Keterangan opsional. Sediakan Tambah part, Hapus baris, jumlah baris, validasi per baris, dan tahap review. Jangan meniru batas jumlah bagian Google Form. Batas sementara: 50 baris per batch, diterapkan server, menunggu Q13.
- FR06 Kuantitas: usulkan bilangan bulat wajib yang tidak negatif; nol dibedakan dari kosong. Tolak nilai tidak terbatas/tidak valid, pecahan, negatif, dan di luar batas pada client serta server; batas angka dan boleh tidaknya semua nilai nol bergantung pada Q05/Q13. Jangan menerapkan repair <= NG sebelum makna bisnis dikonfirmasi.
- FR07 Penyimpanan andal: validasi semua baris lalu simpan batch dan rinciannya dalam satu transaksi database (usulan kebijakan seluruhnya berhasil atau seluruhnya ditolak, Q13). Kegagalan validasi mengembalikan error per baris tanpa menyimpan apa pun. Batch berhasil memiliki satu ID bukti pengiriman (receipt) stabil dan ID baris tersimpan.
- FR08 Keamanan retry: gunakan satu ID operasi untuk setiap maksud pengiriman. Pengulangan dengan pelaku/lingkup sama dan payload tidak berubah mengembalikan receipt existing. Payload berubah dengan key sama menghasilkan konflik. Request serentak dengan key sama tidak boleh membuat dua batch. Timeout menampilkan status belum pasti dan mendukung rekonsiliasi status/retry aman sebelum mengizinkan maksud pengiriman baru.
- FR09 Riwayat dan koreksi: tampilkan tanggal kerja, waktu pengiriman, inspector, konteks, baris part, dan receipt. Pagination server default 20, usulan maksimum 100. Izinkan pelaporan ulang yang sah untuk part/tanggal/shift sama; jangan menerapkan aturan keunikan bisnis yang keliru. Perubahan catatan tersimpan memerlukan kebijakan audit yang disetujui, bukan penimpaan diam-diam.
- FR10 Dashboard IRQ: tambahkan modul kualitas terpisah. Sediakan filter rentang tanggal kerja, shift, jenis inspeksi, area, dan part; filter inspector, model, dan customer mengikuti lingkup. Tampilkan OK awal, NG awal, dan repair langsung sebagai ukuran terpisah. Rasio turunan, total diperiksa, tren, dan perbandingan top-N mengikuti kontrak metrik di bawah.
- FR11 Drilldown/ekspor: setiap pilihan grafik membuka daftar hasil dengan filter dan izin yang konsisten; tampilkan filter aktif dan waktu acuan data. Ekspor dataset terfilter yang diizinkan melalui ExcelJS, dengan ID stabil, makna tanggal jelas, dan teks pengguna yang aman sebagai literal. Jangan diam-diam hanya mengekspor halaman terlihat. Mekanisme serta batas ekspor besar bergantung pada Q19/Q20.
- FR12 Bahasa dan aksesibilitas: terjemahkan seluruh UI baru, validasi, label grafik, error, dan teks aksesibilitas. Simpan preferensi bahasa secara aman; gunakan English tanpa preferensi tersimpan. Pergantian bahasa menjaga nilai form, identitas baris, filter, fokus jika memungkinkan, dan operasi tertunda. Pergantian tidak boleh mengirim form, menggandakan kontrol, melakukan scan ulang, atau mereset data. Layar existing yang tidak terkait mempertahankan perilaku bahasa saat ini; cakupan selector baru harus jelas.
- FR13 Pemulihan kegagalan: tangani katalog tidak tersedia, penolakan izin, sesi kedaluwarsa, baris ditolak, jaringan terputus, hasil commit belum pasti, riwayat/dashboard kosong, dan kegagalan ekspor. Pertahankan draft bila aman; jangan menjanjikan pemulihan lintas sesi sebelum Q14 dijawab.
- FR14 Audit: catat pelaku, inspector, tanggal kerja, waktu pengiriman, lingkup, ID batch/baris, asal impor, dan peristiwa koreksi. Terapkan aturan retensi/akses yang disetujui (Q24); hindari penyimpanan kredensial atau data pribadi yang tidak diperlukan.

## 6. Kontrak metrik yang memerlukan persetujuan requester

Screenshot menjelaskan OK dan NG pada pemeriksaan awal serta perbaikan langsung atas part yang sebelumnya NG. Namun, sheet gabungan yang diberikan memiliki 1,693 baris dengan repair tersimpan lebih besar daripada NG tersimpan. Ini merupakan ketidaksesuaian terhadap penafsiran subset sederhana, bukan bukti nilainya salah. Q05 harus menetapkan definisi sebelum validasi akhir dan metrik turunan.

| Metrik | Usulan perhitungan | Syarat persetujuan |
| --- | --- | --- |
| OK awal / NG awal / repair langsung | Jumlahkan masing-masing field baris yang disetujui secara terpisah | Konfirmasi definisi, satuan tanggal, dan kebijakan data yang disertakan |
| Jumlah diperiksa awal | OK awal + NG awal | Hanya jika hasil awal saling terpisah |
| Rasio NG awal | SUM(NG awal) / SUM(jumlah diperiksa awal) | Populasi disetujui; penyebut nol menampilkan N/A |
| First-pass yield | SUM(OK awal) / SUM(jumlah diperiksa awal) | Populasi sama; jangan merata-ratakan persentase per baris |
| OK akhir / NG belum terselesaikan | OK awal + repair / NG awal - repair | Hanya jika repair merupakan subset dari populasi NG awal yang sama |
| Pareto defect | Jumlah kuantitas defect per jenis yang disetujui | Memerlukan rincian defect terstruktur dan aturan penghitungan beberapa defect |

Untuk dua baris contoh pengguna, jumlah mentahnya OK=22, NG=5, repair=3. Jika model subset disetujui, jumlah diperiksa=27, OK akhir=25, dan NG belum terselesaikan=2. Menjumlahkan ketiga kuantitas menjadi jumlah diperiksa=30 akan menghitung repair dua kali. Sebelum disetujui, kuantitas turunan ditandai belum tersedia dalam rancangan.

Tanggal kerja diusulkan sebagai dasar tanggal pelaporan; waktu pengiriman mendukung audit. Populasi pemeriksaan ulang ditampilkan terpisah secara default dalam usulan agar tidak menyiratkan jumlah unit fisik unik. Penggabungannya, batas tanggal, shift melewati tengah malam, dan zona waktu memerlukan Q06/Q07. Jangan menyamakan status MATCH scanner existing dengan hasil kualitas produk OK.

## 7. Kriteria penerimaan terukur

| ID | Bukti yang diperlukan |
| --- | --- |
| AC01 | Repositori existing terjaga; scanner SOP, pemutaran media, log scan, MFA, dan operasi admin lulus pemeriksaan regresi terkait. |
| AC02 | Operator mengirim dua baris contoh dalam satu receipt dengan tepat dua baris dan jumlah mentah 22 / 5 / 3; penghapusan/edit baris berfungsi sebelum review. |
| AC03 | Konteks belum lengkap, kuantitas wajib kosong, angka negatif/pecahan, part tidak aktif, dan lingkup tidak valid menghasilkan error field/baris terjemahan tanpa penyimpanan. |
| AC04 | Barcode cocok persis, tidak dikenal, dan ambigu ditangani benar atau meminta keputusan; tidak ada log scan SOP atau penambahan kuantitas otomatis. |
| AC05 | Klik ganda, Enter berulang, request serentak dengan key sama, dan retry setelah respons hilang menghasilkan satu batch tersimpan; payload berubah pada key sama berkonflik. Laporan baru yang disengaja diterima dengan key baru. |
| AC06 | Kesetaraan key EN/ID, interpolasi, toggle aksesibel, preferensi setelah reload, dan state stabil saat request tertunda/gagal diverifikasi. |
| AC07 | Total contoh yang disetujui cocok pada riwayat, dashboard, drilldown, dan ekspor; join rincian tidak menggandakan total baris; data historis tidak valid dilaporkan terpisah. |
| AC08 | Akses API langsung dengan role, pemilik, atau plant/area salah ditolak, termasuk ekspor dan lookup; staff tidak memperoleh akses admin lama. |
| AC09 | Daftar yang bertambah memakai filter/sorting/pagination server, default 20 baris dan batas yang diterapkan; urutan deterministik memiliki pembeda unik. |
| AC10 | Target performa di bawah diukur dengan pencatatan dataset, konkurensi, dan hasil aktual; target yang belum tercapai/terverifikasi dilaporkan. |
| AC11 | Alur baru tampil dan berfungsi pada desktop 1440px, tablet 768px, dan mobile 390px; input keyboard, error, dan terjemahan panjang tetap dapat digunakan. |
| AC12 | Rencana impor yang disetujui memiliki preview, asal data, laporan konflik, rekonsiliasi, dan proteksi impor ulang; tidak ada impor historis atau migrasi produksi otomatis. |

## 8. Performa dan kebutuhan nonfungsional

Usulan beban acuan, bukan fakta produksi terukur: 100,000 baris inspeksi, 1,339 label katalog, 20 pengguna bersamaan, browser desktop pada LAN yang sama, aplikasi/DB sudah aktif, dan filter dashboard satu bulan yang representatif. Q20 harus memastikan skala yang diharapkan serta batas eksekusi/proxy aktual.

Usulan anggaran p95: login <=1 detik untuk alur password normal yang berhasil dan dikendalikan aplikasi; lookup part <=300 ms API dan <=500 ms sampai hasil dapat digunakan; riwayat berpaginasi <=700 ms API; dashboard satu bulan <=1.5 detik API; batch 50 baris <=1.5 detik API dan <=2 detik sampai receipt terlihat. Pengukuran login dimulai pada request password dan berakhir pada respons terautentikasi; interaksi pengguna MFA dan pengaruh jaringan eksternal dilaporkan terpisah. Ini target review, bukan janji terverifikasi.

Pertahankan hashing password, otorisasi, MFA, rate limit existing, dan SQL berparameter. Ukur seluruh jalur yang relevan, bukan satu query cepat saja. Batasi ekspor/impor besar sesuai runtime terukur, atau usulkan mekanisme job terlacak yang disetujui. Cache harus mengikuti batas izin dan kesegaran data. Usulan refresh dashboard bersifat manual, ditambah refresh setelah commit terkonfirmasi ketika layar dikunjungi kembali; polling dan SLA kesegaran bergantung pada Q18.

## 9. Risiko, asumsi, dan keputusan terbuka

Risiko utama: percabangan form lengkap dan kontrak dashboard belum diketahui; part/barcode ambigu; makna repair belum pasti; tanggal menyimpang; workbook tumpang tindih; wewenang staff belum disetujui; perubahan pengguna belum di-commit; inisialisasi database saat startup dapat mengubah DB aktif.

Asumsi yang perlu ditinjau: konteks bersama per batch, pengiriman atomik, batas 50 baris, inspector mengikuti operator, rollout KIIC lebih dahulu, tanpa tahap wajib approval staff, dan navigasi IRQ terpisah. Pertanyaan Q01-Q24 menjadi acuan keputusan terbuka. Belum ada persetujuan implementasi. Jawaban yang dikembalikan memperbarui versi ini sebelum persetujuan lingkup.
