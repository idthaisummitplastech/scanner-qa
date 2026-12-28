# Product Requirements Document (PRD) — System-QGate v2.0.28

**Produk:** System-QGate (Quality Gate Barcode, Video SOP, Daily Inspection IRQ & Q-Gate Chain Analytics)  
**Cakupan Operasional:** Plant KIIC (Karawang), Plant GIIC (Cikarang), & Area Customer / Supplier  
**Platform:** Web Browser (Desktop/Mobile), PWA, dan Aplikasi Android APK (Honeywell EDA52 Native Laser)  
**Versi:** 2.0.28 (APK `versionCode 30`, Skema Database Migrasi `001`–`023`)

---

## 1. Masalah (Problem Statement)

Sebelum System-QGate diterapkan terpadu, proses Quality Control di lantai produksi menghadapi lima kendala utama:
1. **Pencatatan Inspeksi & Scrap Terfragmentasi:** Operator mencatat hasil OK/NG dan scrap di lembar kertas/Excel terpisah sehingga rawan salah tulis, duplikasi, dan terlambat dipantau manajemen.
2. **Sulit Melacak Sumber Asli Cacat (*True Origin*) & Lolos Proses (*Escape*):** Pencatatan lama hanya mengetahui *di mana NG ditemukan*, bukan *dari proses mana NG berasal* (mis. cacat Injection baru ketemu di Painting/Assembly/Customer) sehingga perhitungan NG Rate lintas proses rawan *double-counting* rework.
3. **Risiko Salah Plant & Salah Part di Lantai Produksi:** Operator antar plant (KIIC vs GIIC) atau pos berbeda berisiko menginput pada Location/Part yang salah jika tidak dikunci berbasis barcode Location, penempatan plant, dan GPS.
4. **Tindak Lanjut Masalah Kualitas Lambat & Tidak Terhubung:** Kejadian NG berulang (*Re-Occurrence >= 2x/hari*), permintaan part pengganti & surat jalan, Temporary Action, Trouble 4M, hingga CARS/Shorting Report terpisah sehingga menyulitkan audit pelanggan.
5. **Keterbatasan Perangkat Lapangan & Jaringan Pabrik:** Area pabrik memiliki titik lemah Wi-Fi; perangkat Honeywell EDA52 membutuhkan dukungan laser 2D native tanpa konflik kamera dan pembaruan APK tanpa menghapus sesi (*in-place update*).

---

## 2. Tujuan & Metrik Sukses (Goals & Success Metrics)

| No. | Tujuan Produk | Metrik Sukses Terukur |
| :-: | :--- | :--- |
| 1 | Digitalisasi 100% input inspeksi harian & scrap lintas plant | >= 95% batch inspeksi masuk via form live (Web/APK) dengan 0 kehilangan data saat Wi-Fi putus (antrean offline persisten). |
| 2 | Pengukuran kualitas end-to-end berbasis Q-Gate Chain | Tersedia otomatis 6 metrik real-time per template alur: Detection NG, True Origin Rate, Escape Rate, RTY (`1 - RTY`), Final Scrap NG Rate, dan Customer PPM. |
| 3 | Pencegahan salah plant & salah area kerja | 100% akun Operator terkunci pada penempatan plant (`KIIC`/`GIIC`/`CUSTOMER`) + validasi GPS & scan barcode Location wajib. |
| 4 | Percepatan respon masalah kualitas & penggantian part | Notifikasi real-time Re-Occurrence (>= 2x/hari), approval edit & pengganti (approver tercatat), status pengiriman + maks. 5 Surat Jalan, dan tindak lanjut Trouble 4M/CARS. |
| 5 | Keandalan tinggi saat operasional padat | API read/write < 250 ms pada beban normal, 0 DB lock berkepanjangan (`lock_timeout` + `statement_timeout` + retry deadlock + 164 index PostgreSQL), dan update APK in-place 100% tanpa uninstall. |

---

## 3. User & Persona

