# Dokumentasi Lengkap SQL & Migrasi Database Production (`system_qgate`)

Dokumen ini berisi **seluruh query SQL audit, persiapan, migrasi (`001`–`023`), grant, verifikasi, dan rollback** yang wajib diikuti saat menaikkan branch `development` ke `main` (Production: `D:\itsp-scanner-qa`, port `:3010`, database `system_qgate`) agar **tidak terjadi error** saat startup maupun operasional.

> **Penting:**
> - Workflow Production ([`.github/workflows/deploy-pm2-windows.yml`](../.github/workflows/deploy-pm2-windows.yml)) **TIDAK** menjalankan migrasi database `003`–`020` secara otomatis.
> - Migrasi `021`, `022`, dan `023` memiliki auto-bootstrap idempoten saat startup server (`ensurePhase3Bootstrap`), **NAMUN di Production tetap WAJIB dijalankan lebih dulu lewat `psql` sebagai `<DB_OWNER_PROD>`** sebelum menjalankan `GRANT` (Tahap 4), agar user aplikasi non-owner (`<DB_APP_USER_PROD>`) tidak pernah terkena error `42501 permission denied` / `must be owner of table`.
> - Jalankan dokumen ini secara berurutan **Tahap 0 -> Tahap 6** sebelum melakukan merge & push ke branch `main`.
> - Semua query di bawah telah diuji pada PostgreSQL dan bersifat aman bagi **video SOP, riwayat inspeksi, dan folder eksisting** di Production (100% *backward-compatible*).

---

## Ringkasan 7 Penyebab Error Prod yang Dicegah Panduan Ini

| # | Risiko Error di Production | Pencegahan di Panduan Ini |
| :-: | :--- | :--- |
| 1 | `42501: must be owner of table users / computers` saat `ALTER TABLE` | Jalankan migrasi sebagai **owner tabel** (`postgres` / `<DB_OWNER_PROD>`) atau samakan owner terlebih dulu (Tahap 0 & 2). |
| 2 | `23505: could not create unique index users_username_ci / users_email_ci / users_employee_ci` | Pre-flight query mendeteksi duplikat case-insensitive dan email string kosong `''` sebelum migrasi `004` (Tahap 0 & 2). |
| 3 | Migrasi `003` menolak akun legacy karena kolom `users.role` berisi nilai selain `admin`/`operator` | Pre-flight query memeriksa nilai `users.role` terlebih dahulu sebelum `003 dry-run` (Tahap 0 & 2). |
| 4 | Aplikasi gagal baca/tulis tabel baru (`42501 permission denied for table ...`) setelah migrasi | Jalankan `GRANT` tabel & sequence untuk `<DB_APP_USER_PROD>` sesudah migrasi selesai (Tahap 4). |
| 5 | Form Input Inspeksi menolak submit karena belum ada QGate aktif | Verifikasi `inspection_qgates` di KIIC & GIIC aktif pasca migrasi `010` (Tahap 5). |
| 6 | Folder video SOP eksisting di Prod tertimpa/duplikat saat Part Master ditambah/diimpor | `ensureBarcodeFolderForPart` memeriksa `lower(barcode)` terlebih dulu; Pre-Flight & Post-Check memverifikasi jumlah `barcode_folders` & `folder_videos` tetap utuh. |
| 7 | Checksum mismatch di `qgate_schema_migrations` | Gunakan runner `tsx` resmi (`003`–`020`) dengan `MIGRATION_DATABASE_URL`, lalu jalankan SQL idempoten `021`–`023` sebagai `<DB_OWNER_PROD>`, **bukan** copy-paste `.up.sql` `003`–`020` mentah saja. |

---

## Tahap 0 — Pre-Flight Audit (Read-Only, Aman Dijalankan Saat Prod Masih Aktif)

Login ke pgAdmin / `psql` pada database **`system_qgate`** Production dan jalankan seluruh query read-only berikut:

