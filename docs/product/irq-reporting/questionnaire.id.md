# Kuesioner klarifikasi requester

Draft v0.2 | 2 November 2026 | Bahasa Indonesia (ID)

Isi kolom jawaban, simpan PDF, lalu kembalikan file yang disimpan. Gunakan pembaca PDF yang mendukung formulir interaktif. Boleh dicetak dan diisi tangan; cantumkan Q01-Q24 pada lampiran lanjutan.

Jika jawaban belum diketahui, sebutkan pemilik keputusan dan perkiraan tanggal jawaban. Konfirmasikan usulan atau berikan alternatif. ID pertanyaan sama pada kedua bahasa; cukup isi satu versi.

Jawaban digunakan untuk merevisi PRD dan flow. Jawaban tidak otomatis menyetujui implementasi. Keputusan review akhir dapat menyatakan persetujuan eksplisit beserta lingkupnya.

## Q01. Proyek dan deployment

Dampak: Integrasi inti | C01, AC01, T02

Apakah scanner-quality / System-QGate aplikasi yang tepat untuk dilanjutkan? Sebutkan branch/revisi yang digunakan, pemilik aplikasi, dan lingkungan staging.

Folder yang diperiksa bernama scanner-quality dan package-nya system-qgate. Pastikan apakah produksi berbeda atau repositori lain harus digunakan.

Jawaban:

____________________________________________________________

## Q02. Lingkup rollout

Dampak: Bergantung lingkup | FR01-FR04, AC08

Plant, departemen, dan area kerja mana yang termasuk rilis awal? Apakah rollout KIIC saja tepat, dan bagaimana part berlabel GIIC atau supplier ditangani?

Daftarkan lingkup yang diizinkan dan pengecualian lintas plant. Label supplier/manufacturer bukan otomatis izin akses.

Jawaban:

____________________________________________________________

## Q03. Form lengkap dan field wajib

Dampak: Kelengkapan form inti | C04, FR02, FR05, FR13

Berikan Google Form lengkap saat ini atau ekspor/screenshot setiap bagian dan percabangan bersyarat. Konfirmasikan seluruh field wajib/opsional dan ketergantungan dropdown.

Gambar yang diberikan hanya memperlihatkan konteks bersama, metode, part, OK, NG, repair langsung, dan keterangan. Sebutkan field yang belum terlihat dan lampirkan materi tambahan secara terpisah bila perlu.

Jawaban:

____________________________________________________________

## Q04. Acuan dashboard dan sumber

Dampak: Kesetaraan dashboard dan persetujuan metrik | C07, FR10, AC07

Berikan screenshot/ekspor dashboard dan konfigurasi sumber data Looker-nya. Workbook/sheet atau Google Sheet aktif mana yang memasok setiap grafik dan KPI?

Tautan belum dapat diakses. Konfirmasikan metrik, filter, definisi rumus, field tanggal, target, dan contoh periode dengan total tepercaya. Data gabungan S3 baru merupakan kandidat.

Jawaban:

____________________________________________________________

## Q05. Definisi OK, NG, dan repair

Dampak: Kuantitas inti dan metrik turunan | FR06, FR10, AC02, AC03, AC07

Apakah repair langsung bagian dari populasi NG awal yang sama, mengacu NG laporan sebelumnya, atau hasil terpisah? Setujui rumus, batas kuantitas, dan boleh tidaknya baris semua-nol.

Contoh: OK 22, NG 5, repair 3. Pada model subset jumlah diperiksa=27, OK akhir=25, NG tersisa=2. Histori memiliki repair>NG; jelaskan penanganannya, bukan langsung menganggap error.

Jawaban:

____________________________________________________________

## Q06. Pemeriksaan awal dan ulang

Dampak: Kebenaran agregat | FR10, AC07

Apakah kuantitas pemeriksaan awal internal, supplier, pemeriksaan ulang customer, dan logistic ditampilkan terpisah atau digabung? Apa arti jumlah diperiksa jika unit fisik sama diperiksa lagi?

Tentukan pembilang/penyebut dan populasi rasio NG/yield yang disetujui. Identitas unit fisik pada tingkat serial/lot belum dikonfirmasi.

Jawaban:

____________________________________________________________

## Q07. Tanggal dan shift

Dampak: Batas pelaporan inti | FR02, FR10, AC07

Konfirmasikan zona waktu pelaporan, nama/jam mulai/selesai shift, aturan tanggal kerja shift malam, dan tanggal lampau/mendatang yang diperbolehkan. Bagaimana tanggal historis menyimpang ditangani?

Tanggal kerja berbeda dari timestamp pengiriman. Sumber memuat tanggal pada 2016, 2019, dan 2028; jangan menganggap semua baris termasuk 2026.

Jawaban:

____________________________________________________________

## Q08. Izin role dan lingkup

Dampak: Otorisasi inti | FR01, AC08

