# Panduan Lengkap Naik ke Production (`development` -> `main`) & Daftar Query SQL

Dokumen ini disusun agar proses naik dari **Dev** (`development`, `:3011`, `D:\itsp-scanner-qa-dev`) ke **Production** (`main`, `:3010`, `D:\itsp-scanner-qa`, database `system_qgate`) **jelas, urut, aman bagi video/data lama, dan tanpa bingung**.

> **Catatan Penting Sebelum Mulai:**
> - Workflow auto-deploy Production ([`.github/workflows/deploy-pm2-windows.yml`](../.github/workflows/deploy-pm2-windows.yml)) **TIDAK** menjalankan migrasi database otomatis. Anda wajib menjalankan migrasi DB dulu sebelum merge `development -> main`.
> - Folder video SOP lama & data inspeksi yang sudah ada di Production **aman** (query bersifat *idempotent* dan non-destruktif; video lama tidak ditimpa/dihapus).
> - Rujukan detail rollback & skema lama tersedia di [`docs/prod-sql-migration-guide.md`](./prod-sql-migration-guide.md) dan [`docs/merge-to-main-checklist.md`](./merge-to-main-checklist.md).

---

## Ringkasan Perbedaan Dev vs Production

| Komponen | Dev (`development`) | Production (`main`) |
| :--- | :--- | :--- |
| Folder server Windows | `D:\itsp-scanner-qa-dev` | `D:\itsp-scanner-qa` |
| Port aplikasi | `3011` | `3010` |
| Nama PM2 | `system-qgate-dev` | `system-qgate` |
| Database PostgreSQL | DB Dev (`qgate_dev` / terpisah) | **`system_qgate`** |
| File APK di `/download-app` | `server/apk-releases/System-QGate.apk` | `server/apk-releases/System-QGate.apk` *(perlu sesuaikan URL server di Menu Config / APK Prod)* |

---

## Tahap 1 — Stop PM2 Production & Backup Penuh (Wajib)

Jalankan di PowerShell **Server Production** (`D:\itsp-scanner-qa`):

```powershell
# 1. Catat commit main saat ini (untuk rollback cepat jika perlu)
Set-Location D:\itsp-scanner-qa
git rev-parse HEAD

# 2. Hentikan service Production selama maintenance database
$env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
npx pm2 stop system-qgate

# 3. Backup FULL database system_qgate
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
  -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> `
  -F c -f "D:\backup_prod_system_qgate_${stamp}.dump" `
  system_qgate

# 4. Backup folder video SOP eksisting
robocopy "D:\itsp-scanner-qa\server\uploads" "D:\backup_prod_uploads_${stamp}" /E /R:2 /W:1 /NP /NFL /NDL /MT:8
```

---

## Tahap 2 — Audit Pre-Flight & SQL Persiapan (`pgAdmin` / `psql` di DB `system_qgate`)

Jalankan sebagai **DB Owner Production** (`<DB_OWNER_PROD>`, biasanya `postgres` atau `sydit` sesuai `pg_tables.tableowner`).

### 2A. Audit Read-Only (Cek duplikat user & catat baseline)
```sql
-- Cek owner tabel saat ini (pakai user owner yang sama untuk menjalankan migrasi)
SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;

-- Cek duplikat username / email / employee_id case-insensitive (WAJIB 0 baris sebelum migrasi 004!)
SELECT lower(username) AS dup_username, count(*) FROM users GROUP BY lower(username) HAVING count(*) > 1;
SELECT lower(email) AS dup_email, count(*) FROM users WHERE email IS NOT NULL AND btrim(email) <> '' GROUP BY lower(email) HAVING count(*) > 1;
SELECT lower(employee_id) AS dup_emp, count(*) FROM users WHERE employee_id IS NOT NULL AND btrim(employee_id) <> '' GROUP BY lower(employee_id) HAVING count(*) > 1;

-- Cek role legacy (harus hanya 'admin' atau 'operator')
SELECT COALESCE(role, '<NULL>') AS legacy_role, count(*) FROM users GROUP BY 1;

-- Catat jumlah folder & video SOP eksisting sebelum migrasi
SELECT
  (SELECT count(*) FROM barcode_folders) AS total_folders_before,
  (SELECT count(*) FROM folder_videos)   AS total_videos_before,
  (SELECT count(*) FROM users)           AS total_users_before;
```

