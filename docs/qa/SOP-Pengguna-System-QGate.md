# SOP Pengguna System-QGate (Web & APK Android)

**Versi Dokumen:** 2.0.19 (Terbaru · Panduan Bergambar)  
**Berlaku Untuk:** Plant KIIC (Karawang), Plant GIIC (Cikarang), dan Area Customer  
**Perangkat:** Browser Komputer/HP (Chrome, Edge, Firefox), PWA, dan Aplikasi Android APK (Honeywell EDA52)

> **Cara Mengunduh SOP Ini (Khusus Super Admin):** Buka kategori **Admin** di navigasi kiri -> **Panduan & SOP** (atau klik nama akun di kanan atas -> **Panduan & Unduh SOP**), lalu klik tombol **Unduh PDF**.

---

## 1. Tujuan & Gambaran Umum

System-QGate adalah aplikasi resmi pencatatan inspeksi kualitas harian (IRQ), pemutaran video SOP kerja, pencetakan label barcode/QR, pelacakan masalah kualitas (**Trouble Registration**), dan pemantauan kinerja kualitas secara langsung.

Seluruh tampilan aplikasi mendukung **Mode Terang** dan **Mode Gelap**, menampilkan **Indikator Koneksi & Kecepatan Jaringan** di bagian atas layar, **Pencarian Menu Cepat (`Ctrl+K` / tombol `Cari Cepat`)**, **Bilah Bawah Efek Kaca Mengambang (*Floating Bottom Dock*)** di HP/APK, serta memakai **Navigasi Kiri Dua Tingkat otomatis tersembunyi (*auto-hide*)** di komputer — arahkan kursor atau klik ikon kategori di bilah tipis kiri untuk membuka daftar menu, dan panel menu akan menutup kembali otomatis begitu halaman dipilih atau kursor menjauh agar area kerja tetap lega.

![Navigasi Utama, Side Nav Auto-Hide, Bilah Atas & Lonceng Notifikasi](images/02-navigasi-utama.png)

**Keterangan Angka pada Gambar:**
1. **Kategori Side Nav (Ops, Plant, Admin):** Arahkan kursor atau klik ikon untuk membuka daftar menu.
2. **Panel Menu Melayang:** Daftar menu lengkap per kategori yang otomatis tertutup setelah dipilih.
3. **Shortcut Bilah Atas:** Akses 1-klik ke **Input Inspeksi** dan **Trouble Registration** (Leader ke atas).
4. **Status Jaringan & Lonceng Notifikasi:** Memantau kecepatan koneksi real-time dan notifikasi pengajuan edit Supervisor.
5. **Menu Akun Kanan Atas:** Buka Portal SOP (khusus Super Admin), ganti kata sandi, atau keluar sesi.

---

## 2. Pembagian Peran & Menu yang Tersedia

Setiap pengguna hanya melihat menu sesuai tugasnya agar tampilan tetap rapi dan mudah dipakai:

| Peran (Role) | Menu Utama yang Dapat Diakses | Hak Khusus |
| :--- | :--- | :--- |
| **Operator** | Scanner Mode, Input Inspeksi, Riwayat Input (milik sendiri) | **Terkunci ketat sesuai penempatan Plant akun & lokasi GPS:** Operator **KIIC** hanya bisa input di **KIIC** (otomatis terblokir bila GPS mendeteksi berada di **GIIC** atau memindai data GIIC); Operator **GIIC** hanya bisa input di **GIIC**; pengecualian untuk Operator penempatan **Customer / Supplier** (di luar KIIC & GIIC). Dapat ajukan edit (maks. 24 jam). |
| **Leader** | Scanner Mode, Input Inspeksi, Riwayat Input, **Trouble Registration**, Dashboard Inspeksi | Dapat melihat riwayat area & **menandai / mengelola / mengekspor Trouble Registration**. |
| **Supervisor** | Semua menu Operasional + persetujuan edit operator + akses pantau KIIC & GIIC | Menerima **notifikasi lonceng** saat operator mengajukan perubahan, edit langsung, dan kelola Trouble Registration. |
| **Admin QC** | Data Master (KIIC & GIIC), Cetak Barcode A4, Import Excel, Manajemen User, Trouble Registration, Dashboard, Folders & Videos | Menambah/mengatur akun operator (termasuk penempatan KIIC, GIIC, atau Customer), mengelola master data & cetak barcode. |
| **GM (General Manager)** | **Dashboard Inspeksi saja** | Tampilan ringkas khusus eksekutif: KPI kualitas, tren NG Rate, Pareto, dan **Deteksi NG Berulang** lintas plant. |
| **Super Admin** | Seluruh menu + Manajemen Role + Audit Log + **Monitor User Aktif** + **API Studio** + **Server & APK Config** + **Panduan & Unduh SOP** | Memantau semua pengguna aktif di Web/APK, membuat endpoint API baca-saja untuk IT eksternal, mengatur alamat server LAN / domain internet untuk APK Android, serta **satu-satunya peran yang dapat mengakses & mengunduh dokumen SOP**. |

