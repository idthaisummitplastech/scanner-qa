# Alur & Skema Penyederhanaan Form Inspeksi QGate (KIIC / GIIC)

Dokumen ini merangkum alur pengguna, alur data, ERD tambahan (migrasi `010_irq_operator_simplification`), dan kontrak API untuk pembaruan form inspeksi operator, klasifikasi Area -> Part -> Subpart -> NG Type, foto `SME Check`, pemisahan plant `KIIC`/`GIIC`, serta notifikasi Supervisor.

## 1. User Flow (Operator PDT Honeywell EDA52 & Supervisor)

```mermaid
flowchart TD
    A["Operator Buka Input Inspeksi (/inspections/new)"] --> B["Deteksi Lokasi Plant (GPS Karawang=KIIC / Cikarang=GIIC, fallback profil/manual)"]
    B --> C["Auto-isi Tanggal Kerja (disabled) & Shift (WIB 08-20 Day / 20-08 Night, <08:00 = Hari Kemarin)"]
    C --> D{"Sudah Ada Area Kerja Tersimpan?"}
    D -- "Belum" --> E["Scan Barcode Area Kerja (atau pilih fallback)"]
    D -- "Sudah (Sticky)" --> F["Gunakan Area Kerja Aktif (scan area lain untuk pindah)"]
    E --> F
    F --> G["Pilih QGate (QGate 1..N / QGate A..Z)"]
    G --> H["Pilih Part (Quick-pick Part tersering di Area, Search, atau Scan Barcode)"]
    H --> I["Pilih Subpart (terklasifikasi per Part)"]
    I --> J{"Cara Pemeriksaan = SME Check?"}
    J -- "Ya" --> K["Upload Foto (1-3 foto, maks 1 MB/foto, kompres otomatis jika >1 MB)"]
    J -- "Tidak (100% / Sampling)" --> L["Isi Total OK, Total NG, Repair OK, Detail NG (grup per Part) + Opsional 0-3 Foto"]
    K --> M["Kirim Data Inspeksi (UUID idempotent)"]
    L --> M
    M --> N["Operator Ajukan Edit (<=24 jam)"]
    N --> O["Icon Notifikasi Bell di Navbar Supervisor"]
    O --> P["Supervisor Review (Setujui / Tolak) di Antrean Approval"]
```

## 2. Data Flow & Integrasi Folder Video

```mermaid
flowchart LR
    M1["Tambah / Edit / Import Master Part (KIIC/GIIC)"] --> M2["part_variants (plant, part_number, ...)"]
    M1 --> M3["ensureBarcodeFolderForPart()"]
    M3 --> M4["barcode_folders + uploads/<PLANT>/<PART_NUMBER>/"]
    I1["POST /api/inspections (JSON / multipart photo)"] --> I2["shiftSchedule (WIB auto date & shift)"]
    I2 --> I3["validation + file-type magic bytes check (<=1MB, <=3 foto)"]
    I3 --> I4["inspection_batches + inspection_lines + inspection_line_photos"]
```

## 3. Perubahan Skema (Migrasi `010_irq_operator_simplification`)

```mermaid
erDiagram
    part_variants {
        int id PK
        text part_number
        varchar plant "KIIC | GIIC"
    }
    inspection_qgates {
        int id PK
        varchar code
        varchar name
        varchar plant "KIIC | GIIC"
        int working_area_id FK
    }
    subparts {
        int id PK
        varchar code
        varchar name
        varchar plant "KIIC | GIIC"
    }
    part_variant_subparts {
        int part_variant_id PK,FK
        int subpart_id PK,FK
    }
    part_ng_types {
        int part_variant_id PK,FK
        int ng_type_id PK,FK
    }
    inspection_batches {
        int id PK
        varchar plant "KIIC | GIIC"
        int qgate_id FK
        text qgate_name_snapshot
        int inspection_type_id "NULLABLE"
    }
    inspection_lines {
        int id PK
        int subpart_id FK
        text subpart_name_snapshot
    }
    inspection_line_photos {
        int id PK
        int batch_id FK
        int line_id FK
        int photo_order "1..3"
        int file_size "<= 1048576"
        text storage_path
    }
    part_variants ||--o{ part_variant_subparts : has
    subparts ||--o{ part_variant_subparts : linked
    part_variants ||--o{ part_ng_types : classifies
    ng_types ||--o{ part_ng_types : used_by
    inspection_qgates ||--o{ inspection_batches : at_gate
    inspection_batches ||--o{ inspection_lines : contains
    inspection_lines ||--o{ inspection_line_photos : attaches
```

## 4. State Pengajuan Edit & Notifikasi Supervisor

```mermaid
stateDiagram-v2
    [*] --> pending : Operator ajukan edit (<=24 jam)
    pending --> approved : Supervisor setujui (update batch + audit)
    pending --> rejected : Supervisor tolak (alasan >=5 char)
    pending --> cancelled : Supervisor edit langsung / soft delete batch
```

## 5. Kontrak API Utama (Baru / Diperbarui)

| Endpoint | Method | Keterangan | Error Utama |
| --- | --- | --- | --- |
| `/api/irq/options` | `GET` | Mengembalikan `working_areas`, `shifts`, `qgates`, `methods`, `ng_types` (+ `mapped_part_ids`), `auto_context` (`working_date`, `shift_id`, `shift_code`), filter opsional `?plant=KIIC\|GIIC` | `401`, `403` |
| `/api/irq/areas/resolve-barcode` | `GET` | Resolve barcode area kerja (`?barcode=...`) sesuai scope role | `400`, `403`, `404` |
| `/api/irq/parts/search` | `GET` | Pencarian part per area diurutkan berdasarkan frekuensi pemakaian (`usage_count DESC`), menyertakan `subparts` & `ng_type_ids` | `400`, `403` |
| `/api/irq/parts/resolve-barcode` | `GET` | Resolve barcode part, menyertakan `subparts` & `ng_type_ids` | `400`, `403` |
| `/api/master/qgates`, `/api/master/subparts` | `GET/POST/PUT` | CRUD master QGate & Subpart + relasi `part_variant_ids` | `400`, `404`, `409` |
| `/api/inspections` | `POST` | Mendukung JSON & `multipart/form-data` (`payload` + `photos_<idx>`), `auto_schedule`, `qgate_id`, `subpart_id`, mode foto `SME Check` | `400` (fieldErrors), `403`, `409` |
| `/api/inspections/notifications` | `GET` | Jumlah & daftar ringkas `pending` edit request untuk icon notif Supervisor (filter `plant` & area scope) | `401`, `403` |
| `/api/inspections/photos/:id` | `GET` | Unduh/tampil foto inspeksi dengan verifikasi token HMAC atau sesi + area scope | `403`, `404` |
| `/api/inspections`, `/api/inspection-dashboard/*`, `/api/audit-logs`, `/api/master/*`, `/api/imports/*` | `GET` | Mendukung filter `?plant=KIIC\|GIIC` | `400`, `403` |
