# Panduan & Checklist Merge `development` → `main` (Production)

Dokumen ini adalah runbook operasional sebelum dan sesudah melakukan merge dari branch `development` ke branch `main` (production: `D:\itsp-scanner-qa`, port `:3010`, database `system_qgate`).

> **Panduan SQL Lengkap Production (Anti-Error):**  
> Untuk query SQL lengkap Pre-Flight Audit, normalisasi `001`–`002`, migrasi `003`–`023`, `GRANT`, verifikasi 11 langkah, dan rollback database, lihat **[`docs/prod-sql-migration-guide.md`](./prod-sql-migration-guide.md)**.

> **PERINGATAN KRUSIAL:**  
> Workflow produksi ([`.github/workflows/deploy-pm2-windows.yml`](../.github/workflows/deploy-pm2-windows.yml)) hanya melakukan build, sync `node_modules`, dan restart PM2—**TIDAK menjalankan migrasi database `003`–`020` secara otomatis**.  
> Aplikasi hasil merge `development` **wajib** memakai database yang sudah dimigrasi hingga **`023_qgate_chain_foundation`** (`003`–`020` via runner `tsx` + `021`, `022`, `023` via `psql`/pgAdmin sebagai `<DB_OWNER_PROD>` sebelum `GRANT`). Jangan membiarkan build baru berjalan terhadap skema database produksi lama.

---

## Ringkasan Delta Rilis `development` -> `main` (Code, Schema & APK)

| Area Perubahan | Ringkasan Fitur / Perubahan Teknis | Dampak Migrasi / Infra |
| :--- | :--- | :--- |
| **Q-Gate Chain & Alur Proses** | Menu mandiri **Alur Q-Gate Chain** (`/qgate-chain`) & tab di Data Master, Drag-and-Drop susunan Area per tahap (mendukung jalur paralel), Assign Part massal, Default Area Asal per Jenis NG, Panel **Q-Gate Chain Analytics** di Dashboard Inspeksi (RTY End-to-End First-Pass NG Rate, Final Scrap NG Rate, Escape Rate, Customer PPM, Matriks Origin x Detection, Log Delivery & Claim), serta input Area Asal & Disposisi NG + First-Pass/Lot di Form Inspeksi. | Migrasi `023_qgate_chain_foundation` + izin grup `qgate_chain` (default aktif untuk semua role selain Operator, dapat diatur Super Admin di `/roles`). |
| **Laporan Scrap (`/scrap`)** | Modul pencatatan scrap dengan SearchableSelect Part Number + Area Asal opsional. Operator: tanggal terkunci hari ini, hanya lihat riwayat sendiri & edit <= 24 jam. Selain Operator: ubah tanggal, semua riwayat, edit, hapus, & export Excel. | Migrasi `022_scrap_reports` + izin grup `scrap`. |
| **Pengganti Part & 5 Surat Jalan** | Checklist pengganti langsung per Detail Jenis NG (Ganti Part Utama / Spesifik Part NG + Qty), approval oleh Supervisor/Admin QC/Super Admin (nama approver tercatat), status pengiriman (`Belum Dikirim` / `Sudah Dikirim`), upload maks. 5 dokumen/foto Surat Jalan, serta SearchableSelect pada Temporary Action. | Migrasi `019` & `020` + direktori upload `uploads/` tulis-baca aktif. |
| **Manajemen Role CRUD + Export** | Matriks hak akses `C | R | U | D | Export` per modul & preset cepat pada `/roles` (termasuk `scrap` & `qgate_chain`). | Tersinkron via migrasi `022` & `023`. |
| **Hardening Concurrency & Anti-Lock** | Pool PostgreSQL + `statement_timeout`, `lock_timeout`, retry deadlock otomatis, I/O async non-blocking, 4 composite/partial indexes, serta banner auto-update PWA Service Worker. | Migrasi `021_concurrency_indexes` (tanpa perlu env var tambahan; tuning opsional tersedia di `server/src/config.ts`). |
| **APK Android In-Place v2.0.28** | `applicationId` tetap `com.qgate.inspection`, `versionCode 30`, `versionName "2.0.28"`, signing keystore identik (update langsung tanpa uninstall), panel menu solid kontras tinggi & jembatan laser Honeywell EDA52 utuh. | File binary `server/apk-releases/System-QGate.apk` & `release.json` ikut terdeploy otomatis bersama repo. |
| **SOP Pengguna Terbaru** | `docs/qa/SOP-Pengguna-System-QGate.md` & `.pdf` diperbarui hingga v2.0.28, dapat diunduh langsung oleh Super Admin melalui `/sop`. | Tersedia langsung di repo setelah deploy. |

