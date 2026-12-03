# Scanner QA (System-QGate)

> **Sistem Inspeksi Quality Gate & Pemantauan Barcode Video**  
> Aplikasi otomatisasi pemindaian barcode komponen/part dan pemutaran video SOP instruksi kerja di stasiun komputer/workstation produksi.

---

## 🚀 Fitur Utama

- **Public Barcode Scanner (Webcam & Scanner USB):**
  - Pemindaian barcode kamera otomatis dengan `html5-qrcode`.
  - Dukungan scanner hardware USB (deteksi Enter / keystroke cepat).
  - Pengecekan otomatis ke database: Status **MATCH** (video SOP langsung diputar berulang / loop fullscreen) atau **NOT FOUND** (suara alert & pesan peringatan).
- **Video Management & Barcode Mapping:**
  - Pengelompokan video berdasarkan kode barcode part / komponen.
  - Upload multi-video per barcode dengan pratinjau langsung.
- **Log Pemindaian & Pelaporan Kualitas:**
  - Riwayat lengkap scan per stasiun komputer, waktu, barcode, dan status.
  - Filter pencarian berdasarkan tanggal, stasiun, barcode, dan status.
  - **Ekspor Excel (.xlsx)** otomatis terpisah per-Sheet untuk setiap stasiun komputer.
  - **Ekspor Dokumen PDF (.pdf)** langsung terformat rapi.
- **Manajemen Stasiun Komputer & Pengguna:**
  - Pendaftaran stasiun workstation (Kode Komputer PK, IP, dan lokasi line).
  - Manajemen akun operator & admin dengan dukungan 2FA / MFA.
- **Modul Inspeksi Kualitas (IRQ) & RBAC Dinamis (Tahap 2–8):**
  - **Manajemen Role & Scope Area (`/roles`):** Pengaturan role, hak akses granular, menu sidebar dinamis, dan batas area kerja (`role_area_scopes`).
  - **Data Master & Import Master (`/master`):** Pengelolaan Area Kerja, Shift, Jenis Inspeksi, Metode Cek, Jenis NG, Part Master + barcode aliases, serta dry-run & commit template Excel.
  - **Form Input & Riwayat Inspeksi (`/inspections/new`, `/inspections`):** Validasi NG ketat (`Σ rincian NG = Total NG`), idempotensi `operation_id`, pengajuan edit 24 jam Operator ke **Antrean Approval Supervisor**, Soft Delete wajib alasan (`status = 'deleted'`), serta fitur Restore & kontrol penuh Super Admin.
  - **Import Riwayat Excel & Rekonsiliasi (`/imports`):** Mendukung format *Record IRQ* & *Form Responses Wide*, penanda anomali historis (`historical_anomaly_flag`), pencegahan duplikasi baris, serta **Rekonsiliasi Nama Inspector** menuju tabel `users` existing.
  - **Dashboard Inspeksi (`/inspection-dashboard`):** 8 KPI kualitas, tren NG Rate, Pareto Jenis NG, breakdown Area/Shift/Inspector/Customer/Supplier, drilldown tabel, dan ekspor `.xlsx` berproteksi formula injection.
  - **Audit Log UI (`/audit`):** Pemantauan jejak aktivitas sistem berpaginasi beserta diff Before/After.

---

## 🛠️ Arsitektur & Teknologi

- **Backend:** Node.js, Express, TypeScript, PostgreSQL (`pg`), ExcelJS, JWT, Bcrypt.
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, jsPDF & AutoTable, HTML5-QRCode.
- **Database:** PostgreSQL (Database: `system_qgate`).

---

## 📦 Panduan Instalasi & Menjalankan

### 1. Prasyarat

- Node.js (v18 ke atas)
- PostgreSQL Server

### 2. Konfigurasi Database

Buat database PostgreSQL baru dengan nama `system_qgate`:

```sql
CREATE DATABASE system_qgate;
```

Salin file lingkungan:

```bash
cp server/.env.example server/.env
```

Sesuaikan konfigurasi koneksi `DATABASE_URL` di dalam `server/.env`.

#### Variabel Lingkungan Server (`server/.env`):
- `PORT`: Port server backend (default: 5001).
- `CORS_ORIGIN`: Whitelist origin domain/IP yang diizinkan untuk CORS (pisahkan koma jika lebih dari satu, contoh: `http://localhost:3010,http://localhost:5001,http://192.168.X.XX:3010`).
- `DATABASE_URL`: URI koneksi PostgreSQL (contoh: `postgresql://user:password@localhost:5432/system_qgate`).
- `JWT_SECRET`: Secret key JWT untuk otentikasi sesi admin/operator.
- `UPLOAD_DIR`: Path folder penyimpanan upload media/video (default: `./uploads`).
- `TRUST_PROXY`: Konfigurasi reverse proxy (`false` / `true` / jumlah hop proxy). **PENTING:** Rate limiter dan deteksi workstation berbasis IP client. Jika server berada di belakang reverse proxy (Nginx, Traefik, Docker reverse proxy, dll.) dan `TRUST_PROXY` tidak diaktifkan, seluruh stasiun workstation akan terdeteksi berasal dari IP reverse proxy yang sama dan akan **berbagi satu kuota rate limit**, sehingga berisiko memicu HTTP 429 atau kesalahan deteksi stasiun. Pastikan menyetel `TRUST_PROXY=true` (atau `1`) di `.env` jika menggunakan reverse proxy.

### 3. Instalasi Dependensi

```bash
# Root & Concurrently
npm install

# Server
cd server && npm install && cd ..

# Client
cd client && npm install && cd ..
```

### 4. Migrasi Database Berversi (Urutan Wajib Sebelum Menjalankan Server)

Jalankan skrip migrasi secara berurutan dengan variabel `MIGRATION_DATABASE_URL` (atau mode `dry-run` terlebih dahulu sebelum `apply`):

```bash
cd server
npm run access:migrate -- dry-run && npm run access:migrate -- apply
npm run access:administration:migrate -- dry-run && npm run access:administration:migrate -- apply
npm run irq:masters:migrate -- dry-run && npm run irq:masters:migrate -- apply
npm run irq:inspections:migrate -- dry-run && npm run irq:inspections:migrate -- apply
npm run irq:imports:migrate -- dry-run && npm run irq:imports:migrate -- apply
npm run irq:dashboard:migrate -- dry-run && npm run irq:dashboard:migrate -- apply
npm run irq:audit:migrate -- dry-run && npm run irq:audit:migrate -- apply
```

### 5. Menjalankan Aplikasi (Development)

Cukup jalankan file batch:

```bash
start.bat
```

Atau melalui terminal:

```bash
npm run dev
```

- **Frontend Client:** `http://localhost:5173`
- **Backend API:** `http://localhost:5001`

---

## 🏭 Deployment di Belakang IIS (Produksi)

Untuk panduan lengkap deployment di belakang IIS sebagai reverse proxy, lihat [docs/deploy-iis.md](docs/deploy-iis.md).

**Ringkasan:**
- IIS berjalan di port **3010** (akses operator), reverse proxy ke Node di port **5001**.
- Set `TRUST_PROXY=1` agar IP klien diambil dari `X-Forwarded-For` (1 hop dari IIS).
- Port **5001** hanya boleh diakses dari localhost — blok akses LAN dengan Windows Firewall.
- **HTTP saja**: HSTS tidak diaktifkan di environment ini.
- Node dijalankan sebagai Windows service (PM2 atau NSSM).

---

## 📄 Lisensi & Pemilik

Dikembangkan untuk sistem kontrol kualitas produksi.
