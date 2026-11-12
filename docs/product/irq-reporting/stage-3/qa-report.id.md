# QA Tahap 3

Versi1.0 · 11 November2026 · status: verifikasi selesai dalam lingkup Tahap3; belum diterapkan pada database aplikasi. [Persetujuan](approval.id.md) · [rencana](technical-plan.id.md).

## Lingkungan dan isolasi

Node/Express/pg dan React/Vite/Tailwind existing; PostgreSQL18.6 lokal Windows. Semua test dan perjalanan browser menggunakan database khusus `qgate_stage3_74773343c9_test`, bukan database aplikasi. Upload test berada di direktori scratch tugas. Tidak ada deploy/staging/commit atau perubahan videos.ts yang diotorisasi.

## Matriks verifikasi wajib

| ID | Kasus | Status |
| --- | --- | --- |
| QA01 | 2a: role baru/ubah/nonaktif langsung tercermin di dropdown; role_id palsu ditolak | Lulus |
| QA02 | 2a: workbook hidden sheet/named range, data validation Stop,60+role,metadata/petunjuk | Lulus; batas di bawah |
| QA03 | 2a: invalid/inactive role, duplikat file/DB,email/policy,prefix/formula dan template lama | Lulus; batas di bawah |
| QA04 | 2a: preview tanpa mutasi, user.import-only, batas upload/baris, atomic commit | Lulus; batas di bawah |
| QA05 | 2b: sidebar sesuai menu, URL/API ditolak, warning permission/no-menu,parent visibility | Lulus; batas di bawah |
| QA06 | 2b: menu berubah tanpa login ulang, critical role menu, seed berulang dan grant SA baru | Lulus; batas di bawah |
| QA07 | Anti lock-out/escalation role/user/menu, role terpakai/system, konkurensi dan audit tanpa secret | Lulus; batas di bawah |
| QA08 | Import ganda/retry/lost-response,status receipt,password sekali,first-login change | Lulus; batas di bawah |
| QA09 | Regression Dashboard,Scanner,Folders/Videos,Logs,Workstations,Locked Station,user lama | Lulus; batas di bawah |
| QA10 | Browser Operator Assembly: role/scope/menu,userdropdown,template,preview/import,login | Lulus; batas di bawah |
| QA11 | UI desktop/mobile,keyboard/fokus,pending/error/empty,klik ganda,performa fixture | Lulus; batas di bawah |
| QA12 | Build/lint/test lengkap,hash protected,diff/ignore,EN-ID parity,cleanup | Lulus; batas di bawah |

## Batas tahap

Pada QA10, Input Inspeksi dan Riwayat Input tetap unavailable sesuai keputusan pengguna. Penyimpanan pilihan role dapat diperiksa, tetapi login inspection-only menuju Profil dan menu inspeksi tidak tampil. Pengisian part/NG atau Dashboard Inspeksi belum diuji karena berada di Tahap5/7. Referensi area Assembly berasal dari spesifikasi, bukan master yang belum dibangun. Performa produksi dan perangkat scanner fisik tidak disimpulkan dari fixture lokal.

## Hasil akhir

**151/151 test pada35 berkas lulus, tanpa skip.** Termasuk suite PostgreSQL nyata2a/2b, hierarki menu, ZIP/XLSX, konkurensi/idempotensi, anti lock-out/escalation, password login pertama dan rollback. Build server/client lulus. Lint server0error/89warning no-explicit-any pada test lama; client0error/0warning. Build client memberi warning bundle utama sekitar1,2MB; optimasi bundle tidak diperluas pada tahap ini.

Smoke browser terpelihara: **13 skenario lulus** dengan API fixture, meliputi password/MFA/fallback, refresh menu/URL terlarang tanpa relogin, klik ganda, kehilangan respons sebelum/sesudah tulis, dialog dibuka ulang, actor storage isolation, penolakan pasti/re-upload, respons detail role terbalik, fokus/Escape, role nonaktif dan dialog reset lockout. [Bukti](qa/fixtures/ui-verification.json).

Browser dengan backend Express dan PostgreSQL test nyata: **10 langkah lulus**, tanpa intersep API, page error atau respons server500. [Bukti](qa/browser-results.json). Profil/role diperiksa pada1440×1000 dan390×1000; role mobile scrollWidth390, tidak overflow body. Navbar management memakai region scroll keyboard; tabel pratinjau dapat digeser horizontal. Pemeriksaan keyboard difokuskan pada dialog baru, bukan seluruh layar legacy.