---

## Fase 1 — Persiapan & Pengecekan Sebelum Merge (Di PC / Git)

1. **Pastikan UAT di environment Dev (`:3011` / `D:\itsp-scanner-qa-dev`) sudah lulus semua alur:**
   - Login (termasuk tombol login adaptif), RBAC, Manajemen Role (`/roles`), User Management & Penempatan KIIC/GIIC/Customer (`/users`) termasuk akses **Admin QC**
   - Workspace Switcher **KIIC / GIIC** di Sidebar & Navbar (khusus Super Admin, Admin QC, Supervisor)
   - Workstations (`/computers/kiic`, `/computers/giic`), Folders & Videos (`/videos/kiic`, `/videos/giic`), Export & Logs (`/logs/kiic`, `/logs/giic`), Scanner Mode (`/scan`, `/`)
   - Data Master (`/master/kiic`, `/master/giic`) termasuk penautan Part ↔ Subpart ↔ Jenis NG ↔ Area Kerja lewat pencarian & scan QR/Barcode
   - Cetak Barcode & QR Code A4 (`/barcodes/kiic`, `/barcodes/giic`) — cetak langsung & unduh PDF A4
   - Input Inspeksi (`/inspections/new`): scan barcode Area Kerja hands-free, **QGate wajib dipilih**, Subpart per Part, upload foto (<=1 MB, maks. 3 foto), mode **SME Check**, auto-tanggal/shift WIB, dan mode Operator **Customer**
   - Riwayat & Approval Edit (`/inspections`) + tombol **Temporary Action** mandiri (Non-Operator) + notifikasi lonceng (**Re-Occurrence >= 2x** & Approval Edit) + export Excel/CSV/PDF
   - **Re-Occurrence Problem** (`/reoccurrence`): KPI per Plant (KIIC/GIIC/Customer), Exploded Doughnut Chart, Animated Bar Chart, Last Occurred Date, Master Quality Report & export Excel/CSV/PDF
   - **Trouble Registration** (`/trouble-registration`): modal Kelola terpadu dengan 4M Analysis, Kind of Problem, Containment (+24H), CARS Return (+3D), Countermeasure Adoption (+3D), Lesson & Learned, Yokotenkai, Document Review, Effectiveness 3 Bulan, dan Status
   - **CARS & Shorting Reports** (`/cars`): Drag & Drop Template Builder, formulir dinamis Release CARS & Shorting Reports + cetak PDF, dan unggah dokumen CARS Answer / Investigation Report (PDF/Excel/Word)
   - **Manajemen Role (`/roles`)**: Matriks hak akses **CRUD + Export** (`C | R | U | D | Export`) + preset cepat, termasuk pengaturan akses grup **`qgate_chain`** & **`scrap`**
   - **Alur Q-Gate Chain (`/qgate-chain` & tab Data Master)**: drag-and-drop urutan Area per tahap (mendukung cabang paralel), assign Part massal ke template, pengaturan Default Area Asal per Jenis NG, akses otomatis terbuka untuk semua role selain Operator & diblokir untuk Operator
   - **Laporan Scrap (`/scrap`)**: SearchableSelect Part Number + Area Asal opsional; Operator (tanggal terkunci hari ini, riwayat milik sendiri, edit <= 24 jam) & non-Operator (ubah tanggal, semua riwayat, edit, hapus, export Excel)
   - **Permintaan Pengganti & Surat Jalan**: checklist pengganti langsung per Detail Jenis NG + Qty, approval oleh Admin QC/Supervisor/Super Admin dengan nama approver tercatat, status kirim (`Belum Dikirim` / `Sudah Dikirim`), serta upload maks. 5 foto/PDF Surat Jalan
   - **Dashboard Inspeksi (`/inspection-dashboard`)**: Panel **Q-Gate Chain Analytics** (5 KPI: Detection NG, True Origin, End-to-End First-Pass NG / RTY, Final Scrap NG Rate, Customer PPM; Diagram Alur Rantai dengan panah Escape merah; Matriks Cross-Tab Origin x Detection; modal input Delivery & Claim Customer; export Excel menyertakan sheet Q-Gate Chain)
   - **Import Excel Riwayat (`/imports/kiic`, `/imports/giic`)** & **Audit Log (`/audit`)** dengan filter KIIC/GIIC/Customer
   - **APK Android v2.0.28 (`versionCode 30`)**: unduh di `/download-app`, pastikan menimpa versi lama tanpa uninstall (*in-place update*) dan laser Honeywell EDA52 berfungsi normal