| Peran (Role) | Tanggung Jawab Utama | Pembatasan & Hak Khusus |
| :--- | :--- | :--- |
| **Operator** | Scan barcode Part untuk Video SOP, Input Inspeksi Harian, input Laporan Scrap, lihat riwayat pribadi | Terkunci per Plant (`KIIC`/`GIIC`/`CUSTOMER`) & GPS; Location wajib scan barcode; tanggal Laporan Scrap terkunci hari ini; boleh edit scrap & ajukan koreksi inspeksi milik sendiri <= 24 jam. |
| **Leader** | Pengawasan shift/line, memilih Location manual, menandai & mengelola Trouble Registration, memantau Dashboard & Alur Q-Gate Chain | Dapat mengelola Trouble 4M, mencatat & melihat seluruh riwayat Laporan Scrap, serta menyusun Alur Q-Gate Chain sesuai matriks role. |
| **Supervisor** | Persetujuan koreksi edit & permintaan pengganti, update status kirim & 5 Surat Jalan, Temporary Action, Re-Occurrence, CARS/Shorting, Alur Q-Gate Chain | Menerima notifikasi lonceng real-time; nama approver tercatat otomatis pada setiap persetujuan; akses pantau lintas plant KIIC & GIIC. |
| **Admin QC** | Pengelolaan Data Master KIIC/GIIC (Part, Model, Spesifik Part NG, Jenis NG, Location, Area, Alur Chain), Cetak Barcode A4, Manajemen User, Import Excel, Approval, CARS Builder | Dapat menambah/mengatur penempatan user (tanpa akses `role.manage`), menyalin master antar plant anti-duplikat, dan mengelola template Drag & Drop CARS/Shorting. |
| **GM (General Manager)** | Pemantauan eksekutif KPI kualitas, Q-Gate Chain Analytics (RTY/Scrap/PPM), Repeat NG, dan Laporan Scrap | Tampilan terfokus lintas plant tanpa gangguan menu input operasional. |
| **Super Admin** | Kontrol penuh sistem: Manajemen Role (Matriks CRUD+Export), Audit Log, Monitor User Aktif, API Studio Read-Only, Server & APK Config, Portal Unduh SOP | Satu-satunya peran yang dapat mengunduh SOP, mengubah hak akses role, mengelola API Key eksternal, dan memindahkan URL server semua APK. |

---

## 4. User Stories & Acceptance Criteria

### US-01: Input Inspeksi Harian, Dual Location & Mode Offline
**Story:** Sebagai Operator, saya ingin memindai barcode Location & Part Number lalu mencatat jumlah OK/NG, Area Asal NG, Disposisi, checklist pengganti, dan foto bukti secara cepat bahkan saat Wi-Fi putus, agar data inspeksi harian lengkap dan akurat.
- **Given** Operator login pada akun penempatan `KIIC`, **When** memindai barcode Location `KIIC`, **Then** Area Kerja terisi otomatis, daftar Part tersaring khusus `KIIC`, dan tanggal/shift dihitung otomatis dalam zona WIB (08:00–07:59 = 1 hari kerja).
- **Given** Operator memilih Jenis NG pada Detail NG, **When** `ng_type_origin_defaults` tersedia, **Then** kolom `Area Asal NG (Origin Area)` otomatis terisi nilai default (tetap bisa diubah manual), dapat memilih `Disposisi NG` (`REWORK`/`SCRAP`/`SORTING`/`CONCESSION`), menandai checkbox pengganti (`Ganti Part Utama` / `Spesifik Part NG` + Qty), dan mengunggah maks. 3 foto (terkompres <= 1 MB).
- **Given** koneksi jaringan terputus saat klik Kirim, **When** data disimpan ke antrean offline, **Then** payload & foto tetap aman di perangkat dan tersinkronisasi otomatis saat jaringan kembali dengan timestamp & shift asli.

