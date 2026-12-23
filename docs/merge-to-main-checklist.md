# Panduan & Checklist Merge `development` → `main` (Production)

Dokumen ini adalah runbook operasional sebelum dan sesudah melakukan merge dari branch `development` ke branch `main` (production: `D:\itsp-scanner-qa`, port `:3010`, database `system_qgate`).

> **Panduan SQL Lengkap Production (Anti-Error):**  
> Untuk query SQL lengkap Pre-Flight Audit, normalisasi `001`–`002`, migrasi `003`–`019`, `GRANT`, verifikasi 9 langkah, dan rollback database, lihat **[`docs/prod-sql-migration-guide.md`](./prod-sql-migration-guide.md)**.

> **PERINGATAN KRUSIAL:**  
> Workflow produksi ([`.github/workflows/deploy-pm2-windows.yml`](../.github/workflows/deploy-pm2-windows.yml)) hanya melakukan build, sync `node_modules`, dan restart PM2—**TIDAK menjalankan migrasi database `003`–`019` secara otomatis**.  
> Aplikasi hasil merge `development` **wajib** memakai database yang sudah dimigrasi hingga `021_concurrency_indexes` (`020_replacement_approval_admin_qc` + index concurrency `021` yang juga idempoten via bootstrap server). Jangan membiarkan build baru berjalan terhadap skema database produksi lama.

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
   - Import Excel Riwayat (`/imports/kiic`, `/imports/giic`), Dashboard Inspeksi (`/inspection-dashboard`), Audit Log (`/audit`) dengan filter KIIC/GIIC/Customer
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

## Fase 3 — Migrasi Database Production (`003` s.d. `019`) Sebelum Start Build Baru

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

3. **Apply seluruh migrasi `003`–`019` secara berurutan:**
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
   -- Cek 003 sampai 017, 019_inspection_replacement, dan 020_replacement_approval_admin_qc. Bootstrap 018 & index concurrency 021 (inspection_lines_part_number_batch_idx, inspection_batches_active_plant_date_idx, inspection_edit_requests_batch_status_idx, inspection_line_defects_ng_line_idx) dibuat idempoten saat startup server atau lewat SQL 021_concurrency_indexes.up.sql.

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
   - Di **Data Master**: penautan Part ↔ Subpart ↔ Jenis NG ↔ Area Kerja via pencarian & scan QR/Barcode tersimpan akurat
   - Client IP pada log tetap terbaca IP PC operator (bukan `127.0.0.1` jika di belakang IIS + `TRUST_PROXY=1`)
3. *(Opsional)* Setelah rilis stabil, lengkapi Master Part/Subpart/QGate/Area Customer dan penempatan operator (`KIIC`/`GIIC`/`CUSTOMER`) lewat UI `/master` dan `/users` di produksi.
4. *(Jika perlu APK terbaru di HP/Honeywell EDA52)* Jalankan workflow **Build Android APK** atau compile Gradle `assembleDebug` dan perbarui file `.apk` + `release.json` di `server/apk-releases/`.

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