2. **Audit diff & kebersihan branch `development`:**
   ```powershell
   git fetch origin
   git status --short
   git diff --stat origin/main..origin/development
   ```
   - Pastikan **tidak ada** file `.env`, password, dump database (`.dump`, `.sql`, `.pgdmp`), file Excel internal, atau folder sementara/sampah.
   - *(Opsional)* Perhatikan bahwa file `.github/workflows/deploy-dev-windows.yml` memiliki trigger `push` hanya untuk branch `development` (`branches: [development]`), jadi aman bila ikut ter-merge ke `main`. Namun bila ingin `main` hanya berisi workflow produksi, hapus file workflow dev tersebut pada branch rilis khusus atau biarkan saja karena tidak terpicu oleh `push` ke `main`.

---

## Fase 2 — Cek `.env` & Backup Database Production (Di Server Windows)

Lakukan langkah ini di **server Windows** sebelum push/merge ke `main`:

1. **Cek isi `D:\itsp-scanner-qa\server\.env` (WAJIB sebelum kode baru jalan):**  
   Berdasarkan `server/src/config.ts`, jika `NODE_ENV=production` aktif, kode baru akan **langsung berhenti (`process.exit(1)`)** saat startup jika salah satu variabel di bawah belum valid:
   - `PORT` (sesuai setup produksi / IIS)
   - `DATABASE_URL` (mengarah ke database produksi `system_qgate`)
   - `JWT_SECRET` (minimal 32 karakter acak)
   - `STREAM_SECRET` (**WAJIB ada** dan **HARUS BERBEDA** dari `JWT_SECRET`)
   - `DEFAULT_USER_PASSWORD` (**WAJIB ada** dan memenuhi kompleksitas: min 8 karakter, ada huruf besar, huruf kecil, angka, dan karakter spesial seperti `!` / `#`)
   - `TRUST_PROXY=1` (jika di belakang IIS reverse proxy, lihat [`docs/deploy-iis.md`](./deploy-iis.md))
   - `CORS_ORIGIN` & `UPLOAD_DIR`
   > **Tips:** Catat/backup salinan `D:\itsp-scanner-qa\server\.env` secara aman di server sebelum maintenance (jangan pernah di-commit ke Git).

2. **Catat commit `main` sebelum merge (untuk rollback cepat bila perlu):**
   ```powershell
   Set-Location D:\itsp-scanner-qa
   git rev-parse HEAD
   ```

3. **Hentikan PM2 produksi sementara selama maintenance DB:**
   ```powershell
   $env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
   npx pm2 stop system-qgate
   ```

4. **Backup FULL database produksi `system_qgate` DAN folder video `uploads/` sebelum migrasi:**
   ```powershell
   $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
   & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
     -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> `
     -F c -f "D:\backup_prod_system_qgate_${stamp}.dump" `
     system_qgate

   # Backup salinan folder video eksisting (opsional tapi sangat disarankan sebelum import Part Master pertama)
   robocopy "D:\itsp-scanner-qa\server\uploads" "D:\backup_prod_uploads_${stamp}" /E /R:2 /W:1 /NP /NFL /NDL /MT:8
   ```