---

## 3. Cara Masuk (Login) & Memasang APK Android

### 3.1 Login di Komputer / Browser HP
1. Buka alamat aplikasi System-QGate melalui Chrome, Microsoft Edge, atau Firefox.
2. Masukkan **Username / NIK** dan **Password** Anda.
   - *Ingat Username & Autofill Aman:* Centang **Ingat NIK / Username** agar NIK/Username langsung terisi pada kunjungan berikutnya. Penyimpanan sandi dikelola aman & terenkripsi melalui **Google Password Manager / Pengelola Sandi Browser** (di Chrome/Edge HTTPS atau Autofill Android), tidak pernah disimpan sebagai teks mentah oleh aplikasi.
   - *Catatan:* Tombol **Masuk** baru dapat diklik setelah Username dan Password terisi lengkap.
3. Jika akun Anda mengaktifkan keamanan 2 langkah (MFA), masukkan kode 6 angka dari aplikasi Authenticator ke **6 kotak Domino interaktif** (mendukung pindah kotak otomatis dan tempel/paste langsung 6 digit).

![Halaman Login System-QGate](images/01-login-screen.png)

**Keterangan Angka pada Gambar:** `(1)` Kolom NIK/Username, `(2)` Kolom Password, `(3)` Centang **Ingat NIK / Username**, `(4)` Tombol **Masuk**.

### 3.2 Memasang & Menggunakan APK di Honeywell EDA52 / HP Android
1. Buka halaman **Unduh Aplikasi Android** dari menu akun atau langsung ke `/download-app`, lalu unduh file **System-QGate.apk** (atau pindai QR Code di halaman tersebut).
2. Jika Android menampilkan peringatan keamanan, pilih **Setelan -> Izinkan dari sumber ini**.
3. Setelah terpasang, buka aplikasi **System-QGate** — aplikasi **otomatis terhubung ke server aktif** tanpa perlu mengetik alamat manual.
4. **Update Tanpa Uninstall:** Setiap ada pembaruan APK versi baru, cukup unduh dan pasang langsung menimpa versi lama (*in-place update*) tanpa perlu menghapus aplikasi lama agar sesi login, pengaturan URL server, dan antrean offline tetap aman.
5. Navigasi cepat tersedia lewat **Bottom Tab Bar (bilah bawah efek kaca)** untuk berpindah 1 ketukan antara **Input**, **Riwayat**, **Scanner**, **Analitik**, dan **Menu**.
6. **Aturan Penting Laser Scanner Honeywell EDA52:**
   - Pada perangkat **Honeywell EDA52**, modul laser 2D di ujung atas berbagi jalur hardware dengan kamera belakang HP. Jika fitur **Kamera HP** sedang aktif, laser bawaan otomatis terkunci oleh sistem Android sampai kamera ditutup.
   - Karena itu, pada APK **System-QGate v2.0.4+** mode **Scanner Mode** otomatis memakai mode **Scanner (Laser)** (kamera HP dimatikan) dan jendela scan otomatis mengutamakan **Laser Honeywell**. Gunakan kamera HP hanya saat memang tidak memakai laser.
   - Jika Anda mengakses aplikasi melalui **Browser Chrome / PWA** (bukan APK), browser Android tidak dapat mengakses API Intent Honeywell langsung. Pastikan pengaturan **Honeywell Settings -> Scanning -> Internal Scanner -> Default profile -> Data Processing Settings -> Wedge** dalam keadaan **ON (Aktif)** dan kursor fokus pada kotak input agar hasil tembakan laser langsung masuk.
