# Laporan audit System-QGate

Cabang development | Audit kode, pengujian otomatis dan kesiapan rilis

## Keputusan rilis

Tunda rilis produksi sampai alur yang menyimpan data lulus uji dengan PostgreSQL khusus pengujian dan pemindaian diuji di Honeywell. Build web saja belum membuktikan antrean offline, persetujuan dan pembaruan APK aman untuk data operasional.

Prioritas pertama untuk pengguna adalah memisahkan jumlah pesan baru dari pekerjaan yang masih menunggu keputusan. Seorang supervisor bisa membaca semua pemberitahuan tanpa menyetujui satu pun permintaan.

## Temuan notifikasi

### N1 | Tinggi | Angka lonceng tetap ada setelah dibaca

Terkonfirmasi dari kode. Angka berasal dari jumlah permintaan edit tertunda ditambah kasus Reoccurrence aktif. Membuka pesan tidak mengubah kedua angka. Pengguna tidak bisa membedakan pesan yang baru datang dari tugas lama.

Cara cek di akun uji supervisor. Buka lonceng, buka satu permintaan, lalu kembali tanpa memberi keputusan. Bandingkan angka sebelum dan sesudah. Ulangi setelah penyegaran otomatis.

Perbaikan yang disarankan ada pada rancangan di halaman berikut. Bukti ada di Navbar.tsx dan getSupervisorNotifications dalam server/src/irq/inspections.ts.

### N2 | Sedang | Menu tujuan tidak menunjukkan pesan baru

Terkonfirmasi dari kode Sidebar.tsx. Menu mengikuti hak akses tetapi tidak menampilkan jumlah pesan. Tutup lonceng lalu cari menu yang memerlukan perhatian di sidebar desktop dan laci menu ponsel. Pengguna harus membuka lonceng lagi untuk mencari tahu.

Tampilkan jumlah belum dibaca di samping Riwayat Inspeksi dan Reoccurrence. Sembunyikan angka nol dan jangan tampilkan informasi dari plant atau menu di luar izin pengguna.

### N3 | Sedang | Tautan membuka daftar tanpa memilih permintaan

Terkonfirmasi dari rute. Dampak perlu diuji dengan beberapa permintaan di plant yang sama. Pilih permintaan kedua dari lonceng. Navbar.tsx hanya mengirim tab dan plant ke InspectionHistory.tsx. Pengguna harus mencocokkan ulang baris sebelum mengambil keputusan.

Kirim identitas permintaan dan buka detail yang tepat setelah pemeriksaan izin. Jika sudah diproses, tampilkan status terakhir. Untuk Reoccurrence, pastikan filter plant, part dan tanggal menunjuk kasus yang benar.

### N4 | Sedang | Angka dapat lebih besar dari daftar

Kueri membatasi daftar persetujuan menjadi 10. Uji dengan 12 permintaan. Dua sisanya tidak terlihat dalam cuplikan. Sediakan tautan ke seluruh daftar dan jelaskan jumlah yang ditampilkan. Hindari implementasi Baca semua yang hanya mengubah 10 baris di layar.

## Rancangan notifikasi untuk persetujuan

Usulan ini belum diterapkan ke aplikasi. Angka pada lonceng adalah total pesan belum dibaca yang boleh dilihat pengguna. Angka di tiap menu menghitung bagian dari total itu. Pada layar kecil gunakan sumber data yang sama untuk laci menu dan pintasan yang sesuai.

| Tindakan | Riwayat | Reoccurrence | Lonceng |
| --- | --- | --- | --- |
| Ada lima pesan baru | 3 | 2 | 5 |
| Hanya membuka lonceng | 3 | 2 | 5 |
| Membuka detail satu edit | 2 | 2 | 4 |
| Menekan Baca semua | 0 | 0 | 0 |
| Masuk satu kasus baru | 0 | 1 | 1 |

- Beri sorotan lembut, teks tebal dan penanda Belum dibaca pada pesan baru. Sediakan label jumlah untuk pembaca layar. Sorotan aktif menu tetap mengikuti posisi pengguna.
- Hapus sorotan satu pesan sesudah detail berhasil dibuka. Jika detail gagal dimuat, pertahankan status sebelumnya. Menu tetap disorot selama ada pesan lain yang belum dibaca.
- Letakkan tombol Baca semua di bagian atas panel lonceng. Setelah berhasil, hapus seluruh sorotan pesan dan angka, termasuk pesan di luar cuplikan. Pertahankan riwayat, status persetujuan dan tugas terbuka.
- Simpan tanda baca di server per akun dan per kejadian. Batasi operasi massal hingga pesan terakhir saat tombol ditekan. Pesan yang datang kemudian tetap baru. Perbarui semua tampilan dan cek kembali setelah login di perangkat lain.
- Saat jaringan gagal, tampilkan pesan "Status baca belum tersimpan. Coba lagi." Cegah klik berulang selama penyimpanan. Uji dua akun, perubahan izin, perpindahan plant, 12 pesan, pesan masuk bersamaan dan koneksi terputus.