```sql
-- 0.1 Cek user aktif, nama DB, dan versi PostgreSQL
SELECT current_database() AS db_name, current_user AS active_user, version();

-- 0.2 Cek owner seluruh tabel eksisting di schema public
-- CATAT tableowner! Gunakan user tersebut saat menjalankan migrasi.
SELECT tablename, tableowner
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 0.3 Cek apakah migrasi sudah pernah dicatat sebelumnya
SELECT to_regclass('public.qgate_schema_migrations') AS migration_table_exists;
-- Jika hasilnya tidak NULL, jalankan juga:
-- SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;

-- 0.4 Cek kolom legacy penting pada tabel users & barcode_folders
SELECT table_name, column_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'users' AND column_name IN ('email', 'role', 'role_id', 'is_active', 'plant', 'must_change_password', 'customer_working_area_id'))
    OR (table_name = 'barcode_folders' AND column_name IN ('barcode', 'plant', 'folder_path'))
    OR (table_name = 'computers' AND column_name IN ('computer_code', 'plant'))
    OR (table_name = 'scan_logs' AND column_name IN ('barcode', 'plant'))
  )
ORDER BY table_name, column_name;

-- 0.5 Cek nilai kolom users.role (migrasi 003 mengenali 'admin' & 'operator')
SELECT COALESCE(role, '<NULL>') AS legacy_role, count(*) AS total_users
FROM users
GROUP BY 1
ORDER BY 1;

-- 0.6 Cek email string kosong ('') yang bisa bentrok pada index unik
SELECT id, username, email
FROM users
WHERE email IS NOT NULL AND btrim(email) = '';

-- 0.7 Cek duplikat case-insensitive USERNAME (WAJIB 0 baris sebelum migrasi 004)
SELECT lower(username) AS dup_username, count(*) AS cnt, array_agg(id ORDER BY id) AS user_ids
FROM users
GROUP BY lower(username)
HAVING count(*) > 1;

-- 0.8 Cek duplikat case-insensitive EMAIL (WAJIB 0 baris sebelum migrasi 004)
SELECT lower(email) AS dup_email, count(*) AS cnt, array_agg(id ORDER BY id) AS user_ids
FROM users
WHERE email IS NOT NULL AND btrim(email) <> ''
GROUP BY lower(email)
HAVING count(*) > 1;

-- 0.9 Cek duplikat case-insensitive EMPLOYEE_ID (WAJIB 0 baris sebelum migrasi 004)
SELECT lower(employee_id) AS dup_emp, count(*) AS cnt, array_agg(id ORDER BY id) AS user_ids
FROM users
WHERE employee_id IS NOT NULL AND btrim(employee_id) <> ''
GROUP BY lower(employee_id)
HAVING count(*) > 1;

-- 0.10 Catat baseline folder & video SOP eksisting di Prod (untuk pembanding pasca migrasi)
SELECT
  (SELECT count(*) FROM barcode_folders) AS total_folders_before,
  (SELECT count(*) FROM folder_videos)   AS total_videos_before,
  (SELECT count(*) FROM users)           AS total_users_before,
  (SELECT count(*) FROM computers)       AS total_computers_before,
  (SELECT count(*) FROM scan_logs)       AS total_scan_logs_before;
```

> **Jangan lanjut ke Tahap 3** jika query `0.5` menunjukkan role tak dikenal atau query `0.7` / `0.8` / `0.9` mengembalikan baris duplikat — selesaikan dulu di Tahap 2!

---

## Tahap 1 — Stop PM2 Production & Backup Penuh (DB + Folder Video)

Jalankan di PowerShell server Production (`D:\itsp-scanner-qa`):

```powershell
# 1. Catat commit main saat ini (untuk rollback cepat jika perlu)
Set-Location D:\itsp-scanner-qa
git rev-parse HEAD

# 2. Stop layanan PM2 Production selama maintenance DB
$env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
npx pm2 stop system-qgate

# 3. Backup penuh database Production system_qgate
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
  -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> `
  -F c -f "D:\backup_prod_system_qgate_${stamp}.dump" `
  system_qgate

# 4. Backup salinan folder video SOP eksisting
robocopy "D:\itsp-scanner-qa\server\uploads" "D:\backup_prod_uploads_${stamp}" /E /R:2 /W:1 /NP /NFL /NDL /MT:8
```

---

## Tahap 2 — SQL Persiapan Pra-Migrasi (Idempotent, Jalankan Sebagai `<DB_OWNER_PROD>`)

Jalankan blok SQL ini di database **`system_qgate`** untuk memastikan prasyarat dasar `001`–`002` & kolom dasar `initDb` bersih tanpa error:

```sql
BEGIN;

-- 2.1 Normalisasi email kosong ('') -> NULL & izinkan email NULL (Migration 001)
UPDATE users SET email = NULL WHERE email IS NOT NULL AND btrim(email) = '';
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

-- 2.2 Pastikan kolom dasar users sudah tersedia (Migration 002 & initDb)
ALTER TABLE users ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50);
ALTER TABLE users ADD COLUMN IF NOT EXISTS plant VARCHAR(20) DEFAULT 'KIIC';
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
UPDATE users SET plant = 'KIIC' WHERE plant IS NULL OR btrim(plant) = '';

-- 2.3 Pastikan barcode_folders memiliki kolom plant & unique index per (plant, barcode)
--     (TIDAK mengubah atau menghapus file video/folder eksisting!)
ALTER TABLE barcode_folders ADD COLUMN IF NOT EXISTS plant VARCHAR(20) DEFAULT 'KIIC';
UPDATE barcode_folders SET plant = 'KIIC' WHERE plant IS NULL OR btrim(plant) = '';
ALTER TABLE barcode_folders DROP CONSTRAINT IF EXISTS barcode_folders_barcode_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_barcode_folders_plant_barcode
  ON barcode_folders(plant, barcode);

-- 2.4 Pastikan folder_videos mendukung media gambar/video & urutan
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS media_type VARCHAR(10) DEFAULT 'video' NOT NULL;
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS display_duration_seconds INTEGER DEFAULT 10;
ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;

COMMIT;
```

*(Opsional — hanya jika Tahap 0 menemukan masalah)*:
- Jika **0.2** menunjukkan owner tabel berbeda dengan user yang akan dipakai menjalankan migrasi (contoh: tabel dimiliki `postgres` tapi migrasi ingin dijalankan oleh `sydit`), jalankan sebagai `postgres`:
  ```sql
  -- Ganti <TARGET_OWNER> dengan user DB yang dipakai di MIGRATION_DATABASE_URL
  DO $$
  DECLARE r RECORD;
  BEGIN
    FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
      EXECUTE format('ALTER TABLE public.%I OWNER TO %I', r.tablename, '<TARGET_OWNER>');
    END LOOP;
    FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP
      EXECUTE format('ALTER SEQUENCE public.%I OWNER TO %I', r.sequencename, '<TARGET_OWNER>');
    END LOOP;
  END $$;
  ```
- Jika **0.5** menemukan `users.role` selain `'admin'` / `'operator'` (misalnya `'user'` atau `NULL`), normalisasi dulu sebelum `003`:
  ```sql
  -- Contoh: pastikan nilai role legacy hanya 'admin' atau 'operator'
  UPDATE users SET role = 'operator' WHERE role IS NULL OR lower(role) NOT IN ('admin', 'operator');
  ```

---

## Tahap 3 — Eksekusi Migrasi `003` s.d. `023` (Runner `tsx` `003`–`020` + SQL Idempoten `021`–`023`)

Gunakan runner resmi di `server/scripts/migrations/` untuk `003`–`020` karena:
- Melakukan **`dry-run` validasi** sebelum menulis ke DB.
- Memakai **`pg_advisory_xact_lock`** + transaksi atomik (`BEGIN`/`COMMIT`/`ROLLBACK`).
- Mencatat checksum resmi ke tabel **`qgate_schema_migrations`** dan bersifat **idempotent** (aman dijalankan ulang).

Setelah `003`–`020` sukses, langsung lanjutkan dengan menjalankan 3 file SQL idempoten `021`, `022`, dan `023` sebagai `<DB_OWNER_PROD>` (Langkah C di bawah).

### Peta Lengkap 21 Migrasi (`003` -> `023`)