7. Jika nanti alamat server berpindah ke domain Internet (`https://...`), APK akan **otomatis berpindah** mengikuti pengaturan dari Super Admin. **Tidak ada menu ubah server tanpa login**, dan perubahan alamat server secara manual maupun terpusat (**Server & APK Config** / **Atur URL Server Perangkat**) **hanya dapat diakses oleh Super Admin setelah login**.

---

## 4. Prosedur Input Inspeksi Harian (Operator / Leader)

Menu: **Input Inspeksi** (`/inspections/new`)

### Langkah 1 — Isi Location & Area Kerja (Scan Barcode / Pilih Manual Non-Operator)
1. Posisi kolom **Location** ditempatkan lebih dahulu sebelum **Area Kerja** agar alur pemilihan pos lebih jelas:
   - **Untuk Operator:** Kolom **Location** dan **Area Kerja** terkunci dari pilih manual untuk mencegah salah pilih lokasi; gunakan scan barcode **Location** agar **Location** dan **Area Kerja** terisi otomatis.
   - **Untuk Peran Selain Operator (Leader, Supervisor, Admin QC, Super Admin):** Selain menggunakan scan barcode/laser, Anda juga dapat **memilih `Location` secara manual lewat dropdown**. Jika Location tercatu ke 1 Area Kerja di Data Master, **Area Kerja otomatis terisi dan terkunci**; jika Location diset **Berlaku di Semua Area**, Anda juga dapat memilih **Area Kerja** secara manual dari dropdown.
2. Pindai label barcode/QR **Location** menggunakan salah satu cara berikut:
   - **Tombol fisik scanner Honeywell EDA52** di sisi kanan/kiri perangkat (langsung memancarkan laser 2D di ujung atas perangkat tanpa perlu klik kolom apa pun), **ATAU**
   - Tombol **Tembak Laser Honeywell** di layar (khusus perangkat PDT Honeywell; laser otomatis padam begitu barcode terbaca atau setelah 5 detik), **ATAU**
   - Tombol **Scan Kamera Location / Area** pada layar jika memakai kamera belakang HP/laptop.
3. Begitu **Location** berhasil dipindai atau dipilih:
   - **Location** dan **Area Kerja** yang terhubung langsung terisi otomatis!
   - Pilihan ini **tersimpan terus** untuk inspeksi berikutnya sehingga Anda tidak perlu scan ulang setiap batch.
   - Jika berpindah pos/area, cukup scan atau pilih **Location** yang baru, maka lokasi langsung berpindah otomatis.

### Langkah 2 — Pilih atau Scan Part Number Tanpa Klik Ulang
1. Setelah **Location** dan **Area Kerja** terisi:
   - Daftar dan pencarian **Part Number** otomatis hanya menampilkan part dari **Plant** milik Location tersebut (**KIIC** hanya menampilkan part KIIC; **GIIC** hanya menampilkan part GIIC).
   - **Scan Langsung Tanpa Klik Ulang (Honeywell Laser / Kamera):** Begitu Location & Area terisi, Anda cukup **langsung tembakkan laser scanner ke barcode Part** (tanpa perlu menekan tombol/kotak input Part terlebih dahulu), atau jika memakai modal kamera HP, kamera tetap terbuka otomatis untuk langsung memindai barcode Part lalu menutup sendiri begitu Part terpilih.
2. **Pengaman Urutan Input:** Sebelum Part Number dipilih, kolom **Cara Pemeriksaan, Total OK, Total NG, dan Rincian NG** akan terkunci otomatis agar tidak pernah terjadi input tanpa Part Number.

![Input Inspeksi: Scan Location, Area Kerja Otomatis & Scan/Cari Part Number](images/03-input-inspeksi-location-part.png)

**Keterangan Angka pada Gambar:** `(1)` Tombol **Scan Kamera** / penerima laser EDA52, `(2)` Kolom **Location**, `(3)` Kolom **Area Kerja** otomatis terisi dari Location, `(4)` Kolom **Cari / Scan Part Number**.

