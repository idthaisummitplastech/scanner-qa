# Arsitektur Alur Sistem & Database — System-QGate v2.0.28

Dokumen ini memetakan **User Flow**, **Data Flow**, **Q-Gate Chain Analytics**, **State Machine**, **ERD Database lengkap (51 tabel, 86 Foreign Keys, 164 Indexes)**, serta **Kontrak API Utama** dari System-QGate.

> **Versi Visual Siap Presentasi:**
> - PDF Presentasi 14 Halaman: [`docs/System-QGate-PRD-Flow-Database.pdf`](./System-QGate-PRD-Flow-Database.pdf)
> - PowerPoint 14 Slide (16:9): [`docs/System-QGate-PRD-Flow-Database.pptx`](./System-QGate-PRD-Flow-Database.pptx)
> - 6 Diagram Resolusi Tinggi (PNG): folder [`docs/diagrams/`](./diagrams/)

---

## 1. User Flow Operasional End-to-End

```mermaid
flowchart LR
    A[Login NIK/Username + MFA] --> B{Cek Role & Plant}
    B -->|Operator| C[Scan Barcode Location + Validasi GPS/Plant]
    B -->|Leader / Staff| D[Pilih / Scan Location & Area Kerja]
    C --> E[Scan / Pilih Part Number sesuai Plant]
    D --> E
    E --> F[Input OK/NG, Detail NG, Origin Area, Disposisi, Checklist Pengganti & 3 Foto]
    F --> G{Koneksi Online?}
    G -->|Ya| H[POST /api/inspections -> ACID PostgreSQL]
    G -->|Offline| I[Simpan Antrean Offline + Timestamp Asli]
    I -.->|Jaringan Pulih| H
    H --> J[Riwayat Input & Notifikasi Lonceng]
    J --> K[Approval Edit 24h & Pengganti + 5 Surat Jalan]
    J --> L[Re-Occurrence >= 2x/hari -> Temporary Action -> Trouble 4M -> CARS]
    H --> M[Dashboard Inspeksi & Q-Gate Chain Analytics + Export Excel]
```

### Jalur Gagal & Perlindungan Sistem
- **Operator Salah Plant / GPS Tidak Cocok:** Request ditolak (`403`) dengan pesan lokasi plant tidak sesuai penempatan akun (pengecualian akun `CUSTOMER`).
- **Offline / Wi-Fi Putus:** Form tidak kehilangan data; batch & foto disimpan di local storage/IndexedDB dan otomatis disinkronkan saat koneksi kembali menggunakan `operation_id` (UUID idempoten anti-dobel).
- **Batas Edit Operator > 24 Jam:** Operator diblokir mengedit langsung Laporan Scrap atau mengajukan edit tanpa persetujuan; diarahkan ke Supervisor / Admin QC.

---

## 2. Data Flow & Modul Kode Terlibat

```mermaid
flowchart TB
    UI[Client React + Vite + PWA + Capacitor APK\nInspectionForm / QGateChainPanel / ProcessFlowBuilder / ScrapPage / MasterData]
    API[Express 5 API Layer\nauth.ts · rateLimit · multer · validation.ts]
    SVC[Service & Analytics Layer\ninspections.ts · chainAnalytics.ts · flowTemplates.ts · dashboard.ts · reoccurrence.ts · masters.ts]
    DB[(PostgreSQL 18\n51 Tabel · 86 FK · 164 Index\nPool + lock_timeout + Deadlock Retry)]
    FS[(Local Upload Storage\nuploads/videos · inspection-photos · replacement-docs · cars)]

    UI -->|HTTPS JSON / Multipart| API
    API -->|JWT + RBAC Check| SVC
    SVC -->|ACID BEGIN/COMMIT| DB
    SVC -->|Async FS Write/Read| FS
    DB -->|Snapshots & Aggregates| SVC
    SVC -->|JSON / ExcelJS / Signed Photo URL| UI
```

---

## 3. State Machine Transisi Penting

### 3.1 Pengajuan Edit Inspeksi (`inspection_edit_requests.status`)
```mermaid
stateDiagram-v2
    [*] --> pending: Operator ajukan koreksi (<= 24h)
    pending --> approved: Supervisor / Admin QC / Super Admin Setujui (update batch + audit)
    pending --> rejected: Supervisor / Admin QC / Super Admin Tolak (dengan alasan)
    approved --> [*]
    rejected --> [*]
```

