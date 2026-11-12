---
title: 'Tahap 2: fondasi akses dan migrasi pengguna QGate'
type: feature
created: '2026-11-09'
status: done
route: dispatch
baseline_commit: f6ce656cc193765934011ef6ce4b312748824900
context:
  - 'C:/Users/user/Downloads/qa request/qa new/PROMPT_CODEX_00_UTAMA.md'
  - 'C:/Users/user/Downloads/prompt_fitur_form_role_dashboard_fix.md'
---

<frozen-after-approval reason="Lingkup Tahap 2 dan keputusan A01–A07 disetujui pengguna pada 9 November 2026">

## Intent

Tambahkan fondasi skema, migration runner, seed akses, serta pemetaan akun lama agar role dinamis dapat dibangun bertahap tanpa kehilangan akses lama. Implementasikan keputusan keamanan auth dan kontrak tujuan login yang secara eksplisit diminta untuk Tahap 2. PRD, flow, dan mockup final tidak ditulis ulang.

## Boundaries & Constraints

Selalu: akun `admin` dipetakan ke Super Admin; `operator` ke Operator Migrasi. Role lain/kosong dilaporkan tanpa dipaksa. Role Operator bawaan mengikuti spesifikasi baru. Operator Migrasi mempertahankan Scanner dan Export & Logs pada workstation penugasannya. Supervisor memakai `scan_logs.view_all` dan ekspor; Operator memakai `scan_logs.view_own`. Role memiliki dua opsi mandiri: terikat workstation dan wajib Employee ID. Tambahkan `users.is_active DEFAULT true`; login, MFA, dan sesi terlindungi akun nonaktif harus ditolak. Status dan permission dibaca dari DB setiap request, bukan klaim JWT. Tujuan login adalah menu tersedia pertama yang diizinkan; fallback Beranda/Profil sederhana.

Jangan: mengubah/stage `server/src/routes/videos.ts`, scanner publik `/`/`/scan`/API scan, atau signed streaming. Jangan menjalankan DDL/DML pada DB asli. Jangan membangun UI Manajemen Role, import dinamis baru, master, form, atau dashboard inspeksi sebelum tahap berikutnya. Template password lama ditolak dengan pesan migrasi; alur template baru tetap Tahap 3. Tidak ada deploy/merge/stage otomatis.

## I/O & Edge-Case Matrix

| Kondisi | Hasil wajib |
| --- | --- |
| Dry-run | Hanya SELECT/read-only; laporkan rencana dan role tidak dikenal; tanpa membuat history/skema atau mengganti role |
| Apply berulang | SQL, seed, dan pemetaan idempotent; tidak menggandakan role/menu/akun dan tidak menghapus pilihan admin yang sudah ada |
| Akun lama | Password/MFA/ID/plant/workstation tetap; `users.role` dipertahankan sebagai kompatibilitas sementara, `role_id` menjadi otoritas |
| Permission/role berubah setelah JWT terbit | Request berikutnya menggunakan akses terbaru DB; kegagalan DB ditolak tertutup |
| Akun/role nonaktif atau JWT MFA-pending | Login/sesi ditolak; JWT MFA-pending tidak menjadi sesi penuh |
| Scope log | view_own memaksa workstation penugasan; tanpa penugasan tetap hasil kosong; view_all berwenang lintas workstation; ekspor memerlukan izin |
| Menu belum memiliki layar/role tanpa menu | Tidak mengarah ke route yang belum tersedia; fallback `/profile` |
| Rollback | Migration baru dapat dibatalkan secara terkontrol; jangan membuang konfigurasi berisi perubahan baru secara diam-diam |

</frozen-after-approval>

## Code Map

- `server/src/db.ts`: SQL bootstrap legacy dan seed; pertahankan initDb dan gunakan baseline legacy sebelum migrasi di DB test.
- `server/src/middleware/auth.ts`, `routes/auth.ts`: JWT/MFA/first-password; tambahkan repository akses DB terpisah agar fixture query bisnis lama tidak bergeser.
- `server/src/routes/logs.ts`: scope workstation dan ekspor saat ini berbasis literal admin.
- `server/src/routes/users.ts`: template 8 kolom termasuk Password; tolak format lama tanpa membangun import baru.
- `client/src/pages/Login.tsx`, `App.tsx`, `types.ts`: integrasi minimal landing/profile; UI pengelolaan dinamis tetap tahap selanjutnya.
- `server/src/__tests__`: regression memakai mock pool, terutama antrean query sekali pakai; mock repository akses eksplisit untuk regression lama, test akses baru memakai repository nyata/mock query terarah dan PostgreSQL terisolasi.

