# Operasi Tahap 3

Versi1.0 · 11 November2026 · implementasi/verifikasi selesai dalam lingkup Tahap3. Tidak ada apply database aplikasi dalam pekerjaan ini. [Persetujuan](approval.id.md) · [QA](qa-report.id.md).

## Migration004

Prasyarat: skema legacy dan migration003 yang sudah direview tersedia. Jangan menjalankan SQL003/004 secara terpisah melalui query editor: runner mencatat history/checksum dan menjalankan transaksi. SQL003 tidak diubah. Runner004 menambah bukti operasi import, indeks unik username/email/Employee ID case-insensitive, serta mengaktifkan menu role.manage. Menu user.manage tetap aktif; inspeksi/master tidak diaktifkan.

Gunakan checkout release lengkap dengan dependency `tsx` yang sudah terdaftar, source server dan berkas SQL (folder dist saja tidak cukup untuk command npm ini). Dari root PowerShell, isi target melalui pengelolaan secret:

```powershell
$env:MIGRATION_DATABASE_URL = '<URL-PostgreSQL-target-yang-diotorisasi>'
npm.cmd --prefix server run access:administration:migrate -- dry-run
```

Dry-run hanya membaca. Sebelum apply pada lokal/produksi yang Anda jalankan sendiri, pastikan backup, versi003 cocok, dan tidak ada duplikasi identifier yang hanya berbeda kapitalisasi. Hentikan writer saat maintenance. Setelah dry-run diperiksa:

```powershell
npm.cmd --prefix server run access:administration:migrate -- apply
```

Apply berulang aman untuk migration yang sama. Tidak perlu mengulang003 untuk mengaktifkan menu Tahap3. Setelah apply004, aktifkan build server/client baru dan restart proses aplikasi sesuai layanan yang sudah digunakan. Jangan menjalankan build baru terhadap skema yang belum dipersiapkan. Runner tidak membaca `.env` otomatis dan tidak memakai `DATABASE_URL` sebagai fallback.

Query verifikasi baca-saja pada target yang sama:

```sql
SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;
SELECT key, route, is_available FROM menu_registry ORDER BY sort_order,key;
SELECT u.id,u.username,u.is_active,r.name AS role_name
FROM users u LEFT JOIN roles r ON r.id=u.role_id ORDER BY u.id;
```

Rollback bukan langkah rutin setelah apply. Jalankan hanya dengan rencana pengembalian build yang sesuai:

```powershell
npm.cmd --prefix server run access:administration:migrate -- down
```

Down menolak membuang bukti import atau konfigurasi yang sudah digunakan ketika menemukan operasi import/aksi role-user. Jangan menghapus audit/history untuk memaksakan rollback. Ekspor dan rekonsiliasi perubahan lebih dahulu. Produksi belum diuji; atur maintenance dan verifikasi hasil aktual.

## Menjalankan aplikasi lokal

`server/.env` tetap memakai database lokal aplikasi yang sudah dimigrasi. Terminal aplikasi berbeda dari terminal test:

```powershell
$env:NODE_ENV = 'development'
$env:PORT = '5001'
npm.cmd run dev
```

Buka `http://localhost:3010/login`; frontend mem-proxy API ke5001. Akun admin lama tetap memakai password/MFA sebelumnya; tidak ada reset otomatis. Setelah login Super Admin, Manajemen Role muncul bersama enam menu legacy. User Management tetap pada `/users`, Manajemen Role pada `/roles`; URL terlarang menuju `/access-denied` dan API403.

## Role, user, dan import

Role: daftar → tambah/ubah/salin → permission per grup, dua kebijakan akun, area dan menu → pratinjau/peringatan → simpan. Role aktif baru langsung muncul pada form user dan template unduhan berikutnya. Role nonaktif tidak dapat ditugaskan; assignment lama tetap terlihat berlabel. Role bawaan/terpakai tidak dapat dihapus; kebijakan mencegah pengelola terakhir kehilangan akses.

User: gunakan halaman/modal lama yang diperluas untuk role_id/status aktif dan validasi kebijakan. `user.manage` mengatur CRUD/reset; `user.import` mengatur template/preview/commit. Menu user.manage mendukung akses import-only, tanpa memberi izin CRUD. Pilihan menu dan permission diperiksa server; perubahan sesi mengikuti navigasi/fokus/refresh tanpa login ulang.

Import: unduh template terbaru → isi sheet Users → upload xlsx maksimal5MB/2000baris → periksa status per baris → pilih baris siap → konfirmasi. Password tidak boleh di Excel. Role dicocokkan trim/case-insensitive ke DB aktif; template usang memberi peringatan. Username/email/Employee ID duplikat, formula/prefix berbahaya, role tidak aktif dan data kebijakan tidak lengkap ditolak. Password acak hasil impor tampil sekali; simpan melalui prosedur internal Anda, jangan menaruhnya dalam screenshot QA atau audit.

Jika respons commit hilang, gunakan pemeriksaan status/retry dengan identitas operasi yang sama. Bukti selesai tidak menampilkan ulang password. Jangan unggah ulang dengan identitas baru hanya karena timeout; periksa status/daftar akun terlebih dahulu. Untuk kredensial yang tidak sempat diterima, gunakan proses reset password berizin; jangan membuat akun kedua.

Inspection-only role seperti Operator Assembly menyimpan scope dan pilihan menu tetapi masih menuju Profil karena menu inspeksi belum tersedia. Ini sesuai batas Tahap3; jangan mengubah is_available inspeksi lewat SQL agar terlihat sebelum halamannya dibuat.

## Test terpisah

Gunakan database baru khusus test berakhiran `_test`, bukan URL database aplikasi. Terminal test memerlukan `NODE_ENV=test`, `TEST_DATABASE_URL`, `JWT_SECRET`/`STREAM_SECRET` khusus test, `DEFAULT_USER_PASSWORD` test yang valid, dan `UPLOAD_DIR` direktori test. Suite integrasi membuat schema unik; suite BUG05 legacy memakai schema publik test. Jangan menjalankan app interaktif dengan environment terminal test secara tidak sengaja.

```powershell
npm.cmd --prefix server test
npm.cmd --prefix server run build
npm.cmd --prefix server run lint
npm.cmd --prefix client run build
npm.cmd --prefix client run lint
```

Tanpa TEST_DATABASE_URL, test PostgreSQL dilewati; ini bukan verifikasi lengkap. Bukti perintah yang benar-benar dijalankan dan skenario browser ada pada QA. Helper dan DB khusus tugas dibersihkan setelah selesai; tidak termasuk deliverable operasional.

Verifikasi11 November2026:151/151 test,13 skenario browser fixture dan10 langkah browser backend nyata lulus. Recovery menyimpan ID dan payload pratinjau bertanda tangan per actor dalam sessionStorage, tanpa password. Batas arsip5MB/24MB expanded serta node XML diperiksa sebelum parser. Dry-run004 melaporkan konflik identifier CI; hentikan apply bila ready=false.