> **Skenario Perlindungan Folder & Video Eksisting di Production (Anti-Tumpang Tindih / Anti-Hapus):**
> - Di production sudah ada folder video per Part Number di `uploads/` dan tabel `barcode_folders`.
> - Kode baru (`ensureBarcodeFolderForPart` di `server/src/utils/barcodeFolder.ts`) **selalu memeriksa tabel `barcode_folders` terlebih dahulu secara case-insensitive (`lower(barcode) = lower($partNumber)`)** sebelum membuat folder baru.
> - **Jika folder/baris untuk Part Number tersebut sudah ada di production**: sistem **TIDAK menghapus, TIDAK menimpa, TIDAK memindahkan, dan TIDAK membuat baris/folder duplikat** — seluruh video SOP lama tetap terhubung utuh tanpa perlu upload ulang.
> - **Jika Part Number benar-benar baru** (belum ada di `barcode_folders`): sistem otomatis membuat folder fisik baru di `uploads/<PLANT>/<part_number>` (`KIIC` atau `GIIC`) dan mendaftarkannya ke `barcode_folders`.
> - **Saran urutan di Production**: setelah migrasi DB selesai, lakukan pengecekan cepat tabel `barcode_folders` (`SELECT count(*), plant FROM barcode_folders GROUP BY plant;`) untuk memastikan semua folder legacy sudah ber-`plant` benar (default `KIIC`; bila ada folder khusus GIIC bisa diperbarui kolom `plant = 'GIIC'` tanpa memindahkan file fisiknya).

---

## Fase 3 — Migrasi Database Production (`003` s.d. `023`) Sebelum Start Build Baru

Jalankan migrasi secara berurutan terhadap database produksi **`system_qgate`** saat `system-qgate` masih dalam kondisi `stop`.  
*(Bisa dijalankan dari checkout source `development` yang sudah punya dependency `tsx`, misalnya `D:\itsp-scanner-qa-dev\server` atau checkout temp di server, dengan target `MIGRATION_DATABASE_URL` ke DB **produksi `system_qgate`**.)*

> **Penting tentang user PostgreSQL:**  
> Gunakan user PostgreSQL yang menjadi **owner tabel produksi** (misalnya owner tabel legacy, bukan user aplikasi berizin terbatas), karena migrasi `003` melakukan `ALTER TABLE users` dan membuat trigger `qgate_guard_last_access_admin`, serta migrasi `010`–`013` menambah tabel `inspection_qgates`, `subparts`, `part_variant_subparts`, `part_ng_types`, `inspection_line_photos`, dan memperbarui menu/role.

1. **Set target `MIGRATION_DATABASE_URL` di sesi PowerShell server (jangan ke DB dev/test!):**
   ```powershell
   Set-Location D:\itsp-scanner-qa-dev\server
   $env:MIGRATION_DATABASE_URL = "postgresql://<DB_OWNER_PROD>:<PASSWORD_OWNER>@127.0.0.1:5432/system_qgate"
   ```

2. **Wajib jalankan `dry-run` dulu untuk `003` & `004` sebelum `apply`:**
   ```powershell
   # Tahap 2 (003): periksa mapping role legacy & pastikan "unknown": []
   .\node_modules\.bin\tsx.cmd scripts/migrations/run.ts dry-run

   # Tahap 3 (004): pastikan ready bukan false (tidak ada duplikat case-insensitive username/email/employee_id)
   .\node_modules\.bin\tsx.cmd scripts/migrations/run-administration.ts dry-run
   ```
   - Jika `003` menampilkan akun pada `"unknown"`, selesaikan dulu mapping `role` akun legacy tersebut sebelum `apply`.
   - Jika `004` melaporkan `"ready": false` beserta daftar `conflicts`, rapikan dulu duplikat kapitalisasi identifier di tabel `users` sebelum `apply`.

