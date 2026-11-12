# Usulan rencana teknis dan batas perubahan

Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Hanya perencanaan - pelaksanaan memerlukan persetujuan lingkup

## 1. Baseline terverifikasi

Repositori: D:/Rifqi/kerja/scanner-quality; nama package system-qgate; branch main; HEAD yang diperiksa 1a857f92a47c577dbbddc31699867d9f16b506ff. Nama folder dan package merujuk pada proyek yang sama. Verifikasi revisi deployment secara terpisah (Q01).

Manifest package sudah mendeklarasikan React 18, Vite 6, TypeScript, Tailwind, dan html5-qrcode pada client; Express 4, TypeScript, pg 8, ExcelJS 4, JWT/bcrypt, serta library MFA pada server. Penyusunan dokumen tidak membutuhkan penggantian stack atau pemasangan package. Lockfile/versi terpasang harus diperiksa sebelum implementasi; jangan melakukan upgrade sebagai perubahan sampingan.

Titik integrasi teramati: App.tsx menyediakan scanner publik / dan /scan, /logs terlindungi, serta /dashboard, /videos, /computers, dan /users khusus admin. Statistik dashboard server mengambil scan_logs; ini statistik scanner, bukan metrik kualitas IRQ. Tipe pengguna dan middleware saat ini memakai admin/operator. Route pengguna menormalkan input role non-admin menjadi operator, termasuk impor massal; menambahkan pilihan staff pada UI saja tidak cukup.

Handler barcode publik existing memanggil POST /api/scan yang menulis scan_logs dan dapat memicu media SOP. Lookup part baru harus memakai jalur IRQ read-only terpisah. Jangan menggunakan kembali aksi bisnis tersebut untuk memilih part formulir.

Manifest client yang diperiksa belum mendeklarasikan dependency lokalisasi yang mapan; fitur baru memerlukan usulan solusi dengan lingkup terbatas. Tinjau konvensi existing sebelum memilih library i18n terpelihara, dan dapatkan izin untuk dependency baru. Jangan otomatis menerjemahkan semua layar lama.

Laporan QA existing bersifat historis dan tidak menggambarkan script saat ini secara akurat: script Vitest server dan lint kini tersedia. Laporan itu bukan bukti kode saat ini lulus atau gagal pemeriksaan lama. Test/build/lint aplikasi tidak dijalankan pada tugas perencanaan ini.

## 2. Menjaga pekerjaan existing

Working tree awal memiliki perubahan client/src/pages/UserManagement.tsx serta .vscode/ dan docs/qa/ yang belum dilacak. Pertahankan semuanya. Baca ulang status/diff sebelum implementasi karena kontributor lain dapat mengubahnya setelah snapshot. Jangan melakukan reset, clean, checkout menimpa, reformat, atau mengganti perubahan pengguna diam-diam.

.gitignore existing mencakup dependency, .env, hasil build, upload, media, dan log. Aturan tidak diubah saat perencanaan. Pertimbangkan kebutuhan ignore khusus tugas hanya setelah persetujuan; dokumentasi produk, test terpelihara, lockfile, dan .env.example harus tetap dapat dilacak. Jangan mengabaikan seluruh PDF atau screenshot karena sebagian adalah deliverable.

## 3. Usulan area perubahan yang diizinkan

Utamakan modul baru pada client/src/features/irq/ dan server/src/modules/irq/, dengan test dekat logika baru. Path ini usulan, bukan direktori implementasi yang sudah dibuat. Pisahkan presentasi, handler API, service domain, dan repository PostgreSQL. Gunakan class service terfokus untuk transaksi/kebijakan bisnis; React tetap memakai komponen fungsional sesuai idiom.

Integrasi bersama minimal dapat menyentuh App/types/AuthContext/Sidebar/Navbar client dan UserManagement existing; index/middleware auth/types server serta route pengguna/template impor; dan registrasi migrasi tambahan. Setiap perubahan bersama membutuhkan alasan eksplisit dan bukti regresi. API users harus sengaja menerima/memvalidasi staff, bukan diam-diam mengonversinya. Staff baru tidak memperoleh akses requireAdmin lama.

Perilaku lama yang dilindungi: PublicScanner, FullscreenLoopPlayer, tanda tangan upload/stream media, pengikatan workstation/IP, route/log/ekspor scan, metrik dashboard existing, alur login/MFA/password, serta konfigurasi deployment. Gunakan kontrak terdokumentasi; jangan menulis ulang modul ini untuk IRQ. Jika perubahan tidak terhindarkan, jelaskan lingkup terkecil sebelum mengedit dan perluas persetujuan jika material.

## 4. Usulan kontrak API

Nama berikut merupakan usulan review, bukan endpoint existing:

| Endpoint | Tujuan dan ketentuan tetap |
| --- | --- |
| GET /api/irq/options | Pilihan dropdown aktif yang diizinkan; kode stabil terpisah dari label. |
| GET /api/irq/parts?q=... | Pencarian server terbatas untuk varian aktif berizin; urutan deterministik. |
| GET /api/irq/parts/resolve?barcode=... | Lookup cocok persis read-only; hasil nol/satu/beberapa eksplisit; tanpa efek scan lama. |
| POST /api/irq/batches | Validasi konteks kanonis dan baris; pelaku dari sesi; transaksi atomik; Idempotency-Key dan hash request. |
| GET /api/irq/operations/:key | Rekonsiliasi status/receipt terikat pelaku/lingkup; jangan tampilkan key pengguna lain. |
| GET /api/irq/reports | Filter/sorting server sesuai lingkup; ukuran halaman 20, usulan maksimum 100. |
| GET /api/irq/reports/:id | Receipt dan baris yang diizinkan; cegah IDOR lintas pemilik/plant. |
| GET /api/irq/dashboard | Agregasi disetujui atas populasi baris berizin; dasar filter eksplisit. |
| GET /api/irq/export | Hasil ExcelJS terfilter berizin; batas disetujui dan proteksi injeksi formula. |
| POST /api/irq/catalog-import/preview and /commit | Preview tervalidasi khusus admin dan commit idempoten eksplisit, jika disetujui. |

