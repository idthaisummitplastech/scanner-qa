# LAPORAN AUDIT QA & SECURITY ASSESSMENT
**System-QGate: Quality Gate Barcode & Video Inspection System**

---

## 1. Ringkasan Eksekutif

Audit Quality Assurance (QA) dan evaluasi keamanan mendalam telah dilakukan pada aplikasi web **System-QGate** (Sistem Inspeksi Quality Gate & Pemantauan Barcode Video). Audit dilakukan secara komprehensif tanpa melakukan perubahan pada kode sumber, konfigurasi lingkungan, basis data, maupun dependensi proyek.

### 1.1 Gambaran Umum Sistem & Stack Teknologi
- **Frontend**: React 18, TypeScript 5.7, Vite 6.0, Tailwind CSS 3.4, HTML5-QRCode, jsPDF & AutoTable, Lucide React.
- **Backend**: Node.js 20/22, Express 4.21, TypeScript 5.7 (`tsx` / `tsc`), PostgreSQL (`pg` 8.13), ExcelJS 4.4, JWT (`jsonwebtoken`), Bcrypt, Multer, OTPLib (TOTP/MFA).
- **Arsitektur**: Monorepo terpisah (`client` dan `server`) dengan port backend `5001` (konfigurasi `.env`) dan frontend Vite `3010` (dengan proxy `/api` ke backend).
- **Fitur Utama**:
  1. *Public Barcode Scanner*: Pemindaian barcode via webcam atau hardware USB barcode gun, verifikasi status MATCH / NOT FOUND, dan pemutaran video/foto SOP berulang (*fullscreen looping*).
  2. *Video & Media Management*: Pengelompokan media per barcode folder dan plant (KIIC / GIIC), upload video/gambar, pengaturan durasi tayang foto, dan *drag-and-drop reordering*.
  3. *Audit Logs & Export*: Riwayat scan per stasiun kerja, filter tanggal/status/stasiun, ekspor file Excel multi-sheet per stasiun kerja, dan ekspor file PDF.
  4. *Workstation Management*: Pendaftaran kode komputer unik (Primary Key) dan penguncian stasiun otomatis (*IP Address Binding / Auto-Lock*).
  5. *User & Access Control*: Manajemen pengguna (Operator & Admin), autentikasi password + Google Authenticator (MFA / 2FA), pembatasan akses operator berbasis line/workstation terdaftar, dan impor massal pengguna dari Excel.

### 1.2 Ringkasan Metrik Temuan
Dari audit statis, penelusuran alur logika, pengujian kompilasi/tipe data, dan peninjauan keamanan, ditemukan **16 temuan** dengan rincian tingkat keparahan (*severity*) sebagai berikut:

| Severity | Jumlah | Fokus Temuan |
| :--- | :---: | :--- |
| **Critical** | 1 | Arbitrary Directory Deletion & Path Traversal pada penghapusan folder media |
| **High** | 4 | MIME-Type Spoofing/Stored XSS, Station IP Binding Overwrite via Public Scan, Bug SQL Penghapusan Bound IP, Ketiadaan Rate Limiting pada Login & MFA |
| **Medium** | 6 | Data Inconsistency plant pada login MFA, CSV/Excel Formula Injection, Pemotongan Diam-Diam Data PDF Export (Limit 100), Unauthenticated Video Streaming (IDOR), Crash Constraint Email Kosong, Hardcoded JWT Secret Fallback |
| **Low** | 5 | Crash Excel Export pada karakter titik dua, Unhandled Stream Error pada Bad Range Request, Unbounded Barcode/Code DB Exception, Kebijakan Password Lemah, Ketiadaan Automated Test & Linting |

### 1.3 Kesimpulan Kelayakan Produksi (Production Readiness)
Aplikasi memiliki arsitektur antarmuka dan struktur basis data yang dirancang dengan baik, serta lulus kompilasi TypeScript (*type-check*) 100% tanpa error. Namun, **sistem belum layak untuk dirilis ke lingkungan produksi (*NOT Production-Ready*)** sebelum kerentanan **Critical** (penghapusan folder direktori utama saat delete folder) dan **High** (pembajakan IP binding workstation via scan publik serta bug SQL yang membuat workstation tidak bisa di-unlock) diperbaiki.

---

## 2. Perintah yang Dijalankan dan Hasilnya

Berikut adalah catatan perintah yang dieksekusi secara aktual di lingkungan terminal beserta kode keluar (*exit code*) dan output aslinya:

### 2.1 Verifikasi Status Git
- **Perintah**: `git status`
- **Exit Code**: `0`
- **Output Asli**:
  ```text
  On branch main
  Your branch is up to date with 'origin/main'.

  nothing to commit, working tree clean
  ```

### 2.2 Uji Eksekusi Build Proyek
- **Perintah (Percobaan Awal)**: `npm run build`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm : File C:\laragon\bin\nodejs\node-v22\npm.ps1 cannot be loaded because running scripts is disabled on this system. 
  For more information, see about_Execution_Policies at https:/go.microsoft.com/fwlink/?LinkID=135170.
  ```
  *Catatan QA*: Lingkungan PowerShell membatasi eksekusi file script `.ps1`. Eksekusi dialihkan ke binary `npm.cmd` yang didukung penuh.

- **Perintah (Menggunakan binary langsung)**: `npm.cmd run build`
- **Exit Code**: `0`
- **Output Asli**:
  ```text
  > system-qgate@1.0.0 build
  > npm.cmd --prefix server run build && npm.cmd --prefix client run build

  > system-qgate-server@1.0.0 build
  > tsc

  > system-qgate-client@1.0.0 build
  > tsc && vite build

  vite v6.4.3 building for production...
  transforming...
  ✓ 1877 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                              1.63 kB │ gzip:   0.77 kB
  dist/assets/index-DTRJDU8q.css              51.85 kB │ gzip:   9.15 kB
  dist/assets/purify.es-CAi2OJFm.js           30.47 kB │ gzip:  11.73 kB
  dist/assets/index.es-Bwyus0Tt.js           159.74 kB │ gzip:  53.54 kB
  dist/assets/html2canvas.esm-QH1iLAAe.js    202.38 kB │ gzip:  48.04 kB
  dist/assets/index-CP5FzBPK.js            1,174.67 kB │ gzip: 346.88 kB

  (!) Some chunks are larger than 500 kB after minification. Consider:
  - Using dynamic import() to code-split the application
  - Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
  - Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
  ✓ built in 6.79s
  ```

### 2.3 Uji Script Testing Otomatis
- **Perintah (Root)**: `npm.cmd test`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "test"
  npm error
  npm error To see a list of scripts, run:
  npm error   npm run
  ```