## Tasks & Acceptance

**Execution:**
- [x] `server/scripts/migrations/`, `server/src/access/` atau modul kohesif setara: runner eksplisit, SQL up/down, checksum/history/advisory lock, seed dan dry-run. Tanpa dependency baru atau mutasi DB asli; audit dry-run asli read-only.
- [x] Skema: roles, permissions, role_permissions, menu_registry, role_menus, role_area_scopes, audit_logs; users.role_id/is_active; opsi role terikat workstation/wajib Employee ID. Scope area berupa referensi stabil yang dapat disambungkan master Tahap 4, tanpa mengarang mapping area.
- [x] Seed enam menu lama dengan route asli dan lima role: Super Admin, Admin QC, Supervisor, Operator, Operator Migrasi. Pisahkan namespace `dashboard.*` lama dari `inspection_dashboard.*`. Daftarkan menu baru sebagai belum tersedia sampai layarnya dibangun. Jangan tampilkan tautan buntu.
- [x] Repository akses dan auth: permintaan DB terbaru, user/role aktif, guard kompatibilitas endpoint lama dan scope log. Jangan percaya role/workstation/flag password dalam token. Pertahankan tipe role lama hanya sebagai compatibility field, bukan otorisasi baru.
- [x] Integrasi minimal login/profile dan penolakan template password lama; jangan mengimplementasikan sisa Tahap 3.
- [x] Test unit/regression serta PostgreSQL terpisah dengan guard target `_test`; unit tests tidak mencapai DB asli. Uji repeat, dry-run, unknown role, snapshot akun, rollback, auth stale/disabled, scope dan fallback.
- [x] Catatan persetujuan, petunjuk eksekusi, task status dan QA EN/ID untuk Tahap 2; jangan mengubah spesifikasi final.

**Acceptance Criteria:**
- Given akun admin/operator dan role lain, when dry-run/apply di fixture DB test, then mapping sesuai keputusan, unknown dilaporkan dan seluruh field legacy tetap.
- Given migrasi sudah diterapkan, when apply/seed diulang, then tidak ada duplikasi/reset hak atau menu; rollback yang aman diverifikasi.
- Given token sesi lama, when permission atau is_active di DB berubah, then akses request berikutnya mengikuti DB dan tidak ada fallback otorisasi JWT.
- Given akun own/all, when filter workstation dimanipulasi, then own tidak menembus scope dan all tetap dapat mengekspor dengan izin.
- Given menu tersedia/nonaktif/tidak ada, when login biasa/MFA berhasil, then landing benar atau `/profile`; scanner dan streaming publik tidak berubah.

## Implementation Notes

Pengguna sudah memberi persetujuan implementasi konkret dan meminta menjaga perubahan videos.ts yang sudah ada. Perintah terbaru Tahap 2 ini mengesampingkan batas Tahap 1 dalam prompt final yang dilampirkan. Gerbang dirty-tree/approval ulang workflow tidak meminta konfirmasi lagi. Worker implementasi memiliki seluruh file Tahap 2 di atas, tetapi tidak sendirian: jangan revert perubahan pengguna atau mengubah berkas di luar scope. Tidak menggunakan worktree atau staging yang memasukkan perubahan pengguna. Gunakan Bahasa Indonesia untuk UI tambahan; komentar/identifier teknis English. Operator Migrasi mempertahankan dua menu legacy (Scanner/Export & Logs), own dan export; penambahan izin inspeksi dapat dilakukan admin pada Tahap 3. Runner migration eksplisit harus mempertahankan startup initDb yang sudah ada; jangan auto-apply migrasi baru ke DB aplikasi pada proses test/CLI dry-run.

## Spec Change Log