Setujui atau ubah matriks izin PRD untuk operator, staff, dan admin. Siapa boleh melihat, membuat, mengekspor, mengoreksi, dan mengadministrasi data, pada plant/area mana?

Jelaskan apakah operator hanya melihat laporan sendiri dan apakah staff boleh mengirim. Staff tidak mendapat akses administrator lama kecuali diizinkan eksplisit.

Jawaban:

____________________________________________________________

## Q09. Atribusi inspector

Dampak: Integritas identitas inti | FR01, FR02, FR14

Apakah Nama Inspector selalu operator yang login, atau boleh melaporkan atas nama inspector lain? Bagaimana catatan inspector dihubungkan ke akun existing?

Jika pelaporan atas nama orang lain diizinkan, tentukan role berwenang dan kebutuhan audit. Nama historis tidak otomatis menjadi akun login.

Jawaban:

____________________________________________________________

## Q10. Pemilik katalog dan varian

Dampak: Kebenaran katalog | FR03, FR04, AC04, AC12

Apakah S2 DATABASE katalog part aktif yang disetujui? Siapa memelihara part aktif serta menyelesaikan part number duplikat, varian deskripsi/model, dan pemetaan nama area?

Terdapat 1,339 label dan 785 part number; bahkan area+part memiliki dua kombinasi duplikat. Konfirmasikan aturan pilihan/tampilan dan referensi historis tidak aktif.

Jawaban:

____________________________________________________________

## Q11. Isi barcode dan perangkat

Dampak: Fitur barcode | FR04, AC04, AC11

Berikan beberapa hasil scan barcode mentah persis, termasuk contoh part ambigu. Konfirmasikan jenis scanner (USB/manual/kamera), simbologi, terminator, prefix, dan aturan alias.

Apakah scan berisi PN saja, label gabungan, atau kode lot/serial? Dukungan kamera memerlukan izin perangkat dan secure origin sesuai; dokumentasi deployment existing menjelaskan HTTP.

Jawaban:

____________________________________________________________

## Q12. Baris part berulang

Dampak: Makna baris | FR05, FR07, AC02, AC05

Bolehkah part sama muncul dua kali dalam satu batch atau beberapa kali per shift/hari? Apakah baris tetap terpisah atau sengaja digabung, dan perlu lot/line/alasan sebagai pembeda?

Pencegahan pengulangan request tidak boleh menolak inspeksi berulang yang sah. Tetapkan aturan keunikan bisnis secara eksplisit.

Jawaban:

____________________________________________________________

## Q13. Batas batch dan kebijakan kirim

Dampak: Perilaku commit inti | FR05-FR08, AC02, AC03, AC05

Setujui maksimum 50 baris part per pengiriman atau tentukan batas lain. Apakah satu baris tidak valid menolak seluruh batch (usulan rekomendasi) atau mengizinkan sebagian berhasil?

Konfirmasikan batas kuantitas/teks, review sebelum submit, dan kebutuhan receipt. Keberhasilan parsial memerlukan kontrak retry yang dirancang terpisah.

Jawaban:

____________________________________________________________

## Q14. Draft dan gangguan jaringan

Dampak: Lingkup pemulihan | FR08, FR13, AC05, AC06

Haruskah laporan belum selesai bertahan setelah reload, logout, pindah workstation, atau jaringan terputus? Bolehkah draft lokal pada PC bersama, atau harus disimpan per pengguna di server?

Sinkronisasi offline penuh di luar usulan lingkup. Tentukan kedaluwarsa draft, privasi perangkat bersama, storage tidak tersedia, dan pemulihan sesi kedaluwarsa.

Jawaban:

____________________________________________________________

## Q15. Koreksi dan review

Dampak: Fitur koreksi | FR09, FR14, AC07

Bagaimana kesalahan tersimpan dikoreksi: edit berjejak audit, catatan amendemen/pembatalan, atau permintaan direview staff? Apakah approval staff wajib sebelum laporan masuk total dashboard?

Tentukan role, batas waktu, alasan wajib, dan aturan penyertaan dashboard. Antrean approval wajib belum diasumsikan.

Jawaban:

____________________________________________________________

## Q16. Rincian defect dan Pareto

Dampak: Fitur dan grafik defect | FR05, FR10, AC07

Haruskah operator memasukkan Jenis NG, Kuantitas NG, repair per defect, dan nomor sub-part tertentu selain total? Bolehkah satu part NG fisik memiliki beberapa jenis defect?

S3 memiliki field defect berulang dan sheet rincian terpisah. Konfirmasikan kewajiban isi, rekonsiliasi, jumlah rincian, kelompok NG, dan apakah 73 label teramati merupakan referensi disetujui.

Jawaban:

____________________________________________________________

## Q17. Migrasi historis

Dampak: Impor histori | FR03, FR10, AC12

Apakah histori diimpor? Tentukan workbook/sheet otoritatif, cakupan tanggal, tumpang tindih sumber, cutoff, pemilik koreksi, dan total kontrol yang disetujui.

