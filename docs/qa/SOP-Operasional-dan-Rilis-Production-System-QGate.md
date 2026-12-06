# STANDAR OPERASIONAL PROSEDUR (SOP)
# RILIS, OPERASIONAL HARIAN, DAN PEMELIHARAAN PRODUCTION SYSTEM-QGATE

| Atribut Dokumen | Keterangan |
| --- | --- |
| **Kode Dokumen** | `SOP-OPS-QGATE-PROD-001` |
| **Versi** | `1.0` |
| **Tanggal Efektif** | `2026-12-06` |
| **Lingkungan Target** | **PRODUCTION** (`D:\itsp-scanner-qa`, Port `:3010`, DB `system_qgate`, PM2 `system-qgate`, Branch `main`) |
| **Aplikasi / Sistem** | **System-QGate v1.0** (Web LAN, IIS Reverse Proxy, PWA, dan Android APK Native) |
| **Disusun Oleh** | Senior QA Engineer & Release Operations Lead |
| **Target Pengguna** | IT Release Engineer, IT Infra/Server Admin, Super Admin, Admin QC, Supervisor QC, dan Operator Produksi |
| **Dokumen Terkait** | `SOP-QA-QGATE-001` (SOP QA & UAT), `docs/merge-to-main-checklist.md`, `docs/deploy-iis.md` |

---

## Daftar Isi