### Langkah 3 — Isi Hasil Pemeriksaan
- **Pemeriksaan Reguler (Visual / Dimensional / dll.):**
  1. Masukkan **Total OK** (jumlah part bagus).
  2. Masukkan **Total NG** (jumlah part cacat). *(Kolom Catatan Part opsional dan OK Setelah Perbaikan terpisah sudah disederhanakan; catatan posisi NG cukup diisi pada kolom **Remark** di dalam rincian NG).*
- **Pemeriksaan SME Check:**
  1. Pilih Cara Pemeriksaan **SME Check**.
  2. Kolom jumlah OK/NG tidak perlu diisi (otomatis `0`); cukup unggah **1 sampai 3 foto** (maks. **1 MB per foto**) lewat tombol **Kamera** atau **Galeri**.

### Langkah 4 — Isi Detail NG, Spesifik Part NG, Remark, & Foto per Detail NG
Apabila **Total NG > 0**, bagian **Rincian Jenis NG** akan muncul otomatis:
1. Pilih **Jenis NG** (daftar jenis NG yang paling sering muncul pada part tersebut ditaruh paling atas).
2. Pilih **Spesifik Part NG** dari daftar pilihan (**select dropdown**) sesuai master subpart pada part tersebut.
3. Masukkan **Qty NG**, **Repair OK** (jumlah NG yang berhasil diperbaiki langsung), dan **Remark** (catatan tambahan posisi/detail). Pastikan total Qty NG di rincian sama dengan Total NG di atas.
4. Unggah **Foto Bukti NG** langsung di dalam baris Detail NG tersebut:
   - **Maksimal 3 foto untuk setiap Detail NG**, ukuran maksimal **1 MB per foto** (aplikasi akan mengompres foto kamera secara otomatis agar ringan).
   - Jika dalam 1 part ditemukan lebih dari satu jenis NG, klik **+ Tambah Jenis NG** — baris Detail NG kedua juga memiliki slot upload **3 foto terpisah** sendiri!
5. Jika masih ada part lain yang diperiksa pada batch yang sama, klik **+ Tambah Part**. Setelah lengkap, tekan **Kirim Data Inspeksi**:
   - Jika ada kolom yang belum diisi atau jumlah belum sesuai, layar **otomatis bergulir tepat ke kolom yang bermasalah** dan ringkasan error muncul di dekat tombol **Kirim Data Inspeksi** agar langsung terlihat.
   - Begitu pengiriman **berhasil**, seluruh isian part dan jumlah **langsung di-reset otomatis** (siap untuk batch berikutnya dengan ID pengiriman baru), sementara **Location & Area Kerja tetap dipertahankan** sampai Anda scan atau memilih Location/Area baru.

![Rincian Jenis NG, Spesifik Part NG, Upload Maksimal 3 Foto per Detail NG & Tombol Kirim](images/04-input-inspeksi-detail-ng-foto.png)

**Keterangan Angka pada Gambar:** `(1)` Pilih **Jenis NG**, `(2)` Pilih **Spesifik Part NG**, `(3)` Unggah maks. **3 Foto Bukti** khusus Detail NG ini (maks. 1 MB/foto), `(4)` Klik **Kirim Data Inspeksi**.

---

## 5. Aturan Tanggal Kerja, Shift Otomatis, & Input Di Luar Jam Kerja

Kolom **Tanggal Kerja** dan **Shift** diisi otomatis membaca jam resmi WIB agar pencatatan kualitas 1 hari produksi tetap rapi dan akurat:

| Jam Input (WIB) | Kategori Waktu | Masuk ke Shift | Masuk ke Tanggal Kerja |
| :--- | :--- | :--- | :--- |
| **08:00 – 17:00 WIB** | Jam kerja normal Shift 1 | **Shift 1 (Day Shift)** | **Tanggal Hari Ini** |
| **17:01 – 19:59 WIB** | Lembur / di luar jam normal Shift 1 | **Shift 1 (Day Shift)** | **Tanggal Hari Ini** |
| **20:00 – 23:59 WIB** | Awal jam kerja Shift 2 | **Shift 2 (Night Shift)** | **Tanggal Hari Ini** |
| **00:00 – 05:00 WIB** | Jam kerja normal Shift 2 lewat tengah malam | **Shift 2 (Night Shift)** | **Tanggal Kemarin (H-1)** |
| **05:01 – 07:59 WIB** | Lembur / di luar jam normal Shift 2 | **Shift 2 (Night Shift)** | **Tanggal Kemarin (H-1)** |