Respons mentah, tahap konversi, fakta gabungan, dan baris defect terpisah tidak boleh sembarang digabung. Tentukan penanganan metode/kuantitas/tanggal kosong serta part/inspector tidak cocok.

Jawaban:

____________________________________________________________

## Q18. Refresh dashboard dan target

Dampak: Perilaku dashboard | FR10, AC07, AC10

Setujui grafik, drilldown, periode, rentang tanggal default, kesegaran data, dan refresh. Apakah target yield/NG atau ambang peringatan diperlukan?

Usulan filter memakai tanggal kerja. Refresh manual adalah usulan dasar; polling, target, dan perbandingan memerlukan definisi eksplisit. Lampirkan periode contoh tepercaya untuk rekonsiliasi.

Jawaban:

____________________________________________________________

## Q19. Kontrak ekspor

Dampak: Lingkup ekspor | FR11, AC07, AC09

Ekspor Excel apa yang diperlukan, dengan sheet, kolom, bahasa, filter, batas baris, dan ukuran maksimum berapa? Apakah ekspor laporan PDF juga diperlukan?

Usulan ekspor Excel mencakup baris terfilter berizin, bukan hanya halaman terlihat. Konfirmasikan mekanisme ekspor besar dan kolom sensitif; PDF perencanaan ini berbeda dari fungsi ekspor aplikasi.

Jawaban:

____________________________________________________________

## Q20. Infrastruktur dan performa

Dampak: Desain performa dan deployment | AC10, technical plan

Konfirmasikan lingkungan hosting/IIS/Node/PostgreSQL, batas eksekusi/proxy, HTTPS, pertumbuhan data, puncak pengguna bersamaan, serta kondisi jaringan/perangkat normal.

Tinjau beban dan anggaran: login <=1s; lookup <=300ms API; daftar <=700ms; dashboard dan commit 50 baris <=1.5s API pada p95 dengan kondisi dinyatakan. Belum ada pengukuran produksi.

Jawaban:

____________________________________________________________

## Q21. Pemetaan metadata part

Dampak: Pelaporan terkait metadata | FR03, FR10, AC07, AC12

Setujui pemetaan Part Name, Model, Status Part, Manufactured By, Customer, DELIVERY BY, dan field supplier. Nilai mana boleh kosong, dan apakah metadata historis dibekukan?

Kolom supplier/delivery S2 tidak otomatis sama dengan Manufactured By S3. Tetapkan pemetaan otoritatif dan pengaruh perubahan nama part terhadap tampilan historis.

Jawaban:

____________________________________________________________

## Q22. Siklus akun dan sesi

Dampak: Integrasi role | FR01, AC01, AC08

Bagaimana akun staff dibuat/diimpor, diberi lingkup, dinonaktifkan, dan diperbarui? Apa yang harus terjadi pada sesi existing setelah perubahan role/lingkup?

Pertahankan MFA dan kewajiban ganti password. Konfirmasikan apakah akun existing tetap serta siapa boleh mengelola pengguna; jangan otomatis mengonversi seluruh operator.

Jawaban:

____________________________________________________________

## Q23. UI, bahasa, dan perangkat UAT

Dampak: Penerimaan UI | FR12, AC06, AC11

Setujui arah UI dan batas lokalisasi hanya fitur baru. Sebutkan perangkat desktop/tablet/mobile aktual, browser, kebutuhan aksesibilitas, dan reviewer terminologi EN/ID.

English default pada pemakaian awal; toggle menjaga state form. Konfirmasikan branding, kepadatan tampilan, dan apakah scan kamera termasuk penerimaan.

Jawaban:

____________________________________________________________

## Q24. Kepemilikan, retensi, dan persetujuan

Dampak: Persetujuan akhir lingkup | FR14, release gate

Sebutkan pemilik kebutuhan, pemilik data, penyetuju UAT, dan penyetuju implementasi. Tentukan retensi laporan/audit/draft dan akses data sensitif. Daftarkan penundaan serta penghambat penerimaan.

Jawaban memperjelas kebutuhan; tidak otomatis menyetujui implementasi. Pada keputusan akhir, sebutkan versi yang direview dan lingkup yang diizinkan secara eksplisit.

Jawaban:

____________________________________________________________

## Keputusan review

Sebutkan paket yang direview dan keputusan sebenarnya. Jawaban klarifikasi boleh dikembalikan tanpa persetujuan implementasi. Migrasi produksi, deployment, dan merge memerlukan izin terpisah.

Versi / tanggal yang direview:
Nama reviewer / jabatan / wewenang persetujuan:
Keputusan: KLARIFIKASI SAJA, REVISI DAN KEMBALIKAN, atau SETUJUI EKSPLISIT LINGKUP DI BAWAH:
Lingkup, pengecualian, dan syarat yang disetujui (jika menyetujui eksplisit):
Penghambat tersisa, penundaan, dan referensi lampiran:
Kata persetujuan sebenarnya dan tanggal, jika ada:
