# SOP Pengguna System-QGate (Web & APK Android)

**Versi Dokumen:** 2.0.28 (Panduan Lengkap Bergambar & Penanda Langkah — Termasuk Q-Gate Chain Analytics, Drag-and-Drop Alur Area, Origin Area & Disposisi NG, Laporan Scrap, Checklist Pengganti & 5 Surat Jalan, Matriks CRUD+Export Role, Re-Occurrence, Trouble 4M & CARS)  
**Berlaku Untuk:** Plant KIIC (Karawang), Plant GIIC (Cikarang), dan Area Customer / Supplier  
**Perangkat:** Browser Komputer/HP (Chrome, Microsoft Edge, Firefox), PWA, dan APK Android (Honeywell EDA52)

> **Cara Mengunduh SOP Ini (Khusus Super Admin):** Buka kategori **Admin** di navigasi kiri -> **Panduan & SOP** (atau klik nama akun di kanan atas -> **Panduan & Unduh SOP**), lalu klik **Unduh PDF** untuk memperoleh versi cetak lengkap dengan 21 gambar berpenanda dan tabel penjelasan detail.

---

## 1. Tujuan, Tampilan Utama & Navigasi Aplikasi

System-QGate adalah aplikasi resmi pencatatan inspeksi kualitas harian (**IRQ**), pemutaran video SOP kerja sesuai Part Number, pencetakan label Barcode & QR Code A4, pelacakan kasus masalah kualitas (**Trouble Registration**), dan pemantauan kinerja kualitas lintas plant.

Seluruh halaman mendukung **Mode Terang** dan **Mode Gelap**, pencarian cepat menu (`Ctrl+K` / tombol `Cari Cepat`), indikator kecepatan jaringan langsung, serta **Navigasi Kiri Dua Tingkat otomatis tersembunyi (*auto-hide*)** agar layar inspeksi tetap lega.

