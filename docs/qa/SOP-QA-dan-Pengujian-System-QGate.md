# STANDAR OPERASIONAL PROSEDUR (SOP)
# PENGUJIAN QA, UAT, DAN OPERASIONAL APLIKASI SYSTEM-QGATE

| Atribut Dokumen | Keterangan |
| --- | --- |
| **Kode Dokumen** | `SOP-QA-QGATE-001` |
| **Versi** | `1.0` |
| **Tanggal Efektif** | `2026-12-06` |
| **Aplikasi / Sistem** | **System-QGate v1.0** (Quality Gate Video/Barcode Gateway & Inspection Reporting Quality / IRQ) |
| **Cakupan Platform** | Web Desktop (Chrome/Edge), Mobile Web / PWA, Akses HTTP LAN, dan Aplikasi Android APK (Capacitor) |
| **Disusun Oleh** | Senior QA Engineer & Lead Software Tester |
| **Target Pengguna Dokumen** | QA Tester, Tim IT Development, Admin QC, Supervisor Produksi/QC, Operator QC, dan Release Manager |
| **Klasifikasi** | Internal — PT Indonesian Thai Summit Plastech (ITSP) |

---

## Riwayat Revisi & Persetujuan

| Versi | Tanggal | Perubahan | Penyusun |
| --- | --- | --- | --- |
| `1.0` | `2026-12-06` | Penyusunan perdana SOP lengkap: aturan bisnis (test oracle), matriks RBAC 5 role, 18 modul skenario uji step-by-step, uji HTTP LAN/Android APK, uji keamanan, automated gate, dan lembar sign-off UAT. | Senior QA & Tester |

---

## Daftar Isi

