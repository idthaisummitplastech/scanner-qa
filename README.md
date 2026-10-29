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

### 4. Menjalankan Aplikasi (Development)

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
