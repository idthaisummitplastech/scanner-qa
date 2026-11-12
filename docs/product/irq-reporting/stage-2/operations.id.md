# Operasi Tahap 2: fondasi akses

Versi 1.0 · 9 November 2026; diverifikasi 10 November 2026 · status: implementasi selesai dalam lingkup Tahap 2, belum diterapkan pada DB aplikasi.

## Menjalankan

Runner eksplisit berada di `server/scripts/migrations/run.ts`; implementasi kohesif di `server/src/access/`. Tidak ada dependency baru. Runner tidak membaca `.env`, tidak memakai `DATABASE_URL`, tidak memanggil `initDb`, dan tidak dijalankan otomatis saat startup. Deployment lama harus memiliki skema legacy dari `initDb` (termasuk migrasi lama 001/002) sebelum migrasi 003. Proses startup legacy tetap dipertahankan.

Tetapkan `MIGRATION_DATABASE_URL` melalui pengelolaan secret ke target yang telah diotorisasi, lalu dari root:

```text
npm --prefix server run access:migrate -- dry-run
npm --prefix server run access:migrate -- apply
npm --prefix server run access:migrate -- down
```

Hanya perintah dry-run yang read-only. Apply/down di atas adalah petunjuk operasi; DB aplikasi tidak dimigrasi atau diubah dalam pekerjaan ini. Untuk seed ulang yang idempotent, jalankan apply lagi. Audit dan backup target aktual sebelum rollout sesuai prosedur operasional. Jangan mengganti checksum/history agar migrasi yang telah diubah tampak sah.

Batas tindakan: database aplikasi hanya dibaca untuk audit dry-run dalam transaksi PostgreSQL read-only, tanpa apply/down atau perubahan apa pun. Hasil aktual: 1 admin → Super Admin, 1 operator → Operator Migrasi, unknown/kosong 0; lihat [bukti](migration-readonly-results.json). Seluruh apply/down/test hanya dijalankan pada DB test.

Versi aplikasi baru membutuhkan migration 003 sebelum menerima request login/terlindungi. Urutan rollout yang kelak diotorisasi: pastikan bootstrap legacy tersedia, jalankan dry-run dan rekonsiliasi unknown, apply 003, lalu aktifkan build baru. Jangan menyalakan build baru terhadap skema yang belum dimigrasi. Rollback skema juga perlu dipasangkan dengan pengembalian build lama; runner tidak mengganti versi aplikasi.

## Perilaku

- Dry-run hanya mengirim SELECT, melaporkan rencana akun yang belum dipetakan dan unknown; tidak membuat history atau skema.
- Dry-run memeriksa checksum migration terpasang, benturan nama bawaan dan tabel akses tanpa history; konflik ditolak sebelum apply. Checksum melindungi SQL up/down, sedangkan seed katalog tetap dapat berkembang sesuai kontrak Super Admin.
- Apply memakai transaksi, advisory lock, history/checksum SQL up/down; seed tidak mereset pilihan menu/permission role yang sudah ada. Super Admin menerima seluruh grant dan menu yang didefinisikan kode. Menu yang dihapus dari katalog dinonaktifkan.
- Admin legacy dipetakan ke Super Admin; operator legacy ke Operator Migrasi. Unknown/kosong tetap tanpa mapping dan harus diselesaikan admin melalui proses tahap berikutnya. Field legacy, termasuk password, MFA, ID, plant, workstation, dan role teks, tetap utuh.
- Operator baru melalui writer legacy dipetakan ke Operator. Edit dengan role teks yang sama mempertahankan role_id saat ini; perubahan role legacy yang nyata memperbarui keduanya. Kebijakan Employee ID dan workstation dibaca dari role, independen. Create/perubahan role atau workstation terikat wajib workstation aktif; data akun lama yang belum lengkap tidak menghalangi login atau edit nama.
- Status user/role, permission, menu, workstation, dan flag wajib ganti password dibaca DB setiap request terlindungi. Kegagalan akses DB ditolak tertutup. JWT MFA-pending ditolak sebagai sesi penuh.
- view_own log memaksa workstation penugasan; tanpa workstation hasil kosong. view_all melintasi workstation. Ekspor membutuhkan scan_logs.export. Daftar log default 20, maksimum100 (mode ekspor berizin10000), urutan timestamp+ID deterministik.
- Landing memilih menu tersedia pertama, atau /profile. Wajib ganti password selalu menuju /profile terlindungi sampai selesai. Menu layar tahap berikutnya terdaftar tetapi belum tersedia. Profil menggunakan Bahasa Indonesia sesuai persetujuan; lokalisisasi seluruh aplikasi tidak diperluas.
- Template lama berisi password dan download template lama menghasilkan409 template_migration_required. UI/import baru menunggu Tahap3.
- Pengelola akun tidak dapat mengubah/reset kredensial/MFA/menghapus akun yang permission-nya lebih tinggi. Trigger DB menjaga akun pengelola role aktif terakhir saat assignment/status akun diubah atau akun dihapus; UI/guard konfigurasi role tetap Tahap 3.