### 3.2 Permintaan Part Pengganti & Pengiriman (`inspection_lines.replacement` JSONB)
```mermaid
stateDiagram-v2
    [*] --> requested_belum_dikirim: Operator centang pengganti & Qty
    requested_belum_dikirim --> approved_belum_dikirim: SPV / Admin QC / Super Admin Approve (catat approver)
    approved_belum_dikirim --> sudah_dikirim: Update status + upload 1..5 Surat Jalan
    requested_belum_dikirim --> sudah_dikirim: Approval + Kirim + Surat Jalan
    sudah_dikirim --> [*]
```

### 3.3 Tindak Lanjut Masalah Kualitas (`trouble_registrations.status`)
```mermaid
stateDiagram-v2
    [*] --> open: Ditandai dari Riwayat / Alert Re-Occurrence
    open --> in_progress: Isi 4M, Containment (+24H), Temp Action
    in_progress --> monitoring: CARS Return (+3D), Adoption, Yokotenkai, Effectiveness 3 Bln
    monitoring --> closed: Verifikasi selesai
    closed --> [*]
```

---

## 4. Peta Database Lengkap (51 Tabel · 86 FK · 164 Indexes)

Seluruh 51 tabel PostgreSQL terbagi dalam **5 Domain Utama**:

| Domain | Jumlah Tabel | Daftar Tabel Aktual |
| :--- | :-: | :--- |
| **1. Access Control & RBAC** | 8 | `users`, `roles`, `permissions`, `role_permissions`, `menu_registry`, `role_menus`, `role_area_scopes`, `user_import_operations` |
| **2. Workstation, Video SOP & Master Data + Q-Gate Chain** | 19 | `computers`, `barcode_folders`, `folder_videos`, `scan_logs`, `inspection_working_areas`, `inspection_qgates`, `inspection_shifts`, `inspection_types`, `inspection_methods`, `ng_types`, `subparts`, `part_variants`, `part_variant_areas`, `part_variant_subparts`, `part_ng_types`, `part_barcode_aliases`, `process_flow_templates`, `process_flow_stages`, `ng_type_origin_defaults`, `master_import_operations` |
| **3. Transaksi Inspeksi Harian, Scrap, Delivery & Import** | 9 | `inspection_batches`, `inspection_lines`, `inspection_line_defects`, `inspection_line_photos`, `inspection_edit_requests`, `scrap_reports`, `customer_delivery_logs`, `irq_import_jobs`, `irq_import_staging`, `inspector_aliases` |
| **4. Quality Actions (Temp Action, Trouble 4M, CARS)** | 6 | `inspection_temporary_actions`, `inspection_temporary_action_photos`, `trouble_registrations`, `cars_templates`, `cars_reports`, `cars_report_attachments` |
| **5. Governance, Telemetry, API Studio & Runtime** | 7 | `audit_logs`, `user_live_sessions`, `external_api_endpoints`, `external_api_keys`, `external_api_logs`, `app_runtime_config`, `qgate_schema_migrations` |

*(Total tepat 51 tabel aktif — lihat diagram ERD vektor rinci pada `docs/diagrams/04-erd-rbac-master-chain.png` dan `docs/diagrams/05-erd-inspection-quality-ops.png`).*

### ERD Inti Transaksi & Q-Gate Chain (Mermaid)

```mermaid
erDiagram
    process_flow_templates ||--o{ process_flow_stages : contains
    inspection_working_areas ||--o{ process_flow_stages : assigned_to
    process_flow_templates ||--o{ part_variants : routes
    ng_types ||--o{ ng_type_origin_defaults : default_origin
    inspection_working_areas ||--o{ ng_type_origin_defaults : origin_area

    inspection_working_areas ||--o{ inspection_qgates : has_gate
    inspection_working_areas ||--o{ inspection_batches : detected_at
    inspection_batches ||--o{ inspection_lines : has_lines
    part_variants ||--o{ inspection_lines : inspected_part
    inspection_lines ||--o{ inspection_line_defects : has_defects
    ng_types ||--o{ inspection_line_defects : defect_type
    inspection_working_areas ||--o{ inspection_line_defects : origin_area
    inspection_line_defects ||--o{ inspection_line_photos : evidence_photos
    inspection_batches ||--o{ inspection_edit_requests : edit_requests
    inspection_batches ||--o{ inspection_temporary_actions : temp_actions
    inspection_batches ||--o{ trouble_registrations : trouble_case
    trouble_registrations ||--o{ cars_reports : cars_docs
    part_variants ||--o{ scrap_reports : scrap_part
    part_variants ||--o{ customer_delivery_logs : delivery_part
```