> **Penjelasan Singkat:** Input di luar jam kerja normal **TIDAK akan lompat ke hari berikutnya**. Satu hari kualitas penuh dihitung dari pukul **08:00 hari ini sampai 07:59 keesokan paginya** (Shift 1 + lembur + Shift 2 + lembur) agar laporan harian selalu genap 24 jam.

---

## 6. Mode Offline & Sinkronisasi Otomatis (Saat Internet / Server Mati)

Jika Wi-Fi pabrik putus atau server sedang gangguan saat Anda menekan **Simpan Data Inspeksi**:
1. Data inspeksi beserta **seluruh foto NG** tidak akan hilang! Aplikasi menyimpannya aman di memori perangkat (antrean offline) dan mencatat **jam serta tanggal persis saat Anda menekan simpan**.
2. Di bagian atas halaman **Input Inspeksi** akan muncul kotak **Antrean Sinkronisasi Offline** yang menampilkan jumlah laporan yang menunggu dikirim.
3. Begitu koneksi Wi-Fi / server kembali normal, aplikasi akan **mengirim data tersebut secara otomatis** (atau Anda bisa menekan tombol **Kirim Sekarang**).
4. Di database, laporan tetap tersimpan menggunakan **jam input asli, tanggal kerja asli, dan shift asli** saat Anda menginput — bukan jam saat koneksi pulih.

---

## 7. Riwayat Input, Pengajuan Edit, & Notifikasi Supervisor

Menu: **Riwayat Input** (`/inspections`)

1. **Mencari Data:** Gunakan kolom pencarian cepat (kode struk/receipt, part number, model) serta filter **Plant (KIIC / GIIC / Customer)**, **Area Kerja**, **Tanggal**, **Shift**, dan **Status NG**.
2. **Ekspor Laporan:** Klik tombol **Ekspor** di kanan atas untuk mengunduh laporan dalam format **Excel (.xlsx)**, **CSV (.csv)**, atau **PDF (.pdf)**.
3. **Ajukan Perubahan (Operator):** Dalam **24 jam** setelah input, operator dapat menekan **Ajukan Ubah**, memperbaiki angka/Spesifik Part NG/foto NG, lalu mengisi alasan perubahan.
4. **Notifikasi Supervisor:** Setiap pengajuan edit dari operator langsung memunculkan angka merah pada **ikon Lonceng (Notifikasi)** di bagian atas layar Supervisor/Admin. Supervisor dapat membandingkan data *Sebelum vs Sesudah* lalu memilih **Setujui** atau **Tolak**.

![Riwayat Input: Ekspor Laporan, Tab Antrean Approval, Filter Status Trouble & Tombol Tandai Trouble](images/05-riwayat-dan-trouble-toggle.png)

**Keterangan Angka pada Gambar:** `(1)` Tombol **Ekspor** (Excel / CSV / PDF), `(2)` Tab **Antrean Approval** perubahan data, `(3)` Filter **Plant, Area & Status Trouble**, `(4)` Tombol checklist **Tandai Trouble** (Leader ke atas).

---

## 8. Trouble Registration (Khusus Leader ke Atas)

### 8.1 Menandai Riwayat Inspeksi Masuk ke Trouble Registration
- Fitur ini **hanya muncul untuk peran Leader, Supervisor, Admin QC, dan Super Admin** (Operator tidak dapat menandai).
- Di halaman **Riwayat Input**, gunakan filter **Status Trouble** atau kolom pencarian untuk menemukan batch yang bermasalah.
- Klik tombol checklist **Tandai Trouble** pada baris data tersebut. Status langsung berubah menjadi **Terdaftar Trouble** dan data otomatis masuk ke menu **Trouble Registration**.

### 8.2 Mengelola & Mengekspor Daftar Trouble Registration
Menu: **Trouble Registration** (`/trouble-registration`) — *dapat dibuka lewat tombol cepat **Trouble Registration** di bilah atas (komputer), kategori **Ops** pada navigasi kiri, **`Ctrl+K`**, atau tab **Trouble** di bilah bawah HP/APK*.
1. Pantau ringkasan jumlah kasus (**Total, Open, Investigasi, Countermeasure, Closed, dan Critical Aktif**).
2. Klik **Kelola** pada salah satu kasus untuk memperbarui:
   - **Status Kasus** (`Open` -> `Investigasi` -> `Countermeasure` -> `Closed`)
   - **Tingkat Keparahan (Severity):** `Low`, `Medium`, `High`, `Critical`
   - **PIC Penanggung Jawab** dan **Target Selesai**
   - **Akar Masalah (Root Cause)** dan **Tindakan Perbaikan (Countermeasure)**