3. **Apply seluruh migrasi `003`–`020` secara berurutan, lalu jalankan SQL `021`–`023`:**
   ```powershell
   $migrations = @(
     "scripts/migrations/run.ts",
     "scripts/migrations/run-administration.ts",
     "scripts/migrations/run-masters.ts",
     "scripts/migrations/run-inspections.ts",
     "scripts/migrations/run-imports.ts",
     "scripts/migrations/run-dashboard.ts",
     "scripts/migrations/run-audit.ts",
     "scripts/migrations/run-operator-simplification.ts",
     "scripts/migrations/run-plant-placement.ts",
     "scripts/migrations/run-barcode-menu.ts",
     "scripts/migrations/run-admin-qc-user-manage.ts",
     "scripts/migrations/run-defect-trouble-roles.ts",
     "scripts/migrations/run-live-presence-api-studio.ts",
     "scripts/migrations/run-operator-migrasi-inspection.ts",
     "scripts/migrations/run-app-server-config.ts",
     "scripts/migrations/run-phase3-quality.ts",
     "scripts/migrations/run-inspection-replacement.ts",
     "scripts/migrations/run-replacement-approval-admin-qc.ts"
   )

   foreach ($mig in $migrations) {
     Write-Host "=== DRY-RUN: $mig ==="
     .\node_modules\.bin\tsx.cmd $mig dry-run
     if ($LASTEXITCODE -ne 0) { throw "Dry-run gagal pada $mig" }

     Write-Host "=== APPLY: $mig ==="
     .\node_modules\.bin\tsx.cmd $mig apply
     if ($LASTEXITCODE -ne 0) { throw "Apply gagal pada $mig" }
   }

   # Jalankan 3 file SQL idempoten terbaru (021, 022, 023) sebagai <DB_OWNER_PROD>
   $sqlMigrations = @(
     "scripts/migrations/021_concurrency_indexes.up.sql",
     "scripts/migrations/022_scrap_reports.up.sql",
     "scripts/migrations/023_qgate_chain_foundation.up.sql"
   )

   foreach ($sqlFile in $sqlMigrations) {
     Write-Host "=== APPLY SQL: $sqlFile ==="
     & "C:\Program Files\PostgreSQL\18\bin\psql.exe" `
       -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> -d system_qgate `
       -v ON_ERROR_STOP=1 -f $sqlFile
     if ($LASTEXITCODE -ne 0) { throw "SQL gagal pada $sqlFile" }
   }

   # Hapus env var migrasi setelah selesai
   Remove-Item Env:MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
   ```

4. **Jika user `DATABASE_URL` aplikasi di `.env` produksi berbeda dari `<DB_OWNER_PROD>`:**  
   Jalankan grant di `system_qgate` (via pgAdmin/`psql` sebagai `<DB_OWNER_PROD>`) agar user aplikasi bisa mengakses seluruh tabel & sequence baru:
   ```sql
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO <DB_APP_USER_PROD>;
   GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO <DB_APP_USER_PROD>;
   ```

5. **Verifikasi read-only hasil migrasi di `system_qgate`:**
   ```sql
   SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;
   -- Cek 003 sampai 017, 019_inspection_replacement, dan 020_replacement_approval_admin_qc. Bootstrap 018, index concurrency 021, tabel & menu Laporan Scrap 022 (`scrap_reports`, `scrap.module`), serta fondasi Q-Gate Chain 023 (`process_flow_templates`, `process_flow_stages`, `ng_type_origin_defaults`, `customer_delivery_logs`) dibuat idempoten saat startup server atau lewat SQL `021`/`022`/`023`.

   SELECT key, parent_key, route, is_available FROM menu_registry ORDER BY sort_order, key;
   -- Semua menu termasuk subnav KIIC/GIIC (videos, scan_logs, workstations, master, import.excel, barcodes) harus is_available = true

   SELECT r.name, array_agg(p.key ORDER BY p.key) AS perms
   FROM roles r
   JOIN role_permissions rp ON rp.role_id = r.id
   JOIN permissions p ON p.id = rp.permission_id
   WHERE lower(r.name) = 'admin qc'
   GROUP BY r.name;
   -- Pastikan Admin QC memiliki 'user.manage', 'user.import', dan 'inspection.approve' (tetapi TIDAK memiliki 'role.manage')

   SELECT plant, count(*) AS total_qgates FROM inspection_qgates WHERE is_active GROUP BY plant;
   -- Pastikan KIIC dan GIIC masing-masing memiliki QGate aktif agar form Input Inspeksi siap dipakai

   SELECT u.id, u.username, u.role, u.plant, u.is_active, r.name AS role_name
   FROM users u LEFT JOIN roles r ON r.id = u.role_id
   ORDER BY u.id;
   -- Pastikan seluruh user aktif produksi memiliki role_name & plant (KIIC/GIIC/CUSTOMER) yang valid
   ```

---

## Fase 4 — Eksekusi Merge `development` → `main` & Auto-Deploy Produksi

Setelah Fase 2 dan Fase 3 sukses bersih:

```powershell
git checkout main
git pull origin main
git merge --no-ff development -m "release: merge stages 4-8 and IRQ modules from development"
git push origin main
```

1. Pantau workflow **`Deploy System-QGate to D PM2 - ZERO DOWNTIME`** di tab **Actions** GitHub sampai seluruh step + health check `:3010` hijau.
2. Kembalikan branch kerja lokal ke `development`:
   ```powershell
   git checkout development
   ```

---

## Fase 5 — Verifikasi Pasca-Rilis Production (`:3010`)

1. Cek proses PM2 produksi di server:
   ```powershell
   $env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
   npx pm2 list
   npx pm2 logs system-qgate --lines 30 --nostream
   ```
2. Smoke test dari browser PC LAN (`http://<IP-SERVER>:3010`):
   - `GET /api/health` mengembalikan HTTP `200` (`online`)
   - Login akun admin/operator lama berjalan dengan password & MFA eksisting
   - Menu **Manajemen Role**, **User Management** (termasuk untuk Admin QC), **Data Master KIIC/GIIC**, **Cetak Barcode KIIC/GIIC**, **Input Inspeksi**, **Riwayat Input**, **Import Excel**, **Dashboard Inspeksi**, dan **Audit Log** tampil sesuai role
   - Scan barcode di workstation tetap memutar seluruh video SOP lama di `uploads/` tanpa error dan tanpa duplikasi folder
   - Di **Input Inspeksi**: scan barcode Area Kerja mengisi otomatis, QGate wajib dipilih dahulu, upload foto (<=1 MB, maks. 3 foto) dan mode **SME Check** berjalan mulus
   - Di **Data Master & Alur Q-Gate Chain**: penautan Part <-> Subpart <-> Jenis NG <-> Area Kerja via pencarian & scan QR/Barcode tersimpan akurat; halaman `/qgate-chain` bisa dibuka semua role non-Operator, dapat menyusun drag-and-drop urutan Area, dan langsung tercermin di panel **Q-Gate Chain Analytics** pada `/inspection-dashboard`
   - Di **Laporan Scrap (`/scrap`)**: Operator bisa input dengan tanggal otomatis hari ini & edit dalam 24 jam; non-Operator bisa ubah tanggal, melihat seluruh riwayat, edit, hapus, dan ekspor Excel
   - Di **Unduh APK (`/download-app`)**: menampilkan versi **v2.0.28 (30)** dan dapat dipasang menimpa versi sebelumnya tanpa uninstall (*in-place update*)
   - Di **Panduan & SOP (`/sop`)**: dapat dibuka & diunduh PDF v2.0.28 oleh Super Admin
   - Client IP pada log tetap terbaca IP PC operator (bukan `127.0.0.1` jika di belakang IIS + `TRUST_PROXY=1`)
3. *(Opsional)* Setelah rilis stabil, lengkapi Master Part/Subpart/QGate/Area Customer, Template Alur Q-Gate Chain, Default Area Asal per Jenis NG, dan penempatan operator (`KIIC`/`GIIC`/`CUSTOMER`) lewat UI `/master`, `/qgate-chain`, dan `/users` di produksi.
4. *(Verifikasi APK di HP/Honeywell EDA52)* File `server/apk-releases/System-QGate.apk` (`v2.0.28` / `versionCode 30`) sudah disertakan dalam rilis; jika perlu build ulang di kemudian hari, gunakan keystore yang sama dan naikkan `versionCode +1`.

---

## Fase 6 — Prosedur Rollback Darurat (Jika Terjadi Kendala Kritis di Produksi)

1. Hentikan PM2 produksi:
   ```powershell
   $env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
   npx pm2 stop system-qgate
   ```
2. Kembalikan database `system_qgate` ke snapshot sebelum rilis (sesuai file `.dump` dari Fase 2):
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" `
     -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> -d system_qgate `
     --clean --if-exists `
     "D:\backup_prod_system_qgate_<STAMP>.dump"
   ```
3. Kembalikan branch `main` ke commit sebelum merge (gunakan `git revert -m 1 <MERGE_COMMIT_SHA>` dan push ke `main` agar runner produksi kembali mem-build versi sebelumnya).
4. Verifikasi health check `:3010` dan fungsi login/scan kembali normal.