### Index Kritis Concurrency & Integritas
- **Idempotensi:** `inspection_batches.operation_id` (UUID unik anti-duplikasi retry/offline), `qgate_schema_migrations.id`.
- **Unik Case-Insensitive:** `users_username_ci`, `users_email_ci`, `users_employee_ci`, `idx_barcode_folders_plant_barcode`, `process_flow_templates_plant_code_ci`.
- **Performa & Anti-Lock (Migrasi `021`):**
  - `inspection_lines_part_number_batch_idx (part_number, batch_id)`
  - `inspection_batches_active_plant_date_idx (plant, working_date DESC, id DESC) WHERE status = 'active'`
  - `inspection_edit_requests_batch_status_idx (batch_id, status)`
  - `inspection_line_defects_ng_line_idx (ng_type_id, line_id)`
  - `inspection_lines_replacement_req_idx` (partial index antrean Form C/pengganti)
  - `inspection_line_defects_origin_area_idx` & `scrap_reports_origin_area_idx` (analitik Q-Gate Chain).

---

## 5. Ringkasan Kontrak API Utama

| Prefix Endpoint | Method Utama | Fungsi & Hak Akses |
| :--- | :--- | :--- |
| `/api/auth` | `POST /login`, `POST /mfa/*`, `GET /me` | Autentikasi JWT, MFA TOTP, refresh profil & menu RBAC. |
| `/api/master` | `GET/POST/PUT/DELETE` `/parts`, `/areas`, `/qgates`, `/subparts`, `/ng-types`, `/copy-to-plant` | CRUD Data Master KIIC/GIIC (termasuk filter `model`), salin antar plant, import Excel (`master.manage`). |
| `/api/qgate-chain` | `GET/POST/PUT/DELETE` `/flow-templates`, `POST /assign-parts`, `GET/PUT /ng-origin-defaults`, `GET /parts` | Pengaturan Alur Q-Gate Chain drag-and-drop & default Origin Area (`qgate_chain.*`, non-Operator). |
| `/api/inspections` | `GET/POST/PUT/DELETE`, `POST /:id/edit-requests`, `POST /replacement-docs` | Input batch inspeksi idempoten, foto bukti, approval edit, approval & status pengiriman pengganti + 5 Surat Jalan. |
| `/api/inspection-dashboard` | `GET /summary`, `/records`, `/chain`, `/export`, `GET/POST/DELETE /customer-delivery` | KPI Dashboard, Q-Gate Chain Analytics (RTY/Scrap/PPM/Cross-Tab), Repeat NG, Delivery logs, Export Excel 3 sheet. |
| `/api/scrap` | `GET/POST/PUT/DELETE`, `GET /parts`, `/areas`, `/export` | Modul Laporan Scrap (Operator: tanggal hari ini & edit 24h milik sendiri; non-Operator: CRUD + Export). |
| `/api/reoccurrence`, `/api/temp-actions`, `/api/troubles`, `/api/cars` | `GET/POST/PUT/DELETE` + upload attachment | Alert Re-Occurrence, Temporary Action multi-part, Trouble 4M, CARS & Shorting Template Builder. |
| `/api/roles`, `/api/users`, `/api/audit` | `GET/POST/PUT/DELETE`, `POST /import` | Matriks CRUD+Export Role, Manajemen User & penempatan plant, Audit Log JSONB. |
| `/api/presence`, `/api/api-studio`, `/api/app-config`, `/api/sop`, `/api/apk` | `GET/POST/PUT` | Monitor user aktif real-time, Query Builder API Read-Only, sinkronisasi URL APK, unduh SOP & APK. |