3. **Hapus Massal (Bulk Delete):** Centang kotak di sebelah kiri baris yang ingin dihapus, lalu klik **Hapus Terpilih**. *(Menghapus dari Trouble Registration tidak menghapus data asli di Riwayat Input).*
4. **Ekspor Laporan:** Klik tombol **Ekspor** untuk mengunduh daftar Trouble Registration ke **Excel (.xlsx)**, **CSV (.csv)**, atau **PDF (.pdf)**.

![Halaman Trouble Registration: Ringkasan Kasus, Hapus Massal, Kelola Kasus & Ekspor](images/06-trouble-registration.png)

**Keterangan Angka pada Gambar:** `(1)` Kartu ringkasan status kasus, `(2)` Tombol **Ekspor** Excel/CSV/PDF, `(3)` Checkbox pilih baris untuk **Hapus Terpilih**, `(4)` Tombol **Kelola** untuk memperbarui Status, PIC, Root Cause & Countermeasure.

---

## 9. Dashboard Inspeksi & Deteksi NG Berulang (Repeat NG)

Menu: **Dashboard Inspeksi** (`/inspection-dashboard`) — *menu utama untuk GM, Leader, Supervisor, Admin QC, dan Super Admin*.

1. Gunakan filter **Plant (KIIC / GIIC / Customer)**, **Periode Tanggal** (Bulan Ini / Tahun Ini / Semua Data), serta **Filter Lanjutan** (Area, Shift, Jenis NG, Customer, Part).
2. **Kotak Deteksi NG Berulang (Part & Spesifik Part NG Sama):**
   - Secara otomatis menyorot setiap **Part Number + Spesifik Part NG** yang mengalami NG berulang minimal **2 batch** dalam periode terpilih, lengkap dengan label tingkat kewaspadaan (**KRITIS >= 5x**, **TINGGI >= 3x**, **PANTAU 2x**).
   - **Klik grafik atau baris mana saja** untuk membuka **Popup Detail NG Berulang** yang menampilkan seluruh kronologi kejadian (tanggal, shift, plant, Location, area kerja, inspector, jumlah NG, status Trouble, serta **thumbnail foto NG** yang dapat diklik untuk diperbesar).
3. Gunakan tombol **Unduh Excel** untuk mengunduh ringkasan KPI, Pareto, dan rincian baris.

![Dashboard Inspeksi: Filter Plant & Periode, Unduh Excel & Deteksi NG Berulang](images/07-dashboard-repeat-ng.png)

**Keterangan Angka pada Gambar:** `(1)` Filter **Plant (KIIC / GIIC / Customer)** & rentang tanggal, `(2)` Tombol **Unduh Excel** laporan dashboard, `(3)` Panel interaktif **Deteksi NG Berulang** (klik item/grafik untuk membuka popup kronologi & foto NG).

---

## 10. Data Master, Cetak Barcode A4, & Hapus Massal (Admin QC / Super Admin)

### 10.1 Data Master (KIIC & GIIC)
Menu: **Data Master** (`/master/kiic` atau `/master/giic`)
- Kelola 6 tab: **Part Master**, **Spesifik Part NG**, **Jenis NG**, **Location**, **Area Kerja**, dan **Referensi**.
- **Penautan Mudah:** Saat mengedit Part, Spesifik Part NG, Jenis NG, atau Area Kerja, Anda dapat menautkan data dengan **ketik pencarian** maupun **scan QR/Barcode**.
- **Folder Video Otomatis:** Menambah atau mengimpor Part baru otomatis menyiapkan folder video SOP sesuai Part Number tanpa menimpa video yang sudah ada.
- **Salin ke Plant Lain (`KIIC` <-> `GIIC`):**
  - Pada tab **Part Master**, **Spesifik Part NG**, **Jenis NG**, dan **Location**, setiap baris memiliki tombol **Salin (`KIIC` / `GIIC`)**, atau centang beberapa baris sekaligus lalu klik tombol **Salin ke GIIC / KIIC** di bilah aksi massal.
  - Data **Part Master** otomatis diduplikasi ke plant tujuan beserta **folder video `/videos`**, relasi area kerja yang cocok, dan **Spesifik Part NG** terkait; data **Location** juga memetakan area kerja yang cocok di plant tujuan; **Jenis NG** diaktifkan otomatis untuk kedua plant (**ALL**). Data yang sudah terdaftar di plant tujuan dilewati aman agar tidak duplikat.