## Rollback

Down hanya menghapus fondasi 003 bila snapshot konfigurasi akses, assignment/status akun, dan audit belum berubah sejak apply awal. Jika ada perubahan, runner menolak secara eksplisit. Ekspor dan rekonsiliasi perubahan melalui rencana rollback yang direview; tidak ada force/drop otomatis. Password dan MFA tidak termasuk kolom yang dihapus. History tetap ada, dengan baris003 dihapus ketika rollback berhasil.

Down menahan lock tabel sejak pemeriksaan snapshot sampai commit. Pada data besar, jadwalkan maintenance karena writer dapat menunggu. Durasi/lock produksi belum diukur; rollback menolak perubahan konfigurasi baru dan tidak menyediakan mode paksa.

## Verifikasi aman

Unit memakai mock repository atau pool; config test tidak pernah memakai DATABASE_URL aplikasi. Integrasi memerlukan TEST_DATABASE_URL dengan nama berakhiran _test, diverifikasi lagi melalui current_database(), dan schema unik yang dibersihkan setelah suite.

```text
npm --prefix server test
npm --prefix server run build
npm --prefix server run lint
npm --prefix client run build
npm --prefix client run lint
```

Tanpa TEST_DATABASE_URL, integrasi PostgreSQL dilewati dan fallback koneksi test inert memakai port1. Lihat [QA](qa-report.id.md) dan [hasil fixture](migration-fixture-results.json). Jangan menggunakan credential aplikasi sebagai target test.

Gunakan database terpisah dengan user test berizin sesuai kebutuhan. Atur `NODE_ENV=test`, `TEST_DATABASE_URL` ke DB berakhiran `_test`, `JWT_SECRET`/`STREAM_SECRET` test, `DEFAULT_USER_PASSWORD` test yang valid, serta `UPLOAD_DIR` ke direktori test. Suite baru membuat schema unik; suite legacy BUG-05 memakai schema publik target test. Jangan menunjuk direktori upload aplikasi.

Browser smoke menggunakan build statis dan API fixture, tanpa backend atau DB. Pakai instalasi Playwright yang sudah ada, tanpa install otomatis:

```powershell
# Isi path sesuai instalasi lokal yang sudah tersedia.
$env:PLAYWRIGHT_MODULE = '<path-modul-playwright>'
$env:BROWSER_PATH = '<path-browser-chromium>'
$env:UI_QA_OUTPUT = '<direktori-output-QA>'
npm --prefix client run build
npm --prefix client run test:access:ui
```

Skrip menjalankan server localhost port acak, mengintersep seluruh API, dan menutup browser/server setelah selesai. Laporan JSON dan screenshot berada di `UI_QA_OUTPUT` (default `tmp/access-ui`). Tujuh skenario mencakup password/MFA, profil fallback, forced-password, login nonaktif, Supervisor, URL terlarang dan submit login ganda. Profil mobile memiliki navigasi horizontal khusus dengan fokus keyboard.
