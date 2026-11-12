# QA Tahap 2 — fondasi akses dan migrasi akun

Versi 1.0 · verifikasi 10 November 2026 (Asia/Jakarta) · status: implementasi terverifikasi dalam lingkup yang disetujui; belum diterapkan pada database aplikasi.

## Hasil

**130/130 test server pada 31 berkas lulus**, termasuk integrasi PostgreSQL nyata. Tujuh skenario browser lulus dengan API fixture lokal. Build server/client dan lint selesai: server memiliki 89 warning `no-explicit-any` pada test lama, tanpa error; lint client tanpa warning/error. Build client memberi peringatan bundle utama 1.181,32 kB (gzip 348,75 kB), belum dioptimalkan dalam tahap ini.

Lingkup mengikuti [persetujuan](approval.id.md), [spec](spec.id.md), dan [rencana teknis](technical-plan.id.md). PRD/flow/mockup final tidak diperbarui. Tahap 3–8 belum dikerjakan. Tidak ada dependency dipasang, staging, commit, deploy atau merge.

## Database dan dry-run

| Target | Tindakan dan hasil |
| --- | --- |
| Database aplikasi yang dikonfigurasi | Audit saja dalam transaksi `REPEATABLE READ READ ONLY`, diverifikasi `transaction_read_only=on`; adapter menolak non-SELECT; diakhiri `ROLLBACK`. Belum ada migration 003. Rencana: ID 1 `admin` → Super Admin; ID 3 `operator` → Operator Migrasi; unknown/kosong: 0. Tidak ada DDL/DML, test atau pemetaan yang diterapkan di sini. |
| Database khusus `system_qgate_stage2_404d035abd_test` | Semua test PostgreSQL; suite akses dan capture memakai schema unik. Fixture 5 akun: 1 admin, 2 operator, 1 `old-custom`, 1 kosong. Unknown dibiarkan tanpa role_id. Apply/repeat: 5 role, 13 menu, 5 akun, tanpa duplikasi. Rollback lulus. Seluruh field legacy identik sebelum/sesudah dry-run, apply dan rollback. Database test dihapus setelah verifikasi. |

Bukti terpisah: [audit akun asli](migration-readonly-results.json), [fixture migrasi](migration-fixture-results.json). Hash snapshot dalam fixture membuktikan konsistensi dalam satu run; timestamp seed membuat hash antar-run berbeda. Tidak ada password atau MFA secret dalam artefak laporan.

## Cakupan acceptance

| ID | Yang diverifikasi | Bukti / batas |
| --- | --- | --- |
| AC01 | Mapping tepat, unknown tidak dipaksa, field legacy utuh | `access_migration.integration.test.ts`; capture fixture dan audit read-only. |
| AC02 | Seed/apply idempotent, parallel apply, checksum dan benturan nama, pilihan admin dipertahankan | Integrasi nyata; non-Super Admin tidak direset. Super Admin selalu menerima seluruh grant katalog sesuai spesifikasi. |
| AC03 | Rollback aman dan menolak konfigurasi berubah; snapshot tidak berlomba dengan writer | Integrasi; writer paralel mendapat PostgreSQL `55P03` saat lock rollback ditahan. |
| AC04 | JWT lama hanya identitas; permission, workstation, status dan flag password dari DB | `access_auth.test.ts`; DB gagal → 503, akun/role nonaktif → ditolak, MFA-pending tidak menjadi sesi penuh. Login tidak membuka status akun sebelum password benar. |
| AC05 | Own tidak melampaui workstation; all lintas workstation; ekspor berizin | Test own/all, assignment kosong, filter palsu, dua endpoint ekspor; browser Supervisor memfilter workstation lain dan mengirim ekspor. |
| AC06 | Landing pertama yang tersedia; profil fallback; menu/URL terlarang | Unit/integrasi dan browser login biasa/MFA, tanpa menu, wajib ganti password, disabled, menu Supervisor, logo dan direct `/users` ditolak. |
| AC07 | Aturan Employee ID dan workstation independen; writer lama mempertahankan role migrasi | Integrasi variasi dua flag; nama saja tidak menurunkan Operator Migrasi. Role/permission UI dinamis lengkap menunggu Tahap 3. |
| AC08 | Batas pengelola akun dan admin terakhir | Limited manager ditolak saat create/promote atau edit/reset-password/reset-MFA/delete akun lebih tinggi; snapshot DB tetap. Trigger mencegah deactivate/demote/delete admin role terakhir, termasuk demosi bersamaan. Guard perubahan konfigurasi role sendiri menunggu endpoint Tahap 3. |
| AC09 | Template password lama ditolak tanpa menyimpan unggahan | Endpoint template/import mengembalikan 409 `template_migration_required` sebelum parser/upload. Replacement belum tersedia. |
| AC10 | Preservasi fitur lama | Seluruh regression yang tersedia lulus: scanner, signed streaming/Range, upload/video, dashboard, workstation, MFA/password dan lockout. Bukan UAT semua fitur terhadap data/perangkat produksi. |
| AC11 | Login ganda dan profil responsif | Guard satu request pending; browser dua submit cepat menghasilkan satu request. Profil diperiksa visual pada 1440×1000 dan 390×1000; body tidak overflow; navbar profil memiliki region horizontal yang dapat diakses keyboard. |