### US-02: Alur Q-Gate Chain (Drag-and-Drop) & Analitik End-to-End
**Story:** Sebagai Admin QC / Supervisor / Leader, saya ingin menyusun urutan proses Area Kerja secara drag-and-drop (mendukung jalur paralel) dan melihat analitik Detection, True Origin, Escape, RTY, Final Scrap, dan Customer PPM di Dashboard, agar sumber cacat hulu terlihat jelas tanpa double-counting.
- **Given** pengguna non-Operator membuka `/qgate-chain` atau tab `Alur Q-Gate (Chain)` di Data Master, **When** menyeret Area Kerja antar tahap dan menyimpan template, **Then** diagram pratinjau langsung terbarui dan tersimpan ke `process_flow_templates` & `process_flow_stages`.
- **Given** pengguna membuka `/inspection-dashboard`, **When** memilih filter Plant, Tanggal, Model/Part, Sumber Data, Kategori Check, Jenis NG, atau Template Alur, **Then** panel Q-Gate Chain menghitung ulang Detection NG, True Origin, Escape, RTY, Final Scrap NG Rate, dan Cross-Tab Matrix secara konsisten (termasuk fallback ke Area template jika belum ada Part yang di-assign).

### US-03: Persetujuan Pengganti Part & Upload Maks. 5 Surat Jalan
**Story:** Sebagai Supervisor / Admin QC, saya ingin menerima notifikasi permintaan part pengganti, mengedit/menyetujui jumlah yang dikirim (dengan nama approver tercatat), mengubah status pengiriman, dan mengunggah hingga 5 Surat Jalan, agar pengiriman part pengganti teraudit penuh.
- **Given** Operator menandai checklist pengganti pada Detail NG, **When** batch terkirim, **Then** notifikasi lonceng muncul untuk Supervisor, Admin QC, dan Super Admin dengan status awal `Belum Dikirim`.
- **Given** Supervisor/Admin QC membuka riwayat, **When** menyetujui & mengubah status menjadi `Sudah Dikirim` serta mengunggah PDF/foto Surat Jalan (maks. 5 file), **Then** nama approver, waktu persetujuan, dan lampiran tersimpan dan dapat diunduh ulang.

### US-04: Laporan Scrap & Pengendalian Tanggal Berbasis Peran
**Story:** Sebagai Operator & Staff QC, saya ingin mencatat Laporan Scrap lewat pencarian Part Number (SearchableSelect) dan opsional Area Asal Scrap, agar jumlah scrap tercatat rapi dan terhubung ke Final Scrap NG Rate.
- **Given** Operator membuka `/scrap`, **When** membuat laporan baru, **Then** tanggal terkunci otomatis hari ini (WIB), Operator hanya melihat riwayat pribadinya dan hanya dapat mengedit dalam 24 jam tanpa hapus/export.
- **Given** non-Operator dengan izin `scrap.*` membuka `/scrap`, **When** memfilter tanggal/plant/pencarian, **Then** dapat menyesuaikan tanggal laporan, melihat semua riwayat, mengedit/menghapus, dan mengekspor Excel lengkap dengan kolom `Area Asal (Origin)`.

### US-05: Manajemen Master Data (Termasuk Filter Model) & RBAC CRUD+Export
**Story:** Sebagai Admin QC & Super Admin, saya ingin memfilter Part Master berdasarkan Model, menyalin master antar plant tanpa duplikat, mencetak label Barcode/QR A4, dan mengatur matriks hak akses CRUD+Export per grup role.
- **Given** Admin QC membuka `/master/kiic`, **When** memilih salah satu Model pada dropdown searchable `Semua Model`, **Then** daftar Part tersaring presisi sesuai Model dan tersedia tombol `Reset` 1-klik.
- **Given** Super Admin membuka `/roles`, **When** mengatur matriks `C | R | U | D | Export` pada grup modul (termasuk `qgate_chain` & `scrap`), **Then** hak akses API dan visibilitas menu langsung mengikuti matriks tersebut.

---

## 5. Scope & Non-Goals