### 2B. SQL Persiapan Pra-Migrasi (Idempotent, `001`–`002`)
```sql
BEGIN;

-- Normalisasi email kosong & izinkan NULL
UPDATE users SET email = NULL WHERE email IS NOT NULL AND btrim(email) = '';
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

-- Pastikan kolom dasar users lengkap
ALTER TABLE users ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50);
ALTER TABLE users ADD COLUMN IF NOT EXISTS plant VARCHAR(20) DEFAULT 'KIIC';
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
UPDATE users SET plant = 'KIIC' WHERE plant IS NULL OR btrim(plant) = '';

-- Pastikan barcode_folders mendukung pemisahan plant KIIC/GIIC tanpa menghapus video lama
ALTER TABLE barcode_folders ADD COLUMN IF NOT EXISTS plant VARCHAR(20) DEFAULT 'KIIC';
UPDATE barcode_folders SET plant = 'KIIC' WHERE plant IS NULL OR btrim(plant) = '';
ALTER TABLE barcode_folders DROP CONSTRAINT IF EXISTS barcode_folders_barcode_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_barcode_folders_plant_barcode
  ON barcode_folders(plant, barcode);

-- Pastikan kolom media di folder_videos lengkap
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS media_type VARCHAR(10) DEFAULT 'video' NOT NULL;
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS display_duration_seconds INTEGER DEFAULT 10;
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;

COMMIT;
```

---

## Tahap 3 — Jalankan 15 Migrasi Skema Resmi (`003` s.d. `017`)

> **Daftar Tabel/Fitur Baru yang Dibawa oleh `003`–`017`:**
> - `003`–`004`: RBAC (`roles`, `permissions`, `role_menus`, `role_area_scopes`, `audit_logs`, `users.role_id`, unique index user).
> - `005`–`009`: Master IRQ (`inspection_working_areas`, `inspection_shifts`, `inspection_types`, `inspection_methods`, `ng_types`, `part_variants`, `part_variant_areas`, `part_barcode_aliases`), transaksi inspeksi (`inspection_batches`, `inspection_lines`, `inspection_line_defects`, `inspection_edit_requests`), impor Excel, index dashboard & audit log.
> - `010`–`013`: Pemisahan `KIIC`/`GIIC`, jam kerja shift 1 (`08:00–17:00`) & shift 2 (`20:00–05:00`), gabung `Saging -> Sagging`, tabel **`inspection_qgates`** (`Location`), **`subparts`** (`Spesifik Part NG`), **`part_variant_subparts`**, **`part_ng_types`**, **`inspection_line_photos`**, menu Cetak Barcode A4 (`barcodes.kiic`/`giic`), akses user untuk `Admin QC`.
> - `014`: Foto per Detail NG (`inspection_line_photos.defect_id`), kolom `subpart_id` per Detail NG, `client_submitted_at` (offline queue sync), **`trouble_registrations`**, role sistem **`Leader`** & **`GM`**.
> - `015`: **`user_live_sessions`** (Monitor User Aktif Web/PWA/APK) & **`external_api_keys`**, **`external_api_endpoints`** (6 endpoint baca-saja siap pakai), **`external_api_logs`** (API Studio).
> - `016`: Akses `Input Inspeksi` & `Riwayat Input` untuk `Operator` & `Operator Migrasi`.
> - `017`: Tabel **`app_runtime_config`** & menu Super Admin **`/server-config`** (Server & APK Config).

Jalankan dari `D:\itsp-scanner-qa-dev\server` dengan `MIGRATION_DATABASE_URL` diarahkan ke **DB Production `system_qgate`**:

```powershell
Set-Location D:\itsp-scanner-qa-dev\server
$env:MIGRATION_DATABASE_URL = "postgresql://<DB_OWNER_PROD>:<PASSWORD_OWNER>@127.0.0.1:5432/system_qgate"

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
  "scripts/migrations/run-app-server-config.ts"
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

Jika user database aplikasi di `.env` Production (`DATABASE_URL`) berbeda dari `<DB_OWNER_PROD>`, jalankan query GRANT berikut di pgAdmin (`system_qgate`):
```sql
GRANT USAGE ON SCHEMA public TO <DB_APP_USER_PROD>;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO <DB_APP_USER_PROD>;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO <DB_APP_USER_PROD>;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO <DB_APP_USER_PROD>;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO <DB_APP_USER_PROD>;
```

---

## Tahap 4 — Query Data Tambahan Agar Production Sesuai dengan Dev

Setelah migrasi `003`–`017` selesai, jalankan query berikut di pgAdmin (**database `system_qgate`**):

### 4A. Seed Master Data Dev (Part, Area Kerja KIIC/GIIC/Customer, Jenis NG, Relasi Part, & Folder Video Non-Destruktif)
Jika di Production ingin langsung terisi **1.339 Part Master KIIC**, **16 Area Kerja (`KIIC` + `GIIC` + `Customer`)**, **10 Location (`QGATE_1` s.d. `QGATE_B`)**, **72 Jenis NG**, **2.612 relasi Part↔Area**, dan **465 relasi Part↔NG** seperti di Dev (tanpa menghapus/menimpa folder video SOP Production yang sudah ada):
- Buka file **[`docs/seed-qgate-dev-master.sql`](./seed-qgate-dev-master.sql)** di pgAdmin Query Tool terhadap database **`system_qgate`**, lalu jalankan (**Execute / F5**).

### 4B. Sinkronisasi Tambahan Agar Location `QGATE_1` & Area Kerja Sesuai Dev
```sql
BEGIN;

-- 1. Pastikan 6 Area Kerja internal GIIC tersedia
INSERT INTO inspection_working_areas (
  code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode, is_active, sort_order
)
VALUES
  ('GIIC_INC', 'GIIC Incoming Floor',             'internal', 'GIIC', 'GIIC', ARRAY['INC'], 'mapped', true, 11),
  ('GIIC_AS1', 'GIIC Assembly 1st Floor',         'internal', 'GIIC', 'GIIC', ARRAY['AS1'], 'mapped', true, 12),
  ('GIIC_AS2', 'GIIC Assy and Bulb 2nd Floor',    'internal', 'GIIC', 'GIIC', ARRAY['AS2'], 'mapped', true, 13),
  ('GIIC_PNT', 'GIIC Painting and Buffing Floor', 'internal', 'GIIC', 'GIIC', ARRAY['PNT'], 'mapped', true, 14),
  ('GIIC_INJ', 'GIIC Injection Floor',            'internal', 'GIIC', 'GIIC', ARRAY['INJ'], 'mapped', true, 15),
  ('GIIC_LGC', 'GIIC Laser Scoring Floor',        'internal', 'GIIC', 'GIIC', ARRAY['LGC'], 'mapped', true, 16)
ON CONFLICT DO NOTHING;

-- 2. Tautkan QGATE_1 (KIIC) ke KIIC_AS1 agar saat dipilih/scan otomatis mengisi KIIC Assembly 1st Floor
UPDATE inspection_qgates q
SET working_area_id = a.id,
    updated_at = now()
FROM inspection_working_areas a
WHERE q.code = 'QGATE_1'
  AND q.plant = 'KIIC'
  AND a.code = 'KIIC_AS1'
  AND q.working_area_id IS DISTINCT FROM a.id;

-- 3. Atur URL Server Production pada app_runtime_config (GANTI URL SESUAI SERVER PRODUCTION ANDA!)
--    PENTING: Jangan biarkan menunjuk ke :3011 (Dev)!
UPDATE app_runtime_config
SET primary_server_url  = 'http://192.168.2.10:3010',
    public_internet_url = '', -- Isi https://domain-anda.com jika memakai Cloudflare Tunnel Production
    fallback_server_urls = ARRAY['http://192.168.2.10:3010']::text[],
    active_mode = 'lan_dev',  -- Ubah ke 'auto' atau 'internet' jika sudah memakai HTTPS publik
    force_switch_clients = true,
    apk_version_label = '2.0.6',
    updated_at = now()
WHERE id = 1;

COMMIT;
```

---

## Tahap 5 — Verifikasi SQL Sebelum Merge ke `main`

Jalankan di pgAdmin (`system_qgate`) dan pastikan seluruh ekspektasi cocok:

```sql
-- 1. Harus tepat 15 baris (003 s.d. 017)
SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;