10 November 2026: perbaikan review mempertahankan intent dan A01–A07; tidak ada perubahan lingkup/frozen. Worker implementasi tidak dapat dilanjutkan karena usage limit; patch diselesaikan root, lalu test terdampak dan verifikasi akhir dijalankan. Status done berarti implementasi lokal Tahap 2 selesai, bukan izin apply DB aplikasi atau lanjut Tahap 3. Tidak membuat commit/staging pada working tree bersama.

## Review Triage Log

| ID | Verdict | Penanganan dan bukti |
| --- | --- | --- |
| B01 | medium | patch: LogsPage menggunakan scan_logs.view_all, bukan isAdmin; browser Supervisor memfilter dan ekspor lintas workstation. |
| B02 | medium | patch: logo memakai landing_route dan pintasan Dashboard memeriksa menu; browser memverifikasi navigasi password/MFA. |
| B03 | high | patch: requireManageTarget membatasi edit/reset-password/reset-MFA/delete target pada subset permission aktor; integrasi limited manager membuktikan403 dan snapshot DB tetap. |
| B04 | false | Prompt utama0.4 secara eksplisit menetapkan UI baru Bahasa Indonesia. Bilingual UI global tidak mengesampingkan keputusan ini. |
| B05 | false | Checksum melindungi SQL up/down; seed katalog memang dapat menambah grant Super Admin saat apply ulang. Kontrak tidak mensyaratkan checksum katalog; pilihan non-Super Admin tetap dan diuji. |
| B06 | high | patch: down menahan ACCESS EXCLUSIVE lock tabel terkait sejak snapshot sampai commit. Test writer paralel mendapatkan55P03, kemudian rollback berhasil. |
| B07 | medium | patch: status akses dibaca setelah password benar; penolakan menggunakan alur failed-login. Password salah tidak membocorkan status akun. |
| B08 | medium | patch: import lama langsung409 sebelum Multer/parser; workbook password tidak ditulis ke disk. |
| B09 | medium | defer: form legacy masih memakai nama role untuk validasi tampilan. Ini perilaku lama; pengguna menunda UI dinamis ke Tahap3 secara eksplisit. Server dua flag sudah diuji; dicatat pada deferred-work.md dan QA. |
| B10 | medium | patch: preflight dry-run memeriksa checksum, benturan nama dan tabel akses tanpa history; tetap SELECT-only. Integrasi konflik/checksum lulus. |
| B11 | false | Byte sumber tidak mengandung CR berulang (0 pola CR-CR-LF). types.ts dinormalisasi LF; bukan kerusakan sumber yang diklaim. |
| E01 | medium | patch: temuan terpisah berakar sama B01; Supervisor UI kini mengikuti view_all. Dibuktikan browser dan test API. |
| E02 | false | Super Admin memang tidak boleh kehilangan grant katalog; seed ulang memulihkannya sesuai spesifikasi. Pilihan administrator pada role lainnya dipertahankan dan diuji. |
| V01 | high | patch: integrasi nyata menambahkan actor user.manage terbatas; create/promote SA dan modifikasi kredensial akun lebih tinggi ditolak tanpa mutasi. |
| V02 | medium | patch: skrip browser terpelihara menjalankan React build, menu pertama/fallback, MFA, sidebar/URL terlarang, logo, Supervisor dan login ganda;7 skenario lulus. |
| R01 | high | patch: trigger user mencegah hapus/nonaktif/demosi pengelola role aktif terakhir; transaksi paralel hanya mengizinkan satu demosi. Guard konfigurasi role endpoint sendiri tetap Tahap3. |

## Verification

Lint/build server+client, test lengkap dengan DB target test yang diverifikasi, dan integration test akses/migration. Catat hasil aktual, query dry-run user, keterbatasan UI tahap lanjutan, serta hash videos.ts sebelum/sesudah. Tidak boleh menyatakan migration DB asli sudah dijalankan.

Hasil akhir 10 November 2026: 130/130 test pada31 berkas, 7 skenario browser, build server/client dan lint lulus dengan89 warning test legacy. Audit akun asli read-only:1 admin dan1 operator, unknown0. Apply/down hanya test. Detail serta batasan: [QA ID](qa-report.id.md), [QA EN](qa-report.en.md), [bukti mesin](verification-results.json).