| No | ID Migrasi | Runner Script | Perubahan Skema Utama |
| :-: | :--- | :--- | :--- |
| 003 | `003_access_foundation` | `run.ts` | Tabel `roles`, `permissions`, `role_permissions`, `menu_registry`, `role_menus`, `role_area_scopes`, `audit_logs`, kolom `users.role_id` & `users.is_active`, trigger `qgate_last_access_admin`, mapping akun legacy ke `Super Admin` / `Operator Migrasi`. |
| 004 | `004_access_administration` | `run-administration.ts` | Tabel `user_import_operations`, unique index case-insensitive `users_username_ci`, `users_email_ci`, `users_employee_ci`, aktivasi menu `role.manage`. |
| 005 | `005_irq_masters` | `run-masters.ts` | Tabel `inspection_working_areas` (seed KIIC + Customer), `inspection_shifts`, `inspection_types`, `inspection_methods`, `ng_types` (73 jenis NG), `part_variants`, `part_variant_areas`, `part_barcode_aliases`, `master_import_operations`, aktivasi menu `master`. |
| 006 | `006_irq_inspections` | `run-inspections.ts` | Sequence `inspection_receipt_seq`, tabel `inspection_batches`, `inspection_lines`, `inspection_line_defects`, `inspection_edit_requests`, izin `inspection.approve`, aktivasi `inspection.form` & `inspection.history`. |
| 007 | `007_irq_imports` | `run-imports.ts` | Tabel `irq_import_jobs`, `irq_import_staging`, `inspector_aliases`, kolom jejak impor di `inspection_batches`/`inspection_lines`, aktivasi `import.excel`. |
| 008 | `008_irq_dashboard` | `run-dashboard.ts` | Index performa dashboard (`inspection_lines_dash_idx`, `inspection_lines_cust_supp_idx`), aktivasi `inspection.dashboard`. |
| 009 | `009_irq_audit_ui` | `run-audit.ts` | Index performa audit log (`audit_logs_entity_created_idx`, `audit_logs_action_created_idx`), aktivasi `audit.log`. |
| 010 | `010_irq_operator_simplification` | `run-operator-simplification.ts` | Pemisahan plant `KIIC`/`GIIC` pada master/batch/import/audit, jadwal shift `08:00–17:00` & `20:00–05:00`, gabung `Saging` → `Sagging`, tabel `inspection_qgates` (seed QGate KIIC & GIIC), `subparts`, `part_variant_subparts`, `part_ng_types`, `inspection_line_photos`, `inspection_type_id` nullable, subnav `master.kiic/giic` & `import.excel.kiic/giic`. |
| 011 | `011_plant_gps_customer_placement` | `run-plant-placement.ts` | Kolom `plant` di `computers` & `scan_logs` (+ backfill), kolom `users.customer_working_area_id`, perluas `CHECK` plant ke `('KIIC','GIIC','CUSTOMER')`, subnav KIIC/GIIC untuk `videos`, `scan_logs`, `workstations`. |
| 012 | `012_barcode_generator_menu` | `run-barcode-menu.ts` | Mendaftarkan menu `barcodes`, `barcodes.kiic`, `barcodes.giic` (**Cetak Barcode A4**) ke `menu_registry` & `role_menus`. |
| 013 | `013_admin_qc_user_manage` | `run-admin-qc-user-manage.ts` | Memberikan izin `user.manage` & `user.import` serta menu `user.manage` ke role sistem **Admin QC**. |
| 014 | `014_defect_photos_trouble_roles` | `run-defect-trouble-roles.ts` | Tambah `inspection_line_defects.subpart_id` & `subpart_name_snapshot`, ubah unik ke `(line_id, ng_type_id, COALESCE(subpart_id,0))`, tambah `inspection_line_photos.defect_id` (foto per Detail NG maks. 3/NG), tambah `inspection_batches.client_submitted_at` (offline sync timestamp), buat tabel `trouble_registrations`, daftarkan menu `trouble.registration`, `active.users`, `api.studio`, `sop.guide`, serta seed role sistem **Leader** & **GM** (GM hanya mendapat menu `inspection.dashboard`). |
| 015 | `015_live_presence_api_studio` | `run-live-presence-api-studio.ts` | Buat tabel `user_live_sessions` (Monitor User Aktif Web/PWA/APK), `external_api_keys`, `external_api_endpoints` (seed 6 endpoint baca-saja siap pakai), dan `external_api_logs`. |
| 016 | `016_operator_migrasi_inspection_access` | `run-operator-migrasi-inspection.ts` | Memastikan seluruh akun operator lama/hasil migrasi (`Operator Migrasi`) serta `Operator` mendapat izin & menu `Input Inspeksi` (`inspection.form`) dan `Riwayat Input` (`inspection.history`). |
| 017 | `017_app_server_config` | `run-app-server-config.ts` | Buat tabel `app_runtime_config` (pengaturan URL server LAN/Internet & migrasi otomatis APK Android) + izin `server.config` & menu Super Admin `app.server_config` (`/server-config`). |
| 018 | `018_reoccurrence_temp_action_4m_cars` | `run-phase3-quality.ts` | Temp. Action dan CARS. |
| 019 | `019_inspection_replacement` | `run-inspection-replacement.ts` | Tambahkan kolom JSONB inspection_lines.replacement sebelum menjalankan API baru. Rollback down menghapus data Bagian C. |
| 020 | `020_replacement_approval_admin_qc` | `run-replacement-approval-admin-qc.ts` | Tambah indeks parsial `inspection_lines_replacement_req_idx` untuk notifikasi & antrean Form C serta berikan izin `inspection.approve` ke role sistem **Admin QC** (selain Supervisor & Super Admin). |
| 021 | `021_concurrency_indexes` | Auto-bootstrap (`ensurePhase3Bootstrap`) / SQL `021_concurrency_indexes.up.sql` | Tambah 4 composite/partial index performa tinggi untuk concurrency (`inspection_lines_part_number_batch_idx`, `inspection_batches_active_plant_date_idx`, `inspection_edit_requests_batch_status_idx`, `inspection_line_defects_ng_line_idx`). |
| 022 | `022_scrap_reports` | Auto-bootstrap (`ensurePhase3Bootstrap`) / SQL `022_scrap_reports.up.sql` | Buat tabel `scrap_reports`, index tanggal/plant/part number, grup izin CRUD + Export `scrap` (`scrap.create` untuk semua role aktif termasuk Operator dengan tanggal terkunci hari ini; `scrap.view`, `scrap.edit`, `scrap.delete`, `scrap.export` untuk selain Operator), serta menu `scrap.module` (**Laporan Scrap** `/scrap`). |
| 023 | `023_qgate_chain_foundation` | SQL `023_qgate_chain_foundation.up.sql` + Auto-bootstrap (`ensurePhase3Bootstrap`) | Fondasi Q-Gate Chain (*backward-compatible*): tabel `process_flow_templates`, `process_flow_stages`, `ng_type_origin_defaults`, `customer_delivery_logs`; kolom `part_variants.flow_template_id`, `inspection_lines.(is_first_pass, lot_no, kanban_id, do_number)`, `inspection_line_defects.(origin_area_id, origin_area_name_snapshot, disposition)`, `scrap_reports.(origin_area_id, origin_area_name_snapshot)`; seed starter template & default origin NG; grup izin CRUD+Export `qgate_chain` (`qgate_chain.view/create/edit/delete/export`) & menu `qgate_chain.module` (`/qgate-chain`, default aktif untuk seluruh role selain Operator). |