1. [Tujuan, Ruang Lingkup & Arsitektur Alur Kerja](#1-tujuan-ruang-lingkup--arsitektur-alur-kerja)
2. [Matriks Role, Hak Akses (RBAC) & Akun Uji Standar](#2-matriks-role-hak-akses-rbac--akun-uji-standar)
3. [Aturan Bisnis & Batasan Sistem (Test Oracle)](#3-aturan-bisnis--batasan-sistem-test-oracle)
4. [Persiapan Lingkungan, Data Uji & Instrumen QA](#4-persiapan-lingkungan-data-uji--instrumen-qa)
5. [SOP Pengujian Step-by-Step per Modul (18 Modul)](#5-sop-pengujian-step-by-step-per-modul-18-modul)
6. [SOP Pengujian Lintas Perangkat, HTTP LAN & Android APK](#6-sop-pengujian-lintas-perangkat-http-lan--android-apk)
7. [SOP Pengujian Keamanan, Isolasi Data & Ketahanan Jaringan](#7-sop-pengujian-keamanan-isolasi-data--ketahanan-jaringan)
8. [Automated Quality Gate & Pembersihan Data Uji](#8-automated-quality-gate--pembersihan-data-uji)
9. [Standar Pelaporan Bug, Klasifikasi Severity & Kriteria Go/No-Go](#9-standar-pelaporan-bug-klasifikasi-severity--kriteria-gono-go)
10. [Lembar Ceklis Eksekusi & Persetujuan UAT (Sign-Off)](#10-lembar-ceklis-eksekusi--persetujuan-uat-sign-off)

---

## 1. Tujuan, Ruang Lingkup & Arsitektur Alur Kerja

### 1.1 Tujuan
Dokumen SOP ini menjadi **pedoman resmi dan satu-satunya rujukan operasional pengujian** untuk:
1. Menjamin seluruh fitur **System-QGate** berjalan sesuai spesifikasi bisnis, bebas *regression*, aman secara hak akses (RBAC), dan akurat dari sisi perhitungan data inspeksi maupun jejak audit.
2. Memberikan instruksi langkah demi langkah (*step-by-step*) yang dapat dieksekusi oleh QA Tester, QC Admin, Supervisor, maupun tim IT tanpa asumsi tersembunyi.
3. Menetapkan gerbang kelulusan rilis (*Release Quality Gate*) sebelum perubahan dari branch `development` di-merge ke `main` (Production).

### 1.2 Lingkungan Sistem

| Lingkungan | URL Akses | Database Target | Aturan Penggunaan QA |
| --- | --- | --- | --- |
| **Local Dev** | `http://127.0.0.1:3010` (API `:5001`) | `system_qgate` (lokal PC) | Uji cepat selama pengembangan & debugging DevTools. |
| **Development Server (LAN)** | `http://<IP-LAN-SERVER>:3011` | `system_qgate_dev` | **Wajib** dipakai untuk UAT lintas role & uji akses HTTP LAN non-HTTPS. |
| **Production** | Domain/IP Produksi | `system_qgate` (prod) | **DILARANG** menjalankan uji destruktif / data dummy di Production. Hanya *smoke test read-only* pasca deploy. |
| **Android APK** | APK dari `/download-app` | Mengarah ke URL Dev/Prod | Uji di perangkat Android fisik (kamera, tombol Back, unduh laporan, ganti server). |

> [!CAUTION]
> Sebelum memulai pengujian apa pun, QA **wajib memverifikasi URL dan nama database target**. Jangan pernah memasukkan data uji ke database Production.

### 1.3 Alur Hidup Data Inspeksi & Persetujuan (End-to-End)

```mermaid
flowchart LR
    A["Operator Login\n(/login)"] --> B["Input Inspeksi\n(/inspections/new)"]
    B -->|"POST /api/inspections\n(UUID operation_id)"| C["Batch Aktif\n(Tampil di Riwayat & Dashboard)"]
    C -->|"Operator <= 24 jam\nAjukan Ubah"| D["Pengajuan Edit Pending\n(Data Aktif Tetap Utuh)"]
    D -->|"Supervisor Setujui"| E["Data Aktif Diperbarui\n+ Audit Log"]
    D -->|"Supervisor Tolak\n(Catatan >= 5 char)"| F["Pengajuan Ditolak\n(Data Aktif Tetap Utuh)"]
    C -->|"Supervisor / Admin QC / Super Admin\nEdit Langsung"| G["Data Aktif Berubah\n(Pending Request Auto-Cancel)"]
    C -->|"Supervisor / Super Admin\nHapus (Alasan >= 5 char)"| H["Soft Delete\n(Hilang dari Riwayat & Dashboard)"]
    H -->|"Khusus Super Admin\nPulihkan"| C
```

---

## 2. Matriks Role, Hak Akses (RBAC) & Akun Uji Standar

### 2.1 Daftar Seluruh Route & Menu Aplikasi

| No | Route | Menu Key | Label Sidebar | Akses Publik / Login |
| --- | --- | --- | --- | --- |
| 1 | `/` dan `/scan` | `scanner` | Scanner Mode | Publik (dan juga tampil di sidebar sesuai role) |
| 2 | `/download-app` | *(publik)* | Unduh App (Navbar) | Publik (tanpa login) |
| 3 | `/login` | *(publik)* | Sign In | Publik |
| 4 | `/dashboard` | `dashboard` | Dashboard | Wajib Login + `dashboard.view` |
| 5 | `/videos` | `videos` | Folders & Videos | Wajib Login + `videos.manage` |
| 6 | `/logs` | `scan_logs` | Export & Logs | Wajib Login + `scan_logs.view_own` atau `scan_logs.view_all` |
| 7 | `/computers` | `workstations` | Workstations | Wajib Login + `workstations.manage` |
| 8 | `/users` | `user.manage` | User Management | Wajib Login + `user.manage` |
| 9 | `/roles` | `role.manage` | Manajemen Role | Wajib Login + `role.manage` |
| 10 | `/master` | `master` | Data Master | Wajib Login + `master.manage` |
| 11 | `/inspections/new` | `inspection.form` | Input Inspeksi | Wajib Login + `inspection.create` |
| 12 | `/inspections` | `inspection.history` | Riwayat Input | Wajib Login + `inspection.view_own` atau `inspection.view_all` |
| 13 | `/imports` | `import.excel` | Import Excel | Wajib Login + `import.excel` |
| 14 | `/inspection-dashboard` | `inspection.dashboard` | Dashboard Inspeksi | Wajib Login + `inspection_dashboard.view` |
| 15 | `/audit` | `audit.log` | Audit Log | Wajib Login + `audit.view` |
| 16 | `/profile` | *(semua user login)* | Profil | Wajib Login |
| 17 | `/access-denied` | *(fallback RBAC)* | Akses Ditolak | Muncul jika user mengakses route yang tidak diizinkan |

### 2.2 Matriks Hak Akses per Role Bawaan

| Menu / Kemampuan | Super Admin | Admin QC | Supervisor | Operator | Operator Migrasi |
| --- | :---: | :---: | :---: | :---: | :---: |
| Terikat Workstation (`workstation_bound`) | Tidak | Tidak | Tidak | **Ya** | **Ya** |
| Wajib Employee ID (`requires_employee_id`) | Tidak | Tidak | Tidak | **Ya** | **Ya** |
| Dashboard QGate (`/dashboard`) | Ya | Ya | Ya | Tidak | Tidak |
| Scanner Mode (`/scan`) | Ya | Ya | Tidak di sidebar* | Ya | Ya |
| Folders & Videos (`/videos`) | Ya | Ya | Tidak | Tidak | Tidak |
| Export & Logs (`/logs`) | Semua PC + Export | Semua PC + Export | Semua PC + Export | PC sendiri (tanpa export)** | PC sendiri + Export |
| Workstations (`/computers`) | Ya | Ya | Tidak | Tidak | Tidak |
| User Management (`/users`) | Ya | Tidak | Tidak | Tidak | Tidak |
| Manajemen Role (`/roles`) | Ya | Tidak | Tidak | Tidak | Tidak |
| Data Master (`/master`) | Ya | Ya | Tidak | Tidak | Tidak |
| Input Inspeksi (`/inspections/new`) | Ya | Ya | Tidak | Ya | Tidak |
| Riwayat Inspeksi (`/inspections`) | Semua + Terhapus | Semua (Aktif) | Semua (Aktif) | Milik sendiri saja | Tidak |
| Ajukan Edit (≤ 24 jam) | *(pakai Edit Langsung)* | *(pakai Edit Langsung)* | *(pakai Edit Langsung)* | **Ya** | Tidak |
| Edit Langsung (`inspection.edit_all`) | **Ya** | **Ya** | **Ya** | Tidak | Tidak |
| Approval Perubahan (`inspection.approve`) | **Ya** | Tidak | **Ya** | Tidak | Tidak |
| Hapus / Soft Delete (`inspection.delete`) | **Ya** | **Ya** | **Ya** | Tidak | Tidak |
| Lihat Data Terhapus & Pulihkan | **Ya (Eksklusif)** | Tidak | Tidak | Tidak | Tidak |
| Dashboard Inspeksi (`/inspection-dashboard`) | Ya + Export | Ya + Export | Ya + Export | Tidak | Tidak |
| Import Excel Riwayat (`/imports`) | Ya | Ya | Tidak | Tidak | Tidak |
| Audit Log (`/audit`) | Ya | Ya | Tidak | Tidak | Tidak |

*\*Halaman `/scan` tetap dapat dibuka secara publik melalui tombol "Scan Mode" di Navbar.*
*\*\*Operator bawaan memiliki `scan_logs.view_own` tanpa `scan_logs.export` dan menu `scan_logs` tidak tampil di sidebar default Operator.*

### 2.3 Akun Uji QA Standar (Environment Dev / Local)

| Role | Username / Employee ID | Password Uji | Workstation | Catatan |
| --- | --- | --- | --- | --- |
| **Super Admin** | `qa.admin` | `QaTest#2026!` | Bebas | Akses penuh + lihat & pulihkan soft delete |
| **Admin QC** | `qa.qc` | `QaTest#2026!` | Bebas | Master, Inspeksi, Import, Audit (tanpa User/Role/Approval) |
| **Supervisor** | `qa.sup` | `QaTest#2026!` | Bebas | Dashboard, Approval Perubahan, Edit Langsung, Soft Delete |
| **Operator** | `QA-OP-01` atau `qa.op` | `QaTest#2026!` | `PC-LINE-01` | Input Inspeksi, Riwayat sendiri, Ajukan Ubah (≤ 24 jam) |

---

## 3. Aturan Bisnis & Batasan Sistem (Test Oracle)

Gunakan tabel berikut sebagai **kebenaran mutlak (Test Oracle)** saat menentukan status **PASS** atau **FAIL**:

### 3.1 Keamanan & Autentikasi
1. **Masa Berlaku Token Sesi (JWT)**: `8 jam` (`expiresIn: '8h'`). Token sementara MFA (`temp_token`): `10 menit`.
2. **Toleransi Kode MFA (TOTP)**: `step = 30 detik`, `window = 1` (toleransi ±30 detik dari waktu server).
3. **Kompleksitas Password (`SEC-09`)**:
   - Minimal **8 karakter**.
   - Wajib mengandung: minimal 1 huruf besar (`A-Z`), 1 huruf kecil (`a-z`), 1 angka (`0-9`), dan 1 karakter spesial (mis. `!@#$%`).
   - Password baru **tidak boleh sama** dengan password lama saat ganti password.
   - Akun baru dengan password default sistem wajib mengganti password saat login pertama (`must_change_password = true`).
4. **Rate Limiting**:
   - `/api/auth/login`: maksimal **5 percobaan gagal per 5 menit** → percobaan ke-6 harus mengembalikan **HTTP 429**.
   - `/api/auth/verify-mfa`: maksimal **5 percobaan gagal per 5 menit** → **HTTP 429**.
   - `/api/scan`: maksimal **300 scan per menit** (longgar untuk lini produksi).
   - `/api/scan/detect-station` & `/api/scan/register-computer`: maksimal **30 request per menit** → **HTTP 429**.

### 3.2 Validasi Data Inspeksi (Form Baru, Ajukan Edit & Edit Langsung)
1. **Tanggal Kerja (`working_date`)**: format `YYYY-MM-DD`, rentang valid **`2020-01-01` s.d. `Hari Ini + 2 hari` (zona waktu `Asia/Jakarta`)**.
2. **Batas Kuantitas & Baris**:
   - Jumlah baris part per batch: minimal **1**, maksimal **50 baris** (`MAX_LINES = 50`).
   - Jumlah jenis NG per part: maksimal **100 baris** (`MAX_DEFECTS_PER_LINE = 100`).
   - Nilai `total_ok`, `total_ng`, `total_instant_repair`: bilangan bulat `0` s.d. `10.000.000`.
   - Syarat minimal pemeriksaan: **`total_ok + total_ng >= 1`** (tidak boleh keduanya `0`).
   - Syarat Repair OK: **`0 <= total_instant_repair <= total_ng`**.
3. **Konsistensi Rincian Defect NG**:
   - Jika `total_ng == 0`: daftar `defects` harus kosong (`[]`) dan `total_instant_repair` otomatis `0`.
   - Jika `total_ng > 0`: minimal 1 baris defect wajib diisi, setiap `ng_qty >= 1`, setiap `0 <= repair_ok_qty <= ng_qty`, jenis NG **tidak boleh duplikat** pada part yang sama, **`SUM(defects.ng_qty) == total_ng`**, dan **`SUM(defects.repair_ok_qty) == total_instant_repair`**.
   - **Perilaku UI Sinkronisasi Otomatis**:
     - Menghapus angka `Total NG` menggunakan **Backspace** (sementara kosong) **tidak boleh menghapus** rincian defect yang sudah dipilih.
     - Mengubah `Total NG` ke `0` otomatis me-reset `Repair OK` ke `0` dan menyembunyikan rincian defect.
     - Pada baris yang memiliki 1 jenis NG, mengubah `Total NG` atau `Repair OK` otomatis menyinkronkan `Qty NG` / `Repair OK` pada baris defect; mengubah `Repair OK` di baris defect otomatis memperbarui total `Repair OK` baris part.
     - Mengosongkan kolom `Repair OK` dikirim sebagai `0` (bukan `-1`).
4. **Alur Persetujuan (Approval) & Soft Delete**:
   - **Jendela Edit Mandiri Operator**: maksimal **24 jam** sejak `created_at`. Lebih dari 24 jam → tombol tidak tersedia / API mengembalikan **HTTP 403**.
   - **Pending Edit Lock**: hanya boleh ada **1 pengajuan `pending`** per batch. Percobaan kedua → **HTTP 409**.
   - **Alasan Wajib**: pengajuan edit (`reason`), penolakan (`review_note`), dan penghapusan (`reason`) wajib minimal **5 karakter**.
   - **Anti Self-Approval**: pemohon (non-Super Admin) tidak boleh menyetujui/menolak pengajuan miliknya sendiri (**HTTP 403**).
   - **Idempotency (`operation_id`)**: wajib berupa UUID RFC-4122 valid **bahkan pada akses HTTP LAN non-HTTPS**. Pengiriman ulang payload identik dengan `operation_id` sama → replay aman (**HTTP 200**), payload berbeda → **HTTP 409**.

### 3.3 Upload Media SOP & Impor Excel
1. **Media SOP (`/videos`)**:
   - Video: `.mp4`, `.webm`, `.ogg`, `.mov`, `.mkv`, `.avi`; Foto: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`, `.bmp`; batas ukuran **2 GB/file**.
   - Validasi ganda MIME + ekstensi + *magic bytes* (`file-type`). File HTML/skrip yang diganti ekstensi menjadi `.mp4` **wajib ditolak**.
   - Nama barcode dilarang mengandung path traversal (`..`, `/`, `\`) atau nama perangkat Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`).
   - Akses langsung `/uploads/...` **wajib 404**; streaming media hanya lewat `/api/videos/stream/:id` dengan token HMAC valid.
2. **Import Excel User & Data Master**: hanya `.xlsx`, maksimal **5 MB**, token preview berlaku **30 menit**, proteksi *ZIP bomb* (maks 24 MB dekompresi).
3. **Import Excel Riwayat Inspeksi (`/imports`)**: hanya `.xlsx`, maksimal **25 MB**, mendukung format `01. Internal and Supplier` dan `Form Responses 1..4`.

---

## 4. Persiapan Lingkungan, Data Uji & Instrumen QA

### 4.1 Prasyarat Sebelum Mulai Uji
- [ ] **Step 1**: Pastikan server aplikasi berjalan (`http://127.0.0.1:3010` untuk lokal, atau `http://<IP-SERVER>:3011` untuk Dev LAN).
- [ ] **Step 2**: Pastikan 4 akun uji (`qa.admin`, `qa.qc`, `qa.sup`, `qa.op`/`QA-OP-01`) dan workstation (`PC-LINE-01`) sudah tersedia di database target.
- [ ] **Step 3**: Pastikan minimal ada 1 Area Kerja aktif (mis. `KIIC Assembly 1st Floor`) yang memiliki minimal 2 Part aktif (mis. `00777-QA-AS1` dan `00888-QA-AS1` dengan alias barcode), minimal 2 Jenis NG aktif (mis. `Scratch`, `Dust`), 1 Shift aktif, 1 Jenis Inspeksi aktif, dan 1 Metode Cek aktif.
- [ ] **Step 4**: Siapkan berkas uji di folder lokal tester:
  - 1 video `.mp4` kecil (< 5 MB) & 1 foto `.jpg`/`.png` valid.
  - 1 file teks/HTML yang di-rename menjadi `fake_video.mp4` (untuk uji keamanan upload).
  - 1 file template Excel User (unduh dari `/users`) & 1 template Master Part/NG (unduh dari `/master`).
  - 1 file Excel non-`.xlsx` (mis. `.txt` atau `.csv`) untuk uji validasi format.

### 4.2 Setup Chrome DevTools (Wajib Aktif Selama Pengujian)
1. Buka Google Chrome, tekan **`F12`** (atau `Ctrl + Shift + I`).
2. Buka tab **Console**: pastikan level `Errors` dan `Warnings` aktif; klik ikon **Clear** sebelum masuk setiap modul.
3. Buka tab **Network**:
   - Centang **Preserve log** (agar request tetap tercatat saat pindah halaman/redirect).
   - Centang **Disable cache** (memastikan aset terbaru selalu dimuat).
   - Gunakan filter **Fetch/XHR** untuk memantau API; setiap respons **HTTP 4xx/5xx di luar skenario negatif yang disengaja** wajib dicatat sebagai BUG.
4. Untuk uji responsif mobile, klik ikon **Toggle Device Toolbar** (`Ctrl + Shift + M`), uji resolusi **`390 × 844`** (iPhone/Android standar) dan **`1440 × 900`** (Desktop).

---

## 5. SOP Pengujian Step-by-Step per Modul (18 Modul)

> [!IMPORTANT]
> Pada **SETIAP** langkah di bawah ini, QA wajib memastikan: (1) tidak ada *uncaught exception* di tab **Console**, (2) tidak ada request API yang gagal tak terduga (`>= 400`) di tab **Network**, dan (3) elemen UI dapat dibaca baik di **Dark Mode** maupun **Light Mode**.

---

### Modul 01 — Public Scanner Mode (`/` dan `/scan`)
**Role**: Publik (Tanpa Login) & Operator

![Gambar 1 — Halaman Public Scanner Mode (/scan)](images/01-scanner.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-01.1` | Render halaman publik | 1. Logout bila sedang login.<br>2. Buka `/scan`. | Halaman Scanner tampil bersih, indikator Workstation aktif tampil di header, tidak ada redirect ke `/login`, 0 console error. |
| `TC-01.2` | Scan Manual — Barcode Tidak Ditemukan | 1. Pilih tab mode **Manual**.<br>2. Ketik `BARCODE-TIDAK-ADA-999`, tekan Enter / Submit. | Muncul status **`NOT FOUND`**, bunyi beep gagal (jika audio diizinkan), tercatat di daftar Recent Local Scans, Network `POST /api/scan` = **HTTP 200** (`status: NOT_FOUND`). |
| `TC-01.3` | Scan Manual — Barcode Cocok (`MATCH`) + Auto-Loop SOP | 1. Pastikan ada folder barcode aktif dengan minimal 1 video/foto di `/videos`.<br>2. Masukkan barcode folder tersebut pada tab **Manual** lalu kirim. | Status **`MATCH`**, efek confetti muncul, daftar media tampil, dan jika folder punya media, pemutar **Fullscreen Loop Player** otomatis terbuka memutar video/foto bergantian. |
| `TC-01.4` | Mode Barcode Gun & Kamera | 1. Beralih ke tab **Barcode Gun**, arahkan kursor, simulasikan ketik cepat + Enter.<br>2. Beralih ke tab **Camera**, cek daftar kamera/izin kamera (jika PC tidak punya kamera, pastikan tidak crash). | Tab gun menerima input dengan benar; tab kamera menangani kondisi tanpa kamera/izin ditolak secara *graceful* tanpa crash React. |

---

### Modul 02 — Unduh Aplikasi Android & PWA (`/download-app`)
**Role**: Publik (Tanpa Login)

![Gambar 2 — Halaman Unduh Aplikasi Android & PWA (/download-app)](images/02-download-app.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-02.1` | Ketersediaan Rilis APK | 1. Klik tombol **Unduh App** di Navbar (atau buka `/download-app`).<br>2. Pantau Network `GET /api/app-release/latest`. | Response **HTTP 200** (`available: true`), menampilkan versi APK, ukuran file, tanggal rilis, hash SHA-256, QR Code, dan tombol unduh aktif. |
| `TC-02.2` | Unduh File APK | 1. Klik tombol **Unduh APK Android**. | Browser mengunduh file `.apk` (`GET /api/app-release/apk` = **HTTP 200**, `Content-Type: application/vnd.android.package-archive`), ukuran file cocok dengan informasi di halaman. |
| `TC-02.3` | Salin Tautan & SHA-256 (termasuk HTTP LAN) | 1. Buka `/download-app` melalui alamat HTTP LAN (`http://<IP>:3011/download-app`).<br>2. Klik tombol **Salin** pada tautan & pada SHA-256.<br>3. Paste (`Ctrl + V`) ke Notepad. | Tidak ada error di Console (`clipboard` fallback bekerja), indikator berubah menjadi *Tersalin*, dan teks yang ter-paste persis sama. |

---

### Modul 03 — Autentikasi, Password, MFA & Lockout (`/login`)
**Role**: Semua Role

![Gambar 3 — Halaman Autentikasi Staff & Operator (/login)](images/03-login.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-03.1` | Login Valid (Username & Employee ID) | 1. Buka `/login`.<br>2. Login sebagai Operator memakai Employee ID `QA-OP-01` + `QaTest#2026!`.<br>3. Logout, lalu login sebagai `qa.admin` + `QaTest#2026!`. | Keduanya berhasil (**HTTP 200**), otomatis diarahkan ke `landing_route` masing-masing role, sidebar tampil sesuai matriks RBAC. |
| `TC-03.2` | Login Gagal & Rate Limit Lockout | 1. Masukkan username `qa.op` dengan password salah **5 kali** berturut-turut.<br>2. Coba login ke-6 kali (bahkan dengan password salah/benar dalam < 5 menit). | Percobaan 1–5: **HTTP 401** dengan pesan error generik.<br>Percobaan ke-6: **HTTP 429** (terkunci sementara). *(Reset lockout via Super Admin di Modul 16 setelah uji ini).* |
| `TC-03.3` | Validasi Kompleksitas Ganti Password | 1. Login sebagai `qa.op` (atau user uji).<br>2. Klik ikon kunci **Change Password** di Navbar.<br>3. Coba masukkan password baru lemah (`12345678`, `abcdefgh`, `Abcdefgh`).<br>4. Coba masukkan password baru sama persis dengan password saat ini. | Semua ditolak (**HTTP 400**) dengan pesan persyaratan kompleksitas (min 8 char, huruf besar, kecil, angka, simbol) / larangan memakai password lama. |
| `TC-03.4` | Aktivasi & Salin Secret MFA (HTTP LAN) | 1. Login sebagai akun uji non-MFA.<br>2. Klik ikon perisai **MFA** di Navbar.<br>3. Pastikan QR Code & Secret Key tampil.<br>4. Klik tombol **Copy Secret** di URL HTTP LAN.<br>5. Scan QR di Google Authenticator → coba masukkan kode salah (`000000`) → lalu masukkan kode 6 digit yang benar. | Copy berhasil tanpa error Console; kode salah ditolak (**HTTP 400**); kode benar mengaktifkan MFA, ikon perisai berubah hijau, dan login berikutnya meminta langkah OTP 6 digit. *(Nonaktifkan kembali MFA akun uji setelah verifikasi).* |
| `TC-03.5` | Forced Change Password | 1. Buat user baru di `/users` dengan kolom password dikosongkan (menggunakan password default sistem).<br>2. Login dengan user tersebut. | User langsung dikunci di modal **Password Change Required** (tidak bisa menutup modal atau pindah ke menu lain sebelum mengganti password). |

---

### Modul 04 — Profil, Tema & Proteksi Akses (`/profile`, `/access-denied`)
**Role**: Semua Role

![Gambar 4 — Halaman Profil Pengguna (/profile)](images/04-profile.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-04.1` | Halaman Profil | 1. Buka `/profile`. | Nama, Username, Role, dan tombol pintas menu yang dimiliki tampil akurat. |
| `TC-04.2` | Toggle Dark / Light Mode | 1. Klik tombol toggle tema (Matahari/Bulan) di Navbar.<br>2. Kunjungi `/inspections`, `/inspections/new`, `/inspection-dashboard`, `/master`, `/audit`. | Tema berubah konsisten dan tersimpan setelah refresh halaman; teks, tabel, input, dan tombol terbaca jelas di kedua mode. |
| `TC-04.3` | Akses URL Terlarang (Direct URL) | 1. Login sebagai Operator (`QA-OP-01`).<br>2. Ketik langsung di address bar: `/users`, `/roles`, `/master`, `/audit`, `/imports`. | Otomatis dialihkan ke `/access-denied` dengan pesan akses ditolak dan tidak ada kebocoran data di tab Network. |

---

### Modul 05 — Form Input Inspeksi (`/inspections/new`)
**Role**: Operator (`QA-OP-01`) — juga uji dengan `Admin QC` / `Super Admin`

![Gambar 5 — Form Input Inspeksi (/inspections/new)](images/05-inspection-form.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-05.1` | Validasi Negatif Tanpa Menghilangkan Input | 1. Login sebagai `QA-OP-01`, buka `/inspections/new`.<br>2. Pilih Area `KIIC Assembly 1st Floor`, Shift, Jenis Inspeksi.<br>3. Pilih Part #1 `00777-QA-AS1`, Metode cek, isi `Total OK = 0`, `Total NG = 0` → klik **Kirim Data Inspeksi**.<br>4. Ubah `Total OK = 20`, `Total NG = 5`, `Repair OK = 2`, isi defect #1 `Qty NG = 4` (sengaja tidak cocok 4 ≠ 5) → klik **Kirim Data Inspeksi**. | Langkah 3 & 4 ditolak dengan pesan error inline yang jelas; **seluruh input yang sudah diisi tetap utuh (tidak ter-reset)**. |
| `TC-05.2` | Uji Backspace & Auto-Sync NG / Repair | 1. Pada Part #1 yang punya `Total NG = 5`, `Repair OK = 2`, pilih Jenis NG (mis. `Scratch`).<br>2. Klik kolom `Total NG`, tekan **Backspace** hingga kosong, lalu ketik `3`.<br>3. Amati kolom `Repair OK` dan rincian defect.<br>4. Ubah `Total NG` menjadi `0`. | Saat Backspace: baris defect **tidak terhapus** dan Jenis NG tidak hilang.<br>Saat diketik `3`: `Qty NG` defect otomatis sinkron ke `3` dan `Repair OK` tetap ≤ `3`.<br>Saat diubah ke `0`: `Repair OK` otomatis reset ke `0` dan blok defect tertutup bersih. |
| `TC-05.3` | Uji Larangan Duplikat Jenis NG & Multi-Defect | 1. Ubah `Total NG = 5`, pilih Jenis NG `Scratch`, ubah `Qty NG = 3`, `Repair OK = 1`.<br>2. Klik **+ Tambah Jenis NG**.<br>3. Cek nilai awal `Qty NG` baris ke-2 dan cek apakah `Scratch` di-disable pada dropdown baris ke-2.<br>4. Pilih `Dust`, biarkan `Qty NG = 2`, isi `Repair OK = 1`. | `Qty NG` baris ke-2 otomatis terisi sisa (`2`); opsi `Scratch` nonaktif pada baris ke-2; total `Repair OK` part otomatis sinkron ke `2` (`1 + 1`); badge berubah hijau **`✓ Jumlah NG cocok (5/5)`**. |
| `TC-05.4` | Tambah Part #2 via Scan Barcode & Kirim Sukses | 1. Klik **+ Tambah Part**.<br>2. Klik **Scan Barcode**, masukkan alias barcode part `00888-QA-AS1` (atau cari manual), pilih part.<br>3. Isi `Total OK = 50`, `Total NG = 0`, kosongkan `Repair OK` (uji string kosong).<br>4. Klik **Kirim Data Inspeksi**. | `POST /api/inspections` mengembalikan **HTTP 201**; modal struk tampil dengan kode `INSP-YYYYMMDD-XXXX` dan ringkasan `OK 70 / NG 5 / Repair 2`. |
| `TC-05.5` | Draft Auto-Save & Tutup Struk via `Escape` | 1. Pada modal struk di `TC-05.4`, tekan tombol **`Escape`** di keyboard.<br>2. Ubah jumlah lalu kirim batch baru.<br>3. Sebelum kirim batch ke-3, isi separuh form lalu **Refresh (`F5`)** browser. | Setelah tekan `Escape`, `operation_id` ter-reset ke UUID baru sehingga kirim batch berikutnya **HTTP 201** (bukan 409). Setelah `F5`, draft otomatis pulih dengan notifikasi draft. |

---

### Modul 06 — Riwayat Inspeksi & Pengajuan Edit Operator (`/inspections`)
**Role**: Operator (`QA-OP-01`)

![Gambar 6 — Riwayat Input Inspeksi Operator (/inspections)](images/06-inspection-history-operator.png)

![Gambar 7 — Modal Ajukan Perubahan / Edit Inspeksi](images/07-inspection-edit-modal.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-06.1` | Isolasi Riwayat & Tombol Aksi Operator | 1. Buka `/inspections` sebagai `QA-OP-01`.<br>2. Periksa daftar batch dan kolom **Aksi**. | Hanya menampilkan batch milik `QA-OP-01`; kolom **Cari Inspector** tidak tampil; tombol **Hapus** dan **Edit Langsung** **tidak ada**; hanya ada **Lihat Detail** dan **Ajukan Ubah** (untuk batch ≤ 24 jam). |
| `TC-06.2` | Lihat Detail Batch | 1. Klik ikon mata (**Lihat Detail**) pada batch hasil `TC-05.4`.<br>2. Cek header, total, daftar part, dan rincian defect. | Semua angka, nama part, metode, dan jenis NG cocok 100% dengan input awal. |
| `TC-06.3` | Validasi Alasan Singkat Saat Ajukan Ubah | 1. Klik **Ajukan Ubah** pada batch `TC-05.4`.<br>2. Isi Alasan `abc` (< 5 karakter) → klik **Kirim Pengajuan Perubahan**. | Muncul banner error merah di atas modal & pesan inline di bawah field Alasan; modal otomatis scroll ke atas; tidak ada request API dikirim. |
| `TC-06.4` | Ajukan Ubah Valid (termasuk di HTTP LAN!) | 1. Masih di modal **Ajukan Ubah** (wajib diuji di URL HTTP LAN `:3011`).<br>2. Pada Part #1, klik `Total NG`, tekan **Backspace** lalu ketik `6`, ubah `Repair OK` jika perlu, dan pastikan badge hijau cocok.<br>3. Isi Alasan: `Salah hitung jumlah NG aktual 6 pcs`.<br>4. Klik **Kirim Pengajuan Perubahan**. | Network `POST /api/inspections/:id/edit-requests` mengirim `operation_id` berformat **UUID v4 valid** (bukan `k_...`), respons **HTTP 201**, banner hijau sukses muncul. |
| `TC-06.5` | Data Aktif Belum Berubah Sebelum Approval | 1. Kembali ke tab **Daftar Inspeksi**.<br>2. Cek angka batch tersebut & tombol aksinya.<br>3. Klik tab **Status Pengajuan Edit Saya**. | Batch menampilkan badge kuning **`Menunggu Approval`**, angka aktif masih nilai lama (`NG 5`, belum `6`), tombol **Ajukan Ubah** hilang (mencegah double pending). Di tab Status Pengajuan, perbandingan **Sebelum vs Sesudah** tampil akurat. |

---

### Modul 07 — Antrean Approval Perubahan (`/inspections` Tab Approval)
**Role**: Supervisor (`qa.sup`)

![Gambar 8 — Tab Antrean Approval Perubahan Supervisor](images/08-inspection-approval-queue.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-07.1` | Tolak Pengajuan — Validasi Error di Dalam Modal | 1. Buat 1 pengajuan edit lagi dari Operator (pada batch ke-2).<br>2. Login sebagai `qa.sup`, buka `/inspections` → tab **Antrean Approval Perubahan**.<br>3. Klik **Tolak** pada pengajuan batch ke-2.<br>4. Isi catatan `no` (< 5 karakter) → klik **Tolak Pengajuan**. | Error `Catatan penolakan wajib diisi minimal 5 karakter.` tampil **jelas di dalam modal** (bukan tertutup backdrop gelap). |
| `TC-07.2` | Tolak Pengajuan Valid | 1. Ubah catatan penolakan menjadi `Angka tidak sesuai bukti fisik QC line`.<br>2. Klik **Tolak Pengajuan**. | `POST /api/inspections/edit-requests/:id/reject` = **HTTP 200**; status pengajuan pindah ke filter **Ditolak**; data aktif batch tetap utuh; catatan penolakan terlihat oleh Operator. |
| `TC-07.3` | Setujui Pengajuan Operator | 1. Pada pengajuan batch `TC-06.4`, periksa panel **Sebelum (Saat Ini Aktif)** vs **Sesudah (Diajukan)**.<br>2. Klik **Setujui Perubahan**. | `POST /api/inspections/edit-requests/:id/approve` = **HTTP 200**; banner hijau sukses tampil; kembali ke tab **Daftar Inspeksi** → angka batch kini berubah menjadi nilai baru (`NG 6`); badge `Menunggu Approval` hilang. |
| `TC-07.4` | Verifikasi Anti Self-Approval | 1. Cek di `/inspections` tab Approval bahwa jika ada role dengan izin pengajuan sekaligus approve (non-Super Admin), tombol Setujui/Tolak diblokir dengan keterangan *Pemohon tidak bisa menyetujui sendiri* (API mengembalikan **HTTP 403**). | Pemohon non-Super Admin tidak dapat menyetujui pengajuannya sendiri. |

---

### Modul 08 — Edit Langsung, Soft Delete & Pulihkan (`/inspections`)
**Role**: Supervisor (`qa.sup`), Admin QC (`qa.qc`), dan Super Admin (`qa.admin`)

![Gambar 9 — Daftar Inspeksi Supervisor & Super Admin](images/09-inspection-supervisor-list.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-08.1` | Edit Langsung: Turunkan `Total NG` ke `0` | 1. Login sebagai `qa.sup` (atau `qa.qc`), buka `/inspections`.<br>2. Klik **Edit Langsung** pada laporan Operator yang punya `NG > 0` dan `Repair OK > 0`.<br>3. Ubah `Total NG` menjadi `0` (amati `Repair OK` otomatis menjadi `0` dan blok defect tertutup).<br>4. Isi Catatan Koreksi Audit → klik **Simpan Perubahan**. | `PUT /api/inspections/:id` = **HTTP 200**; tidak terjadi error 400 (`Repair > NG`); angka di tabel langsung diperbarui menjadi `NG 0 / Repair 0`. |
| `TC-08.2` | Edit Langsung: Naikkan `Total NG` dari `0` ke `4` | 1. Klik **Edit Langsung** lagi pada batch yang sama.<br>2. Ubah `Total NG` dari `0` menjadi `4`.<br>3. Pastikan 1 baris defect muncul dengan `Qty NG = 4`, label kolom jelas (`Jenis NG`, `Qty NG`, `Repair OK`, `Area NG`).<br>4. Pilih Jenis NG, isi `Repair OK = 1` (cek total `Repair OK` part ikut menjadi `1`).<br>5. Klik **Simpan Perubahan**. | `PUT /api/inspections/:id` = **HTTP 200**; data tersimpan bersih. |
| `TC-08.3` | Edit Langsung Membatalkan Pending Request | 1. Pastikan ada batch dengan status `Menunggu Approval`.<br>2. Login sebagai `qa.sup` → klik **Edit Langsung** → ubah catatan → **Simpan Perubahan**. | Batch berubah langsung; pengajuan edit pending pada batch tersebut otomatis berstatus **`cancelled`** (*Dibatalkan*). |
| `TC-08.4` | Soft Delete — Validasi Modal & Hilang dari Daftar | 1. Login sebagai `qa.sup`, klik **Hapus** pada batch uji.<br>2. Coba klik **Konfirmasi Hapus** dengan alasan `tes` (< 5 karakter).<br>3. Isi alasan `Data uji duplikat QA` → klik **Konfirmasi Hapus**. | Langkah 2 menampilkan pesan error merah **di dalam modal**.<br>Langkah 3: `DELETE /api/inspections/:id` = **HTTP 200**; batch langsung hilang dari riwayat Supervisor dan tidak lagi dihitung di `/inspection-dashboard`. |
| `TC-08.5` | Lihat Data Terhapus & Pulihkan (Super Admin) | 1. Login sebagai `qa.admin`, buka `/inspections`.<br>2. Ubah filter **Status Data (Super Admin)** menjadi **`Terhapus (Soft Delete)`**.<br>3. Klik **Lihat Detail** (cek info alasan hapus & penghapus) → tutup.<br>4. Klik **Pulihkan** → isi catatan pemulihan → klik **Pulihkan Data**. | `POST /api/inspections/:id/restore` = **HTTP 200**; ubah filter ke `Aktif Saja` → batch tampil kembali dengan status **Aktif** dan angka dashboard pulih. |

---

### Modul 09 — Dashboard Inspeksi IRQ (`/inspection-dashboard`)
**Role**: Supervisor (`qa.sup`), Admin QC (`qa.qc`), Super Admin (`qa.admin`)

![Gambar 10 — Dashboard Inspeksi IRQ (/inspection-dashboard)](images/10-inspection-dashboard.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-09.1` | Kesesuaian Angka KPI dengan Data Aktif | 1. Buka `/inspection-dashboard`.<br>2. Cocokkan kartu KPI: `Total Checked = Total OK + Total NG`, `Final NG = Total NG - Instant Repair`, `NG Rate = (Total NG / Total Checked) × 100%`. | Semua rumus matematis presisi, data soft-deleted **tidak** ikut terhitung. |
| `TC-09.2` | Filter Multi-Dimensi & Granularitas | 1. Uji centang **Semua Tanggal**, ubah granularitas (`Harian`, `Mingguan`, `Bulanan`), filter Area Kerja, Shift, Jenis Inspeksi, Sumber (`Form` vs `Excel Import`), Jenis NG, serta kata kunci Part/Customer/Inspector.<br>2. Klik **Reset Filter**. | Summary (`GET /api/inspection-dashboard/summary`) dan tabel drilldown (`GET /api/inspection-dashboard/records`) berubah serempak tanpa error; Reset mengembalikan ke rentang bulan berjalan. |
| `TC-09.3` | Export Excel Dashboard | 1. Klik tombol **Export Excel** (pastikan tampil untuk role dengan `inspection_dashboard.export`). | `GET /api/inspection-dashboard/export` = **HTTP 200**, file `dashboard_inspeksi_YYYY-MM-DD.xlsx` terunduh dan dapat dibuka tanpa pesan *corrupted file* di Microsoft Excel. |

---

### Modul 10 — Data Master Inspeksi (`/master`)
**Role**: Admin QC (`qa.qc`) & Super Admin (`qa.admin`)

![Gambar 11 — Data Master Inspeksi (/master)](images/11-master-data.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-10.1` | CRUD Part Variants + Validasi Error di Modal | 1. Buka `/master` tab **Part & Varian**.<br>2. Klik **Tambah Part**, isi Part Number baru (mis. `QA-TMP-001`), Check Area `AS1`, pilih Area Kerja, simpan.<br>3. Coba tambah lagi dengan Part Number + Check Area yang sama (duplikat).<br>4. Edit part `QA-TMP-001` → nonaktifkan (`is_active = false`) → simpan. | Tambah & edit sukses (**HTTP 201 / 200**); pada duplikat, pesan error dari server tampil **di dalam modal** (bukan tertutup backdrop); part nonaktif tidak muncul di pencarian `/inspections/new`. |
| `TC-10.2` | CRUD Jenis NG, Area Kerja & Tautkan Part | 1. Uji tab **Jenis NG**: cari, filter grup, tambah & edit 1 item.<br>2. Uji tab **Area Kerja**: buka modal **Edit** & modal **Tautkan Part** (`sync-parts`), verifikasi error tampil di dalam modal jika input tidak valid. | Seluruh tab memuat tanpa error, perubahan tersimpan & tercatat di `/audit`. |
| `TC-10.3` | CRUD Tab Referensi (Shift, Jenis Inspeksi, Metode) | 1. Buka tab **Referensi**.<br>2. Uji buka modal Edit pada Shift, Jenis Inspeksi, dan Metode, simpan perubahan kecil lalu kembalikan. | Ketiga panel referensi tersimpan dengan **HTTP 200** dan langsung tercermin di `/irq/options`. |
| `TC-10.4` | Import Excel Master di HTTP LAN | 1. Klik **Impor Excel Master** (uji di HTTP LAN `:3011`).<br>2. Unduh template `.xlsx`.<br>3. Coba upload file `.txt` (harus ditolak).<br>4. Upload template `.xlsx` berisi 1–2 baris valid → **Preview** → **Commit**. | Tidak ada `TypeError: crypto.randomUUID is not a function`; preview menampilkan ringkasan Create/Update/Invalid; commit mengirim `operation_id` UUID valid dan berhasil. |

---

### Modul 11 — Import Riwayat Excel & Pemetaan Inspector (`/imports`)
**Role**: Admin QC (`qa.qc`) & Super Admin (`qa.admin`)

![Gambar 12 — Import Riwayat Excel & Pemetaan Inspector (/imports)](images/12-excel-imports.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-11.1` | Validasi File & Preview Rekonsiliasi | 1. Buka `/imports` tab **Upload & Preview**.<br>2. Coba upload file non-`.xlsx` → harus ditolak.<br>3. Upload file Excel IRQ / Form Responses `.xlsx` valid (≤ 25 MB) → klik **Analisis / Preview**. | Menampilkan kartu rekonsiliasi angka sumber vs siap impor (OK, NG, Repair), daftar sheet, dan rincian baris anomali (jika ada). |
| `TC-11.2` | Commit Impor & Riwayat Job | 1. Pilih opsi *sertakan anomali* sesuai kebutuhan → klik **Simpan / Commit**.<br>2. Pindah ke tab **Riwayat Job**. | `POST /api/imports/commit` = **HTTP 200**; job tercatat di tab Riwayat Job dengan jumlah batch & baris yang cocok dengan preview. |
| `TC-11.3` | Pemetaan Alias Inspector | 1. Buka tab **Pemetaan Inspector**.<br>2. Uji filter (`Semua`, `Belum Dipetakan`, `Sudah Dipetakan`) & pencarian.<br>3. Petakan 1 alias ke akun user atau label gabungan → klik **Simpan**. | `PUT /api/imports/inspectors/:id` = **HTTP 200**; pemetaan tersimpan dan tercermin pada nama inspector di Dashboard Inspeksi. |

---

### Modul 12 — Quality Gate Control Dashboard (`/dashboard`)
**Role**: Supervisor (`qa.sup`), Admin QC (`qa.qc`), Super Admin (`qa.admin`)

![Gambar 13 — Quality Gate Control Dashboard (/dashboard)](images/13-dashboard-qgate.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-12.1` | KPI & Real-Time Feed | 1. Buka `/dashboard`.<br>2. Lakukan 1 scan baru di `/scan` (tab lain), lalu klik **Refresh Data** (atau tunggu 30 detik auto-refresh). | Kartu `Scans Today`, `Match Rate`, `Folders & Videos`, `Active Stations`, `Scan Activity by Workstation`, dan `Recent 10 Scan Records` terbarui akurat tanpa error. |

---

### Modul 13 — Folders & Videos SOP (`/videos`)
**Role**: Admin QC (`qa.qc`) & Super Admin (`qa.admin`)

![Gambar 14 — Folders & Videos SOP (/videos)](images/14-videos.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-13.1` | Validasi Nama Barcode Terlarang | 1. Buka `/videos` → klik **Create Folder**.<br>2. Coba buat folder dengan barcode: `CON`, `NUL`, `COM1`, `../hack`, `a/b`. | Semuanya ditolak (validasi client atau server **HTTP 400**); tidak ada folder terbentuk di disk. |
| `TC-13.2` | Buat Folder, Upload Video & Foto, Ubah Durasi & Urutan | 1. Buat folder valid (mis. `QA-SOP-001`, Plant `KIIC`).<br>2. Upload 1 video `.mp4` dan 1 foto `.jpg` (atur durasi foto `5` detik).<br>3. Ubah durasi foto inline menjadi `8` detik.<br>4. Ubah urutan putar (tombol atas/bawah atau drag-drop).<br>5. Klik **Preview** pada video. | Upload berhasil (**HTTP 201**), durasi & urutan tersimpan setelah refresh, preview memutar media melalui `/api/videos/stream/:id?token=...` (**HTTP 200/206**). |
| `TC-13.3` | Uji Keamanan Upload File Palsu | 1. Upload file `fake_video.mp4` (isi sebenarnya teks HTML). | Server menolak berdasarkan pemeriksaan *magic bytes* (**HTTP 400**); file tidak tersimpan di folder upload. |
| `TC-13.4` | Hapus Media & Folder | 1. Hapus media lalu hapus folder uji `QA-SOP-001` via modal konfirmasi. | Media & folder terhapus bersih dari database maupun direktori penyimpanan. |

---

### Modul 14 — Scan Logs & Export (`/logs`)
**Role**: Super Admin / Supervisor / Admin QC (semua PC) & Operator Migrasi (PC sendiri)

![Gambar 15 — Export & Scan Logs (/logs)](images/15-scan-logs.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-14.1` | Filter & Pagination | 1. Buka `/logs`.<br>2. Uji tombol **Today Only**, filter rentang tanggal, filter Workstation, filter Status (`MATCH` / `NOT_FOUND`), pencarian barcode, dan tombol **Reset**. | Tabel dan jumlah total record berubah sesuai filter; tidak ada error 4xx/5xx. |
| `TC-14.2` | Export Excel Multi-Sheet & PDF | 1. Pilih `All Workstations` → klik **Export Excel (.xlsx)**.<br>2. Klik **Export PDF (.pdf)**. | File Excel terunduh dengan sheet terpisah per workstation (tanpa crash meski nama PC mengandung karakter khusus seperti `:`); file PDF terunduh rapi dengan warna status MATCH (hijau) & NOT FOUND (merah). |
| `TC-14.3` | Isolasi Workstation Operator | 1. Login sebagai role yang tidak punya `scan_logs.view_all` (mis. `Operator Migrasi` terikat `PC-LINE-01`), buka `/logs`.<br>2. Coba ubah query API lewat DevTools ke `?computer_code=PC-LINE-02`. | UI mengunci dropdown ke `PC-LINE-01`; backend tetap memaksa filter ke `PC-LINE-01` sehingga data `PC-LINE-02` tidak bocor. |

---

### Modul 15 — Workstation Management & IP Locking (`/computers`)
**Role**: Admin QC (`qa.qc`) & Super Admin (`qa.admin`)

![Gambar 16 — Workstation Management & IP Locking (/computers)](images/16-workstations.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-15.1` | CRUD Workstation & IP Binding | 1. Buka `/computers`, periksa banner **Your Current IP Address**.<br>2. Klik **Add Workstation**, tambah `PC-QA-TEMP` (tanpa IP → Floating).<br>3. Klik **Edit** pada `PC-QA-TEMP`, klik **Use this PC's IP**, simpan → cek indikator Navbar berubah menjadi **Locked Station** (amber).<br>4. Edit kembali dan kosongkan IP → hapus `PC-QA-TEMP`. | Tambah, kunci IP otomatis, buka kunci, dan hapus berjalan mulus (**HTTP 201/200**). |

---

### Modul 16 — Manajemen User (`/users`)
**Role**: Super Admin (`qa.admin`)

![Gambar 17 — User Management (/users)](images/17-users.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-16.1` | CRUD User & Validasi Role Operator | 1. Buka `/users` → klik **Add New User**.<br>2. Pilih role `Operator` → cek field **Employee ID** dan **Workstation** wajib muncul.<br>3. Simpan user uji `qa.temp.op` (kosongkan password agar pakai default).<br>4. Uji pencarian user, Edit User, Reset Password, Reset Lockout, Reset MFA, dan Hapus User uji.<br>5. Cek bahwa akun diri sendiri (`qa.admin`) tidak bisa dihapus. | Semua aksi sukses (**HTTP 200/201**); tombol hapus tidak tampil untuk akun aktif sendiri. |
| `TC-16.2` | Import Bulk User Excel di HTTP LAN | 1. Klik **Excel Template** untuk mengunduh template.<br>2. Buka `/users` di URL HTTP LAN `:3011` → klik **Import Excel**.<br>3. Upload template dengan 1 baris valid & 1 baris invalid → **Preview** → centang baris valid saja → **Commit**. | Tidak ada crash `crypto.randomUUID`; baris invalid teridentifikasi sebelum commit; baris valid masuk & kredensial sementara ditampilkan; hapus user uji setelah selesai. |

---

### Modul 17 — Manajemen Role (`/roles`)
**Role**: Super Admin (`qa.admin`)

![Gambar 18 — Manajemen Role (/roles)](images/18-roles.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-17.1` | Tambah / Salin / Edit Role & Validasi Menu | 1. Buka `/roles` → klik **Salin role** pada `Supervisor` → beri nama `QA Custom Role`.<br>2. Coba centang menu yang permission-nya belum dicentang → pastikan muncul tawaran *Centang permission otomatis*.<br>3. Atur 1 Area Scope (mis. hanya `KIIC Assembly 1st Floor`) → simpan.<br>4. Pastikan role sistem bawaan (`Super Admin`, `Operator`, dll.) tombol **Hapus**-nya nonaktif. | Role tersimpan (**HTTP 201**); pratinjau sidebar cocok; role sistem tidak bisa dihapus; hapus `QA Custom Role` setelah verifikasi. |
| `TC-17.2` | Efek Instan Perubahan Role pada Sesi Aktif | 1. Assign 1 user uji ke `QA Custom Role`, login di browser/Incognito ke-2.<br>2. Dari `qa.admin`, cabut 1 permission (mis. `inspection.delete`) pada role tersebut lalu simpan.<br>3. Dari browser ke-2 (tanpa logout), coba panggil aksi hapus. | Request langsung ditolak **HTTP 403** pada permintaan berikutnya sesuai pesan sistem (*berlaku termasuk sesi yang sedang aktif*). |

---

### Modul 18 — Audit Log Aktivitas (`/audit`)
**Role**: Admin QC (`qa.qc`) & Super Admin (`qa.admin`)

![Gambar 19 — Audit Log Aktivitas (/audit)](images/19-audit-logs.png)

| ID | Skenario | Langkah Eksekusi | Expected Result |
| --- | --- | --- | --- |
| `TC-18.1` | Jejak Audit Lengkap & JSON Diff | 1. Buka `/audit` setelah menyelesaikan Modul 05–17.<br>2. Filter berdasarkan **Aksi** (`inspection.create`, `inspection.edit_request.create`, `inspection.edit_request.approve`, `inspection.edit_request.reject`, `inspection.update_direct`, `inspection.delete`, `inspection.restore`).<br>3. Klik **Lihat JSON** pada masing-masing baris. | Setiap aksi kritis tercatat lengkap dengan waktu, aktor (`@username`), entitas & ID, serta snapshot `Before` dan `After` yang akurat (tidak pernah menyimpan password/hash/JWT). |

---

## 6. SOP Pengujian Lintas Perangkat, HTTP LAN & Android APK

### 6.1 Checklist Khusus HTTP LAN Non-HTTPS (`http://<IP-SERVER>:3011`)
> [!WARNING]
> Browser modern (Chrome/Edge) menonaktifkan `crypto.randomUUID` dan `navigator.clipboard` pada alamat HTTP LAN non-localhost. Semua 5 titik berikut **WAJIB** lulus langsung lewat IP LAN (bukan `localhost`):
- [ ] Operator kirim **Input Inspeksi Baru** (`/inspections/new`) → `HTTP 201`.
- [ ] Operator kirim **Ajukan Ubah** (`/inspections`) → `HTTP 201` (bukan 400 `operation_id wajib valid`).
- [ ] Admin QC / Super Admin jalankan **Import Master Excel** (`/master`) → tidak crash.
- [ ] Super Admin jalankan **Import User Excel** (`/users`) → tidak crash.
- [ ] Klik **Salin Secret MFA** (Navbar → MFA) dan **Salin Link/SHA-256 APK** (`/download-app`) → berhasil masuk clipboard tanpa error Console.

### 6.2 Checklist Responsif Mobile (`390 × 844`)

![Gambar 20 — Tampilan Responsif Mobile 390×844 Form Input Inspeksi](images/20-mobile-inspection.png)
- [ ] `/login`: form terpusat rapi, input dan tombol `Sign In` tidak terpotong.
- [ ] `/inspections/new`: seluruh kolom Part, OK/NG/Repair, dan baris Detail NG dapat diisi nyaman tanpa horizontal overflow yang merusak tombol **Kirim Data Inspeksi**.
- [ ] `/inspections`: tabel dapat di-scroll horizontal mulus; modal **Edit**, **Detail**, **Hapus**, dan **Tolak** tetap muat di layar dengan tombol aksi terjangkau.
- [ ] `/inspection-dashboard`: kartu KPI & grafik menumpuk rapi ke 1–2 kolom.

### 6.3 Checklist Aplikasi Android APK Native
1. Unduh APK dari `/download-app`, verifikasi hash SHA-256 cocok, lalu instal di perangkat Android uji.
2. **Konfigurasi Server**: saat pertama dibuka (atau lewat tombol **Atur Server** di `/login` / Navbar), masukkan URL server Dev (`http://<IP-LAN>:3011` atau URL Cloudflare), pastikan indikator server berubah hijau/teal.
3. **Alur Inti Mobile**: login sebagai `QA-OP-01` → tes kamera scanner `/scan` → input inspeksi `/inspections/new` → ajukan edit di `/inspections`.
4. **Tombol Back Hardware Android**:
   - Saat sebuah modal (`[role="dialog"]`) sedang terbuka, tekan tombol **Back** Android → harus menutup modal (bukan keluar aplikasi).
   - Saat di sub-halaman (mis. `/inspections`), tekan **Back** → kembali ke halaman sebelumnya.
   - Saat di halaman akar (`/`, `/scan`, `/login`), tekan **Back** → keluar aplikasi dengan bersih.
5. **Unduh / Share Export**: tes export Excel/PDF di Android → pastikan Capacitor Filesystem/Share berjalan tanpa crash.

---

## 7. SOP Pengujian Keamanan, Isolasi Data & Ketahanan Jaringan

| ID | Kategori Uji | Langkah Pengujian | Kriteria Lulus |
| --- | --- | --- | --- |
| `SEC-QA-01` | Akses Langsung Folder `/uploads` | Akses langsung `http://<host>/uploads/KIIC/.../file.mp4` di browser. | **Wajib HTTP 404** (file media tidak boleh terekspos sebagai static file publik). |
| `SEC-QA-02` | Streaming Tanpa / Salah Token | Panggil `GET /api/videos/stream/<id>` tanpa `?token=` dan dengan token milik video lain / expired. | **Wajib HTTP 403 Forbidden**. |
| `SEC-QA-03` | Broken Object Level Authorization (BOLA) | Pakai token `QA-OP-01` untuk memanggil `GET /api/inspections/<id_milik_admin>`, `PUT /api/inspections/<id>`, `DELETE /api/inspections/<id>`, dan `POST /api/inspections/<id>/restore`. | Seluruhnya **wajib ditolak HTTP 403**. |
| `SEC-QA-04` | Pembatasan Area Scope Role | Buat role dengan `area_scopes` hanya `KIIC Assembly 1st Floor`; coba kirim `POST /api/inspections` atau `GET /api/inspections?working_area_id=<area_lain>`. | **Wajib HTTP 403** (`Anda tidak memiliki izin akses untuk area kerja tersebut`). |
| `SEC-QA-05` | Ketahanan Putus Koneksi & Anti-Duplikat | 1. Isi `/inspections/new` sampai siap kirim.<br>2. Di DevTools → Network, ubah throttling ke **Offline** → klik **Kirim Data Inspeksi**.<br>3. Kembalikan ke **Online** → klik **Kirim Data Inspeksi** lagi. | Muncul peringatan koneksi terputus, data form tetap aman; saat kirim ulang berhasil **1 batch saja** tanpa duplikasi. |
| `SEC-QA-06` | Kebersihan Log & Token | Periksa Console & pesan error UI setelah seluruh pengujian. | Tidak ada kebocoran stack trace SQL, kredensial DB, atau JWT di pesan error UI. |

---

## 8. Automated Quality Gate & Pembersihan Data Uji

### 8.1 Perintah Verifikasi Otomatis Wajib (Sebelum Merge / Deploy)
Jalankan seluruh perintah berikut dari root repositori (`d:\Rifqi\kerja\scanner-quality`) dan pastikan semuanya keluar dengan **exit code `0`**:

```powershell
# 1. Lint & Build Client (Frontend)
npm.cmd --prefix client run lint
npm.cmd --prefix client run build

# 2. Lint, Build & Unit/Security Tests Server (Backend)
npm.cmd --prefix server run lint
npm.cmd --prefix server run build
npm.cmd --prefix server test
```

### 8.2 SOP Pembersihan Data Uji Pasca QA
Setelah seluruh skenario uji di environment Dev/Local selesai dan bukti uji (screenshot/log) sudah disimpan:
1. Hapus folder & video uji (`QA-SOP-001`) melalui `/videos`.
2. Hapus workstation uji (`PC-QA-TEMP`) melalui `/computers`.
3. Hapus user & role custom uji (`qa.temp.op`, `QA Custom Role`) melalui `/users` dan `/roles`.
4. Nonaktifkan atau hapus part/jenis NG dummy (`QA-TMP-001`) di `/master`.
5. Bersihkan batch inspeksi uji QA dari database dev/lokal (bila diminta lingkungan bersih sebelum demo/UAT), **tanpa menghapus** 4 akun uji standar (`qa.admin`, `qa.qc`, `qa.sup`, `qa.op`) jika masih dipakai oleh tim QC untuk UAT.

---

## 9. Standar Pelaporan Bug, Klasifikasi Severity & Kriteria Go/No-Go

### 9.1 Klasifikasi Severity Bug

| Level | Definisi | Contoh | Dampak Rilis |
| --- | --- | --- | --- |
| **P0 — Blocker** | Aplikasi crash, tidak bisa login, data hilang/korup, gagal simpan alur utama, atau celah keamanan kritikal (BOLA/RBAC tembus). | Operator gagal simpan edit inspeksi (`HTTP 400/500`), bocor data antar role, build/migrasi gagal. | **NO-GO (Wajib diperbaiki & diuji ulang sebelum rilis)** |
| **P1 — Critical** | Fitur utama gagal di skenario penting (mis. HTTP LAN, approval, soft delete, export rusak) tanpa *workaround* layak. | Crash `crypto.randomUUID` saat import di HTTP LAN, angka KPI dashboard salah hitung. | **NO-GO (Wajib diperbaiki sebelum rilis)** |
| **P2 — Major** | Gangguan fungsi atau UX signifikan yang masih punya *workaround*, mis. pesan error tertutup modal, layout mobile terpotong. | Error validasi modal tidak terlihat, kolom defect tanpa label. | Harus diperbaiki sebelum Go-Live atau disetujui tertulis oleh Product Owner. |
| **P3 — Minor** | Typo, ketidakkonsistenan bahasa/spacing kecil, warning minor tanpa dampak fungsi. | Perbedaan kapitalisasi label, ikon sedikit tidak sejajar. | Dapat dijadwalkan di iterasi berikutnya. |

### 9.2 Template Wajib Laporan Bug (Defect Report)

> [!CAUTION]
> **DILARANG** menyalin token JWT, cookie sesi, atau header `Authorization: Bearer ...` ke dalam tiket bug, chat, atau tangkapan layar laporan.

```markdown
- **ID Bug**: BUG-QGATE-XXX
- **Severity**: P0 / P1 / P2 / P3
- **Modul & URL**: (mis. Riwayat Inspeksi — http://<IP>:3011/inspections)
- **Role & Akun Uji**: (mis. Operator — QA-OP-01)
- **Perangkat & Browser**: (mis. Windows 11 / Chrome 136 / 1440x900 atau Android APK v1.0.0)
- **Langkah Reproduksi**:
  1. ...
  2. ...
  3. ...
- **Hasil Aktual (Actual Result)**: (tuliskan gejala UI persis + pesan error)
- **Hasil Diharapkan (Expected Result)**: (rujuk ID TC / Test Oracle di SOP ini)
- **Bukti Teknis**:
  - Console Error: `...`
  - Network: `<METHOD> <URL> -> HTTP <STATUS>` + JSON response error (tanpa token!)
  - Screenshot / Rekaman layar terlampir
```

### 9.3 Kriteria Kelulusan Rilis (Exit Criteria — Go / No-Go)
Rilis dari `development` ke `main` (Production) dinyatakan **GO** hanya jika **SEMUA** syarat berikut terpenuhi:
1. **0 bug terbuka** berstatus `P0 (Blocker)` dan `P1 (Critical)`.
2. **100% test case** pada Modul 01–18 dan Checklist HTTP LAN (`Bagian 6.1`) berstatus **PASS**.
3. **100% Automated Gate** (`client lint`, `client build`, `server lint`, `server build`, `server test`) lulus dengan **0 error / 0 failed test**.
4. **Uji Keamanan (`SEC-QA-01` s.d. `SEC-QA-06`)** seluruhnya **PASS**.
5. Apabila ada perubahan kode frontend dan aplikasi Android digunakan di lini produksi, file **APK Android telah di-compile ulang** dan diverifikasi hash SHA-256-nya di `/download-app`.
6. Lembar Sign-Off UAT di bawah ini telah ditandatangani oleh QA, Perwakilan QC, dan IT.

---

## 10. Lembar Ceklis Eksekusi & Persetujuan UAT (Sign-Off)

**Commit Hash yang Diuji**: `____________________________`  
**Environment Uji**: `[ ] Local  [ ] Dev LAN (:3011)  [ ] Android APK`  
**Tanggal Pelaksanaan**: `____ / ____ / 2026`

| No | Area Pengujian | Total TC | Pass | Fail | Blocked | Catatan / ID Bug |
| --- | --- | :---: | :---: | :---: | :---: | --- |
| 1 | Modul 01 — Public Scanner Mode (`/scan`) | 4 | | | | |
| 2 | Modul 02 — Unduh App Android & PWA (`/download-app`) | 3 | | | | |
| 3 | Modul 03 — Auth, Password, MFA & Lockout (`/login`) | 5 | | | | |
| 4 | Modul 04 — Profil, Tema & Access Denied | 3 | | | | |
| 5 | Modul 05 — Form Input Inspeksi (`/inspections/new`) | 5 | | | | |
| 6 | Modul 06 — Riwayat & Ajukan Edit Operator (`/inspections`) | 5 | | | | |
| 7 | Modul 07 — Antrean Approval Supervisor | 4 | | | | |
| 8 | Modul 08 — Edit Langsung, Soft Delete & Pulihkan | 5 | | | | |
| 9 | Modul 09 — Dashboard Inspeksi IRQ (`/inspection-dashboard`) | 3 | | | | |
| 10 | Modul 10 — Data Master Inspeksi (`/master`) | 4 | | | | |
| 11 | Modul 11 — Import Riwayat Excel & Alias Inspector (`/imports`) | 3 | | | | |
| 12 | Modul 12 — Quality Gate Dashboard (`/dashboard`) | 1 | | | | |
| 13 | Modul 13 — Folders & Videos SOP (`/videos`) | 4 | | | | |
| 14 | Modul 14 — Scan Logs & Export (`/logs`) | 3 | | | | |
| 15 | Modul 15 — Workstations & IP Locking (`/computers`) | 1 | | | | |
| 16 | Modul 16 — Manajemen User (`/users`) | 2 | | | | |
| 17 | Modul 17 — Manajemen Role (`/roles`) | 2 | | | | |
| 18 | Modul 18 — Audit Log Aktivitas (`/audit`) | 1 | | | | |
| 19 | Uji HTTP LAN, Mobile `390×844` & Android APK | 14 | | | | |
| 20 | Uji Keamanan & Ketahanan Jaringan (`SEC-QA-01..06`) | 6 | | | | |
| 21 | Automated Gate (Lint, Build, Unit Tests) | 5 | | | | |

### Keputusan Akhir UAT
- [ ] **GO (Disetujui untuk Merge & Deploy ke Production)**
- [ ] **NO-GO (Ditunda — Perlu Perbaikan & Re-Test)**

| Peran | Nama | Tanggal | Tanda Tangan / Persetujuan |
| --- | --- | --- | --- |
| **Senior QA / Tester** | | | |
| **Lead QC / Supervisor** | | | |
| **IT Developer / Release Owner** | | | |