-- 2. Cek menu & role Admin QC / Leader / GM / Operator
SELECT r.name AS role_name, array_agg(m.key ORDER BY m.sort_order) AS menus
FROM roles r
LEFT JOIN role_menus rm ON rm.role_id = r.id
LEFT JOIN menu_registry m ON m.id = rm.menu_id
WHERE r.name IN ('Super Admin', 'Admin QC', 'Supervisor', 'Leader', 'GM', 'Operator', 'Operator Migrasi')
GROUP BY r.name
ORDER BY r.name;

-- 3. Cek QGate / Location aktif dan catuan areanya
SELECT q.id, q.code, q.name, q.plant, q.working_area_id, wa.name AS working_area_name, q.is_active
FROM inspection_qgates q
LEFT JOIN inspection_working_areas wa ON wa.id = q.working_area_id
ORDER BY q.plant, q.sort_order, q.id;

-- 4. Cek jumlah folder & video SOP lama (HARUS tidak berkurang dari Tahap 2A!)
SELECT
  (SELECT count(*) FROM barcode_folders) AS total_folders_after,
  (SELECT count(*) FROM folder_videos)   AS total_videos_after,
  (SELECT count(*) FROM part_variants)     AS total_parts,
  (SELECT count(*) FROM ng_types)          AS total_ng_types;

-- 5. Cek konfigurasi server & preset API Studio
SELECT * FROM app_runtime_config WHERE id = 1;
SELECT slug, name, is_active FROM external_api_endpoints ORDER BY id;
```

---

## Tahap 6 — Merge `development` -> `main` & Verifikasi Production (`:3010`)

1. Cek `D:\itsp-scanner-qa\server\.env`: pastikan memiliki `PORT=3010`, `DATABASE_URL` ke `system_qgate`, `JWT_SECRET` (min 32 karakter), `STREAM_SECRET` (berbeda dari `JWT_SECRET`), `DEFAULT_USER_PASSWORD` kuat, dan `TRUST_PROXY=1`.
2. Jalankan merge dari Git:
   ```powershell
   git checkout main
   git pull origin main
   git merge --no-ff development -m "release: merge latest IRQ, Honeywell EDA52 scanner, and animated UI to production"
   git push origin main
   git checkout development
   ```
3. Pantau **GitHub Actions -> `Deploy System-QGate to D PM2 - ZERO DOWNTIME`** sampai selesai hijau (`:3010` healthy).
4. **Catatan Khusus APK Android untuk Production:**
   - File `server/apk-releases/System-QGate.apk` hasil build dari `development` mengarah default ke `http://192.168.2.10:3011` (Dev) dan berpindah otomatis mengikuti `app_runtime_config` bila sudah pernah terhubung atau lewat **Atur Server / Scan QR Config**.
   - Untuk Production permanen (`:3010` atau domain HTTPS Production), ubah `DEFAULT_APK_SERVER_ORIGIN` di [`client/src/utils/serverOrigin.ts`](../client/src/utils/serverOrigin.ts) ke URL Production Anda, naikkan `versionCode` (+1) di `client/android/app/build.gradle`, lalu compile ulang APK (`gradlew assembleDebug` atau workflow **Build Android APK**) dan simpan hasil `.apk`-nya ke `D:\itsp-scanner-qa\server\apk-releases\System-QGate.apk` agar halaman `/download-app` di Production mengunduh APK khusus Production.
5. **Smoke Test Production (`http://192.168.2.10:3010`):**
   - Uji `/api/health`, login user eksisting, putar video SOP lama di workstation, uji Input Inspeksi (`Location` -> `Area Kerja` otomatis, `Spesifik Part NG` dropdown, upload foto NG maks 3/NG, `Remark`), Trouble Registration, Monitor User Aktif, API Studio, Cetak Barcode A4, `/download-app`, dan `/sop`.
6. **Jika Terjadi Masalah Kritis (Rollback):** hentikan `system-qgate` di PM2, jalankan `pg_restore` dari file backup Tahap 1, lalu `git revert -m 1 <MERGE_COMMIT_SHA>` dan push ke `main`.