## Masalah yang ditemukan saat pembaruan

### T1 | Tinggi | Server gagal memulai pengujian

Direproduksi dan diperbaiki. Express 5 menolak rute cadangan berupa tanda bintang tunggal. Empat rangkaian pengujian gagal saat aplikasi dimuat. Rute di server/src/index.ts kini memakai /{*path} agar halaman utama juga tercakup. Jalankan npm test untuk memeriksa regresi.

### T2 | Tinggi | Web gagal dibangun

Direproduksi dan diperbaiki. Vite 8 menolak konfigurasi manualChunks berbentuk objek. Pembagian berkas vendor di client/vite.config.ts beralih ke kelompok Rolldown. Ulangi build produksi dan cek pembuatan cache PWA.

### T3 | Sedang | Pemeriksaan tipe menghalangi build

Diperbaiki. Tipe referensi fokus dialog dapat bernilai null, atribut pemilih folder video berubah dan parameter Express perlu dinormalisasi. Jalankan pemeriksaan TypeScript pada client dan server. Uji kembali unggah folder dan perpindahan fokus dengan keyboard.

### T4 | Tinggi | Perubahan pustaka MFA dan unggahan

API lama otplib dan file-type berubah. Pemanggilan diperbarui untuk pendaftaran MFA, verifikasi kode, dan deteksi jenis berkas. Sebelum rilis uji kode benar, salah dan kedaluwarsa pada akun uji serta unggahan foto dan video yang sah dan yang ditolak. Jangan gunakan akun produksi.

## Cakupan pemeriksaan 22 Desember 2026

Audit mencakup 18 area SOP. Bukti berasal dari kode, pengujian otomatis dan build lokal. Tabel ini menunjukkan pemeriksaan lapangan yang masih diperlukan sebelum rilis. Skenario yang belum diuji tidak dihitung sebagai bug.

| Area | Yang perlu dicoba dengan data uji |
| --- | --- |
| Login, pengguna dan peran, Super Admin | Uji MFA, keluar, ganti akun dan periksa batas akses. |
| Android, scanner | Timpa APK di EDA52 dan pindai setelah aplikasi kembali aktif. |
| Inspeksi, hari kerja dan shift, antrean offline | Simpan saat putus jaringan menjelang ganti shift. Pastikan hanya satu hasil tersinkron. |
| Riwayat, persetujuan, notifikasi | Bandingkan dua akun dan pastikan Baca semua tidak menyetujui pekerjaan. |
| Reoccurrence, Trouble Registration 4M, CARS | Telusuri satu kasus sampai ditutup dan periksa tautan asal. |
| Dashboard Repeat NG, Master KIIC/GIIC | Cocokkan angka dengan data sumber per lokasi dan periode. |
| Barcode A4, video SOP | Pindai cetakan fisik dan putar video dari folder unggahan. |

### Hasil verifikasi
Pengujian otomatis meloloskan 156 tes. Sebanyak 62 tes dalam 10 berkas dilewati. Lint dan pemeriksaan tipe client serta server lulus. Build Vite dan pembuatan cache PWA berhasil dengan peringatan ukuran berkas JavaScript. Belum ada pengukuran waktu muat di perangkat.

GitHub Actions, instalasi APK, pemindaian fisik serta alur lengkap dengan akun dan basis data uji belum diverifikasi. Belum ada APK baru atau perubahan tanda tangan.

## Versi dan kompatibilitas

CI Android memakai Node 22 dan npm ci agar mengikuti versi terkunci. Checkout naik ke 7.0.1, setup-node 7.2.0, setup-java 6.3.0, setup-android 4.0.4 dan upload-artifact 7.0.2.

TypeScript tetap di 6.0.3 karena typescript-eslint 8.77.0 mensyaratkan versi di bawah 6.1. Pemeriksaan npm menunjukkan 7.1.2 tersedia. Tipe Node tetap di seri 22 sesuai runtime meski seri 26 tersedia.

Capacitor dipertahankan di seri 6. Hasil npm untuk CLI 8.7.1 dan core serta Android 9.2.0 berbeda generasi. CLI baru memerlukan Node 24 atau lebih tinggi. Proyek saat ini memakai Java 17, minSdk 22, compileSdk dan targetSdk 34, Gradle serta Android Gradle Plugin 8.2.1. Migrasi perlu menguji satu kombinasi versi yang didukung dan memastikan perangkat lama masih dapat memasang pembaruan.

Rujukan melalui Context7 mencakup npm, Vite dan Capacitor. Versi terpasang di bawah berasal dari lockfile sebelum dan sesudah pembaruan. Tanda - berarti paket tidak tercatat sebagai dependensi langsung.