- **Hapus Permanen & Hapus Massal (Bulk Delete):**
  - Setiap baris memiliki tombol hapus permanen, dan Anda dapat mencentang beberapa baris sekaligus lalu klik **Hapus Terpilih**.
  - **Perlindungan Otomatis:** Sebelum menghapus permanen, sistem selalu memeriksa apakah data tersebut sudah pernah dipakai dalam riwayat inspeksi. Jika sudah pernah dipakai, sistem akan menolaknya dengan penjelasan yang jelas agar laporan historis tetap aman.

### 10.2 Cetak Barcode & QR Code A4
Menu: **Cetak Barcode** (`/barcodes/kiic` atau `/barcodes/giic`)
1. Pilih kategori (**Part Master**, **Area Kerja**, **Spesifik Part NG**, **Location**, **Jenis NG**, atau **Referensi**).
2. Centang item yang ingin dicetak (bisa dicampur antar kategori), pilih ukuran label per lembar A4, lalu klik **Cetak Langsung** atau **Unduh PDF**.
3. Tempelkan label **Location** di masing-masing gerbang/pos inspeksi agar operator cukup melakukan scan 1 kali saat mulai bekerja.

![Data Master KIIC/GIIC: Tab Kategori, Cetak Barcode A4, Impor Excel & Salin Antar Plant](images/08-data-master-dan-barcode.png)

**Keterangan Angka pada Gambar:** `(1)` 6 Tab **Data Master**, `(2)` Menu **Cetak Barcode & QR Code A4**, `(3)` Tombol **Impor Excel** (otomatis buat folder `/videos`), `(4)` Tombol **Salin ke GIIC/KIIC** & **Hapus Terpilih**.

---

## 11. Menu Khusus Super Admin

### 11.1 Monitor User Aktif (Web & APK)
Menu: **Monitor User Aktif** (`/active-users`)
- Menampilkan siapa saja yang sedang membuka System-QGate secara real-time, lengkap dengan:
  - Status **Online / Idle**, nama & role pengguna,
  - **Platform** (`Web Browser`, `APK Android`, atau `PWA`) dan nama perangkat (mis. `Honeywell EDA52`),
  - Halaman/menu yang sedang dibuka, lokasi Plant, IP, dan waktu aktivitas terakhir.
- Dapat disaring per platform, per plant, atau hanya yang sedang Online (auto-refresh setiap 15 detik).

### 11.2 API Studio (Integrasi Data untuk Tim IT Eksternal)
Menu: **API Studio** (`/api-studio`)
- Memudahkan Super Admin menyiapkan data (seperti NG Rate harian, Top Part NG, Repeat NG, Trouble Registration, atau Master Part) untuk tim IT luar / ERP / Power BI tanpa perlu coding ulang server:
  1. **Tab Endpoint & Query Builder:** Pilih preset yang tersedia atau tulis query **SELECT** baca-saja (dilengkapi *Referensi Tabel* yang bisa diklik dan parameter dinamis `{{nama_param}}`). Klik **Uji Query** untuk melihat pratinjau hasil, lalu klik **Publikasikan Endpoint**.
  2. **Tab API Keys:** Klik **Buat API Key Baru**, beri nama sistem penerima, batasi endpoint bila perlu, lalu salin kunci rahasia (hanya tampil 1 kali) untuk diberikan ke tim IT eksternal.
  3. **Tab Log Akses:** Memantau riwayat permintaan data dari sistem eksternal beserta waktu, IP, jumlah baris, dan kecepatan respons.
- **Keamanan:** Seluruh query dijalankan dalam mode **Read-Only** (tidak bisa mengubah/menghapus database), kolom rahasia (password/MFA/API Key) diblokir otomatis, dan akses dilindungi pembatasan kecepatan (rate limit).