### In-Scope (Tersedia di v2.0.28)
- Scanner Mode & Video SOP Otomatis (`/scan`, `/videos/kiic`, `/videos/giic`) + Workstations (`/computers`).
- Input Inspeksi Harian, Riwayat, Approval Edit, Permintaan Pengganti + 5 Surat Jalan, Temporary Action multi-part (`/inspections/new`, `/inspections`).
- Q-Gate Chain Builder & Default Origin Mapping (`/qgate-chain`) + Dashboard Inspeksi & Q-Gate Chain Analytics + Export Excel (`/inspection-dashboard`).
- Re-Occurrence Problem Monitor (`/reoccurrence`), Trouble Registration 4M (`/trouble-registration`), CARS & Shorting Report Template Builder (`/cars`), Laporan Scrap (`/scrap`).
- Data Master KIIC/GIIC + Filter Model + Salin Antar Plant + Cetak Barcode A4 (`/master`, `/barcodes`), Import Excel Historis (`/imports`).
- Administrasi: Manajemen User & Penempatan Drag-and-Drop (`/users`), Manajemen Role CRUD+Export (`/roles`), Audit Log (`/audit`), Monitor User Aktif (`/active-users`), API Studio Read-Only (`/api-studio`), Server & APK Config (`/server-config`), Unduh APK (`/download-app`), Portal SOP PDF/MD (`/sop`).

### Non-Goals (Di Luar Ruang Lingkup Saat Ini)
- Tidak melakukan penulisan/sinkronisasi balik (*write-back*) ke ERP/SAP produksi (integrasi pihak ketiga melalui **API Studio Read-Only**).
- Tidak mengelola transaksi akuntansi biaya scrap, payroll, atau manajemen inventori gudang/MRP.
- Tidak menyediakan pengubahan URL server APK sebelum login (demi keamanan perangkat lapangan).

---

## 6. Kebutuhan Non-Fungsional (NFR)

- **Keamanan:** JWT + bcryptjs + opsional TOTP MFA, Helmet security headers, CORS strict, Rate Limiter, signed URL untuk foto bukti, SQL Read-Only enforcement pada API Studio, proteksi trigger `qgate_last_access_admin` mencegah penghapusan Super Admin terakhir.
- **Performa & Concurrency:** PostgreSQL Connection Pool terkonfigurasi, `statement_timeout`, `lock_timeout`, deadlock retry otomatis, I/O file async, dan 164 index (termasuk 4 index concurrency migrasi `021`).
- **Reliabilitas Lapangan:** PWA Service Worker dengan auto-update banner, cache master offline (`offlineMasterCache`), dan antrean sinkronisasi batch offline.
- **Standar Android APK:** `applicationId = com.qgate.inspection` permanen, `versionCode` selalu naik (`+1`), signing keystore konsisten (SHA-256 identik untuk *in-place update* tanpa uninstall), jembatan native laser Honeywell EDA52 (`QGateHoneywell`).
- **Aksesibilitas & UI:** Mendukung Mode Terang & Mode Gelap ber kontras tinggi (WCAG AA), layout responsif Desktop/Mobile/Honeywell EDA52, dan dukungan navigasi keyboard.

---

## 7. Asumsi & Risiko

- **Asumsi:** Infrastruktur server Production menjalankan Windows Server + IIS Reverse Proxy + PM2 + PostgreSQL 18 dengan folder media lokal yang ter-backup berkala.
- **Risiko 1 — Migrasi Production Manual:** Workflow deploy produksi (`deploy-pm2-windows.yml`) tidak menjalankan migrasi `003`–`020` otomatis. *Mitigasi:* Panduan terstruktur `docs/prod-sql-migration-guide.md` (`001`–`023`) dan `docs/merge-to-main-checklist.md` wajib dijalankan sebelum merge ke `main`.
- **Risiko 2 — Data Historis Lama Tanpa `origin_area_id`:** Data pra-`023` belum memiliki area asal cacat. *Mitigasi:* Ditampilkan terpisah & transparan pada baris **`Belum Dipetakan (Legacy)`** sehingga tidak mendistorsi True Origin Rate area baru.
- **Risiko 3 — Konsistensi Keystore APK Lintas Mesin:** Mengganti keystore akan memaksa 1x uninstall di perangkat Android. *Mitigasi:* Dokumentasi keystore permanen & verifikasi SHA-256 pada setiap build APK.