- https://docs.npmjs.com/cli/v11/commands/npm-outdated/
- https://vite.dev/guide/migration.html
- https://capacitorjs.com/docs/updating/8-0

### Paket utama

| Paket | Sebelum | Sekarang |
| --- | --- | --- |
| @eslint/js | 10.0.1 | 10.0.1 |
| concurrently | 9.2.4 | 10.1.0 |
| eslint | 10.13.0 | 10.17.0 |
| typescript-eslint | 8.72.1 | 8.77.0 |

### Paket client

| Paket | Sebelum | Sekarang |
| --- | --- | --- |
| @capacitor/android | 6.2.0 | 6.2.4 |
| @capacitor/app | 6.0.2 | 6.0.3 |
| @capacitor/cli | 6.2.0 | 6.2.4 |
| @capacitor/core | 6.2.0 | 6.2.4 |
| @capacitor/filesystem | 6.0.3 | 6.0.4 |
| @capacitor/share | 6.0.3 | 6.0.4 |
| @eslint/js | 10.0.1 | 10.0.1 |
| @gsap/react | 2.1.2 | 2.1.2 |
| @tailwindcss/postcss | - | 4.3.5 |
| @types/canvas-confetti | 1.9.0 | 1.9.0 |
| @types/qrcode | 1.5.6 | 1.5.6 |
| @types/react | 18.3.31 | 19.3.4 |
| @types/react-dom | 18.3.7 | 19.3.0 |
| @vitejs/plugin-react | 4.7.0 | 6.3.1 |
| autoprefixer | 10.6.1 | 10.7.1 |
| canvas-confetti | 1.9.4 | 1.9.4 |
| eslint | 10.13.0 | 10.17.0 |
| eslint-plugin-react | 7.37.5 | - |
| gsap | 3.15.1 | 3.15.1 |
| html5-qrcode | 2.3.8 | 2.3.9 |
| jspdf | 4.2.1 | 4.2.1 |
| jspdf-autotable | 5.0.9 | 5.0.9 |
| lenis | 1.3.30 | 1.3.32 |
| lucide-react | 0.468.0 | 1.94.0 |
| motion | 15.0.2 | 15.0.3 |
| postcss | 8.5.28 | 8.5.35 |
| qrcode | 1.5.4 | 1.5.4 |
| react | 18.3.1 | 19.3.1 |
| react-dom | 18.3.1 | 19.3.1 |
| react-router-dom | 6.30.6 | 7.18.8 |
| system-qgate | - | - |
| tailwindcss | 3.4.19 | 4.3.5 |
| typescript | 5.9.3 | 6.0.3 |
| typescript-eslint | 8.72.1 | 8.77.0 |
| vite | 6.4.5 | 8.4.5 |
| vite-plugin-pwa | 0.21.1 | 2.0.0 |

### Paket server

| Paket | Sebelum | Sekarang |
| --- | --- | --- |
| @eslint/js | 10.0.1 | 10.0.1 |
| @types/bcryptjs | 2.4.6 | - |
| @types/cors | 2.8.19 | 2.8.19 |
| @types/express | 4.17.25 | 5.0.6 |
| @types/jsonwebtoken | 9.0.10 | 9.0.10 |
| @types/multer | 1.4.13 | 2.3.0 |
| @types/node | 20.19.43 | 22.20.8 |
| @types/pg | 8.23.1 | 8.23.1 |
| @types/qrcode | 1.5.6 | 1.5.6 |
| @types/supertest | 7.2.1 | 7.2.1 |
| bcryptjs | 2.4.3 | 3.0.3 |
| cors | 2.8.6 | 2.8.6 |
| dotenv | 16.6.1 | 18.0.10 |
| eslint | 10.13.0 | 10.17.0 |
| exceljs | 4.4.0 | 4.4.0 |
| express | 4.22.3 | 5.3.0 |
| express-rate-limit | 8.7.1 | 8.7.6 |
| file-type | 16.5.4 | 22.4.0 |
| helmet | 8.3.0 | 9.0.0 |
| jsonwebtoken | 9.0.3 | 9.0.3 |
| multer | 1.4.5-lts.2 | 2.5.0 |
| otplib | 12.0.1 | 13.6.0 |
| pg | 8.23.0 | 8.23.1 |
| qrcode | 1.5.4 | 1.5.4 |
| supertest | 7.3.1 | 7.3.2 |
| system-qgate | - | - |
| tsx | 4.23.13 | 4.23.16 |
| typescript | 5.9.3 | 6.0.3 |
| typescript-eslint | 8.72.1 | 8.77.0 |
| vite | 8.3.5 | 8.4.5 |
| vitest | 5.0.5 | 5.1.2 |