### Perintah Eksekusi di PowerShell Server Production

```powershell
# Jalankan dari checkout server terbaru (mis. D:\itsp-scanner-qa-dev\server yang sudah punya dependency tsx)
Set-Location D:\itsp-scanner-qa-dev\server

# Targetkan KHUSUS ke database Production system_qgate sebagai DB Owner
$env:MIGRATION_DATABASE_URL = "postgresql://<DB_OWNER_PROD>:<PASSWORD_OWNER>@127.0.0.1:5432/system_qgate"

# Langkah A: Wajib cek dry-run 003 & 004 terlebih dahulu
.\node_modules\.bin\tsx.cmd scripts/migrations/run.ts dry-run
.\node_modules\.bin\tsx.cmd scripts/migrations/run-administration.ts dry-run
# Pastikan:
# - 003: "unknown": []
# - 004: "ready": true

# Langkah B: Apply berurutan 003 s.d. 020 (masing-masing dry-run lalu apply)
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

# Langkah C: Apply 3 migrasi SQL idempoten terbaru (021, 022, 023) sebagai <DB_OWNER_PROD>
# Catatan: Aman dijalankan berulang kali (IF NOT EXISTS / ON CONFLICT DO NOTHING).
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

# Bersihkan env var migrasi setelah selesai
Remove-Item Env:MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
```