![Navigasi Utama, Side Nav Auto-Hide, Bilah Atas & Lonceng Notifikasi](images/02-navigasi-utama.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Kategori Side Nav (Ops, Plant, Admin)** | Arahkan kursor mouse atau klik salah satu ikon kategori di bilah kiri tipis (`Ops`, `Plant`, atau `Admin`). | Sistem membuka panel menu melayang berisi daftar menu sesuai hak akses peran Anda dan menyembunyikan kategori yang tidak diizinkan. |
| **2** | **Panel Menu Melayang (*Auto-Hide*)** | Klik menu tujuan (mis. **Trouble Registration**, **Input Inspeksi**, atau **Riwayat Input**). | Sistem langsung membuka halaman tersebut lalu **menutup panel menu kiri secara otomatis** begitu halaman dipilih atau kursor menjauh agar ruang kerja tetap luas. |
| **3** | **Shortcut Bilah Atas** | Klik tombol cepat **Input Inspeksi** atau **Trouble Registration** (khusus Leader ke atas). | Sistem membawa Anda langsung 1-klik ke form input atau daftar kasus trouble tanpa perlu membuka side nav berulang kali. |
| **4** | **Kecepatan Jaringan & Lonceng Notifikasi** | Lihat angka Mbps/ms untuk cek kondisi Wi-Fi, atau klik ikon **Lonceng** saat muncul angka merah. | Sistem mengukur ping ke server secara berkala aman (LAN maupun Internet) dan menampilkan notifikasi pengajuan ubah data operator kepada Supervisor/Admin secara real-time. |
| **5** | **Menu Akun Kanan Atas** | Klik nama akun Anda di pojok kanan atas untuk ganti kata sandi, buka **Panduan & SOP** (khusus Super Admin), atau keluar sesi. | Sistem menutup sesi login dengan aman dan membersihkan status aktif perangkat saat Anda memilih keluar. |

---

## 2. Pembagian Peran & Hak Akses per Plant

Setiap akun hanya melihat menu sesuai tugasnya dan dikunci sesuai penempatan plant agar data **KIIC**, **GIIC**, dan **Customer** tidak pernah tercampur:

| Peran (Role) | Menu yang Dapat Diakses | Aturan Penguncian & Hak Khusus |
| :--- | :--- | :--- |
| **Operator** | Scanner Mode, Input Inspeksi, Riwayat Input (milik sendiri), **Laporan Scrap (input & edit milik sendiri <= 24 jam)** | **Terkunci ketat per Plant & GPS:** Operator **KIIC** hanya bisa input di **KIIC** (otomatis terblokir jika GPS terdeteksi di **GIIC** atau memindai Location/Part GIIC); Operator **GIIC** hanya bisa input di **GIIC**; pengecualian khusus akun penempatan **Customer / Supplier** (di luar KIIC & GIIC). Pada **Laporan Scrap**, Operator melihat riwayat **milik sendiri** dan dapat mengeditnya dalam batas **24 jam** (dengan **tanggal terkunci otomatis hari ini**), tanpa melihat laporan user lain, tanpa hapus, dan tanpa ekspor Excel. Bisa ajukan koreksi inspeksi dalam 24 jam. |
| **Leader** | Scanner Mode, Input Inspeksi, Riwayat Input, **Trouble Registration**, **Laporan Scrap**, **Alur Q-Gate Chain**, Dashboard Inspeksi | Dapat melihat riwayat area, **memilih Location manual di form input**, mengatur **Alur Q-Gate Chain** sesuai izin role, mencatat & melihat riwayat **Laporan Scrap**, serta **menandai, mengelola, menghapus massal, dan mengekspor Trouble Registration**. |
| **Supervisor** | Semua menu Operasional + persetujuan edit & pengganti + **Status Kirim & Surat Jalan Pengganti** + **Re-Occurrence Problem** + **CARS & Shorting Reports** + **Laporan Scrap** + **Alur Q-Gate Chain** + **Temporary Action** + akses pantau KIIC & GIIC | Menerima **notifikasi lonceng** otomatis untuk **Alert Re-Occurrence (>= 2x/hari)**, **Permintaan Part Pengganti**, dan **Pengajuan Edit Operator**, menyetujui/menolak permintaan (nama approver tercatat otomatis), memperbarui status pengiriman & mengunggah hingga 5 Surat Jalan, mengatur **Alur Q-Gate Chain**, mencatat & memantau **Laporan Scrap**, mencatat **Temporary Action** mandiri, mengelola **Trouble 4M**, serta membuat/mengunggah dokumen **CARS**. |
| **Admin QC** | Data Master (KIIC & GIIC), **Alur Q-Gate Chain**, Cetak Barcode A4, Import Excel, Manajemen User, persetujuan edit & pengganti + **Status Kirim & Surat Jalan Pengganti**, **Re-Occurrence Problem**, **Temporary Action**, **Trouble Registration (4M)**, **CARS & Shorting Reports**, **Laporan Scrap**, Dashboard, Folders & Videos | Menerima **notifikasi lonceng Re-Occurrence (>= 2x/hari)**, **Permintaan Part Pengganti**, dan **Pengajuan Edit**, menyetujui/menolak permintaan (nama approver tercatat otomatis), memperbarui status pengiriman & mengunggah hingga 5 Surat Jalan, menyusun **Alur Q-Gate Chain & Default Area Asal per Jenis NG**, mengelola **Laporan Scrap**, menambah akun baru, mengatur penempatan **KIIC / GIIC / Customer**, menyusun template **Drag & Drop CARS/Shorting**, serta mengekspor laporan manajemen. |
| **GM (General Manager)** | **Dashboard Inspeksi**, **Alur Q-Gate Chain**, & **Laporan Scrap** | Tampilan eksekutif terfokus pada KPI kualitas, **Q-Gate Chain Analytics (RTY, Final Scrap NG Rate, Escape Rate, Customer PPM)**, Pareto, **Deteksi NG Berulang (Repeat NG)**, serta pemantauan riwayat **Laporan Scrap** lintas plant. |
| **Super Admin** | Seluruh menu + Manajemen Role (termasuk izin CRUD+Export **Alur Q-Gate Chain** & **Laporan Scrap**) + Audit Log + **Monitor User Aktif** + **API Studio** + **Server & APK Config** + **Panduan & SOP** | Satu-satunya peran yang dapat mengakses & mengunduh **SOP**, mengatur hak akses CRUD+Export per grup role, mengatur endpoint API eksternal, memantau user online, dan mengganti URL server untuk APK. |

---

## 3. Cara Masuk (Login) & Pemasangan APK Android (Honeywell EDA52)

### 3.1 Login di Komputer, Browser HP, atau APK

![Halaman Login System-QGate](images/01-login-screen.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Kolom NIK / Username** | Ketik NIK karyawan atau Username resmi akun Anda. | Sistem menerima identitas akun dan mengenali apakah perangkat sedang berjalan di browser web, PWA, atau APK Android. |
| **2** | **Kolom Password** | Ketik password akun Anda. Anda dapat menyetujui prompt browser/Android (*Google Password Manager*) untuk menyimpan sandi dengan aman. | Password disamarkan dan divalidasi secara terenkripsi di server. Sistem tidak pernah menyimpan password dalam teks biasa; pengisian otomatis selanjutnya dikelola aman oleh browser/Android. |
| **3** | **Centang Ingat NIK / Username** | Centang kotak **Ingat NIK / Username** sebelum menekan Masuk jika memakai HP/PC pribadi. | Sistem menyimpan Username/NIK di penyimpanan perangkat agar kunjungan berikutnya langsung terisi tanpa mengetik ulang. |
| **4** | **Tombol Masuk (Catch-Guard)** | Pastikan Username dan Password sudah terisi lengkap lalu klik **Masuk**. Jika MFA aktif, lanjutkan dengan mengisi 6 kotak Domino kode Authenticator. | Sebelum Username & Password terisi, tombol akan menghindar saat disentuh (*catch guard*) untuk mencegah kirim form kosong. Jika valid, sistem menerbitkan token sesi dan langsung mengarahkan ke menu utama sesuai Role Anda. |

> **Catatan Keamanan URL Server:** Pada layar login tidak ada tombol ubah alamat server tanpa login. Pengaturan atau perpindahan URL server APK hanya dapat dilakukan oleh **Super Admin setelah berhasil login**.

### 3.2 Mengunduh & Memasang APK Android (Tanpa Uninstall Saat Update)

Menu: **Unduh Aplikasi Android** (`/download-app`)

![Halaman Unduh APK Android, Link Berbagi & QR Code](images/16-download-apk-update.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Badge Versi Rilis APK** | Periksa nomor versi yang tampil (mis. `v2.0.28 (30)`). | Sistem membaca metadata `release.json` dan file APK aktif di server untuk memastikan installer siap unduh dan cocok untuk **update menimpa langsung (*in-place update*)**. |
| **2** | **Tombol Unduh System-QGate.apk** | Tekan tombol hijau **Unduh System-QGate.apk**. Jika Android meminta izin pertama kali, pilih **Setelan -> Izinkan dari sumber ini**, lalu tekan **Install / Update**. | Karena `applicationId` (`com.qgate.inspection`), `versionCode` yang selalu naik, dan kunci tanda tangan (*keystore*) selalu konsisten, Android menimpa APK lama **tanpa uninstall** sehingga sesi login, URL server, dan antrean offline tetap aman. |
| **3** | **Tombol Salin Link Unduhan** | Klik untuk menyalin tautan unduhan langsung ke clipboard, lalu kirim lewat WhatsApp atau grup tim QC. | Sistem menyalin tautan HTTP/HTTPS server aktif sehingga perangkat lain bisa langsung mengunduh file `.apk` terbaru. |
| **4** | **QR Code Unduh di HP** | Arahkan kamera HP / Honeywell ke QR Code di kanan layar untuk membuka tautan unduhan langsung di perangkat Android. | Sistem menyematkan alamat unduhan aktif ke dalam QR Code secara dinamis sesuai domain/IP yang dipakai. |

### 3.3 Tampilan Responsif HP / Honeywell EDA52 & Aturan Laser Bawaan

![Tampilan Mobile / APK Input Inspeksi & Floating Bottom Tab Bar](images/17-mobile-apk-bottom-dock.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tombol Scan Kamera Location / Area** | Tekan **Tembak Laser Honeywell** (jika muncul di APK pada unit EDA52) atau tekan pelatuk fisik laser di samping perangkat, atau klik **Scan Kamera Location / Area** bila memakai kamera belakang HP. | **Penting pada Honeywell EDA52:** Sensor laser 2D dan kamera belakang berbagi jalur hardware. Saat kamera dibuka, laser terkunci otomatis sampai kamera ditutup. Pada APK, sistem memprioritaskan jembatan native Intent laser Honeywell (`QGateHoneywell`) agar scan langsung terbaca ke kolom target. |
| **2** | **Kolom Area Kerja (Otomatis dari Location)** | Setelah memindai barcode Location, cek bahwa **Area Kerja** otomatis terisi (Operator tidak bisa mengetik atau memilih manual). | Sistem mencocokkan barcode Location ke Data Master, mengisi **Area Kerja** otomatis, mengunci kolom terhadap kesalahan pilih, serta langsung memvalidasi kecocokan **Plant akun & koordinat GPS** (untuk Operator). |
| **3** | **Floating Bottom Tab Bar (Bilah Bawah Kaca)** | Ketuk 1 kali ikon tab di bilah kaca mengambang bawah untuk berpindah cepat antara **Input**, **Riwayat**, **Trouble** (Leader+), **Dashboard**, dan **Menu**. | Sistem menyediakan jarak bawah (*safe padding*) agar tombol aksi seperti **Kirim Data Inspeksi** atau **Keluar** tidak pernah tertutup oleh bilah navigasi bawah di layar HP maupun Honeywell EDA52. |

> **Jika Membuka lewat Browser Chrome / PWA (Bukan APK):** Pastikan pengaturan perangkat **Honeywell Settings -> Scanning -> Internal Scanner -> Default profile -> Data Processing Settings -> Wedge** aktif (**ON**) agar tembakan laser masuk ke kotak penerima.

---

## 4. Prosedur Input Inspeksi Harian (Operator / Leader / Staff)

Menu: **Input Inspeksi** (`/inspections/new`)

### Langkah 1 & 2 — Scan Location, Area Kerja Otomatis & Scan/Pilih Part Number

![Input Inspeksi: Scan Location, Area Kerja Otomatis & Scan/Cari Part Number](images/03-input-inspeksi-location-part.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tombol Scan Kamera / Penerima Laser** | Pindai label barcode **Location** menggunakan pelatuk fisik laser Honeywell EDA52, tombol **Tembak Laser**, atau klik **Scan Kamera Location / Area**. | Sistem menonaktifkan keyboard virtual (`inputMode="none"`) pada kotak penerima agar layar HP tidak tertutup popup keyboard, mendeteksi kode barcode Location, dan langsung mengisi pasangan Location & Area Kerja. |
| **2** | **Kolom Location (Paling Awal)** | **Operator:** Wajib lewat scan barcode (dropdown terkunci). **Leader ke atas:** Dapat memilih **Location** secara manual dari dropdown atau scan barcode. | Sistem menyimpan Location & Area terpilih secara persisten di perangkat sehingga batch berikutnya **tidak perlu scan Location ulang** sampai Anda memindai atau memilih Location baru. |
| **3** | **Kolom Area Kerja (Otomatis Terisi)** | Pastikan nama Area Kerja yang tampil sudah sesuai dengan pos kerja Anda saat ini. | Jika Location di Data Master tercatu ke 1 Area Kerja, kolom otomatis terkunci ke area tersebut. Jika Location bertipe **Semua Area**, peran Leader ke atas dapat memilih Area Kerja manual dari dropdown. Sistem juga memblokir input jika Operator **KIIC** memindai/berada di **GIIC** (dan sebaliknya), kecuali akun penempatan **Customer / Supplier**. |
| **4** | **Kolom Cari / Scan Part Number** | Setelah Location & Area terisi, **langsung tembakkan laser ke barcode Part** (tanpa perlu mengklik kolom ini lagi), atau ketik/pilih dari daftar. | Daftar Part otomatis **tersaring hanya untuk Plant aktif milik Location tersebut** (part KIIC tidak muncul saat sedang di GIIC). Sebelum Part Number terpilih, seluruh kolom jumlah (**Total OK**, **Total NG**, **Cara Pemeriksaan**) dikunci otomatis untuk mencegah input tanpa Part. |

### Langkah 3 & 4 — Cara Pemeriksaan, Rincian NG, Spesifik Part NG, 3 Foto per NG & Kirim

![Rincian Jenis NG, Spesifik Part NG, Upload Maksimal 3 Foto per Detail NG & Tombol Kirim](images/04-input-inspeksi-detail-ng-foto.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Dropdown Jenis NG** | Setelah mengisi **Total OK** dan **Total NG > 0**, pilih **Jenis NG** pada baris Rincian Jenis NG yang muncul di bawah kartu part. *(Jika memilih Cara Pemeriksaan **SME Check**, kolom qty otomatis `0` dan cukup unggah 1–3 foto pemeriksaan).* | Sistem mengurutkan **Jenis NG yang paling sering muncul pada Part tersebut di bagian paling atas** agar operator lebih cepat memilih tanpa menelusuri daftar panjang. |
| **2** | **Dropdown Spesifik Part NG, Area Asal (Origin) & Disposisi** | Pilih bagian spesifik part dari **Spesifik Part NG**, isi **Qty NG**, **Repair OK**, dan **Remark**. Periksa kolom **Area Asal NG (Origin Area)** (terisi otomatis sesuai default Jenis NG dan bisa diubah manual jika cacat berasal dari area lain), pilih **Disposisi NG** (`Rework / Repair OK`, `Scrap`, `Sorting`, `Concession`), serta isi opsional **Status Pass (First-Pass / Re-Check)** dan **No. Lot / Kanban / DO**. | Sistem memisahkan lokasi temuan (**Detection Gate**) dari lokasi asal cacat (**Origin Area**) untuk menghitung **True Occurrence Rate**, **Escape Rate**, **RTY**, dan **Final Scrap NG Rate** secara akurat tanpa *double counting*. |
| **3** | **Unggah Foto Detail NG (Maks. 3 Foto/Detail)** | Klik **Kamera** atau **Galeri** langsung di dalam blok Detail NG ini (maksimal **3 foto** ukuran maks. **1 MB/foto**). Jika dalam 1 part ada lebih dari 1 jenis NG, klik **+ Tambah Jenis NG** untuk membuka blok Detail NG baru dengan slot 3 foto tersendiri. | Sistem secara otomatis mengompres foto resolusi besar dari kamera Android/EDA52 hingga <= 1 MB sebelum diunggah, menyimpan foto terpisah per masing-masing Detail NG, dan menampilkannya kembali pada Riwayat maupun Popup Repeat NG. |
| **4** | **Tombol Kirim Data Inspeksi** | Klik **+ Tambah Part** jika ada part lain dalam 1 batch, atau klik **Kirim Data Inspeksi** jika semua sudah lengkap. | Jika ada kolom yang kurang/tidak seimbang, **layar otomatis menggulirkan tepat ke kolom yang salah** disertai pesan ringkas non-IT di dekat tombol kirim. Bila berhasil dikirim, sistem membangkitkan **ID Pengiriman baru**, **mereset seluruh isian Part & angka menjadi kosong kembali**, dan **tetap mempertahankan Location & Area Kerja** agar siap untuk inspeksi batch berikutnya. |

---

## 5. Aturan Tanggal Kerja, Shift Otomatis, & Mode Offline

### 5.1 Perhitungan Tanggal Kerja & Shift Otomatis (WIB)

Kolom **Tanggal Kerja** (nonaktif/otomatis) dan **Shift** dibaca dari jam resmi **WIB** agar 1 hari kualitas selalu genap 24 jam dari pukul **08:00 hari ini sampai 07:59 keesokan paginya**:

| Jam Input (WIB) | Kategori Waktu | Masuk ke Shift | Masuk ke Tanggal Kerja |
| :--- | :--- | :--- | :--- |
| **08:00 – 17:00 WIB** | Jam kerja normal Shift 1 | **Shift 1 (Day Shift)** | **Tanggal Hari Ini** |
| **17:01 – 19:59 WIB** | Lembur / di luar jam normal Shift 1 | **Shift 1 (Day Shift)** | **Tanggal Hari Ini** |
| **20:00 – 23:59 WIB** | Awal jam kerja Shift 2 | **Shift 2 (Night Shift)** | **Tanggal Hari Ini** |
| **00:00 – 05:00 WIB** | Jam kerja normal Shift 2 lewat tengah malam | **Shift 2 (Night Shift)** | **Tanggal Kemarin (H-1)** |
| **05:01 – 07:59 WIB** | Lembur / di luar jam normal Shift 2 | **Shift 2 (Night Shift)** | **Tanggal Kemarin (H-1)** |

> **Penjelasan Input di Luar Jam Kerja:** Operator yang menginput pada jam lembur (mis. `18:30 WIB` atau `06:15 WIB` maupun shift malam melaporkan di pagi hari sebelum `08:00 WIB`) tetap masuk ke shift dan tanggal kerja harian yang benar. Namun jika laporan baru diinput pukul **`08:15 WIB` keesokan paginya**, jam tersebut sudah masuk ke **Shift 1 tanggal baru**.

### 5.2 Mode Antrean Offline (Saat Wi-Fi Pabrik Putus / Server Restart)
1. **Yang Anda Lakukan:** Tetap tekan **Kirim Data Inspeksi** seperti biasa meskipun koneksi terputus atau server sedang gangguan.
2. **Yang Sistem Kerjakan:** Data batch lengkap beserta seluruh foto Detail NG disimpan aman ke memori lokal perangkat dalam **Antrean Sinkronisasi Offline** dengan mencatat **stempel jam & tanggal persis saat Anda menekan kirim**.
3. **Hasilnya:** Begitu Wi-Fi atau server kembali normal (atau saat Anda menekan **Kirim Sekarang**), antrean terkirim otomatis ke database memakai **jam input asli, shift asli, dan tanggal kerja asli** (tidak berubah menjadi jam saat Wi-Fi menyala).

---

## 6. Riwayat Input, Antrean Approval Perubahan & Lonceng Supervisor

Menu: **Riwayat Input** (`/inspections`)

![Riwayat Input: Ekspor Laporan, Tab Antrean Approval, Filter Status Trouble & Tombol Tandai Trouble](images/05-riwayat-dan-trouble-toggle.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tombol Ekspor (Excel / CSV / PDF)** | Klik **Ekspor** lalu pilih format **Excel (.xlsx)**, **CSV (.csv)**, atau **PDF (.pdf)**. | Sistem menyusun file laporan riwayat lengkap sesuai filter Plant/Tanggal yang sedang aktif (termasuk rincian Part, Spesifik Part NG, dan status Trouble) lalu mengunduhkannya ke perangkat Anda. |
| **2** | **Tab Antrean Approval** | **Operator:** Gunakan tombol **Ajukan Ubah** (maks. 24 jam setelah input) lalu isi alasan koreksi. **Supervisor/Admin:** Buka tab **Antrean Approval** (atau klik notifikasi lonceng). | Sistem mengirimkan notifikasi ke angka merah di **ikon Lonceng Supervisor** secara otomatis, menampilkan perbandingan **Data Sebelum vs Sesudah**, dan **segera menyegarkan badge notifikasi secara langsung** begitu pengajuan disetujui atau ditolak. |
| **3** | **Baris Filter (Plant, Status Trouble, Tanggal & Shift)** | Pilih **Semua Plant / KIIC / GIIC / Customer**, **Status Trouble**, atau buka tombol **Filter** untuk memilih rentang tanggal dan shift. | Sistem menyaring tabel riwayat dan memperbarui hitungan total baris sesuai area pengawasan akun Anda secara instan. |
| **4** | **Tombol Checklist Tandai Trouble & Tombol Temp. Action** | *(Khusus Admin QC, Supervisor, Leader, dan Super Admin)* Klik **Tandai Trouble** untuk mendaftarkan tiket trouble, atau klik **Temp. Action** untuk mencatat hasil sortir/penanganan sementara mandiri. | Status baris berubah menjadi **Terdaftar Trouble** dan tiket baru otomatis dibuat di Trouble Registration. Tombol **Temp. Action** membuka panel pencatatan mandiri yang **tidak mengubah data asli Operator**. Operator tidak melihat kedua tombol ini. |

### Permintaan Part Pengganti langsung di Detail Jenis NG

1. **Siapa yang melihat checklist Pengganti:** Muncul otomatis di dalam setiap kartu **Detail Jenis NG, Spesifik Part NG & Foto Bukti** untuk **user penempatan Vendor / Customer**, **Super Admin**, serta non-Operator yang menginput pada area Customer/Vendor (tanpa perlu mengisi bagian terpisah di bawah).
2. **Kapan muncul:** Tampil di setiap baris **Detail NG** selama **Total NG > 0**, **termasuk jika Repair OK sama dengan Total NG** (misalnya NG 10 dan Repair OK 10).
3. **Checklist 1 Klik per Jenis NG:** Pada setiap baris jenis NG, operator cukup mencentang **Ganti Part Utama** atau **Ganti Spesifik Part NG** (aktif setelah kolom *Spesifik Part NG* di baris itu dipilih), dan langsung mengisi kolom **Qty Pengganti (pcs)** di sebelah checkbox (jumlah pengganti **boleh lebih besar dari Qty NG**, misalnya rusak 10 dikirim 12 pcs). Seluruh isian dapat diedit ulang kapan saja dari **Riwayat Input** (Operator Vendor lewat **Ajukan Ubah**, sedangkan Supervisor, Admin QC, dan Super Admin lewat **Edit Langsung**).
4. **Notifikasi, Approval, Status Pengiriman & Upload Surat Jalan (Maks. 5 File):**
   - Begitu inspeksi disimpan, permintaan pengganti otomatis berstatus pengiriman **Belum Dikirim** dan langsung masuk ke **Lonceng Notifikasi** (tab **Pengganti**) serta tab **Permintaan Pengganti** di **Riwayat Input** untuk seluruh role non-Operator (termasuk **Admin QC, Supervisor, Leader, dan Super Admin**).
   - **Admin QC, Supervisor, dan Super Admin** dapat menyetujui/menolak permintaan (nama approver & waktu approval tercatat otomatis), mengubah status pengiriman dari **Belum Dikirim** menjadi **Sudah Dikirim** (nama pengirim & waktu kirim tercatat), serta mengunggah **lampiran Surat Jalan / foto / PDF / dokumen (maksimal 5 file per permintaan, maks. 10 MB/file)** untuk pengiriman bertahap/parsial. Seluruh surat jalan yang diunggah dapat dilihat/diunduh langsung dari tab **Permintaan Pengganti** maupun modal **Detail Inspeksi**.

### 6.1 Mencatat Temporary Action Mandiri (Khusus Non-Operator)

Tombol: **Temp. Action** pada setiap baris aktif di **Riwayat Input** (`/inspections`).

![Panel Temporary Action Mandiri: Scan/Cari Area & Part, Angka Sortir, Foto 1 MB & Simpan](images/19-temporary-action-drawer.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Area Kerja & Pilih Part NG (`+ Tambah Part`)** | Area mengikuti riwayat secara otomatis (dapat diubah/scan jika perlu). Pilih Part #1 melalui dropdown dengan pencarian (*searchable select*) yang **khusus menampilkan part yang dilaporkan NG pada struk inspeksi tersebut** (otomatis terpilih jika hanya ada 1 part NG), lalu klik **+ Tambah Part** jika ingin menambah part NG lainnya (hingga 30 part sekaligus dalam 1 Area). | Satu Area berlaku untuk seluruh kartu part di bawahnya. Pilihan part tidak memunculkan part lain di luar struk NG sehingga input cepat dan bebas salah pilih; setiap kartu part punya angka sortir, foto, dan remark tersendiri, lalu tersimpan bersamaan dalam satu klik. |
| **2** | **Total OK, Total NG & Total OK Repair** | Masukkan angka hasil pemeriksaan/sortir sementara yang dilakukan oleh Admin QC / Supervisor. | Sistem menyimpan angka secara terpisah dari data asli Operator sehingga catatan original lapangan tetap utuh. |
| **3** | **Attachment Foto (Maks. 3 Foto, <= 1 MB)** | Klik **Tambah / Ambil Foto** untuk melampirkan hingga 3 bukti foto dan tuliskan catatan di kolom **Remark**. | Sistem otomatis mengompresi foto agar <= 1 MB per gambar, lalu menyimpannya dengan aman. |
| **4** | **Simpan Temporary Action** | Klik **Simpan Temporary Action**. | Jumlah aksi langsung tertera di tombol baris Riwayat Input dan otomatis tampil pada panel **Ringkasan Temporary Action** di **Dashboard Inspeksi** lengkap dengan nama PIC pengisinya. |

---

## 7. Re-Occurrence Problem, Trouble Registration (4M) & Modul CARS

### 7.1 Monitor Re-Occurrence Problem & Lonceng Alert (>= 2x/Hari)

Menu: **Re-Occurrence Problem** (`/reoccurrence`) — *khusus Admin QC, Supervisor, dan Super Admin (tidak tampil untuk Operator)*.

![Monitor Re-Occurrence Problem: Filter Aktual, KPI Manajemen per Plant, Grafik & Lonceng Alert](images/18-reoccurrence-monitor.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tombol Ekspor (Excel / CSV / PDF)** | Klik **Excel**, **CSV**, atau **PDF** di pojok kanan atas halaman. | Sistem menyusun laporan **Master Quality Report** lengkap (Date, Shift, Plant, Location, Area, Part, Method, OK/NG/Repair, Problem, **Re-Occurrence Time Problem**, dan **Last Occurred Date**) siap pakai untuk rapat manajemen. |
| **2** | **Filter Aktual (Plant, Part, Jenis NG, Spesifik, Tanggal)** | Saring data per Plant (`KIIC` / `GIIC` / `Customer`), Part Number/Name, Jenis NG, Spesifik Part NG, rentang tanggal, atau ambang (`>= 2x/hari` vs `Semua`). | Seluruh kartu KPI per Plant (KIIC/GIIC/Customer), grafik **Exploded Doughnut**, grafik batang **Ranking & Last Occurred Date**, dan tabel Master langsung diperbarui. |
| **3** | **Kartu KPI Manajemen & Grafik Interaktif** | Klik kartu Plant untuk memfilter, arahkan/klik segmen **Exploded Doughnut** atau batang ranking untuk membuka panel **Detail & Foto**. | Menjawab cepat pertanyaan manajemen per plant: jumlah **Part Re-Occurrence**, jumlah **Kombinasi Part + Jenis NG + Spesifik**, jumlah **Jenis NG sama**, dan jumlah **Spesifik Part NG sama** lengkap dengan **Last Occurred Date**. |
| **4** | **Lonceng Notifikasi (Tab Re-Occurrence & Approval Edit)** | Saat angka merah muncul di ikon **Lonceng** atas, klik untuk melihat daftar masalah yang muncul **minimal 2x di hari yang sama**, lalu klik baris alert. | Sistem langsung membawa Anda ke halaman **Re-Occurrence Problem** yang sudah tersaring otomatis ke Plant, Part, dan tanggal kejadian tersebut. |

> **Catatan Tampilan:** Di **Mode Terang**, seluruh kartu KPI, filter, dan ringkasan per Plant tampil sebagai **kartu putih bersih** dengan border tegas; di **Mode Gelap** tampil sebagai **kartu kaca gelap**. Setiap tile ringkasan Plant (Part, Kombinasi, Jenis NG, Spesifik) kini memiliki batas kartu yang jelas agar mudah dibaca, dan pergantian mode tidak mengubah filter yang sedang aktif.

### 7.2 Trouble Registration Terpadu (Evaluasi, 4M Analysis & Action Plan)

Menu: **Trouble Registration** (`/trouble-registration`) — *dapat dibuka lewat shortcut bilah atas, kategori `Ops` di navigasi kiri, `Ctrl+K`, atau tab `Trouble` di bilah kaca bawah HP/APK*.

![Halaman Trouble Registration: Ringkasan Kasus, Hapus Massal, Kelola Kasus & Ekspor](images/06-trouble-registration.png)

![Modal Kelola Trouble Terpadu: Data Kejadian Otomatis, Evaluasi Personel, 4M Analysis & Jadwal Otomatis](images/20-trouble-4m-action-plan.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Navigasi 3 Bagian Modal Kelola (Auto Scroll-Spy)** | Klik tombol **Kelola** pada baris kasus, lalu klik tab cepat (**1. Kejadian & Evaluasi**, **2. Problem & 4M Analysis**, **3. Action Plan & Status**) atau gulir isi jendela ke atas/bawah. | Sistem menggulir formulir secara halus ke bagian tujuan dan pill tab aktif beserta bilah progres otomatis mengikuti posisi guliran Anda. Seluruh investigasi terpadu dalam satu tombol **Kelola**. |
| **2** | **Data Kejadian Otomatis (Auto-Fill)** | Periksa kolom **Occurance Place** (Location + Area), **Occurance Process** (Cara Pemeriksaan), **Production Date**, dan **Production Shift**. | Sistem mengisi seluruh kolom ini otomatis dari data input inspeksi Operator saat kasus didaftarkan ke Trouble Registration. |
| **3** | **Evaluasi Personel, Kind of Problem & 4M Analysis** | Isi manual **Production Operator (Name/ID & Position)**, **Quality Inspector Founding/Outflow (Name/ID & SOY)**, jumlah **Repeated Claim / Problem**, lalu centang **Kind of Problem** (`Appr`, `Dim`, `Etc.`) dan **4M Analysis** (`Man`, `Machine`, `Material`, `Method`, `Etc.`). | Saat Anda mencentang **Etc.** atau **Other**, kotak teks keterangan otomatis terbuka mulus agar alasan tambahan dapat dicatat. |
| **4** | **Jadwal Otomatis (+24H / +3D), Yokotenkai, Dokumen, Effectiveness & Status** | Isi tanggal **Actual** untuk **Containment (24H)**, **Document CARS Return (3 Days)**, dan **Countermeasure Adoption (3 Days)** (Target otomatis dihitung dari waktu input inspeksi), isi **Lesson & Learned**, **Yokotenkai**, centang **Review/Update Document** (`FMEA`, `Control Plan`, `Insp. Std`, `WI/Q-Point`, `Other`), centang **Effectiveness (After 3 Month)**, ubah **Status** (`Open / Investigasi / Countermeasure / Closed`), lalu klik **Simpan Semua Tindak Lanjut**. | Sistem menyimpan seluruh jejak investigasi ke database dan menyertakannya otomatis saat laporan diekspor ke Excel/CSV/PDF. |

### 7.3 Modul CARS, Shorting Reports & Drag-and-Drop Template Builder

Menu: **CARS & Shorting Reports** (`/cars`) — *khusus Admin QC, Supervisor, dan Super Admin (tidak tampil untuk Operator)*.

![Modul CARS & Shorting Reports: 4 Tab Utama, Palet Drag-and-Drop, Kanvas Template, Properti Field & Pratinjau Langsung](images/21-cars-template-builder.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **4 Tab Utama Modul CARS** | Pilih tab **Release CARS**, **Shorting Reports**, **CARS Answer & Investigation** (unggah file), atau **Template Builder**. | Memisahkan formulir dinamis berbasis template dari arsip dokumen lampiran agar rapi dan mudah dicari. Seluruh kartu pada halaman ini tampil putih bersih di **Mode Terang** dan kaca gelap di **Mode Gelap**. |
| **2** | **Palet Elemen Form (Drag & Drop) & Properti Field** | Di tab **Template Builder**, pilih jenis template (**Release CARS** / **Shorting Report**), lalu **tarik (drag)** atau **klik** elemen (`Judul Bagian`, `Teks`, `Paragraf`, `Angka`, `Tanggal`, `Dropdown`, `Checklist`, `Tabel Grid`, `PIC/Tanda Tangan`) ke kanvas tengah. Klik salah satu elemen di kanvas untuk mengubah **Tipe Elemen**, **Label / Judul Field**, **Placeholder**, centang **Wajib diisi**, **Daftar Pilihan**, atau **Nama Kolom Tabel** di panel kanan. | Anda dapat menggeser urutan elemen dengan drag-and-drop atau tombol panah `↑ / ↓`, menduplikasi field, menghapus field, dan melihat perubahan susunan formulir secara langsung. |
| **3** | **Pratinjau Langsung Template (Real-Time)** | Lihat panel **Pratinjau Langsung Template** yang tampil tepat di bawah area builder. Pilih tab **Simulasi Form** untuk mencoba mengisi field seperti operator, atau tab **Tampilan Dokumen** untuk melihat bentuk cetak laporannya. | Setiap perubahan **label, tipe field, opsi dropdown/checklist, kolom tabel, dan urutan elemen** langsung tampil di panel ini **sebelum template disimpan** tanpa perlu menekan tombol apa pun. Panel bertanda **Real-time** dan **Tersinkron otomatis dengan editor**. |
| **4** | **Tombol Preview Penuh (Modal Interaktif)** | Klik tombol **Preview** di editor, ikon **mata** pada daftar template tersimpan di bagian atas, atau tombol **Perbesar** di panel pratinjau langsung. | Sistem membuka **modal Preview Template** dengan tab **Simulasi Form** & **Tampilan Dokumen**, lengkap dengan jumlah elemen dan deskripsi template. Untuk template tersimpan, tersedia tombol **Pakai Template Ini → Buat Laporan**; untuk draf yang belum disimpan, simpan dulu agar tersedia permanen. Tekan **Esc**, klik latar gelap, atau **Tutup Preview** untuk menutup. |
| **5** | **Simpan Template, Jadikan Default & Pakai Langsung** | Centang **Jadikan template default untuk Release CARS / Shorting Report** bila template ini harus otomatis terpilih saat membuat laporan baru, lalu klik **Simpan Template** (atau **Update Template** saat mengedit). Setelah tersimpan, klik **Preview Template** atau **Pakai Buat Laporan** pada banner hijau. | Sistem menyimpan template, menampilkan banner konfirmasi jumlah elemen, dan tombol **Pakai Buat Laporan** langsung membuka form laporan baru dengan template tersebut terpasang. Klik nama template di daftar atas untuk memuatnya ke editor, atau ikon tong sampah untuk menghapusnya. |
| **6** | **Buat Laporan dari Template & Preview Laporan Tersimpan** | Buka tab **Release CARS** atau **Shorting Reports**, klik **Tambah Baru** (atau **Pakai Buat Laporan** dari Template Builder), pilih **Template**, isi judul/part, lalu lengkapi field dinamis. Pada tabel daftar laporan, klik tombol **Preview** untuk melihat isi laporan tanpa membuka mode edit. | Modal **Preview Laporan** menampilkan nomor dokumen, plant, status, template, part number/name, pembuat, serta seluruh jawaban field dan baris tabel dalam format dokumen rapi — lengkap dengan tombol **Unduh PDF**. Tutup dengan tombol **Esc**, klik latar gelap, atau tombol **Tutup**. Tombol **Edit** untuk mengubah, **PDF** untuk mencetak, dan ikon tong sampah untuk menghapus laporan. |
| **7** | **Cetak PDF Laporan Resmi** | Klik tombol **PDF** pada baris laporan atau **Unduh PDF** di modal Preview Laporan. | Sistem menerbitkan nomor dokumen (`CARS-YYYYMMDD-XXXX` / `SRT-YYYYMMDD-XXXX`) dan mengekspor laporan PDF siap kirim. |
| **8** | **Upload CARS Answer & Investigation Report** | Buka tab **CARS Answer & Investigation**, pilih kategori & Plant, tarik atau klik area unggah untuk melampirkan dokumen (**PDF, Excel `.xlsx/.xls`, Word `.docx/.doc`, CSV, PPT, atau gambar** maks. 10 MB), lalu klik **Unggah Dokumen Sekarang**. | Sistem memverifikasi keaslian tipe file dan menyimpannya di arsip terpusat yang dapat diunduh kapan saja oleh tim QA. |

### 7.5 Laporan Scrap (Input Part Scrap, Edit 24 Jam Operator & Riwayat Lintas Role)

Menu: **Laporan Scrap** (`/scrap`, kategori **Ops** di navigasi kiri) — *form input & riwayat milik sendiri (dengan **tanggal terkunci otomatis hari ini** dan **batas edit 24 jam**) tersedia bagi Operator, sedangkan **riwayat lengkap seluruh user, ubah tanggal laporan, edit tanpa batas 24 jam, hapus, dan ekspor Excel** tersedia bagi **semua peran selain Operator** sesuai izin CRUD + Export di Manajemen Role*.

| No. | Langkah / Elemen Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Pilih atau Scan Part Number** | Klik dropdown **Part Number** lalu ketik di kotak pencarian (Part Number / Nama Part / Model / Customer) dan pilih part yang sesuai, atau langsung tembakkan laser scanner **Honeywell EDA52**. | Sistem mengambil data resmi dari **Data Master** secara otomatis dan menampilkan kartu info part lengkap (**Part Number, Nama Part / Material, Model, Customer, Tipe Produk, Area, dan Plant**). |
| **2** | **Isi Qty Scrap, Tanggal & Catatan** | Masukkan **Qty Scrap (pcs)** (harus angka lebih dari 0). **Selain Operator:** dapat mengubah **Tanggal Laporan** jika diperlukan (default hari ini WIB). **Operator:** tanggal terkunci otomatis hari ini WIB dan tidak dapat diubah. Pilih **Plant** (otomatis mengikuti master part) dan isi **Catatan / Alasan Scrap** bila perlu. | Sistem menampilkan nama akun Anda pada kolom **Pembuat Laporan (Otomatis)** dan mengunci tanggal di sisi server untuk Operator sehingga setiap transaksi tercatat akurat tanggal, jam WIB, dan pembuat laporannya. |
| **3** | **Simpan Laporan Scrap** | Klik tombol merah **Simpan Laporan Scrap**. | Laporan langsung tersimpan ke database & Audit Log, memperbarui ringkasan, dan langsung muncul di daftar riwayat sebelah kanan. |
| **4** | **Cari, Edit, Hapus & Export Excel Riwayat** | **Operator:** melihat daftar laporan **milik sendiri** dan dapat menekan ikon **Edit** pada laporan yang masih berusia **<= 24 jam** (tanggal tetap terkunci; setelah lewat 24 jam terkunci otomatis). **Selain Operator:** melihat seluruh riwayat lintas user/plant, bebas menyaring pencarian/Plant/tanggal, mengedit (termasuk tanggal), menghapus, atau **Export Excel** sesuai pengaturan CRUD + Export oleh Super Admin di **Manajemen Role**. | Seluruh perubahan terekam di Audit Log dan mematuhi batas waktu 24 jam untuk Operator di sisi UI maupun server. |

---

## 8. Dashboard Inspeksi & Deteksi NG Berulang (Repeat NG)

Menu: **Dashboard Inspeksi** (`/inspection-dashboard`) — *tampilan utama khusus **GM (General Manager)** serta tersedia untuk Leader, Supervisor, Admin QC, dan Super Admin*.

![Dashboard Inspeksi: Filter Plant & Periode, Unduh Excel & Deteksi NG Berulang](images/07-dashboard-repeat-ng.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Filter Plant & Rentang Periode** | Pilih **Semua Plant / KIIC / GIIC / Customer**, atur **Dari / Sampai Tanggal**, klik preset **Bulan Ini / Semua Data**, atau buka **Filter Lanjutan** (Area, Shift, Jenis NG, Customer, Part). | Seluruh kartu KPI, grafik tren NG Rate, tabel Pareto, dan daftar Repeat NG langsung terhitung ulang mengikuti filter terpilih. |
| **2** | **Tombol Unduh Excel** | Klik **Unduh Excel** di kanan atas Dashboard. | Sistem mengekspor workbook Excel lengkap berisi ringkasan KPI, peringkat Pareto Jenis NG, serta rincian baris inspeksi. |
| **3** | **Panel Deteksi NG Berulang (Repeat NG)** | Amati daftar **Part Number + Spesifik Part NG** yang diberi label peringatan (`KRITIS >= 5x`, `TINGGI >= 3x`, `PANTAU 2x`), lalu **klik grafik batang atau baris mana saja**. | Sistem secara otomatis mendeteksi kombinasi **Part + Spesifik Part NG yang sama** yang berulang minimal 2 batch, lalu membuka **Popup Detail NG Berulang** berisi kronologi tanggal, shift, Location, area kerja, inspector, status Trouble, serta **thumbnail foto bukti NG** yang bisa diperbesar. |
| **4** | **Q-Gate Chain Analytics (Diagram Live, Cross-Tab, RTY, Scrap & Customer PPM)** | Pilih **Template Alur** (mis. *Painted* / *Non-Painted*), pilih basis **Tanggal Cek** atau **Lot / Kanban / DO**, aktif/nonaktifkan **Data Legacy**, dan klik **Delivery & Claim (PPM)** untuk mencatat Qty Delivery Customer. | Sistem menampilkan **Diagram Alur Q-Gate Chain Live** (Detection %, True Origin %, FPY %, dan panah merah Escape Rate antar tahap), **Matriks Cross-Tab (`Origin Area × Detection Area`)**, **End-to-End First-Pass NG Rate berbasis RTY**, **Final Scrap NG Rate** (terintegrasi dengan menu Laporan Scrap), dan **Customer PPM**. |

---

## 9. Data Master KIIC/GIIC, Salin Antar Plant & Cetak Barcode A4

### 9.1 Kelola Data Master, Impor Excel & Salin KIIC ↔ GIIC

Menu: **Data Master** (`/master/kiic` atau `/master/giic`)

![Data Master KIIC/GIIC: Tab Kategori, Cetak Barcode A4, Impor Excel & Salin Antar Plant](images/08-data-master-dan-barcode.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **7 Tab Kategori Data Master (Termasuk Filter Model & Alur Q-Gate Chain)** | Pilih tab **Part Master** (dilengkapi dropdown searchable **Semua Model**, Filter Check Area, Area Kerja, Status & tombol **Reset**), **Spesifik Part NG**, **Jenis NG**, **Location**, **Area Kerja**, **Alur Q-Gate (Chain)**, atau **Referensi**. Selain dari Data Master, menu mandiri **Alur Q-Gate Chain (`/qgate-chain`)** di navigasi kiri dapat digunakan oleh seluruh peran selain Operator (hak CRUD+Export bisa diatur Super Admin di **Manajemen Role**) untuk menyusun **Template Alur Proses** dengan **Drag-and-Drop urutan Area per Tahap** (mendukung cabang paralel dalam 1 tahap), menautkan massal Part Number ke template (termasuk filter per Model), serta mengatur **Default Area Asal per Jenis NG**. | Setiap penambahan atau impor **Part Master** otomatis membuatkan folder video di `/videos` sesuai Part Number **tanpa menghapus atau menimpa folder/video yang sudah ada**, dan template alur langsung tergambar otomatis menjadi diagram rantai Q-Gate di Dashboard. |
| **2** | **Tombol Cetak Barcode** | Klik **Cetak Barcode** di kanan atas untuk membuka generator label A4 sesuai Plant yang sedang aktif. | Sistem membuka halaman `/barcodes/kiic` atau `/barcodes/giic` lengkap dengan seluruh data master plant tersebut. |
| **3** | **Tombol Impor Excel (KIIC / GIIC)** | Klik **Impor KIIC / GIIC** lalu pilih impor **Part Master** atau **Jenis NG** memakai template Excel terbaru. | Sistem memvalidasi isi kolom Excel secara massal, menambah data baru tanpa duplikat, dan membuat folder video SOP otomatis untuk part yang baru masuk. |
| **4** | **Bilah Aksi Massal: Salin Plant & Hapus Terpilih** | Centang satu atau banyak baris lalu klik **Salin ke GIIC / KIIC** atau **Hapus Terpilih** (bisa juga klik ikon Salin/Hapus di tiap baris). | **Salin Plant:** Sistem menduplikasi Part (termasuk folder `/videos`, relasi area, dan Spesifik Part NG terkait) atau Location ke plant tujuan **dengan validasi anti-duplikat** sehingga Primary Key/kode yang sudah ada aman dilewati tanpa dobel. **Hapus Permanen:** Sebelum menghapus, sistem memeriksa apakah data sudah pernah dipakai di riwayat inspeksi — jika sudah pernah dipakai, sistem menolak penghapusan dengan pesan jelas agar histori laporan tidak rusak. |

### 9.2 Cetak Label Barcode 1D & QR Code A4

Menu: **Cetak Barcode** (`/barcodes/kiic` atau `/barcodes/giic`)

![Halaman Cetak Barcode & QR Code A4 Siap Tempel](images/11-cetak-barcode-a4.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tab Kategori Label** | Pilih sumber data yang ingin dicetak (**Part Master**, **Area Kerja**, **Spesifik Part NG**, **Location**, **Jenis NG**, atau **Referensi**). | Sistem menampilkan daftar kode/barcode aktif dan memperbolehkan mencampur berbagai kategori ke dalam 1 antrean cetak A4. |
| **2** | **Pilih Item & Jumlah Salinan (`- 1 +`)** | Klik baris item untuk mencentang masuk ke antrean cetak, lalu tekan **`+` / `-`** untuk mengatur berapa lembar stiker untuk item tersebut. | Sistem menambahkan item ke daftar antrean cetak di panel kanan beserta pratinjau ukuran kertas A4. *(Tempel label **Location** di setiap meja/pos line agar operator cukup scan 1 kali saat mulai kerja).* |
| **3** | **Tombol Unduh PDF A4** | Klik **Unduh PDF A4** setelah seluruh label yang dibutuhkan masuk antrean. | Sistem merender lembaran PDF beresolusi tinggi dengan **Barcode 1D (Code 128) + QR Code 2D**, judul part/pos, dan garis bantu potong siap cetak. |
| **4** | **Tombol Cetak Langsung** | Klik **Cetak Langsung** untuk mengirim halaman stiker A4 ke dialog printer komputer. | Sistem mengatur tata letak khusus cetak (*print CSS*) tanpa header/navigasi web agar hasil cetakan bersih dan pas di kertas A4. |

---

## 10. Manajemen User, Scanner Mode & Pemutaran Video SOP

### 10.1 Manajemen User & Penempatan Operator (Admin QC & Super Admin)

Menu: **User Management** (`/users`)

![Manajemen User, Filter Penempatan KIIC/GIIC/Customer & Drag-and-Drop](images/14-user-management-penempatan.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tab Daftar User & Penempatan Operator** | Gunakan tab **Daftar User** untuk melihat seluruh akun, atau buka tab **Penempatan Operator (Drag & Drop)** untuk memindahkan puluhan operator antar plant dengan cepat. | Sistem mendukung pemindahan penempatan operator ke **KIIC**, **GIIC**, atau **Customer / Supplier** (untuk tim QC yang bertugas mengecek di area customer luar pabrik). |
| **2** | **Filter Plant (Semua / KIIC / GIIC / Customer)** | Klik tombol filter plant untuk melihat daftar user per area penempatan. | Penempatan ini langsung menentukan **kunci akses** form input operator: operator KIIC dikunci hanya boleh input di KIIC, GIIC di GIIC, dan Customer di area customer. |
| **3** | **Tombol Tambah User** | *(Tersedia untuk **Admin QC** dan **Super Admin**)* Klik **Tambah User** untuk membuat akun operator/leader/staff baru, atau unduh/impor massal dari template Excel. | Sistem menerapkan password awal standar yang aman dan mewajibkan pengguna mengganti sandi saat login perdana (*Must Change Password*). |
| **4** | **Kolom Aksi Akun (Edit, Kunci, Reset Sandi, Hapus)** | Klik ikon aksi di kanan baris untuk mengubah penempatan/role, membuka kunci blokir login (*rate-limit lockout*), mereset password, atau menghapus akun tidak aktif. | Admin/Super Admin dapat langsung membuka akun yang terblokir akibat salah password 5 kali tanpa harus menunggu masa tunggu sistem habis. |

### 10.2 Scanner Mode & Pemutaran Video SOP

Menu: **Scanner Mode** (`/scan`) — *juga tersedia menu **Folders & Videos** (`/videos/kiic` & `/videos/giic`) untuk mengunggah/mengatur video SOP per Part Number*.

![Scanner Mode Honeywell / Kamera & Pemutaran Video SOP Otomatis](images/15-scanner-dan-video.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Mode Kamera vs Scanner (Laser)** | Pilih tab **Scanner** saat memakai laser scanner **Honeywell EDA52** / Barcode Gun USB, atau **Kamera** saat memakai kamera HP/webcam laptop. | Saat tab **Scanner** aktif, sistem **mematikan modul kamera HP secara otomatis** agar jalur hardware laser Honeywell bebas bentrok dan pelatuk fisik langsung aktif. Pada APK Android, tab Scanner otomatis menjadi pilihan utama. |
| **2** | **Kotak Penerima Tembakan Laser** | Arahkan laser ke barcode Part Number (di APK cukup langsung tembak pelatuk fisik di sisi perangkat tanpa perlu menyentuh kotak ini). | Sistem menangkap kode hasil pindaian dalam hitungan milidetik, mencatat log ke workstation/plant terkait, dan memicu pencarian folder video di `/videos`. |
| **3** | **Panel Video SOP Otomatis** | Tonton video panduan kerja standar yang otomatis tampil dan berputar berulang (*loop*) di panel kanan. | Jika ditemukan video pada folder Part Number tersebut di `/videos`, video langsung diputar layar penuh (*Fullscreen Loop Player*) agar operator segera melihat standar pengecekan kualitas part tersebut. |

---

## 11. Menu Khusus Super Admin

### 11.1 Monitor User Aktif (Web & APK Real-Time)

Menu: **Monitor User Aktif** (`/active-users`)

![Monitor User Aktif Real-Time (Web Browser, APK Android & PWA)](images/12-monitor-user-aktif.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Kartu Ringkasan Sesi Online** | Pantau jumlah pengguna online saat ini berdasarkan jenis platform (`Web`, `APK`, `PWA`) dan sebaran Plant (`KIIC`, `GIIC`, `CUST`). | Setiap aplikasi Web/APK yang aktif mengirim detak (*presence heartbeat*) berkala ke server secara ringan (auto-refresh setiap 15 detik). |
| **2** | **Filter Platform & Plant** | Klik pil platform (**Semua Platform**, **Web Browser**, **APK Android**, **PWA**) atau pilih dropdown **Plant**. | Tabel langsung tersaring untuk memantau tim lapangan yang sedang memakai APK Honeywell vs admin di PC kantor. |
| **3** | **Centang Online Saja (3 Menit Terakhir)** | Aktifkan centang ini jika hanya ingin melihat perangkat yang masih benar-benar terbuka saat ini. | Sistem menyembunyikan riwayat sesi yang sudah idle/keluar lebih dari 3 menit. |
| **4** | **Tabel Aktivitas & Perangkat** | Lihat kolom perangkat (mis. model HP/Honeywell EDA52), halaman/menu yang sedang dibuka, alamat IP, dan waktu ping terakhir. | Memudahkan Super Admin memastikan apakah perangkat lapangan sudah memanggil URL server aktif dan memakai versi APK terbaru. |

### 11.2 API Studio (Integrasi Data untuk Tim IT Eksternal / ERP / Power BI)

Menu: **API Studio** (`/api-studio`)

![API Studio: Query Builder Read-Only, Uji Query, API Keys & Log Akses](images/13-api-studio.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tab Endpoint, API Keys & Log Akses** | Pilih **Endpoint & Query Builder** untuk meracik endpoint data, **API Keys** untuk membuat kunci rahasia bagi tim IT luar, dan **Log Akses** untuk memantau panggilan API masuk. | Seluruh endpoint berjalan **100% dalam mode Read-Only (`SELECT`)**. Sistem memblokir otomatis query ubah/hapus database serta menyaring kolom sensitif (password/MFA/key), plus dilengkapi pembatasan laju (*rate limit*). |
| **2** | **Editor Query SQL Read-Only** | Pilih preset siap pakai (mis. NG Rate harian, Top Part NG, Repeat NG, Trouble) atau tulis query `SELECT` kustom memakai **Referensi Tabel** dan parameter `{{nama_param}}`. | Sistem memvalidasi sintaks hanya-baca dan menyiapkan skema URL JSON yang siap dipanggil dari ERP, Power BI, atau aplikasi eksternal lainnya. |
| **3** | **Tombol Uji Query & Lihat Hasil** | Klik **Uji Query & Lihat Hasil** sebelum menerbitkan endpoint. | Sistem mengeksekusi query uji coba dengan batas pratinjau maks. 50 baris serta menampilkan durasi eksekusi (`ms`) agar Anda yakin hasilnya akurat. |
| **4** | **Tombol Publikasikan / Simpan Perubahan Endpoint** | Klik **Publikasikan Endpoint** (atau **Simpan Perubahan Endpoint** saat mengedit preset) agar URL aktif dan bisa diakses memakai API Key. | Endpoint langsung aktif secara real-time tanpa perlu restart server maupun mengubah kode backend. |

### 11.3 Server & APK Config (Pindah Alamat Server LAN ↔ Internet)

Menu: **Server & APK Config** (`/server-config`)

![Menu Admin Side Nav, Server & APK Config, dan QR Code Konfigurasi APK](images/09-admin-server-dan-sop.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Kategori Admin Side Nav** | Arahkan kursor atau klik ikon **Admin** di bilah kiri tipis untuk mengakses seluruh menu kendali Super Admin. | Sistem menampilkan menu **User Management**, **Role**, **Audit Log**, **Monitor User Aktif**, **API Studio**, **Server & APK Config**, dan **Panduan & SOP**. |
| **2** | **Menu Panduan & SOP (Khusus Super Admin)** | Klik **Panduan & SOP** dari panel Admin (atau menu akun kanan atas). | Sistem membuka portal `/sop` — menu dan seluruh endpoint file SOP & gambarnya dikunci ketat **hanya untuk peran Super Admin**. |
| **3** | **Form & Tombol Simpan Konfigurasi Server** | Pilih mode koneksi (**LAN Wi-Fi Pabrik**, **Internet Publik HTTPS**, atau **Auto**), isi URL domain publik, klik **Tes URL**, centang **Sinkronisasi Otomatis Semua APK Android**, lalu klik **Simpan & Terapkan Konfigurasi**. | Seluruh APK Android yang sedang aktif akan otomatis menguji dan berpindah ke URL server baru tanpa perlu instal ulang atau mengetik IP manual di tiap perangkat. |
| **4** | **QR Code Konfigurasi Cepat APK** | Gunakan QR Code ini pada HP baru yang berada di luar jaringan pabrik: login sebagai **Super Admin** di APK lalu pilih **Atur Server -> Scan QR Config**. | Sistem menyandikan alamat server LAN & Internet aktif ke dalam QR Code; hanya Super Admin terautentikasi di APK yang dapat mengakses menu pengubahan URL server tersebut. |

### 11.4 Portal Pembaca & Unduhan SOP (`/sop`)

Menu: **Panduan & SOP** (`/sop`)

![Portal Panduan & Unduh SOP PDF/Markdown Khusus Super Admin](images/10-portal-unduh-sop.png)

| No. | Elemen pada Layar | Yang Anda Lakukan (Aksi User) | Yang Sistem Kerjakan & Hasilnya |
| :--- | :--- | :--- | :--- |
| **1** | **Tombol Unduh PDF & PowerPoint (.pptx)** | Klik **Unduh PDF** (atau **Unduh PPTX** pada kartu **PRD, System Flow & Database Architecture**) pada kolom kiri (kolom kiri menempel otomatis saat layar digulir). | Sistem mengirimkan file `.pdf` atau `.pptx` resmi lengkap dengan seluruh diagram/gambar berpenanda dan tabel panduan terstruktur untuk langsung dicetak atau dipresentasikan ke tim pabrik. |
| **2** | **Tombol Versi Teks (.md)** | Klik **Versi Teks (.md)** jika memerlukan arsip Markdown mentah untuk dokumentasi internal. | Sistem mengunduh file `.md` asli langsung dari katalog server yang terjaga oleh otentikasi Super Admin. |
| **3** | **Kotak Pencarian Topik SOP** | Ketik kata kunci (mis. `barcode`, `Honeywell`, `SME Check`, `trouble`, `H-1`) untuk menyaring isi dokumen dengan cepat. | Sistem langsung memfilter paragraf, tabel, dan subbab yang relevan tanpa memuat ulang halaman. |
| **4** | **Area Pratinjau SOP (Bisa Digulir & Zoom Gambar)** | Arahkan kursor atau sentuh area dokumen di panel kanan untuk menggulir isi SOP ke atas/bawah, dan **klik gambar mana saja untuk memperbesar (*zoom*)**. | Kontainer pratinjau memakai atribut pelindung scroll (`data-lenis-prevent`) sehingga guliran roda mouse/layar sentuh hanya menggerakkan isi dokumen dengan mulus; aset gambar diambil melalui endpoint terproteksi `/api/sop/asset/...`. |

### 11.5 Manajemen Role & Matriks Hak Akses CRUD + Export (`/roles`)

Menu: **Manajemen Role** (`/roles`) — *khusus Super Admin untuk membuat, menyalin, dan mengatur izin seluruh peran grup*.

- **Ringkasan Hak CRUD + Export di Daftar Role:** Setiap baris role langsung menampilkan lencana kemampuan **`C` (Create), `R` (Read), `U` (Update), `D` (Delete), dan `Export`** agar Super Admin cepat melihat izin aktif tiap peran.
- **Matriks CRUD + Export per Grup Modul & Preset Cepat:** Saat menambah atau mengubah role, Super Admin dapat menggunakan tombol preset (**Full CRUD + Export**, **CRUD Tanpa Export**, **Read + Export**, **Read Only**, **Kosongkan**) atau mencentang langsung sel **Create / Read / Update / Delete / Export** per grup modul (termasuk **Alur Q-Gate Chain** `/qgate-chain`, **Laporan Scrap**, **Inspeksi**, **Trouble & CARS**, **Dashboard**, **Data Master**, **User**, dll.) serta menyetel detail izin individual di bawahnya.

---

## 12. Panduan Cepat Jika Muncul Peringatan (FAQ Non-IT)

| Situasi / Pesan yang Muncul | Penyebab Umum | Solusi Cepat |
| :--- | :--- | :--- |
| **Location & Area Kerja masih kosong di Form Input** | Belum scan atau memilih Location / Area Kerja | Tembak barcode **Location** dengan Honeywell EDA52, klik **Scan Kamera Location / Area**, atau pilih **Location** di dropdown (khusus Leader ke atas). |
| **Kolom Total OK / NG terkunci (tidak bisa diketik)** | Part Number belum dipilih | Pilih atau tembak barcode **Part Number** terlebih dahulu pada kartu Part di Bagian B. |
| **Operator KIIC ditolak saat input di area GIIC (atau sebaliknya)** | Penempatan Plant akun berbeda dengan Location / lokasi GPS HP | Pastikan Operator login di plant penempatan resminya; jika operator bertugas di area customer luar pabrik, minta Admin QC memindahkan penempatan akun ke **Customer / Supplier**. |
| **Muncul status "Tersimpan di Antrean Offline"** | Wi-Fi pabrik putus atau server sedang restart | Lanjutkan pekerjaan seperti biasa; begitu Wi-Fi normal, data & foto otomatis terkirim dengan **jam input asli, shift asli, dan tanggal kerja asli**. |
| **Gagal menghapus data di Data Master** | Data tersebut sudah pernah dipakai pada riwayat inspeksi | Data historis dilindungi sistem. Jika tidak ingin dipakai lagi di form input, cukup ubah statusnya menjadi **Nonaktif**. |
| **Laser Honeywell EDA52 tidak keluar di mode Kamera** | Kamera belakang dan laser 2D memakai jalur hardware yang sama | Tutup modal kamera HP atau pindah ke tab **Scanner** di menu Scanner Mode, lalu tekan pelatuk fisik laser di sisi unit. |
| **Operator tidak melihat tombol "Tandai Trouble"** | Hak akses khusus Leader ke atas | Minta **Leader** atau **Supervisor** yang menandai riwayat tersebut masuk ke **Trouble Registration**. |
| **Sesi login berakhir** | Token login sudah kedaluwarsa | Masuk kembali menggunakan **NIK / Username & Password** Anda. |
