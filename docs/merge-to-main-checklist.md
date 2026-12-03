# Panduan & Checklist Merge `development` → `main` (Production)

Dokumen ini adalah runbook operasional sebelum dan sesudah melakukan merge dari branch `development` ke branch `main` (production: `D:\itsp-scanner-qa`, port `:3010`, database `system_qgate`).

> **PERINGATAN KRUSIAL:**  
> Workflow produksi ([`.github/workflows/deploy-pm2-windows.yml`](../.github/workflows/deploy-pm2-windows.yml)) hanya melakukan build, sync `node_modules`, dan restart PM2—**TIDAK menjalankan migrasi database `003`–`009` secara otomatis**.  
> Aplikasi hasil merge `development` **wajib** memakai database yang sudah dimigrasi hingga `009_irq_audit_ui`. Jangan membiarkan build baru berjalan terhadap skema database produksi lama.

---

## Fase 1 — Persiapan & Pengecekan Sebelum Merge (Di PC / Git)

1. **Pastikan UAT di environment Dev (`:3011` / `D:\itsp-scanner-qa-dev`) sudah lulus semua alur:**
   - Login, RBAC, Manajemen Role (`/roles`), User Management & Import (`/users`)
   - Workstations (`/computers`), Folders & Videos (`/videos`), Scanner Mode (`/scan`, `/`)
   - Data Master (`/master`), Input Inspeksi (`/inspections/new`), Riwayat & Approval Edit (`/inspections`)
   - Import Excel Riwayat (`/imports`), Dashboard Inspeksi (`/inspection-dashboard`), Audit Log (`/audit`)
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

4. **Backup FULL database produksi `system_qgate` sebelum migrasi:**
   ```powershell
   $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
   & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
     -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> `
     -F c -f "D:\backup_prod_system_qgate_${stamp}.dump" `
     system_qgate
   ```

---

## Fase 3 — Migrasi Database Production (`003` s.d. `009`) Sebelum Start Build Baru

Jalankan migrasi secara berurutan terhadap database produksi **`system_qgate`** saat `system-qgate` masih dalam kondisi `stop`.  
*(Bisa dijalankan dari checkout source `development` yang sudah punya dependency `tsx`, misalnya `D:\itsp-scanner-qa-dev\server` atau checkout temp di server, dengan target `MIGRATION_DATABASE_URL` ke DB **produksi `system_qgate`**.)*

> **Penting tentang user PostgreSQL:**  
> Gunakan user PostgreSQL yang menjadi **owner tabel produksi** (misalnya owner tabel legacy, bukan user aplikasi berizin terbatas), karena migrasi `003` melakukan `ALTER TABLE users` dan membuat trigger `qgate_guard_last_access_admin`.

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

3. **Apply seluruh migrasi `003`–`009` secara berurutan:**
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
   -- Harus berisi 7 baris: 003_access_foundation s.d. 009_irq_audit_ui

   SELECT key, route, is_available FROM menu_registry ORDER BY sort_order, key;
   -- Ke-13 menu harus memiliki is_available = true

   SELECT u.id, u.username, u.role, u.is_active, r.name AS role_name
   FROM users u LEFT JOIN roles r ON r.id = u.role_id
   ORDER BY u.id;
   -- Pastikan seluruh user aktif produksi memiliki role_name yang valid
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
   - Menu **Manajemen Role**, **Data Master**, **Input Inspeksi**, **Riwayat Input**, **Import Excel**, **Dashboard Inspeksi**, dan **Audit Log** tampil sesuai role
   - Scan barcode di workstation tetap memutar video SOP `uploads/` tanpa error
   - Client IP pada log tetap terbaca IP PC operator (bukan `127.0.0.1` jika di belakang IIS + `TRUST_PROXY=1`)
3. *(Opsional)* Setelah rilis stabil, bila ada data master produksi yang perlu ditambah atau alias inspektor riwayat Excel yang perlu dimapping, lengkapi lewat UI `/master` dan `/imports` di produksi.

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