1. [Spesifikasi Arsitektur & Aturan Emas Lingkungan Production](#1-spesifikasi-arsitektur--aturan-emas-lingkungan-production)
2. [Prosedur Rilis & Deployment ke Production (Fase 1 s.d. Fase 5)](#2-prosedur-rilis--deployment-ke-production-fase-1-sd-fase-5)
3. [Post-Deploy Smoke Test Production (Non-Destruktif)](#3-post-deploy-smoke-test-production-non-destruktif)
4. [SOP Operasional Harian Production per Role](#4-sop-operasional-harian-production-per-role)
5. [Pemeliharaan Rutin, Backup Terjadwal & Monitoring](#5-pemeliharaan-rutin-backup-terjadwal--monitoring)
6. [Prosedur Rollback Darurat & Pemulihan Bencana](#6-prosedur-rollback-darurat--pemulihan-bencana)
7. [Matriks Troubleshooting Production & Eskalasi Insiden](#7-matriks-troubleshooting-production--eskalasi-insiden)
8. [Berita Acara Rilis & Persetujuan Go-Live Production](#8-berita-acara-rilis--persetujuan-go-live-production)

---

## 1. Spesifikasi Arsitektur & Aturan Emas Lingkungan Production

### 1.1 Parameter Teknis Lingkungan Production

| Komponen | Nilai / Konfigurasi Production | Keterangan Operasional |
| --- | --- | --- |
| **Direktori Live Aplikasi** | `D:\itsp-scanner-qa` | Dikelola langsung oleh Git branch `main` + runner self-hosted |
| **Direktori Isolated Build** | `D:\itsp-scanner-qa-build-tmp` | Dipakai sementara oleh workflow CI/CD agar server tetap menyala saat build |
| **PM2 Process & Home** | Nama: `system-qgate` · `PM2_HOME=D:\itsp-scanner-qa\.pm2` | Wajib selalu set `PM2_HOME` sebelum menjalankan perintah `npx pm2` |
| **Port Akses Klien (LAN)** | `http://<IP-LAN-SERVER>:3010` | Melalui Microsoft IIS Reverse Proxy (ARR + URL Rewrite) atau port aplikasi langsung |
| **Port Internal Node.js** | `127.0.0.1:5001` *(jika di belakang IIS)* | **Wajib diblokir dari LAN** lewat Windows Firewall (hanya `127.0.0.1`) |
| **Database PostgreSQL** | `system_qgate` (`127.0.0.1:5432`) | Terpisah total dari database Dev (`system_qgate_dev`) |
| **Penyimpanan Media SOP** | `D:\itsp-scanner-qa\server\uploads` | Tidak di-commit ke Git; disajikan eksklusif lewat `/api/videos/stream/:id` bertoken HMAC |
| **Penyimpanan Rilis APK** | `D:\itsp-scanner-qa\server\apk-releases` | Menyimpan file `.apk`, `release.json`, dan `.sha256` untuk halaman `/download-app` |
| **Workflow Auto-Deploy** | `.github/workflows/deploy-pm2-windows.yml` | Terpicu otomatis saat `push` ke branch `main` atau manual via `workflow_dispatch` |

### 1.2 Diagram Arsitektur Production & Keamanan Jaringan

```mermaid
architecture-prod
```

### 1.3 Aturan Emas Operasional Production

> [!CAUTION]
> **DILARANG KERAS** melakukan pengujian data dummy, input tes sembarang, atau eksperimen penghapusan di Production (`:3010` / `system_qgate`). Seluruh UAT dan pengujian fungsional wajib diselesaikan lebih dulu di server Development (`:3011` / `system_qgate_dev`) menggunakan `SOP-QA-QGATE-001`.

1. **Dilarang Menjalankan Vite Dev Server di Production**: Server Production hanya menjalankan hasil build produksi (`server/dist/index.js` menyajikan `client/dist`) melalui PM2 `system-qgate`.
2. **Wajib Backup `pg_dump` Sebelum Perubahan Skema / Rilis**: Tidak ada migrasi database yang boleh dijalankan sebelum file backup `.dump` terverifikasi ada di disk dengan ukuran valid.
3. **Kerahasiaan `.env`**: File `D:\itsp-scanner-qa\server\.env` tidak boleh pernah di-commit ke Git, tidak boleh dibagikan di chat terbuka, dan `STREAM_SECRET` wajib berbeda dari `JWT_SECRET`.
4. **Hanya Jalur Terkendali (`development` → `main`)**: Tidak diperbolehkan mengedit file kode langsung di `D:\itsp-scanner-qa` karena akan tertimpa `git reset --hard` pada deploy berikutnya.

---

## 2. Prosedur Rilis & Deployment ke Production (Fase 1 s.d. Fase 5)

### 2.1 Diagram Alur Rilis & Rollback Production

```mermaid
pipeline-prod
```

> [!WARNING]
> Workflow produksi `.github/workflows/deploy-pm2-windows.yml` hanya menjalankan `git fetch`, isolated build, sync `node_modules`, swap `dist`, dan restart PM2 — **TIDAK menjalankan migrasi skema `003`–`009` secara otomatis**. Untuk rilis yang menyertakan migrasi skema baru, **Fase 2 dan Fase 3 wajib tuntas sebelum Fase 4 (merge ke `main`)**.

---

### Fase 1 — Pra-Rilis & Verifikasi UAT Gate (Di PC Release Owner)
1. **Pastikan Tiket UAT Berstatus `GO`**: Seluruh ceklis `SOP-QA-QGATE-001` di environment Dev (`:3011`) sudah lulus (0 bug `P0`/`P1`) dan ditandatangani Lead QC & Senior QA.
2. **Audit Kebersihan Branch `development`**:
   ```powershell
   git fetch origin
   git status --short
   git diff --stat origin/main..origin/development
   ```
   Pastikan tidak ada file `.env`, file dump (`.dump`, `.sql`), kredensial, atau file sementara ikut terbawa di commit.
3. **Jalankan Automated Gate Terakhir**:
   ```powershell
   npm.cmd --prefix client run lint
   npm.cmd --prefix client run build
   npm.cmd --prefix server run lint
   npm.cmd --prefix server run build
   npm.cmd --prefix server test
   ```
   Semua perintah wajib keluar dengan `exit code 0`.
4. **Informasikan Jendela Pemeliharaan (*Maintenance Window*)**: Beri tahu Supervisor & Operator QC minimal **30 menit sebelumnya** (estimasi jeda 10–15 menit bila ada migrasi DB; 1–2 detik untuk rilis kode rutin tanpa migrasi).

---

### Fase 2 — Audit `.env`, Stop PM2 & Backup Full Database (Di Server Windows Production)
1. **Verifikasi Seluruh Variabel Wajib di `D:\itsp-scanner-qa\server\.env`**:
   Pada mode `NODE_ENV=production`, server akan **langsung berhenti (`process.exit(1)`)** saat startup apabila salah satu variabel berikut hilang atau tidak memenuhi syarat:

   | Variabel `.env` | Syarat Wajib Production |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `PORT` | `3010` (langsung) atau `5001` (jika di belakang IIS reverse proxy `:3010`) |
   | `DATABASE_URL` | `postgresql://<DB_APP_USER_PROD>:<PASS>@127.0.0.1:5432/system_qgate` |
   | `JWT_SECRET` | String acak minimal **32 karakter** (wajib unik untuk Production) |
   | `STREAM_SECRET` | String acak minimal **32 karakter** dan **HARUS BERBEDA** dari `JWT_SECRET` |
   | `DEFAULT_USER_PASSWORD` | Minimal 8 karakter, mengandung huruf besar, huruf kecil, angka, dan simbol |
   | `UPLOAD_DIR` | `./uploads` (pastikan direktori `D:\itsp-scanner-qa\server\uploads` ada) |
   | `APK_RELEASE_DIR` | `./apk-releases` |
   | `CORS_ORIGIN` | Daftar origin LAN/domain Production + `http://localhost,https://localhost,capacitor://localhost` |
   | `TRUST_PROXY` | `1` jika di belakang IIS reverse proxy (1 hop), atau `false` jika akses langsung |
   | `TRUST_PROXY_CLOUDFLARE` | `true` hanya jika lalu lintas lewat Cloudflare Tunnel, selain itu `false` |

2. **Catat Commit `main` Saat Ini (Titik Rollback Cepat)**:
   ```powershell
   Set-Location D:\itsp-scanner-qa
   git rev-parse HEAD
   ```
   Catat 40 karakter hash commit tersebut pada Berita Acara Rilis (Bagian 8).
3. **Hentikan Sementara Proses PM2 Production** *(wajib bila ada migrasi DB)*:
   ```powershell
   $env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
   npx pm2 stop system-qgate
   ```
4. **Ambil Full Backup Database `system_qgate` & Verifikasi File Backup**:
   ```powershell
   $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
   $backupFile = "D:\backup_prod_system_qgate_${stamp}.dump"
   & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
     -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> `
     -F c -f $backupFile system_qgate
   Get-Item $backupFile | Select-Object FullName, Length, LastWriteTime
   ```
   Pastikan `exit code = 0` dan ukuran file (`Length`) > 0 byte sebelum lanjut ke Fase 3.

---

### Fase 3 — Migrasi Database Production (`003` s.d. `009`)
*(Lewati fase ini jika rilis rutin tidak menyertakan file migrasi baru dan seluruh `003`–`009` sudah tercatat di `qgate_schema_migrations`.)*

1. **Arahkan `MIGRATION_DATABASE_URL` ke DB Production menggunakan akun Owner DB**:
   ```powershell
   Set-Location D:\itsp-scanner-qa-dev\server
   $env:MIGRATION_DATABASE_URL = "postgresql://<DB_OWNER_PROD>:<PASSWORD_OWNER>@127.0.0.1:5432/system_qgate"
   ```
2. **Wajib Jalankan `dry-run` untuk `003` & `004` Terlebih Dahulu**:
   ```powershell
   .\node_modules\.bin\tsx.cmd scripts/migrations/run.ts dry-run
   .\node_modules\.bin\tsx.cmd scripts/migrations/run-administration.ts dry-run
   ```
   - Pastikan output `003` menampilkan `"unknown": []` (seluruh role akun legacy terpetakan).
   - Pastikan output `004` menampilkan `"ready": true` (tidak ada konflik duplikat case-insensitive username/email/employee_id).
3. **Jalankan `dry-run` lalu `apply` Berurutan (`003` s.d. `009`)**:
   ```powershell
   $migrations = @(
     "scripts/migrations/run.ts",
     "scripts/migrations/run-administration.ts",
     "scripts/migrations/run-masters.ts",
     "scripts/migrations/run-inspections.ts",
     "scripts/migrations/run-imports.ts",
     "scripts/migrations/run-dashboard.ts",
     "scripts/migrations/run-audit.ts"
   )
   foreach ($mig in $migrations) {
     Write-Host "=== DRY-RUN: $mig ==="
     .\node_modules\.bin\tsx.cmd $mig dry-run
     if ($LASTEXITCODE -ne 0) { throw "Dry-run gagal pada $mig" }
     Write-Host "=== APPLY: $mig ==="
     .\node_modules\.bin\tsx.cmd $mig apply
     if ($LASTEXITCODE -ne 0) { throw "Apply gagal pada $mig" }
   }
   Remove-Item Env:MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
   ```
4. **Sinkronkan Hak Akses User Aplikasi** *(bila user di `DATABASE_URL` berbeda dengan `<DB_OWNER_PROD>`)*:
   ```sql
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO <DB_APP_USER_PROD>;
   GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO <DB_APP_USER_PROD>;
   ```
5. **Verifikasi Read-Only Hasil Migrasi**:
   ```sql
   SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;
   -- Wajib berisi 7 baris: 003_access_foundation s.d. 009_irq_audit_ui
   SELECT key, route, is_available FROM menu_registry ORDER BY sort_order, key;
   -- Ke-13 menu wajib is_available = true
   SELECT id, username, role, is_active, role_id FROM users WHERE role_id IS NULL;
   -- Wajib 0 baris (seluruh user punya role_id valid)
   ```

---

### Fase 4 — Eksekusi Merge `development` → `main` & Auto-Deploy Production
1. **Lakukan Merge Terkendali (`--no-ff`) dari PC Release Owner**:
   ```powershell
   git checkout main
   git pull origin main
   git merge --no-ff development -m "release: deploy verified System-QGate build to production"
   git push origin main
   ```
2. **Pantau GitHub Actions**: Buka tab **Actions** repositori GitHub → pilih run **`Deploy System-QGate to D PM2 - ZERO DOWNTIME`** → pastikan seluruh tahap (*git fetch*, *isolated build server & client*, *atomic swap*, *deep require verification*, *PM2 restart*, *health check `:3010`*) berstatus hijau (`Success`).
3. **Kembalikan Branch Kerja Lokal ke `development`**:
   ```powershell
   git checkout development
   ```

---

### Fase 5 — Publikasi Rilis APK Android di Production
Jika rilis mencakup perubahan frontend/mobile dan pengguna lini memakai APK Android:

![Gambar 1 — Halaman Unduh Aplikasi Android & PWA (/download-app)](images/02-download-app.png)

1. Compile APK versi terbaru menggunakan perintah `npm.cmd --prefix client run android:apk:debug` (atau `release` dengan keystore resmi produksi).
2. Salin 3 file output (`System-QGate-vX.Y.Z-*.apk`, `release.json`, dan `.sha256`) ke **`D:\itsp-scanner-qa\server\apk-releases\`** di server Production.
3. Verifikasi dari browser LAN:
   - `GET http://<IP-SERVER>:3010/api/app-release/latest` → `HTTP 200` dengan `"available": true` dan `versionName` sesuai.
   - Buka `http://<IP-SERVER>:3010/download-app` → tombol **Unduh APK Android**, ukuran file, dan hash SHA-256 tampil akurat.

---

## 3. Post-Deploy Smoke Test Production (Non-Destruktif)

> [!IMPORTANT]
> Smoke test pasca rilis di Production wajib bersifat **read-only / non-destruktif** dan dilakukan dari **PC Operator di jaringan LAN** (bukan hanya dari localhost server) dalam waktu maksimal 15 menit setelah deploy hijau.

| No | Item Verifikasi Production | Langkah Cek | Kriteria Lulus |
| --- | --- | --- | --- |
| `SMK-01` | Status PM2 & Log Startup | Di server: `$env:PM2_HOME="D:\itsp-scanner-qa\.pm2"; npx pm2 list; npx pm2 logs system-qgate --lines 30 --nostream` | Status `online`, restart count tidak melonjak, 0 error startup DB/ENV. |
| `SMK-02` | Endpoint Health Check | Buka `http://<IP-SERVER>:3010/api/health` | `HTTP 200`, respons JSON `status: "online"`. |
| `SMK-03` | Firewall Port Internal (`:5001`) | Dari PC LAN: `Test-NetConnection <IP-SERVER> -Port 5001` *(bila pakai IIS)* | `TcpTestSucceeded : False` (port Node internal tertutup dari LAN). |
| `SMK-04` | Port Publik LAN (`:3010`) | Dari PC LAN: `Test-NetConnection <IP-SERVER> -Port 3010` | `TcpTestSucceeded : True`. |
| `SMK-05` | Login Akun Eksisting & MFA | Login memakai akun Admin Production (plus OTP jika MFA aktif) | Berhasil login (`HTTP 200`), masuk ke `landing_route` tanpa error. |
| `SMK-06` | Deteksi IP Klien Asli | Buka `/computers` → cek **Your Current IP Address** | Menampilkan IP LAN PC penguji (mis. `192.168.x.x`), **bukan** `127.0.0.1`. |
| `SMK-07` | Scanner & Video SOP | Buka `/scan` → uji 1 barcode folder aktif → cek video SOP | Status `MATCH`, video/foto SOP terputar lancar lewat signed stream URL. |
| `SMK-08` | Proteksi Media Statis | Coba akses `http://<IP-SERVER>:3010/uploads/...` langsung | **Wajib `HTTP 404`**; stream tanpa token **wajib `HTTP 403`**. |
| `SMK-09` | Menu IRQ & Hak Akses | Cek tampilan sidebar & akses `/master`, `/inspections`, `/inspection-dashboard`, `/roles`, `/audit` | Seluruh halaman memuat bersih dengan **0 Console Error** dan **0 HTTP 5xx**. |
| `SMK-10` | Unduh Aplikasi Android | Buka `/download-app` → cek info APK & tombol salin tautan di HTTP LAN | APK `available: true`, salin tautan bekerja tanpa error Console. |
| `SMK-11` | Export Laporan | Uji klik Export Excel di `/inspection-dashboard` dan `/logs` | File `.xlsx` terunduh utuh dan terbuka rapi di Microsoft Excel. |
| `SMK-12` | Konfirmasi Lini Produksi | Minta 1 Operator & 1 Supervisor login dan verifikasi menu mereka | Operator melihat menu operasional miliknya; Supervisor melihat tab Approval. |

---

## 4. SOP Operasional Harian Production per Role

Bagian ini menjadi panduan kerja standar sehari-hari bagi seluruh pengguna di lantai produksi setelah sistem Go-Live.

---

### 4.1 SOP Harian Operator QC (Lini Produksi)
**Hak Akses**: `Scanner Mode`, `Input Inspeksi`, `Riwayat Input` (milik sendiri, terikat workstation PC Line).

![Gambar 2 — Halaman Public Scanner Mode (/scan)](images/01-scanner.png)

#### A. Memutar Video/Foto SOP Sebelum Inspeksi (`/scan`)
1. Pastikan indikator **Assigned Line** di pojok atas sudah sesuai dengan PC workstation lini Anda.
2. Pilih mode **Barcode Gun** (untuk scanner genggam USB), **Camera** (untuk tablet/HP), atau **Manual** (ketik kode barcode lalu tekan `Enter`).
3. Jika barcode cocok (`MATCH`), video/foto panduan SOP akan terbuka otomatis dalam layar penuh (*looping*). Tekan tombol tutup/ESC setelah selesai mempelajari standar cek part.

![Gambar 3 — Form Input Inspeksi Harian (/inspections/new)](images/05-inspection-form.png)

#### B. Menginput Laporan Hasil Inspeksi (`/inspections/new`)
1. Login di `/login` menggunakan **Employee ID** dan password pribadi Anda (jangan pernah membagikan akun kepada operator lain).
2. Buka menu **Input Inspeksi** (`/inspections/new`).
3. Pilih **Tanggal Kerja** (default hari ini WIB), **Area Kerja**, **Shift Kerja**, dan **Jenis Inspeksi**.
4. Pada **Daftar Part**:
   - Cari part di kolom pencarian (berdasarkan Part Number / Nama / Model) **atau** klik tombol **Scan Barcode** untuk memindai label part.
   - Pilih **Cara Pemeriksaan** (mis. `100% Check` atau `Sampling`).
   - Isi **Total OK**, **Total NG**, dan **OK Setelah Perbaikan (Instant Repair)**.
   - Apabila `Total NG > 0`, pilih **Jenis NG**, isi **Qty NG**, **Repair OK**, dan **Area / Catatan NG**. Klik **+ Tambah Jenis NG** jika terdapat lebih dari satu jenis cacat. Pastikan indikator berubah hijau (**`✓ Jumlah NG cocok`**).
   - Klik **+ Tambah Part** jika memeriksa lebih dari satu part dalam satu batch.
5. Klik **Kirim Data Inspeksi** → pastikan muncul struk konfirmasi dengan kode tanda terima **`INSP-YYYYMMDD-XXXX`**.
6. Jika ingin langsung menginput lot berikutnya di area & shift yang sama, klik **Isi Lagi (Salin Header)**.
7. **Jika koneksi Wi-Fi/LAN terputus saat klik Kirim**: jangan tutup atau hapus isian Anda — data tersimpan otomatis di draft browser. Tunggu koneksi pulih lalu klik **Kirim Data Inspeksi** lagi (sistem sudah dilindungi anti-duplikat `operation_id`).

![Gambar 4 — Riwayat Input Inspeksi Operator (/inspections)](images/06-inspection-history-operator.png)

![Gambar 5 — Modal Ajukan Perubahan / Edit Inspeksi](images/07-inspection-edit-modal.png)

#### C. Mengajukan Koreksi Salah Input (`Ajukan Ubah` ≤ 24 Jam)
1. Buka menu **Riwayat Input** (`/inspections`), temukan kode `INSP-...` yang ingin dikoreksi.
2. Klik **Ajukan Ubah** *(hanya tersedia untuk data milik sendiri dalam batas waktu maksimal **24 jam** sejak input dan belum memiliki pengajuan pending)*.
3. Isi **Alasan Pengajuan Perubahan** secara jelas (minimal 5 karakter, contoh: *"Salah ketik jumlah Scratch aktual 3 pcs"*).
4. Perbaiki angka **Total OK / Total NG / Repair OK** serta rincian defect (sistem akan menyinkronkan total & rincian defect secara otomatis).
5. Klik **Kirim Pengajuan Perubahan**. Data aktif dan angka dashboard **tidak akan berubah sebelum disetujui Supervisor**. Pantau statusnya pada tab **Status Pengajuan Edit Saya**.
6. Apabila kesalahan baru disadari setelah **lewat 24 jam**, laporkan ke Supervisor QC dengan menyebutkan kode `INSP-...` untuk dilakukan **Edit Langsung**.

---

### 4.2 SOP Harian Supervisor QC
**Hak Akses**: `Dashboard`, `Export & Logs`, `Dashboard Inspeksi`, `Riwayat Input` (Approval, Edit Langsung, Soft Delete).

![Gambar 6 — Tab Antrean Approval Perubahan Supervisor](images/08-inspection-approval-queue.png)

#### A. Memproses Antrean Approval Perubahan (Wajib Dicek Setiap Pergantian Shift)
1. Login dan buka menu **Riwayat Input** (`/inspections`) → klik tab **Antrean Approval Perubahan** (perhatikan badge angka antrean `Menunggu`).
2. Periksa setiap pengajuan: baca **Alasan Operator** lalu bandingkan kotak **Sebelum (Saat Ini Aktif)** dan **Sesudah (Diajukan)** secara teliti.
3. Verifikasi kesesuaian dengan fisik part / catatan lini QC:
   - Jika benar: klik **Setujui Perubahan** → data aktif, riwayat, dashboard, dan audit log otomatis diperbarui.
   - Jika tidak sesuai: klik **Tolak** → isi **Catatan Penolakan** (minimal 5 karakter) agar Operator memahami alasannya → klik **Tolak Pengajuan**. Data aktif tetap utuh.

#### B. Koreksi Langsung & Penghapusan Data (Soft Delete)
1. Gunakan tombol **Edit Langsung** hanya untuk koreksi data yang melewati batas 24 jam atau koreksi mendesak terverifikasi. Selalu isi **Catatan Koreksi Audit** sebelum klik **Simpan Perubahan**.
2. Gunakan tombol **Hapus** hanya untuk data duplikat/salah batch yang valid dihapus. Tuliskan **Alasan Penghapusan** yang jelas (minimal 5 karakter). Data dipindahkan ke status *Soft Delete* (hilang dari dashboard & laporan reguler, tetapi jejak audit tetap tersimpan dan masih dapat dipulihkan Super Admin bila terjadi kekeliruan).

![Gambar 7 — Dashboard Inspeksi IRQ (/inspection-dashboard)](images/10-inspection-dashboard.png)

#### C. Pemantauan KPI Kualitas & Ekspor Laporan Harian/Mingguan
1. Buka **Dashboard Inspeksi** (`/inspection-dashboard`) untuk memantau **Total Diperiksa**, **Total OK**, **Total NG**, **NG Rate (%)**, **OK Setelah Repair**, **NG Akhir**, tren harian/mingguan/bulanan, serta **Pareto Top 10 Jenis NG**.
2. Gunakan filter Area Kerja, Shift, Jenis Inspeksi, atau rentang tanggal sesuai kebutuhan rapat pagi (*morning briefing*), lalu klik **Unduh Excel** untuk laporan resmi.
3. Buka **Export & Logs** (`/logs`) bila membutuhkan rekap scan barcode lini dalam format **Excel Multi-Sheet** atau **PDF**.

---

### 4.3 SOP Harian Admin QC
**Hak Akses**: Seluruh menu operasional & master (`Data Master`, `Folders & Videos`, `Workstations`, `Import Excel`, `Input & Riwayat Inspeksi`, `Dashboard Inspeksi`, `Audit Log`) tanpa Manajemen User/Role dan tanpa Approval.

![Gambar 8 — Data Master Inspeksi (/master)](images/11-master-data.png)

1. **Pemeliharaan Data Master (`/master`)**:
   - Tambahkan part baru, alias barcode scanner, jenis NG baru, area kerja, shift, jenis inspeksi, atau metode cek sebelum digunakan di lini produksi.
   - Pastikan part baru **ditautkan ke Area Kerja** terkait agar muncul saat Operator mencari part di `/inspections/new`.
   - Untuk part yang sudah *discontinued*, **nonaktifkan** (`is_active = false`) — jangan menghapus riwayat inspeksi lama.
   - Untuk pembaruan massal, gunakan **Impor Excel Master** (unduh template `.xlsx`, cek hasil *Preview*, baru klik *Commit*).

![Gambar 9 — Folders & Videos SOP (/videos)](images/14-videos.png)

2. **Pemeliharaan Media SOP (`/videos`)**:
   - Kelompokkan folder barcode sesuai plant (`KIIC` atau `GIIC`), unggah video (`.mp4`/`.webm`) dan foto standar pengecekan (`.jpg`/`.png`), atur durasi tampil tiap foto (detik), dan susun urutan putar agar operator melihat langkah kritis lebih dulu.
   - Lakukan uji cepat di `/scan` setiap kali selesai menambah atau memperbarui media folder barcode.

![Gambar 10 — Import Riwayat Excel & Pemetaan Inspector (/imports)](images/12-excel-imports.png)

3. **Rekonsiliasi Impor Data Historis (`/imports`)**:
   - Saat memigrasikan arsip Excel lama, wajib periksa **kartu rekonsiliasi angka sumber vs sistem** pada tahap *Preview* sebelum *Commit*.
   - Rapikan nama inspector historis yang berbeda ejaan melalui tab **Pemetaan Inspector** agar grafik kinerja inspector di Dashboard tetap akurat.

---

### 4.4 SOP Harian Super Admin (IT / Administrator Sistem)
**Hak Akses**: Penuh seluruh menu, termasuk `User Management`, `Manajemen Role`, `Pulihkan Soft Delete`, dan `Audit Log`.

![Gambar 11 — User Management (/users)](images/17-users.png)

1. **Manajemen Akun & Keamanan Akses (`/users`)**:
   - Daftarkan akun Operator baru dengan **Employee ID** dan **Workstation PC Line** yang tepat. Kosongkan password awal agar sistem menerapkan password default dan memaksa user mengganti password saat login pertama.
   - Nonaktifkan segera akun karyawan yang resign atau mutasi lini.
   - Gunakan **Reset Lockout** jika operator terkunci sementara karena salah memasukkan password 5 kali; gunakan **Reset MFA** jika perangkat Google Authenticator user hilang/rusak (setelah verifikasi identitas).

![Gambar 12 — Manajemen Role (/roles)](images/18-roles.png)

2. **Kontrol Role & Pembatasan Area (`/roles`)**:
   - Hindari mengubah struktur 5 role bawaan secara sembarangan. Bila dibutuhkan kombinasi izin baru, gunakan fitur **Salin role** lalu sesuaikan permission, area scope, dan menu.
   - Ingat bahwa perubahan hak akses role **langsung berlaku seketika** pada sesi user yang sedang aktif.

![Gambar 13 — Audit Log Aktivitas (/audit)](images/19-audit-logs.png)

3. **Pemulihan Data Terhapus & Tinjauan Audit (`/inspections` & `/audit`)**:
   - Bila Supervisor/Admin QC melaporkan salah menghapus batch inspeksi, buka `/inspections` → ubah filter **Status Data (Super Admin)** menjadi **`Terhapus (Soft Delete)`** → verifikasi alasan penghapusan → klik **Pulihkan** dengan catatan pemulihan yang jelas.
   - Tinjau **Audit Log** (`/audit`) secara berkala (minimal 1 kali per minggu) untuk memverifikasi seluruh perubahan role, penghapusan inspeksi, dan aktivitas administratif kritis.

---

## 5. Pemeliharaan Rutin, Backup Terjadwal & Monitoring

| Frekuensi | Aktivitas Pemeliharaan | Penanggung Jawab | Target / Ambang Batas |
| --- | --- | --- | --- |
| **Harian (07:00 WIB)** | Verifikasi PM2 `system-qgate` online, `GET /api/health` HTTP 200, dan cek log error 24 jam terakhir (`npx pm2 logs system-qgate --err --lines 50 --nostream`). | IT Support / Infra | Uptime ≥ 99,5%, 0 crash loop |
| **Harian (23:00 WIB)** | Backup otomatis database `system_qgate` via Windows Task Scheduler (`pg_dump -F c`) ke folder backup terpisah + salinan off-server/NAS. Retensi minimal **30 hari**. | IT Infra | File `.dump` baru terbentuk & ukuran > 0 |
| **Mingguan (Jumat)** | Cek kapasitas free disk drive `D:\` (khususnya pertumbuhan `server\uploads\`), review **Audit Log** penghapusan/perubahan role, dan cek akun nonaktif. | Super Admin / IT | Free space drive `D:\` minimal **≥ 20%** |
| **Bulanan** | **Uji Restore Backup** (restore 1 file `.dump` Production ke server Dev/Sandbox) untuk memastikan file backup benar-benar bisa dipulihkan saat darurat. | IT Infra & QA | Restore berhasil 100% & data terbaca |
| **Per Rilis** | Update file APK Android pada `server\apk-releases\` bila ada perubahan client, verifikasi hash SHA-256, dan arsipkan Berita Acara Go-Live. | IT Release Owner | Hash SHA-256 cocok & APK terunduh normal |

### Contoh Skrip Backup Harian Otomatis (Windows Task Scheduler)
```powershell
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$dir   = "D:\backups\system-qgate"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$file  = Join-Path $dir "system_qgate_${stamp}.dump"

& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
  -h 127.0.0.1 -p 5432 -U <DB_BACKUP_USER> `
  -F c -f $file system_qgate

# Hapus arsip backup lokal yang lebih lama dari 30 hari
Get-ChildItem $dir -Filter "*.dump" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item -Force
```

---

## 6. Prosedur Rollback Darurat & Pemulihan Bencana

### 6.1 Pemicu Rollback Wajib
Segera aktifkan prosedur rollback tanpa menunda apabila dalam masa pantau pasca rilis ditemukan salah satu kondisi berikut:
1. Aplikasi gagal start atau crash berulang di PM2 (`errored` / restart loop) lebih dari 5 menit.
2. Fitur inti lini produksi (Login, Scanner SOP, Input Inspeksi, atau Simpan Edit/Approval) gagal total (`HTTP 500` / error massal).
3. Terjadi anomali/ketidaksesuaian angka data inspeksi atau kebocoran hak akses antar role.

### 6.2 Langkah Eksekusi Rollback Berurutan (< 15 Menit)
1. **Hentikan PM2 Production**:
   ```powershell
   $env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
   npx pm2 stop system-qgate
   ```
2. **Restore Database `system_qgate` ke Snapshot Pra-Rilis** *(wajib bila rilis menyertakan migrasi DB)*:
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> -d system_qgate `
     --clean --if-exists `
     "D:\backup_prod_system_qgate_<STAMP>.dump"
   ```
3. **Kembalikan Branch `main` ke Versi Stabil Sebelumnya** (dari PC Release Owner):
   ```powershell
   git checkout main
   git pull origin main
   git revert -m 1 <MERGE_COMMIT_SHA> --no-edit
   git push origin main
   ```
   *(Push ke `main` akan memicu runner Production membangun ulang & me-restart kode versi stabil sebelumnya secara bersih).*
4. **Verifikasi Pemulihan**: Jalankan kembali `SMK-01`, `SMK-02`, `SMK-05`, dan `SMK-07` dari Bagian 3 hingga sistem dipastikan pulih 100%.
5. **Post-Mortem**: Dokumentasikan akar masalah, reproduksi di environment Dev (`:3011`), perbaiki di `development`, dan ulangi penuh `SOP-QA-QGATE-001` sebelum menjadwalkan rilis ulang.

---

## 7. Matriks Troubleshooting Production & Eskalasi Insiden

### 7.1 Panduan Cepat Pemecahan Masalah (Quick Runbook)

| Gejala / Error di Production | Penyebab Paling Umum | Tindakan Perbaikan Cepat |
| --- | --- | --- |
| **`502 Bad Gateway`** di browser LAN | Proses PM2 `system-qgate` mati atau port Node tidak sesuai rule IIS | Cek `npx pm2 list` & `npx pm2 logs system-qgate --err --lines 50`; jalankan `npx pm2 restart system-qgate`. |
| **Startup gagal (`process.exit(1)`)** | Variabel `.env` kurang (`STREAM_SECRET`, `JWT_SECRET < 32 char`, atau `DEFAULT_USER_PASSWORD` lemah) | Lengkapi `D:\itsp-scanner-qa\server\.env` sesuai tabel Fase 2 lalu restart PM2. |
| **PostgreSQL `42501 permission denied`** | User `DATABASE_URL` tidak punya hak `GRANT` atas tabel/sequence baru hasil migrasi | Jalankan perintah `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES` & `SEQUENCES` sebagai owner DB (Fase 3.4). |
| **Semua PC tercatat IP `127.0.0.1` / Rate limit 429 massal** | `TRUST_PROXY` belum diset `1` di belakang IIS Reverse Proxy | Set `TRUST_PROXY=1` di `server\.env` dan pastikan rule IIS mengisi `HTTP_X_FORWARDED_FOR={REMOTE_ADDR}`, lalu restart PM2. |
| **Upload video gagal (`HTTP 413`)** | Batas `maxAllowedContentLength` IIS terlalu kecil | Naikkan limit di `web.config` IIS (lihat `docs/deploy-iis.md` bagian 4). |
| **Video SOP buffering / macet** | Response buffering atau disk cache aktif di ARR IIS | Matikan *Enable Disk Cache* & *Buffer Response* (`responseBufferLimit="0"`) di ARR Proxy IIS. |
| **Operator terkunci (`HTTP 429` saat login)** | Salah password 5 kali dalam 5 menit | Super Admin buka `/users` → klik tombol **Reset Lockout** pada user terkait (atau tunggu 5 menit). |
| **Operator tidak bisa klik `Ajukan Ubah`** | Melewati batas waktu 24 jam **atau** sudah ada pengajuan pending | Minta Supervisor/Admin QC memproses pengajuan pending atau melakukan **Edit Langsung**. |
| **Salah hapus data inspeksi** | Supervisor/Admin QC melakukan Soft Delete pada batch yang salah | Super Admin buka `/inspections` → filter **Terhapus (Soft Delete)** → klik **Pulihkan**. |
| **Browser masih memuat tampilan versi lama** | Cache PWA Service Worker belum ter-refresh di PC operator | Minta pengguna melakukan hard refresh (`Ctrl + Shift + R`) atau tutup & buka ulang tab browser. |
| **Android APK tidak terhubung ke server** | Alamat Server di APK berubah / pindah jaringan Wi-Fi vs Cloudflare | Ketuk tombol **Atur Server** di layar Login/Navbar APK → masukkan URL Production yang aktif → uji koneksi → Simpan. |

### 7.2 Jalur Eskalasi Insiden Production

| Level | PIC Penanganan | Lingkup Masalah | Target Respons |
| --- | --- | --- | --- |
| **Level 1 (L1)** | Supervisor QC / Admin QC | Kesalahan input operator, approval edit, tambah data master part/NG, update video SOP, kendala operasional harian. | < 15 menit |
| **Level 2 (L2)** | IT Support / Server Infra (Super Admin) | Reset lockout/MFA/password, manajemen user/role, pemulihan soft delete, restart PM2/IIS, gangguan jaringan LAN/PC workstation. | < 30 menit |
| **Level 3 (L3)** | IT Developer & Lead QA | Bug kode aplikasi, error `HTTP 500`, kegagalan migrasi DB, rollback rilis, build ulang APK Android. | Segera (< 15 menit untuk P0/Blocker) |

---

## 8. Berita Acara Rilis & Persetujuan Go-Live Production

**Tanggal & Jam Rilis**: `____ / ____ / 2026` · Pukul `____ : ____` WIB  
**Commit `main` Sebelum Rilis**: `________________________________________`  
**Commit `main` Sesudah Rilis**: `________________________________________`  
**Nama File Backup DB `.dump`**: `________________________________________` · Ukuran: `________ MB`

| No | Item Kesiapan & Verifikasi Go-Live Production | Status (`OK` / `N/A`) | PIC | Catatan |
| --- | --- | :---: | --- | --- |
| 1 | Dokumen UAT `SOP-QA-QGATE-001` di Dev (`:3011`) berstatus **GO** | | | |
| 2 | Automated Gate (`client/server lint, build, test`) seluruhnya **PASS** | | | |
| 3 | Variabel `D:\itsp-scanner-qa\server\.env` lengkap & valid (`NODE_ENV=production`) | | | |
| 4 | Commit rollback `main` pra-rilis telah dicatat | | | |
| 5 | Full backup `pg_dump` database `system_qgate` tersimpan & ukuran terverifikasi | | | |
| 6 | Migrasi DB `003`–`009` (`dry-run` + `apply`) selesai & 7 baris tercatat di `qgate_schema_migrations` | | | |
| 7 | Hak akses `GRANT` user aplikasi diverifikasi & 0 user tanpa `role_id` | | | |
| 8 | Merge `development` → `main` (`--no-ff`) selesai & workflow GitHub Actions hijau | | | |
| 9 | PM2 `system-qgate` berstatus `online` tanpa error pada log startup | | | |
| 10 | Smoke test `GET /api/health` (`HTTP 200`) dari PC Operator LAN lulus | | | |
| 11 | Firewall port internal `:5001` tertutup dari LAN & port `:3010` terbuka | | | |
| 12 | Deteksi IP klien LAN asli (bukan `127.0.0.1`) terverifikasi | | | |
| 13 | Login akun Production, MFA, Scanner SOP, dan proteksi `/uploads` (`404`) lulus | | | |
| 14 | Menu IRQ (Master, Form, Riwayat, Approval, Dashboard, Audit Log) tampil bersih | | | |
| 15 | File APK Android (`server\apk-releases\`) & `/download-app` terverifikasi (jika rilis APK) | | | |
| 16 | Pemberitahuan *Go-Live* & selesainya maintenance dikirim ke Supervisor & Operator QC | | | |

### Keputusan Akhir Rilis Production
- [ ] **LIVE & STABIL — Sistem Production beroperasi normal, maintenance ditutup**
- [ ] **ROLLBACK DILAKUKAN — Sistem dikembalikan ke commit & backup pra-rilis**

| Peran | Nama | Tanggal | Tanda Tangan / Persetujuan |
| --- | --- | --- | --- |
| **IT Release Owner / Developer** | | | |
| **Senior QA / Tester** | | | |
| **Lead QC / Supervisor** | | | |
| **IT Manager / Plant QC Head** | | | |