> **Alternatif via pgAdmin (Jika Tidak Memakai `psql.exe`):**  
> Setelah Langkah B (`003`–`020`) selesai, buka Query Tool di pgAdmin sebagai `<DB_OWNER_PROD>` pada database `system_qgate`, lalu jalankan berurutan isi 3 file berikut:
> 1. `server/scripts/migrations/021_concurrency_indexes.up.sql`
> 2. `server/scripts/migrations/022_scrap_reports.up.sql`
> 3. `server/scripts/migrations/023_qgate_chain_foundation.up.sql`
>
> **Jika Production Sudah Berada di Migrasi `020` (Upgrade Incremental dari Rilis Sebelumnya):**  
> Cukup lakukan backup Tahap 1, lalu langsung jalankan **Langkah C (`021`, `022`, `023`)** dan **Tahap 4.1 (`GRANT`)** + **Tahap 5 (Verifikasi)**. Tidak perlu mengulang `003`–`020` karena semuanya sudah tercatat di `qgate_schema_migrations`.

---

## Tahap 4 — SQL Pasca-Migrasi (GRANT, Seed GIIC Opsional, & Penataan Plant Folder Video)

Jalankan di database **`system_qgate`** sebagai `<DB_OWNER_PROD>`:

### 4.1 GRANT Akses ke User Aplikasi (WAJIB jika user di `server/.env` bukan `<DB_OWNER_PROD>`)
```sql
-- Ganti <DB_APP_USER_PROD> dengan username PostgreSQL di D:\itsp-scanner-qa\server\.env
GRANT USAGE ON SCHEMA public TO <DB_APP_USER_PROD>;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO <DB_APP_USER_PROD>;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO <DB_APP_USER_PROD>;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO <DB_APP_USER_PROD>;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO <DB_APP_USER_PROD>;
```

### 4.2 *(Opsional)* Seed 6 Area Kerja Internal GIIC (Idempotent)
Migrasi `005` hanya menanam area internal KIIC + area Customer/Supplier. Jika plant GIIC sudah beroperasi di Production, tambahkan area internal GIIC dasar berikut:

```sql
INSERT INTO inspection_working_areas (
  code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode, is_active, sort_order
)
VALUES
  ('GIIC_INC', 'GIIC Incoming Floor',          'internal', 'GIIC', 'GIIC', ARRAY['INC'], 'mapped', true, 11),
  ('GIIC_AS1', 'GIIC Assembly 1st Floor',      'internal', 'GIIC', 'GIIC', ARRAY['AS1'], 'mapped', true, 12),
  ('GIIC_AS2', 'GIIC Assy and Bulb 2nd Floor', 'internal', 'GIIC', 'GIIC', ARRAY['AS2'], 'mapped', true, 13),
  ('GIIC_PNT', 'GIIC Painting and Buffing Floor', 'internal', 'GIIC', 'GIIC', ARRAY['PNT'], 'mapped', true, 14),
  ('GIIC_INJ', 'GIIC Injection Floor',         'internal', 'GIIC', 'GIIC', ARRAY['INJ'], 'mapped', true, 15),
  ('GIIC_LGC', 'GIIC Laser Scoring Floor',     'internal', 'GIIC', 'GIIC', ARRAY['LGC'], 'mapped', true, 16)
ON CONFLICT DO NOTHING;
```

### 4.3 *(Opsional)* Penandaan Plant pada Folder Video & Workstation Eksisting
- Secara default seluruh `barcode_folders` & `computers` lama diberi `plant = 'KIIC'`.
- **TIDAK PERLU memindahkan file fisik video di `uploads/`**; jika ada folder video atau PC workstation lama yang sebenarnya berada di **GIIC (Cikarang)**, cukup perbarui kolom `plant`:
  ```sql
  -- Contoh: pindahkan workstation tertentu ke GIIC
  -- UPDATE computers SET plant = 'GIIC' WHERE computer_code IN ('PC-GIIC-01', 'PC-GIIC-02');

  -- Contoh: tandai folder video tertentu milik GIIC (file fisik di folder_path tetap utuh!)
  -- UPDATE barcode_folders SET plant = 'GIIC' WHERE barcode IN ('PART-GIIC-001');
  ```

---

## Tahap 5 — Suite SQL Verifikasi Akhir (Wajib Lolos 100% Sebelum Deploy `main`)