## Uji Operator Assembly sampai login

1. Login admin fixture sebagai Super Admin; buka Manajemen Role dan buat Operator Assembly.
2. Pilih scope KIIC Assembly1stFloor yang tertulis di spesifikasi, dua flag akun, serta menu Input Inspeksi/Riwayat Input. Warning menu tanpa permission dan auto-centang bekerja; double submit hanya membuat satu role.
3. Role langsung muncul di Create User; user qa.assembly.direct berhasil dibuat lewat halaman lama yang diperluas.
4. Unduh workbook melalui UI. Library memverifikasi role ada di sheet_Roles veryHidden dan D2 merujuk named range ActiveRoles. Isi satu baris qa.assembly.import, preview valid, lalu commit.
5. Password sementara diterima sekali dan hanya dipakai di memori script, tidak disimpan dalam laporan/screenshot. Login user impor berhasil, wajib ganti password, kemudian menuju Profil. Menu inspeksi tetap tersembunyi sesuai batas Tahap3; URL /roles ditolak ke Tidak punya akses.
6. Login operator legacy tetap berhasil; mengubah menu pada sesi yang sama mencabut/mengembalikan akses tanpa login ulang. Dashboard, Folders/Videos, Logs, Workstations dan Scanner manual dibuka di browser; scanner MATCH dan Locked Station diuji. API signed media200/unsigned403 juga lulus pada fixture.

Form part/NG dan Dashboard Inspeksi belum diuji karena bukan lingkup tahap ini. Area merupakan referensi yang disepakati; master dan penegakan area pada form menunggu Tahap4/5.

## Perintah, performa, dan review

Perintah yang dijalankan: npm --prefix server test melalui CLI Vitest/config root absolut dengan helper environment test; npm --prefix server run build/lint; npm --prefix client run build/lint; node client/scripts/access-smoke.cjs dengan Playwright/Chrome yang sudah tersedia; CLI access:administration:migrate dry-run/apply hanya pada DB test. Tidak ada dependency baru dipasang. [Panduan ulang](operations.id.md), [manifest/ringkasan mesin](verification-results.json).

Pada Node22.22/PostgreSQL18.6 Windows localhost,1.004akun, concurrency1,20sampel dan3warmup login: HTTP login p9576ms, daftar user20baris p957ms, daftar role p955ms. Batas ukur sampai body respons lengkap, mencakup DB/bcrypt; tidak mencakup rendering browser, WAN, cold start atau provider eksternal. Bukan jaminan produksi. Impor2000baris penuh belum dibenchmark; hashing sudah di luar lock administrasi, commit tetap satu transaksi dan retry memakai identitas yang sama.

Tiga review independen ditriase per temuan di spec.en.md. Temuan nyata diperbaiki, termasuk resource XLSX sebelum parser (5MB ZIP,8MB per entry,24MB total dan batas node XML), receipt kedaluwarsa, pemulihan/error import, data preview, stale role detail, fokus, konfirmasi lockout, preflight duplikat dan lock rollback. Klaim role nonaktif dibantah oleh opsi disabled yang sudah ada lalu diuji browser; klaim bilingual UI ditolak karena prompt utama mengharuskan UI baru Indonesia. Dokumen teknis EN/ID selaras. API error tak terduga tidak ditampilkan mentah per baris.

## Integritas dan batas

videos.ts SHA256 b516519100acf523e3a107325a379e8aa70446df32df5d9367fba257d22b2b05 tetap, termasuk diff pengguna2tambah/2hapus; tidak di-stage. scan.ts, SQL003 dan .gitignore identik baseline. requireAdmin hanya adapter kompatibilitas untuk videos.ts; pengecualian JWT streaming di berkas itu tetap, bukan klaim guard DB baru pada signed-streaming. Tidak ada original DB apply, staging/commit/deploy atau Tahap4–8.

Bukti screenshot/JSON dan test terpelihara disimpan. Helper, workbook percobaan, screenshot failure, log scratch, backend QA dan DB test dibersihkan setelah verifikasi. Output build standar ignored tetap tersedia. Detail cleanup aktual ada di verification-results.json.