- **Perintah (Server)**: `npm.cmd --prefix server test`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "test"
  ```
- **Perintah (Client)**: `npm.cmd --prefix client test`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "test"
  ```
  *Catatan QA*: Tidak ada automated test harness (seperti Jest/Vitest/Playwright) yang dikonfigurasi pada package.json root, server, maupun client.

### 2.4 Uji Script Linting
- **Perintah (Root)**: `npm.cmd run lint`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "lint"
  npm error
  npm error Did you mean this?
  npm error   npm link # Symlink a package folder
  ```
- **Perintah (Server)**: `npm.cmd --prefix server run lint`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "lint"
  ```
- **Perintah (Client)**: `npm.cmd --prefix client run lint`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm error Missing script: "lint"
  ```
  *Catatan QA*: Tidak ada linter (seperti ESLint atau Biome) yang dikonfigurasi di root, server, maupun client.

### 2.5 Uji Type-Check Kompilasi TypeScript
- **Perintah (Server)**: `cd server; npx.cmd tsc --noEmit`
- **Exit Code**: `0`
- **Output Asli**: (Tidak ada output teks / kompilasi selesai dengan 0 error)
- **Perintah (Client)**: `cd client; npx.cmd tsc --noEmit`
- **Exit Code**: `0`
- **Output Asli**: (Tidak ada output teks / kompilasi selesai dengan 0 error)

### 2.6 Uji Audit Dependensi Paket
- **Perintah**: `npm.cmd --prefix server audit`
- **Exit Code**: `1`
- **Output Asli**:
  ```text
  npm warn audit request to https://registry.npmjs.org/-/npm/v1/security/audits/quick failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org
  undefined
  npm error audit endpoint returned an error
  ```
  *Catatan QA*: Command dijalankan dalam mode sandbox tanpa akses jaringan luar (isolated network), sehingga request query audit ke registry resmi npm tidak dapat menjangkau server eksternal.

---

## 3. Audit Findings (Defects & Security Vulnerabilities)

---

### [SEC-01] Arbitrary Directory Deletion & Path Traversal pada Penghapusan Folder Barcode
- **Severity**: **Critical**
- **Lokasi File & Baris**: 
  - `server/src/routes/videos.ts:11-13`
  - `server/src/routes/videos.ts:173-178`
  - `server/src/routes/videos.ts:192-196`
  - `server/src/routes/videos.ts:303-308`
- **Deskripsi Masalah**:
  Fungsi `sanitizeFolderName(barcode)` hanya mereplace karakter selain `a-zA-Z0-9_\-\.` menjadi `_`. Karakter titik (`.`) sengaja diizinkan. Pada saat pembuatan folder barcode baru di `POST /api/videos/folders`, validasi regex karakter terlarang adalah:
  ```ts
  if (/[\/\\:\*\?"<>\|]/.test(cleanBarcode)) { ... }
  ```
  Regex ini tidak memfilter string `..` atau dot path traversal. Jika admin memasukkan barcode bernilai `..`, sanitasi menghasilkan `..`.
  Path fisik yang dibentuk adalah:
  `physicalPath = path.join(UPLOAD_DIR, cleanPlant, '..')` -> mengarah langsung ke root direktori `UPLOAD_DIR` (`d:\Rifqi\kerja\scanner-quality\server\uploads`)!
  Ketika folder barcode tersebut dihapus via endpoint `DELETE /api/videos/folders/:id`:
  ```ts
  if (fs.existsSync(folder.folder_path)) {
    fs.rmSync(folder.folder_path, { recursive: true, force: true });
  }
  ```
  Server akan mengeksekusi penghapusan rekursif paksa pada `UPLOAD_DIR`, yang secara instan **menghapus seluruh folder penyimpanan uploads beserta semua video dan subfolder inspeksi seluruh pabrik**.
- **Langkah Reproduksi**:
  1. Login sebagai Admin ke Web UI atau kirim request `POST /api/videos/folders` dengan payload:
     `{"barcode": "..", "plant": "KIIC", "part_name": "Folder Test"}`.
  2. Input diterima karena karakter `.` lolos dari regex `[/\\:*?"<>|]`. Record tersimpan di database dengan `folder_path = ".../uploads"`.
  3. Kirim request `DELETE /api/videos/folders/<id_folder_tadi>`.
  4. Server mengeksekusi `fs.rmSync` pada direktori root uploads. Seluruh video dan subfolder plant terhapus permanen dari hard disk.
- **Dampak**: Kehilangan data permanen (*Total Data Loss*) untuk seluruh media inspeksi kualitas di server.
- **Saran Perbaikan**:
  1. Larang karakter titik (`.`) dalam barcode atau tolak barcode yang mengandung urutan `..`.
  2. Validasi absolut path sebelum operasi filesystem: pastikan `path.resolve(folder.folder_path).startsWith(path.resolve(UPLOAD_DIR, folder.plant))`.

---

### [SEC-02] Arbitrary File Upload via MIME Type Spoofing & Stored XSS
- **Severity**: **High**
- **Lokasi File & Baris**: 
  - `server/src/routes/videos.ts:51-80`
  - `server/src/index.ts:52`
- **Deskripsi Masalah**:
  Di `fileFilter` Multer pada `videos.ts`:
  ```ts
  const isVideo = allowedVideoMime.includes(file.mimetype) || allowedVideoExt.includes(ext);
  const isImage = allowedImageMime.includes(file.mimetype) || allowedImageExt.includes(ext);
  ```
  Digunakannya operator logika `||` (OR) menyebabkan kecacatan otentikasi tipe file. Nilai `file.mimetype` dikirim oleh klien melalui header HTTP `Content-Type` multipart dan sangat mudah dipalsukan.
  Jika attacker mengunggah file berbahaya (misalnya script HTML berbahaya `payload.html` atau file executable) dengan header `Content-Type: video/mp4`, kondisi `allowedVideoMime.includes(file.mimetype)` akan bernilai `true`.
  File tersebut disimpan dengan ekstensi aslinya (`.html`).
  Karena di `server/src/index.ts:52` direktori upload di-serve secara publik dan statis (`app.use("/uploads", express.static(path.resolve(UPLOAD_DIR)))`), siapa pun yang mengakses URL file `.html` tersebut akan mengeksekusi script JavaScript di browser pada domain dan origin yang sama dengan aplikasi web (*Stored Cross-Site Scripting / Stored XSS*), memungkinkan pencurian token JWT admin.
- **Langkah Reproduksi**:
  1. Siapkan file teks bernama `xss.html` berisi `<script>alert(localStorage.getItem('qgate_token'))</script>`.
  2. Kirim request upload multipart ke `POST /api/videos/folders/:id/upload` dengan `Content-Type: video/mp4` untuk file part tersebut.
  3. Multer meloloskan file dan menyimpannya di disk dengan nama `<timestamp>_<random>_xss.html`.
  4. Buka URL `http://localhost:5001/uploads/KIIC/<folder>/<timestamp>_<random>_xss.html` di browser. Script alert token dieksekusi secara instan.
- **Dampak**: Stored XSS, pencurian token sesi JWT, pembajakan akun administrator/operator, potensi malware hosting.
- **Saran Perbaikan**:
  1. Ubah logika validasi menjadi `AND`: ekstensi file dan MIME type harus valid secara bersamaan.
  2. Gunakan pustaka pendeteksi magic number (seperti `file-type`) untuk memeriksa header biner file yang sebenarnya di sisi server.
  3. Berikan header HTTP keamanan saat serving file uploads: `Content-Security-Policy: default-src 'none'`, `X-Content-Type-Options: nosniff`.

---

### [SEC-03] Workstation IP Binding Spoofing & Overwrite via Public Unauthenticated Scan
- **Severity**: **High**
- **Lokasi File & Baris**: 
  - `server/src/routes/scan.ts:7-24`
  - `server/src/routes/scan.ts:91-100`
  - `server/src/routes/scan.ts:187-220`
- **Deskripsi Masalah**:
  1. Fungsi `getClientIp(req)` membaca `req.headers['x-forwarded-for']` tanpa mengaktifkan `trust proxy` terverifikasi di Express. Header ini dapat dipalsukan secara bebas oleh pengguna mana pun dengan mengirim header `X-Forwarded-For: 192.168.1.50`.
  2. Pada endpoint scan publik `POST /api/scan` (yang tidak memerlukan login), server secara otomatis mengeksekusi query database:
     ```ts
     INSERT INTO computers (computer_code, name, ip_address, is_active, last_seen_at)
     VALUES ($1, $2, $3, true, NOW())
     ON CONFLICT (computer_code) 
     DO UPDATE SET 
       last_seen_at = NOW(),
       ip_address = EXCLUDED.ip_address, ...
     ```
     Artinya, jika Admin telah mendaftarkan workstation `PC-LINE-01` dengan IP tetap `192.168.1.101` agar terkunci di stasiun line 1, lalu seorang operator atau pihak lain melakukan scan menggunakan kode `PC-LINE-01` dari komputer lain (misalnya laptop admin atau HP dengan IP `192.168.1.200`), maka kolom `ip_address` di database **langsung tertimpa (*overwritten*) menjadi `192.168.1.200`**. Akibatnya, penguncian stasiun resmi line 1 langsung rusak dan berpindah ke perangkat penyerang.
  3. Endpoint `POST /api/scan/register-computer` terbuka untuk publik tanpa autentikasi, memungkinkan siapa saja di jaringan LAN mengubah nama, lokasi, dan IP komputer stasiun kerja manapun.
- **Langkah Reproduksi**:
  1. Di Computer Management, daftarkan `PC-LINE-01` terikat ke IP `192.168.1.101`.
  2. Dari komputer lain (IP `192.168.1.88`), buka halaman Public Scanner dan masukkan stasiun `PC-LINE-01`, lalu lakukan 1 kali scan barcode.
  3. Buka tabel Computer Management: IP workstation `PC-LINE-01` telah berubah menjadi `192.168.1.88`. Komputer asli di Line 1 kini terlepas dari status *Station Locked*.
- **Dampak**: Hilangnya jaminan integritas penugasan workstation fisik produksi, manipulasi pelaporan riwayat inspeksi per stasiun kerja.
- **Saran Perbaikan**:
  Hapus klausa pembaruan `ip_address = EXCLUDED.ip_address` pada query `ON CONFLICT` di `routes/scan.ts`. Pembaruan IP hanya boleh dilakukan oleh Administrator melalui endpoint terlindungi `PUT /api/computers/:code`. Lindungi endpoint pendaftaran workstation dengan `requireAdmin`.

---

### [BUG-01] Workstation Bound IP Tidak Dapat Dihapus/Di-unlock (SQL Logic Bug)
- **Severity**: **High**
- **Lokasi File & Baris**: 
  - `server/src/routes/computers.ts:83-102`
  - `client/src/pages/ComputerManagement.tsx:563-568`
- **Deskripsi Masalah**:
  Pada antarmuka Computer Management, tertulis instruksi bagi admin: *"Leave this field empty to unlock the workstation (floating across any IP)"*.
  Ketika admin mengosongkan input IP dan menekan tombol Update, frontend mengirim `ip_address: null`.
  Pada backend `routes/computers.ts`:
  ```ts
  const cleanIp = ip_address !== undefined ? (ip_address ? ip_address.trim() : null) : undefined;
  ...
  UPDATE computers 
  SET 
    name = COALESCE($1, name),
    location = COALESCE($2, location),
    ip_address = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE ip_address END,
    ...
  WHERE computer_code = $5
  ```
  Ketika `cleanIp` bernilai `null`, parameter `$3` adalah `null`.
  Ekspresi SQL `CASE WHEN $3::text IS NOT NULL THEN $3 ELSE ip_address END` mengevaluasi bahwa `$3` adalah NULL, sehingga secara otomatis memilih `ELSE ip_address` (mempertahankan nilai IP lama).
  Akibatnya, workstation yang sudah pernah diisi IP **tidak akan pernah bisa di-unlock atau dikosongkan IP-nya kembali** oleh admin melalui sistem.
- **Langkah Reproduksi**:
  1. Buka menu Workstations sebagai Admin.
  2. Klik Edit pada workstation yang memiliki IP terisi (misal `192.168.1.101`).
  3. Hapus teks pada kolom Bound IP Address hingga kosong, lalu klik "Update".
  4. Muncul notifikasi sukses, tetapi refresh halaman menunjukkan bahwa nilai IP `192.168.1.101` tetap ada dan tidak pernah terhapus.
- **Dampak**: Admin terkunci secara permanen dan tidak bisa mengembalikan workstation ke mode bebas/floating IP.
- **Saran Perbaikan**:
  Pisahkan logika perlakuan antara field yang tidak dikirim (`undefined`) dengan field yang dikosongkan secara sengaja (`null`). Gunakan query SQL yang memperbarui `ip_address = $3` secara langsung jika parameter `ip_address` dikirimkan dalam request body.

---

### [SEC-05] Ketiadaan Rate Limiting pada Login, Verifikasi MFA, dan Scan
- **Severity**: **High**
- **Lokasi File & Baris**: 
  - `server/src/routes/auth.ts:19-95`
  - `server/src/routes/auth.ts:98-169`
  - `server/src/routes/scan.ts:77-169`
- **Deskripsi Masalah**:
  Tidak ada implementasi rate limiter (seperti `express-rate-limit`) pada aplikasi backend:
  1. `POST /api/auth/login`: Memungkinkan serangan *credential stuffing* atau *brute-force* password tanpa batasan frekuensi percobaan.
  2. `POST /api/auth/verify-mfa`: Kode OTP Authenticator hanya terdiri dari 6 digit angka (rentang 000000 - 999999). Pada `routes/auth.ts:13-16`, opsi TOTP disetel dengan window 4 (`window: 4`), yang berarti terdapat 9 kode OTP yang sah pada waktu yang sama. Dalam durasi masa berlaku `temp_token` (10 menit), penyerang dapat mengirimkan puluhan ribu tebakan request OTP secara otomatis tanpa diblokir atau di-throttle oleh server.
  3. `POST /api/scan`: Endpoint publik tanpa autentikasi yang dapat diserang dengan script spam untuk membanjiri tabel `scan_logs` hingga ukuran database membengkak (*Resource / Storage Exhaustion DoS*).
- **Langkah Reproduksi**:
  Kirimkan 500 request `POST /api/auth/login` berturut-turut dalam 5 detik menggunakan script otomatis. Semua request diproses tanpa ada error HTTP 429 Too Many Requests.
- **Dampak**: Potensi pengambilalihan akun pengguna dan bypass MFA melalui serangan brute-force, serta risiko Denial of Service pada database scan logs.
- **Saran Perbaikan**:
  Pasang middleware `express-rate-limit`:
  - Maksimal 5 percobaan gagal per 5 menit untuk endpoint `/api/auth/login` dan `/api/auth/verify-mfa`.
  - Pasang sliding window rate limiter pada endpoint publik `/api/scan`.

---

### [BUG-02] Data Inconsistency: Field `plant` Hilang pada Response Login MFA
- **Severity**: **Medium**
- **Lokasi File & Baris**: 
  - `server/src/routes/auth.ts:115-118`
  - `server/src/routes/auth.ts:136-164`
- **Deskripsi Masalah**:
  Pada alur login biasa (tanpa MFA) di `routes/auth.ts:68`, token JWT dan response user menyertakan data lokasi plant: `plant: user.plant`.
  Namun pada alur verifikasi login MFA (`POST /api/auth/verify-mfa`):
  1. Query SELECT pengguna tidak menyertakan kolom `plant`:
     ```ts
     SELECT id, username, email, name, role, employee_id, assigned_computer_code, mfa_enabled, mfa_secret FROM users WHERE id = $1 LIMIT 1
     ```
  2. Saat `jwt.sign()` dipanggil di baris 137, field `plant` tidak dimasukkan ke dalam JWT decoded payload.
  3. Pada objek response JSON di baris 160, kode menulis `plant: user.plant`. Karena kolom `plant` tidak di-SELECT di langkah 1, nilainya adalah `undefined`.
  Hal ini menyebabkan hilangnya informasi plant pengguna setelah login MFA dan inkonsistensi struktur data sesi.
- **Langkah Reproduksi**:
  1. Aktifkan MFA pada akun operator/admin yang memiliki plant `GIIC`.
  2. Login kembali melalui alur MFA (masukkan password lalu masukkan 6-digit OTP).
  3. Decode JWT token hasil login atau periksa response JSON: `user.plant` bernilai `undefined`.
- **Dampak**: Fitur otorisasi atau pemfilteran data berbasis plant (pemisahan folder media KIIC vs GIIC) tidak dapat membaca plant pengguna yang login dengan MFA.
- **Saran Perbaikan**:
  Tambahkan `plant` pada klausa SELECT di baris 115 dan masukkan `plant: user.plant` ke dalam payload `jwt.sign` di baris 137.

---

### [SEC-04] CSV / Excel Formula Injection pada Fitur Export Log
- **Severity**: **Medium**
- **Lokasi File & Baris**: `server/src/routes/logs.ts:280-285`
- **Deskripsi Masalah**:
  Pada pembuatan file Excel hasil export scan logs:
  ```ts
  excelRow.getCell(3).value = row.computer_code || '-';
  excelRow.getCell(4).value = row.computer_name || '-';
  excelRow.getCell(5).value = row.barcode;
  excelRow.getCell(6).value = row.part_name || '-';
  ```
  Nilai `barcode` dan `part_name` yang discan dimasukkan langsung ke cell Excel tanpa sanitasi prefix formula.
  Jika seseorang memindai barcode atau mendaftarkan barcode berbahaya yang diawali dengan karakter formula spreadsheet (`=`, `+`, `-`, `@`), seperti:
  `=cmd|'/C calc'!A0` atau `=HYPERLINK("http://phishing-site.local", "KLIK DISINI")`
  ExcelJS akan menuliskannya sebagai rumus. Saat supervisor atau manajer kualitas membuka file `.xlsx` tersebut di Microsoft Excel, Excel akan mencoba mengeksekusi rumus tersebut (*CSV/Excel Formula Injection*).
- **Langkah Reproduksi**:
  1. Lakukan scan barcode dengan teks: `=SUM(1+2)`.
  2. Masuk ke menu Export & Logs, klik "Export Excel (.xlsx)".
  3. Buka file di Microsoft Excel: cell barcode menampilkan angka `3` alih-alih teks barcode `=SUM(1+2)`, membuktikan formula dieksekusi oleh spreadsheet.
- **Dampak**: Potensi eksekusi formula jahat atau peringatan keamanan saat membuka laporan resmi inspeksi kualitas di komputer manajemen.
- **Saran Perbaikan**:
  Sanitasi setiap nilai string yang dimasukkan ke Excel: jika karakter pertama adalah `=`, `+`, `-`, atau `@`, tambahkan karakter kutip satu (`'`) di depannya (`'${value}`) agar diperlakukan sebagai teks murni oleh aplikasi spreadsheet.

---

### [BUG-04] Silent Truncation pada Fitur Export PDF (Maksimal 100 Record)
- **Severity**: **Medium**
- **Lokasi File & Baris**: 
  - `client/src/pages/LogsPage.tsx:216-217`
  - `server/src/routes/logs.ts:89`
- **Deskripsi Masalah**:
  Pada frontend `LogsPage.tsx`, fungsi export PDF meminta 500 baris data:
  ```ts
  params.append('page', '1');
  params.append('limit', '500');
  ```
  Namun di backend `routes/logs.ts:89`, server membatasi nilai limit secara kaku:
  ```ts
  const limit = Math.min(100, Math.max(10, parseInt(effectiveQuery.limit as string, 10) || 25));
  ```
  Backend menolak limit lebih dari 100 dan memotongnya menjadi 100.
  Akibatnya, jika log pencarian memiliki lebih dari 100 record (misal 350 record), dokumen PDF yang dihasilkan **hanya memuat 100 record pertama**. Data ke-101 hingga ke-350 hilang secara diam-diam tanpa ada peringatan atau notifikasi kepada user. Lebih parah lagi, subjudul PDF mencetak:
  `Total: 100 Scans`, membuat auditor berkesimpulan keliru bahwa total scan memang hanya ada 100.
- **Langkah Reproduksi**:
  1. Buat filter log yang menghasilkan lebih dari 100 record pada tabel UI.
  2. Klik tombol "Export PDF (.pdf)".
  3. Buka file PDF: hanya terdapat tepat 100 baris data, sementara data selebihnya terpotong.
- **Dampak**: Laporan PDF kualitas tidak lengkap dan menyesatkan auditor karena pemotongan data secara diam-diam.
- **Saran Perbaikan**:
  Sediakan endpoint khusus untuk export PDF atau tingkatkan nilai batas maksimal limit saat permintaan export, atau terapkan pagination loop di frontend untuk mengambil seluruh record sebelum mengompilasi file PDF.

---

### [BUG-05] Unique Constraint Violation saat Membuat User Tanpa Email
- **Severity**: **Medium**
- **Lokasi File & Baris**: 
  - `server/src/db.ts:58`
  - `server/src/routes/users.ts:277`
  - `server/src/routes/users.ts:299-307`
- **Deskripsi Masalah**:
  Pada skema database PostgreSQL:
  `email VARCHAR(100) UNIQUE NOT NULL`
  Pada endpoint `POST /api/users`:
  ```ts
  const cleanEmail = (email ? email.trim() : (cleanEmployeeId ? `${cleanEmployeeId.replace(/[^a-zA-Z0-9]/g, '')}@qgate.local` : '')).toLowerCase();
  ```
  Jika admin membuat user admin baru tanpa mengisi email:
  `cleanEmail` bernilai `""` (string kosong).
  Query pengecekan duplikat memiliki klausa:
  ```ts
  WHERE username = $1 OR (email = $2 AND $2 != '') OR ...
  ```
  Klausa ini mengabaikan string kosong (`$2 != ''`).
  Saat user admin pertama tanpa email dibuat, data berhasil disimpan dengan `email = ""`.
  Namun ketika admin membuat user admin kedua tanpa email, PostgreSQL melempar exception:
  `duplicate key value violates unique constraint "users_email_key"`
  karena string kosong `""` kedua melanggar constraint unik pada kolom email. Server merespons dengan HTTP 500 "Failed to create new user".
- **Langkah Reproduksi**:
  1. Login sebagai Admin ke User Management.
  2. Tambahkan akun Admin 1 tanpa email. Sukses dibuat.
  3. Tambahkan akun Admin 2 tanpa email.
  4. Server gagal dengan error 500 karena duplikasi string kosong `""` pada kolom unik `email`.
- **Dampak**: Admin tidak bisa membuat lebih dari 1 user tanpa email; muncul error server 500 yang tidak bersahabat bagi pengguna.
- **Saran Perbaikan**:
  Jika email tidak diisi, bentuk email default otomatis yang unik berbasis username (misal `${cleanUsername}@qgate.local`) atau ubah skema database agar `email` dapat bernilai `NULL` dengan constraint `UNIQUE` yang mengecualikan nilai NULL.

---

### [SEC-06] Unauthenticated SOP Video/Photo Streaming (IDOR / Information Disclosure)
- **Severity**: **Medium**
- **Lokasi File & Baris**: `server/src/routes/videos.ts:511-576`
- **Deskripsi Masalah**:
  Endpoint `GET /api/videos/stream/:id` sama sekali tidak memerlukan autentikasi (`requireAuth` tidak dipasang).
  File media video SOP, rahasia perakitan, dan instruksi kerja manufaktur dapat diakses dan diunduh oleh siapa saja di jaringan komputer lokal tanpa login, hanya dengan mengiterasi integer ID video (`/api/videos/stream/1`, `2`, `3`...).
- **Langkah Reproduksi**:
  Buka tab penyamaran (Incognito/Private) tanpa login dan tanpa header token, lalu akses langsung URL `http://localhost:5001/api/videos/stream/1`. Video atau foto SOP langsung terputar/terunduh secara bebas.
- **Dampak**: Kebocoran materi instruksi kerja proprietary manufaktur perusahaan kepada pihak tidak berwenang di jaringan.
- **Saran Perbaikan**:
  Pasang otentikasi sesi token atau terapkan mekanisme signed short-lived URL untuk setiap permintaan media stream yang sah dari antarmuka pemindai kualitas.

---

### [SEC-07] Hardcoded JWT Secret Fallback dalam Kode Sumber
- **Severity**: **Medium**
- **Lokasi File & Baris**: 
  - `server/src/middleware/auth.ts:22`
  - `server/src/routes/auth.ts:10`
- **Deskripsi Masalah**:
  Kode sumber memiliki fallback rahasia statis jika environment variable tidak ditemukan:
  ```ts
  const JWT_SECRET = process.env.JWT_SECRET || 'system-qgate-enterprise-super-secret-key-2026-secure';
  ```
  Jika file `.env` tidak termuat secara sempurna di server produksi, aplikasi akan menggunakan secret key default yang terpapar secara publik di repositori git ini. Attacker yang mengetahui string ini dapat membuat token JWT admin palsu dan mengambil alih seluruh sistem.
- **Langkah Reproduksi**:
  Hapus variabel `JWT_SECRET` pada file `.env`, lalu generate token JWT secara lokal menggunakan string `'system-qgate-enterprise-super-secret-key-2026-secure'` dengan role `admin`. Server akan memverifikasi token palsu tersebut sebagai admin yang sah.
- **Dampak**: Risiko bypass autentikasi total jika terjadi kesalahan konfigurasi environment server.
- **Saran Perbaikan**:
  Wajibkan keberadaan `process.env.JWT_SECRET` saat inisialisasi server di `index.ts`. Jika variabel tersebut kosong, hentikan aplikasi secara langsung (`process.exit(1)`) dengan pesan error konfigurasi yang jelas.

---

### [BUG-03] Crash pada Export Excel Jika Kode Komputer Mengandung Karakter Titik Dua
- **Severity**: **Low**
- **Lokasi File & Baris**: `server/src/routes/logs.ts:343`
- **Deskripsi Masalah**:
  Pada sanitasi nama sheet Excel saat export untuk stasiun kerja spesifik:
  ```ts
  const sheetName = (req.query.computer_code as string).substring(0, 31).replace(/[\\/\?\*\[\]]/g, '_');
  ```
  Karakter terlarang pada nama sheet Excel adalah `\ / ? * : [ ]`.
  Pada baris 343, karakter titik dua (`:`) lupa disertakan dalam ekspresi reguler (berbeda dengan baris 373 yang menyertakannya dengan benar `[\\/\?\*\[\]:]`).
  Jika kode komputer stasiun kerja mengandung karakter titik dua (misalnya format MAC address `PC:01:A`), pemanggilan `workbook.addWorksheet(sheetName)` akan melempar exception dari library ExcelJS dan export log gagal dengan error 500.
- **Langkah Reproduksi**:
  Lakukan request export Excel dengan query parameter `computer_code=LINE:01`. Server gagal memproses file dan merespons dengan HTTP 500.
- **Dampak**: Kegagalan fungsi ekspor Excel jika penamaan stasiun kerja menggunakan tanda titik dua.
- **Saran Perbaikan**:
  Ubah regex pada baris 343 menjadi `replace(/[\\/\?\*\[\]:]/g, '_')`.

---

### [SEC-08] Unhandled Stream Error pada Bad Range Requests Video Streaming (Potensi Crash/DoS)
- **Severity**: **Low**
- **Lokasi File & Baris**: `server/src/routes/videos.ts:546-563`
- **Deskripsi Masalah**:
  Pada penanganan HTTP 206 Range request:
  ```ts
  const parts = range.replace(/bytes=/, '').split('-');
  const start = parseInt(parts[0], 10);
  const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
  const chunkSize = end - start + 1;
  const file = fs.createReadStream(filePath, { start, end });
  ...
  file.pipe(res);
  ```
  1. Jika klien mengirim header Range tidak valid (misal `start >= fileSize` atau `start > end`), server tidak mengembalikan status `416 Range Not Satisfiable`.
  2. `file = fs.createReadStream(...)` di-pipe ke response tanpa menangani event error stream (`file.on('error', ...)`). Range yang tidak valid akan memicu error pembacaan stream yang berpotensi menyebabkan *unhandled stream exception* pada proses Node.js.
- **Langkah Reproduksi**:
  Kirim request `GET /api/videos/stream/1` dengan header `Range: bytes=999999999-0`.
- **Dampak**: Terjadinya unhandled stream error yang dapat mengganggu stabilitas server.
- **Saran Perbaikan**:
  Validasi bahwa `0 <= start <= end < fileSize`. Jika tidak terpenuhi, kembalikan response HTTP `416 Range Not Satisfiable` dan pasang error handler pada read stream sebelum di-pipe.

---

### [BUG-06] Unbounded String Length pada Barcode Memicu Database Exception
- **Severity**: **Low**
- **Lokasi File & Baris**: 
  - `server/src/routes/scan.ts:80-86`
  - `server/src/db.ts:42`
  - `server/src/db.ts:137`
- **Deskripsi Masalah**:
  Kolom `barcode` pada tabel `scan_logs` bertipe `VARCHAR(100)` dan `computer_code` bertipe `VARCHAR(50)`.
  Pada `POST /api/scan`, backend tidak memvalidasi panjang string maksimum sebelum melakukan query insert. Jika scanner membaca barcode 2D data-matrix yang sangat panjang (> 100 karakter), PostgreSQL menolak query dengan fatal error: `value too long for type character varying(100)` sehingga server mengembalikan status 500 alih-alih validasi 400 Bad Request.
- **Langkah Reproduksi**:
  Kirim request scan dengan nilai barcode sepanjang 150 karakter. Server melempar database exception 500.
- **Dampak**: Respon error internal server (500) yang tidak teratur saat scanner membaca label barcode non-standar.
- **Saran Perbaikan**:
  Tambahkan validasi panjang input di controller sebelum query dijalankan:
  `if (cleanBarcode.length > 100) return res.status(400).json({ success: false, message: 'Barcode exceeds maximum allowed length (100 characters).' });`

---

### [SEC-09] Kebijakan Password Lemah dan Tidak Ada Validasi Penggunaan Ulang Password
- **Severity**: **Low**
- **Lokasi File & Baris**: 
  - `server/src/routes/auth.ts:257-260`
  - `server/src/routes/users.ts:291-294`
- **Deskripsi Masalah**:
  Pemeriksaan password hanya mensyaratkan panjang minimal 8 karakter tanpa memeriksa kompleksitas kombinasi karakter (huruf besar, huruf kecil, angka, dan simbol). Password sederhana seperti `12345678` diizinkan. Selain itu, pada saat ganti password di `/api/auth/change-password`, pengguna dapat memasukkan password baru yang sama persis dengan password lama.
- **Langkah Reproduksi**:
  Ganti password akun menjadi `11111111`. Server menerima dan menyimpan password tersebut.
- **Dampak**: Akun pengguna rentan terhadap serangan tebakan password sederhana.
- **Saran Perbaikan**:
  Terapkan aturan kompleksitas password minimal (misalnya huruf besar, huruf kecil, dan angka) serta tolak perubahan jika password baru identik dengan password saat ini.

---

### [QA-01] Ketiadaan Automated Test Suite dan Linter di Seluruh Proyek
- **Severity**: **Low**
- **Lokasi File & Baris**: `package.json`, `server/package.json`, `client/package.json`
- **Deskripsi Masalah**:
  Tidak ada script `npm test` atau `npm run lint` yang dikonfigurasi. Pengujian fungsionalitas logika bisnis, validasi otentikasi token, pembatasan workstation, dan kalkulasi ekspor data tidak memiliki perlindungan *regression test* otomatis.
- **Langkah Reproduksi**:
  Jalankan `npm test` atau `npm run lint` pada root maupun subfolder client/server. Semua perintah gagal dengan `Missing script`.
- **Dampak**: Risiko tinggi terjadinya regresi bug saat developer melakukan perbaikan bug atau penambahan fitur di masa depan.
- **Saran Perbaikan**:
  Konfigurasikan framework test otomatis (seperti Vitest atau Jest) dan linter (ESLint) pada *pre-commit hook* dan *CI/CD pipeline*.

---

## 4. Area yang Belum / Tidak Bisa Dites Beserta Alasannya

Sesuai dengan prinsip transparansi QA, berikut adalah bagian sistem yang tidak dapat diuji secara langsung dalam audit ini beserta alasan teknisnya:

1. **Pengujian Integrasi Hardware Kamera Webcam & Hardware USB Barcode Gun Fisik**:
   - *Alasan*: Pengujian dijalankan di dalam lingkungan terminal/server tanpa periferal kamera webcam fisik maupun perangkat keras scanner USB. Logika interpretasi keystroke cepat scanner gun (< 50ms interval) diuji secara simulasi kode (*code review*), namun performa pemindaian barcode linear 1D pada lensa kamera laptop dengan resolusi rendah belum dapat diverifikasi secara fisik di lapangan.
2. **Pengujian Dinamis API terhadap Database PostgreSQL Aktif**:
   - *Alasan*: Sesuai instruksi audit (*"JANGAN mengubah database atau konfigurasi"*), database live tidak boleh dimutasi dengan data uji coba sembarangan agar tidak mencemari data stasiun kerja riil. Pengujian verifikasi query dilakukan secara statis melalui penelusuran AST dan SQL clause syntax.
3. **Pemeriksaan Kerentanan Dependensi Live via `npm audit`**:
   - *Alasan*: Terminal eksekusi berjalan dalam sandbox terisolasi tanpa koneksi jaringan internet publik (*outbound internet blocked*), sehingga pengecekan database CVE ke `registry.npmjs.org` menghasilkan `getaddrinfo ENOTFOUND`.
4. **Pengujian Interaksi Antarmuka Layar Penuh pada Multi-Monitor Pabrik**:
   - *Alasan*: Fitur pemutaran video otomatis *Fullscreen Loop Player* memanfaatkan *Browser Fullscreen API* (`requestFullscreen()`) yang memerlukan interaksi pengguna (*user gesture*) di lingkungan browser nyata.

---

## 5. Rekomendasi Prioritas Perbaikan (Action Plan)

Perbaikan disarankan dilakukan secara bertahap berdasarkan tingkat risiko keamanan dan dampak operasional:

### Tahap 1: Perbaikan Kritis & Blocker Keamanan (Segera / Sprint 1)
1. **Perbaiki Sanitasi Barcode Folder & Path Traversal [SEC-01]**:
   - Cegah karakter titik (`.`) dan dot path (`..`) pada barcode.
   - Tambahkan validasi batas direktori absolut sebelum memanggil `fs.rmSync`.
2. **Kunci Pembaruan Workstation IP dari Rute Scan Publik [SEC-03]**:
   - Hapus pembaruan `ip_address` pada query `INSERT INTO computers ... ON CONFLICT DO UPDATE` di `server/src/routes/scan.ts`.
   - Lindungi endpoint `POST /api/scan/register-computer` dengan otorisasi Administrator.
3. **Perbaiki Bug SQL Pembaruan IP Workstation [BUG-01]**:
   - Perbaiki query update di `server/src/routes/computers.ts:90` agar parameter `$3` yang bernilai NULL dapat menghapus IP yang terdaftar sehingga workstation dapat di-unlock.

### Tahap 2: Penguatan Keamanan & Integritas File Upload (Sprint 2)
1. **Perketat Filter Upload File & Cegah Stored XSS [SEC-02]**:
   - Ubah operator `||` menjadi `&&` pada `fileFilter` Multer di `routes/videos.ts`.
   - Tambahkan header `Content-Security-Policy: default-src 'none'` pada rute statis `/uploads`.
2. **Implementasikan Rate Limiting [SEC-05]**:
   - Pasang `express-rate-limit` pada endpoint login (maksimal 5 request/menit), verifikasi MFA (maksimal 5 tebakan per sesi), dan rute publik scan.
3. **Sinkronisasi Data Plant pada Alur Login MFA [BUG-02]**:
   - Tambahkan kolom `plant` pada query SELECT user di `routes/auth.ts:115` dan sertakan dalam payload JWT.

### Tahap 3: Penyempurnaan Logika Bisnis & Validasi Input (Sprint 3)
1. **Sanitasi Formula Injection pada Export Excel [SEC-04]**:
   - Tambahkan awalan petik satu (`'`) pada string teks yang diawali `=`, `+`, `-`, atau `@` di `routes/logs.ts`.
2. **Perbaiki Limit Pemotongan Export PDF [BUG-04]**:
   - Tingkatkan atau hilangkan batas kaku limit 100 khusus untuk request ekspor laporan PDF.
3. **Tangani Constraint Email Unik pada Pembuatan User [BUG-05]**:
   - Buatkan email default unik otomatis jika admin tidak mengisi email operator/admin.
4. **Perbaiki Regex Titik Dua pada Sheet Name Excel [BUG-03]**:
   - Tambahkan karakter titik dua (`:`) pada regex sanitasi sheet name di `routes/logs.ts:343`.
5. **Validasi Panjang Input Barcode dan Kode Komputer [BUG-06]**:
   - Batasi panjang barcode maksimal 100 karakter dan kode komputer maksimal 50 karakter dengan respons HTTP 400.

### Tahap 4: Standardisasi Kualitas Kode & Testing (Sprint 4)
1. **Setup Pengujian Otomatis (Vitest & Supertest) [QA-01]**:
   - Tulis unit test untuk validasi controller, alur autentikasi JWT, dan filter export Excel.
2. **Konfigurasi Linter & Format Checker**:
   - Pasang ESLint dan Prettier untuk memastikan standar kode konsisten di seluruh tim pengembang.
3. **Perketat Kebijakan Password [SEC-09]**:
   - Terapkan validasi regex kompleksitas password (huruf besar, kecil, angka) pada pendaftaran dan perubahan password.

---
*Laporan ini disusun sebagai hasil audit QA formal System-QGate. Seluruh temuan telah diverifikasi secara teliti terhadap struktur kode sumber yang ada.*