Jalankan seluruh query berikut di **`system_qgate`** Production dan cocokkan hasilnya dengan kolom **Ekspektasi**:

```sql
-- 5.1 Cek daftar migrasi tercatat
-- Cek 003 sampai 017, 019_inspection_replacement, dan 020_replacement_approval_admin_qc. Bootstrap 018 diverifikasi terpisah melalui tabel Phase 3, dan index concurrency 021 (server/scripts/migrations/021_concurrency_indexes.up.sql) juga dibuat otomatis secara idempoten saat startup server.
SELECT id, applied_at
FROM qgate_schema_migrations
ORDER BY id;

-- 5.2 Cek seluruh menu & subnav KIIC/GIIC aktif
-- EKSPEKTASI: semua baris is_active = true AND is_available = true (termasuk barcodes.kiic/giic)
SELECT key, parent_key, route, is_active, is_available
FROM menu_registry
ORDER BY sort_order, key;

-- 5.3 Cek seluruh user produksi punya role_id & plant valid
-- EKSPEKTASI: 0 baris dengan role_name NULL atau plant NULL
SELECT u.id, u.username, u.plant, u.is_active, r.name AS role_name
FROM users u
LEFT JOIN roles r ON r.id = u.role_id
ORDER BY u.id;

-- 5.4 Cek Super Admin terakhir aktif & trigger proteksi terpasang
-- EKSPEKTASI: minimal 1 Super Admin aktif & 1 trigger qgate_last_access_admin
SELECT u.id, u.username, r.name AS role_name, u.is_active
FROM users u
JOIN roles r ON r.id = u.role_id
WHERE r.name = 'Super Admin' AND u.is_active = true;

SELECT tgname, tgenabled
FROM pg_trigger
WHERE tgrelid = 'public.users'::regclass AND tgname = 'qgate_last_access_admin';

-- 5.5 Cek izin Admin QC sudah mencakup user.manage & user.import (TANPA role.manage)
-- EKSPEKTASI: has_user_manage = true, has_user_import = true, has_role_manage = false
SELECT
  r.name,
  bool_or(p.key = 'user.manage') AS has_user_manage,
  bool_or(p.key = 'user.import') AS has_user_import,
  bool_or(p.key = 'role.manage') AS has_role_manage
FROM roles r
JOIN role_permissions rp ON rp.role_id = r.id
JOIN permissions p ON p.id = rp.permission_id
WHERE lower(r.name) = 'admin qc'
GROUP BY r.name;

-- 5.6 Cek QGate aktif tersedia (karena QGate wajib dipilih pada Input Inspeksi)
-- EKSPEKTASI: KIIC >= 1 dan GIIC >= 1
SELECT plant, count(*) AS active_qgates
FROM inspection_qgates
WHERE is_active = true
GROUP BY plant
ORDER BY plant;

-- 5.7 Cek keutuhan data & video SOP eksisting dibanding baseline Tahap 0.10
-- EKSPEKTASI: total_folders_after = total_folders_before, total_videos_after = total_videos_before
SELECT
  (SELECT count(*) FROM barcode_folders) AS total_folders_after,
  (SELECT count(*) FROM folder_videos)   AS total_videos_after,
  (SELECT count(*) FROM users)           AS total_users_after,
  (SELECT count(*) FROM computers)       AS total_computers_after,
  (SELECT count(*) FROM scan_logs)       AS total_scan_logs_after;

-- 5.8 Cek role Leader & GM (GM wajib HANYA memiliki menu inspection.dashboard) serta preset API Studio
-- EKSPEKTASI: GM -> ARRAY['inspection.dashboard'], Leader -> mencakup 'trouble.registration', preset API >= 6
SELECT r.name AS role_name, array_agg(m.key ORDER BY m.sort_order) AS menus
FROM roles r
LEFT JOIN role_menus rm ON rm.role_id = r.id
LEFT JOIN menu_registry m ON m.key = rm.menu_key
WHERE r.name IN ('Leader', 'GM', 'Operator')
GROUP BY r.name
ORDER BY r.name;

SELECT slug, name, is_active FROM external_api_endpoints ORDER BY id;

-- 5.9 Cek tabel & template Phase 3 (018_reoccurrence_temp_action_4m_cars)
-- EKSPEKTASI: seluruh tabel ada, minimal 2 template default (release_cars & shorting_report),
-- dan role Operator TIDAK memiliki menu reoccurrence.monitor / cars.module
SELECT
  to_regclass('public.inspection_temporary_actions') IS NOT NULL AS has_temp_actions,
  to_regclass('public.inspection_temporary_action_photos') IS NOT NULL AS has_temp_photos,
  to_regclass('public.cars_templates') IS NOT NULL AS has_cars_templates,
  to_regclass('public.cars_reports') IS NOT NULL AS has_cars_reports,
  to_regclass('public.cars_report_attachments') IS NOT NULL AS has_cars_attachments,
  (SELECT count(*) FROM cars_templates WHERE is_active = true) AS active_cars_templates;

-- 5.10 Cek index concurrency (021) & modul Laporan Scrap (022)
-- EKSPEKTASI: 4 index concurrency ada, tabel scrap_reports ada, 5 izin scrap.* ada,
-- dan Operator hanya punya scrap.create (TIDAK punya scrap.view/edit/delete/export)
SELECT indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'inspection_lines_part_number_batch_idx',
    'inspection_batches_active_plant_date_idx',
    'inspection_edit_requests_batch_status_idx',
    'inspection_line_defects_ng_line_idx'
  )
ORDER BY indexname;

SELECT
  to_regclass('public.scrap_reports') IS NOT NULL AS has_scrap_reports,
  (SELECT count(*) FROM permissions WHERE permission_group = 'scrap') AS scrap_perm_count,
  (SELECT count(*) FROM menu_registry WHERE key = 'scrap.module' AND is_active AND is_available) AS scrap_menu_active;

-- 5.11 Cek fondasi Q-Gate Chain (023) & RBAC Alur Q-Gate Chain
-- EKSPEKTASI: 4 tabel chain ada, starter templates >= 5, menu qgate_chain.module aktif,
-- 5 izin qgate_chain.* aktif, dan Operator TIDAK memiliki qgate_chain.*
SELECT
  to_regclass('public.process_flow_templates') IS NOT NULL AS has_flow_templates,
  to_regclass('public.process_flow_stages') IS NOT NULL AS has_flow_stages,
  to_regclass('public.ng_type_origin_defaults') IS NOT NULL AS has_ng_origin_defaults,
  to_regclass('public.customer_delivery_logs') IS NOT NULL AS has_delivery_logs,
  (SELECT count(*) FROM process_flow_templates WHERE is_active = true) AS active_flow_templates,
  (SELECT count(*) FROM permissions WHERE permission_group = 'qgate_chain') AS qgate_chain_perm_count,
  (SELECT count(*) FROM menu_registry WHERE key = 'qgate_chain.module' AND is_active AND is_available) AS qgate_chain_menu_active;

-- Pastikan Operator TIDAK memiliki izin qgate_chain.* atau scrap.view/delete/export
SELECT r.name AS role_name, array_agg(p.key ORDER BY p.key) AS chain_and_scrap_perms
FROM roles r
JOIN role_permissions rp ON rp.role_id = r.id
JOIN permissions p ON p.id = rp.permission_id
WHERE p.permission_group IN ('scrap', 'qgate_chain')
GROUP BY r.name
ORDER BY r.name;
```

Jika **5.1 s.d. 5.11** semuanya cocok 100%, barulah lanjutkan merge `development` -> `main` dan push ke `origin/main` sesuai [`docs/merge-to-main-checklist.md`](./merge-to-main-checklist.md) Fase 4!

---

## Tahap 6 — Prosedur Rollback Darurat (Jika Terjadi Kendala Kritis)

```powershell
# 1. Stop PM2 Production
$env:PM2_HOME = "D:\itsp-scanner-qa\.pm2"
npx pm2 stop system-qgate

# 2. Restore snapshot database Production dari backup Tahap 1
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" `
  -h 127.0.0.1 -p 5432 -U <DB_OWNER_PROD> -d system_qgate `
  --clean --if-exists `
  "D:\backup_prod_system_qgate_<STAMP>.dump"

# 3. Revert merge commit di branch main dan push agar auto-deploy mengembalikan versi sebelumnya
# git checkout main
# git revert -m 1 <MERGE_COMMIT_SHA>
# git push origin main
```