### 11.3 Server & APK Config (Pindah Alamat Server LAN <-> Internet)
Menu: **Server & APK Config** (`/server-config`)
- Memudahkan Super Admin mengganti alamat server aplikasi dari IP lokal pabrik (`http://192.168.2.10:3011`) ke domain Internet publik (`https://...`) kapan saja tanpa harus membangun ulang atau memasang ulang APK di setiap HP:
  1. Pilih mode koneksi: **LAN Wi-Fi Pabrik**, **Internet Publik (HTTPS)**, atau **Auto (Internet + Fallback LAN)**.
  2. Masukkan alamat **URL Internet Publik (`https://...`)**, lalu klik **Tes URL Internet** untuk memastikan server dapat dijangkau.
  3. Centang **Sinkronisasi & Migrasi Otomatis Semua APK Android**, lalu klik **Simpan & Terapkan Konfigurasi**.
  4. Seluruh APK yang sedang aktif akan otomatis menguji dan berpindah ke alamat baru. Untuk perangkat baru di luar jaringan pabrik, cukup pindai **QR Code Konfigurasi Server** yang muncul di kanan layar dari tombol **Atur Server -> Scan QR Config** di APK.

![Menu Admin Side Nav, Server & APK Config, dan QR Code Konfigurasi APK](images/09-admin-server-dan-sop.png)

**Keterangan Angka pada Gambar:** `(1)` Kategori **Admin** pada Side Nav, `(2)` Menu **Panduan & SOP** (khusus Super Admin), `(3)` Tombol **Simpan & Terapkan Konfigurasi**, `(4)` **QR Code Konfigurasi Cepat APK** (dipindai setelah login Super Admin di APK).

### 11.4 Panduan & Unduh SOP Pengguna (Khusus Super Admin)
Menu: **Panduan & SOP** (`/sop`)
- Dokumen SOP ini **hanya dapat dilihat dan diunduh oleh peran Super Admin** agar panduan operasional internal terjaga.
- Klik **Unduh PDF** untuk mendapatkan file PDF bergambar siap cetak/dibagikan kepada tim pabrik, atau **Versi Teks (.md)** untuk arsip dokumentasi. Setiap gambar di portal ini juga dapat diklik untuk diperbesar (*zoom*).

![Portal Panduan & Unduh SOP PDF/Markdown Khusus Super Admin](images/10-portal-unduh-sop.png)

**Keterangan Angka pada Gambar:** `(1)` Tombol **Unduh PDF**, `(2)` Tombol **Versi Teks (.md)**, `(3)` Kotak pencarian cepat langkah atau kata kunci di dalam dokumen SOP.

---

## 12. Panduan Cepat Jika Muncul Peringatan (FAQ Non-IT)

| Situasi / Pesan yang Muncul | Penyebab Umum | Solusi Cepat |
| :--- | :--- | :--- |
| **Location & Area Kerja masih kosong di Form Input** | Belum scan atau memilih Location / Area Kerja | Tembak barcode Location dengan Honeywell EDA52, klik **Scan Kamera Location / Area**, atau pilih **Location** di dropdown (khusus peran selain Operator). |
| **Kolom Total OK / NG terkunci (tidak bisa diketik)** | Part Number belum dipilih | Pilih atau scan **Part Number** terlebih dahulu di bagian atas kartu part. |
| **Muncul status "Tersimpan di Antrean Offline"** | Wi-Fi pabrik putus atau server sedang restart | Lanjutkan pekerjaan seperti biasa; begitu Wi-Fi normal, data & foto otomatis terkirim dengan jam input asli. |
| **Gagal menghapus data di Data Master** | Data tersebut sudah pernah dipakai pada riwayat inspeksi | Data historis dilindungi sistem. Jika tidak ingin dipakai lagi di form input, cukup ubah statusnya menjadi **Nonaktif**. |
| **Operator tidak melihat tombol "Tandai Trouble"** | Hak akses khusus Leader ke atas | Minta Leader atau Supervisor yang menandai riwayat tersebut masuk ke Trouble Registration. |
| **Sesi login berakhir** | Token login sudah kedaluwarsa | Masuk kembali menggunakan Username & Password Anda. |