Kembalikan kode error mesin stabil serta identifier baris/field untuk pesan UI terjemahan. Perhatikan apiRequest lama: melempar string pesan dan menangani 401 secara global. Adapter baru dengan lingkup terbatas mungkin diperlukan untuk validasi terstruktur, rekonsiliasi status, dan pemulihan draft; jangan merusak pemanggil existing.

## 5. Transaksi, konkurensi, dan model data

Gunakan satu client pg yang diambil dari pool untuk transaksi batch. Keunikan operasi berbasis database dibatasi pelaku dan lingkup terkait, dengan hash payload kanonis, receipt batch, dan status commit ditulis atomik. Periksa replay identik sebelum mutasi, serialisasikan upaya serentak, dan pastikan rollback tidak meninggalkan sebagian baris. Jangan hanya mengandalkan flag lokal proses atau SELECT sebelum INSERT untuk keamanan lintas proses.

Tangani periode commit belum pasti, termasuk respons hilang setelah COMMIT: cari/ulangi ID operasi yang sama. Payload berubah + key lama menghasilkan konflik. Tentukan retensi/kedaluwarsa agar catatan idempotensi yang habis tidak membuat retry menjadi laporan baru tanpa diketahui. Batch lama terkonfirmasi dan batch baru yang disengaja tetap berbeda meskipun nilainya identik.

Gunakan tabel IRQ tambahan, primary/foreign key stabil, serta kuantitas/teks berbatas. Bedakan working_date dari submitted_at. Simpan snapshot label/metadata part yang relevan atau versi katalog agar histori stabil. Tabel defect dan koreksi opsional bergantung pada lingkup yang disetujui. Jangan menjalankan SQL terhadap produksi saat pengembangan atau perencanaan.

Startup server saat ini memanggil initDb dan melakukan inisialisasi schema. Jangan menyalakannya pada DATABASE_URL yang belum diketahui hanya untuk mengamati perilaku. Siapkan script migrasi tambahan berversi, preflight, backup/restore, dan strategi rollback pada staging; pertahankan perilaku boot existing kecuali perubahannya disetujui khusus. Dependency migration runner tidak diasumsikan tersedia.

## 6. Performa dan rencana query

Terapkan predikat otorisasi sebelum pagination/count daftar dan di seluruh agregat. Allowlist field sort/filter; gunakan SQL berparameter. Batasi ukuran halaman dan gunakan urutan stabil seperti working_date DESC, id DESC. Pilih cursor pagination ketika daftar dalam/sering berubah membenarkannya, tanpa diam-diam mengubah navigasi yang disepakati.

Kandidat index: lingkup batch + working_date + id, kepemilikan inspector + working_date, line batch_id, lookup varian part, dan keunikan pelaku/lingkup/operasi. Urutan komposit akhir mengikuti pola WHERE/JOIN/ORDER BY aktual serta EXPLAIN (ANALYZE, BUFFERS) pada data staging representatif. Tinjau biaya tulis/penyimpanan dan index existing; jangan menambahkan semua kandidat tanpa evaluasi. Utamakan filter foreign key sebelum agregasi, proyeksi kolom terbatas, serta query defect terpisah/praagregasi untuk menghindari N+1 dan total ganda.

Ukur anggaran PRD pada beban yang disetujui dengan kondisi warm/cold dan jaringan dicatat. Temukan batas eksekusi IIS/Node/query aktual, bukan mengarang timeout. Batasi impor/ekspor ExcelJS berat; job besar memerlukan desain job/status persisten yang disetujui. Jangan menambahkan tugas fire-and-forget tanpa pelacakan atau queue baru secara default.

## 7. Usulan tugas terkait kriteria penerimaan

| Tugas | Lingkup | Kriteria |
| --- | --- | --- |
| T01 | Selesaikan jawaban penghambat, revisi dokumen, catat persetujuan eksplisit | Seluruh gerbang lingkup |
| T02 | Snapshot perubahan saat ini; pemeriksaan baseline aman; pastikan DB staging terisolasi | AC01 |
| T03 | Tambahkan role/lingkup tervalidasi dengan pemeriksaan kompatibilitas dan kebijakan sesi | AC01, AC08 |
| T04 | Tambahkan katalog/preview impor, identitas varian, dan lookup barcode read-only | AC03, AC04, AC12 |
| T05 | Tambahkan transaksi batch, idempotensi, receipt, dan error terstruktur | AC02, AC03, AC05 |
| T06 | Bangun input/review/riwayat bilingual dengan state aman dan kontrol aksesibel | AC02, AC06, AC09, AC11 |
| T07 | Tambahkan query metrik disetujui, dashboard sesuai lingkup, drilldown, dan ekspor Excel | AC07-AC10 |
| T08 | Tambahkan hanya fitur defect/koreksi/histori opsional yang disetujui | AC07, AC12 |
| T09 | QA regresi, izin, konkurensi, lokalisasi, visual, dan performa | AC01-AC12 |

Setelah persetujuan, pecah setiap tugas menjadi commit kecil yang mudah direview tanpa otomatis menyertakan perubahan pengguna. Laporkan kegagalan baseline terpisah. Fitur dapat diaktifkan bertahap melalui flag yang disetujui bila berguna; menyembunyikan menu tidak menggantikan otorisasi backend. Aktivasi produksi, migrasi, merge, dan deployment memerlukan izin.