Browser memakai build React nyata yang disajikan server statis localhost port acak, dengan seluruh `/api/` diintersep. Tidak ada backend aplikasi atau kamera scanner produksi yang dipakai. [Hasil browser](qa/ui-verification.json), [desktop](qa/profile-1440.png), [mobile](qa/profile-390.png). Tidak ada page error atau API fixture tak terduga.

## Perintah yang dijalankan

- `npm --prefix server run build` — lulus.
- `npm --prefix server run lint` — lulus, 0 error / 89 warning.
- `npm --prefix client run build` — lulus, termasuk TypeScript; warning ukuran bundle di atas.
- `npm --prefix client run lint` — lulus, 0 error / 0 warning.
- `vitest run` melalui CLI yang sudah terpasang, config/root server absolut dan reporter JSON, dengan `NODE_ENV=test`, `TEST_DATABASE_URL` dan `UPLOAD_DIR` diarahkan helper sementara ke target test — 31 berkas, 130 lulus, 0 gagal, 0 skip. [Ringkasan mesin](verification-results.json) menyimpan daftar suite dan durasinya.
- CLI `tsx server/scripts/migrations/run.ts dry-run` dengan `MIGRATION_DATABASE_URL` khusus test — lulus, mapping kosong pada schema publik test. Apply/down dan konkurensi diuji melalui fungsi runner yang sama pada schema fixture.
- `node client/scripts/access-smoke.cjs`, memakai `PLAYWRIGHT_MODULE` dan `BROWSER_PATH` instalasi yang sudah tersedia — 7 skenario lulus. Perintah ulang ada di [operasi](operations.id.md).
- `git diff --check`, SHA-256 file protected, pemeriksaan index Git, dan `git check-ignore` — bukti akhir di `verification-results.json`.

## Hasil review dan batasan

Tiga review independen ditriase pada [spec](spec.id.md). Masalah Supervisor, navigasi, pengambilalihan akun, enumerasi login, unggahan template yang ditolak, race rollback, preflight migrasi, serta celah verifikasi diperbaiki. Temuan lokalisasi ditolak karena prompt utama secara eksplisit meminta UI baru Bahasa Indonesia. Kontrak seed Super Admin dipertahankan.

Form User Management yang lama masih memiliki pilihan role dan validasi tampilan legacy. Server sudah memeriksa dua flag role dari DB. Penyelarasan UI dinamis, pagination daftar user, endpoint Manajemen Role/audit dan import tanpa password adalah pekerjaan Tahap 3; jangan mengubah kebijakan role melalui SQL manual untuk penggunaan operasional sebelum UI/guard tahap tersebut siap. Daftar user lama belum diberi pagination dalam tahap ini.

Target login ≤1 detik, p95 pada beban representatif, volume data besar, batas hosting dan konkurensi produksi belum diukur. Pengujian browser menggunakan respons fixture, sehingga bukan bukti latensi API nyata. UAT perangkat scanner, data asli, seluruh screen legacy pada mobile, keyboard seluruh aplikasi dan skenario Tahap 4–8 belum dijalankan.

`server/src/routes/videos.ts` tetap tepat seperti awal sesi: SHA-256 `b516519100acf523e3a107325a379e8aa70446df32df5d9367fba257d22b2b05`, diff pengguna 2 tambah/2 hapus, tidak di-stage. Pengecualian scanner publik dan signed streaming tetap; jangan menafsirkan klaim permission per-request sebagai perubahan pada jalur streaming yang dikecualikan itu.

## Berkas dan kebersihan

Daftar lengkap berkas baru/berubah ada di `verification-results.json`. Kelompok utama: `server/src/access/`, SQL/runner `server/scripts/migrations/003_*` dan `run.ts`, auth/config/DB/logs/users, dua suite akses baru dan fixture/mock test lama; frontend App/AuthContext/Sidebar/Navbar/Login/LogsPage/types/Profile, skrip browser dan package scripts; dokumen Tahap 2 EN/ID.

Helper scratch, report JSON percobaan, unggahan test, preview milik tugas dan database test dibersihkan. Screenshot QA serta ringkasan verifikasi sengaja disimpan sebagai bukti. Output build standar tetap ignored. File pengguna dan cache workflow bersama tidak dibersihkan. Lanjut tahap berikutnya menunggu persetujuan pengguna.
