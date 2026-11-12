# Usulan antarmuka

Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Konsep untuk review; UI yang berfungsi belum diimplementasikan

## 1. Arah visual dan navigasi

Lanjutkan sistem visual teal/slate, tipografi, dan layout existing. Gunakan permukaan terang, aksi utama teal yang tidak berlebihan, spacing konsisten, dan kepadatan yang mudah dibaca. Pertahankan perilaku tema saat ini. OK, NG, dan repair menggunakan label sekaligus warna; merah tidak menjadi satu-satunya penanda.

Usulan navigasi menambah Laporan IRQ dan Dashboard IRQ, serta Master Data IRQ untuk administrator berizin. Tujuan existing Scanner, Dashboard, Logs, Videos, Computers, dan Users tetap utuh. Pengelolaan pengguna existing ditambah staff dan izin lingkup melalui perubahan terbatas, bukan database pengguna paralel.

English / Bahasa Indonesia terlihat di header fitur baru dan dapat diakses keyboard. Selector berlaku pada layar IRQ baru dan penambahan bersama yang disetujui. Layar lama mempertahankan lingkup lokalisasi saat ini; selector tidak boleh menyiratkan seluruh layar yang tidak terkait telah diterjemahkan.

## 2. Input dan review operator

Desktop: bagian konteks bersama yang ringkas di atas tabel berulang. Kolom: Part, Metode, OK Awal, NG Awal, Repair Langsung, Keterangan, dan aksi baris. Pemilih part menampilkan deskripsi serta model di bawah part number; kontrol scan terpisah menargetkan baris aktif. Sediakan Tambah part yang jelas dan footer tetap yang tidak menutupi isi, berisi jumlah baris, jumlah mentah, serta Review laporan.

Tablet/mobile: setiap part menjadi kartu bernomor dengan label dan kuantitas yang terlihat bersama. Field konteks disusun vertikal; tombol tetap terjangkau tanpa menutupi error. Jangan memaksakan tabel lebar ke viewport 390px. Hindari dropdown raksasa berisi seluruh katalog: dukung pencarian, navigasi keyboard, jumlah hasil, dan pemilihan konteks saat ambigu.

Layar review menampilkan konteks dan setiap baris, menyorot nilai tidak valid, serta menyediakan Kembali mengedit dan Kirim laporan. Aksi akhir menunjukkan proses tertunda dan dilindungi dari aktivasi berulang. Setelah berhasil terkonfirmasi, tampilkan receipt serta Lihat laporan / Laporan baru. Jika status belum pasti, tampilkan Memeriksa pengiriman dengan jalur pemeriksaan status/retry aman dan payload tetap.

<!-- figure:operator -->

Contoh ilustratif: dua baris memiliki OK/NG/repair 12/2/1 dan 10/3/2. Footer menampilkan jumlah mentah 22/5/3. Total serta rasio turunan menunggu persetujuan metrik. Part A dan Part B pada konsep hanya placeholder, bukan katalog master baru.

## 3. Dashboard

Header: Dashboard IRQ, rentang tanggal kerja terpilih, selector bahasa, Segarkan, dan Ekspor. Filter: shift, jenis, area, dan part yang dapat dicari, dengan filter tambahan dalam bagian yang dapat diperluas secara aksesibel. Filter memiliki Terapkan dan Reset eksplisit; loading mempertahankan hasil terakhir dengan status pembaruan yang jelas.

Kartu KPI: OK awal, NG awal, repair langsung, serta jumlah diperiksa hanya ketika rumus disetujui. Di bawahnya: tren waktu, perbandingan area/jenis inspeksi, dan part dengan NG awal terbanyak. Tambahkan Pareto defect hanya jika pelaporan defect terstruktur disetujui. Setiap visual menyediakan tabel setara yang mudah dibaca dan drilldown terfilter.

<!-- figure:dashboard -->

Jangan mengarang garis target, ambang warna status, persentase perbandingan, atau klaim real-time. Referensi dashboard belum dapat dibuka, sehingga konsep ini merupakan usulan tersendiri sambil menunggu screenshot requester dan definisi metrik.

## 4. Pengguna dan master data

Gunakan halaman admin pengguna existing untuk memilih operator/staff/admin dan memberi lingkup secara eksplisit. Tampilkan dampak sebelum menyimpan perubahan role. Jangan menampilkan hash password, secret MFA, atau daftar pengguna tanpa batas kepada staff.

Master data menampilkan katalog berpaginasi server dan preview impor: valid, konflik, tidak aktif, serta ditolak beserta alasannya. Pertahankan nomor sebagai identifier. Pengubahan label tidak boleh diam-diam memetakan ulang fakta historis; gunakan ID stabil serta snapshot/versioning historis yang sesuai.

## 5. Status interaksi dan aksesibilitas

| Status | Perilaku |
| --- | --- |
| Memuat | Skeleton/indikator stabil; pertahankan nilai form dan filter terakhir yang berhasil. |
| Kosong | Jelaskan laporan/part tidak ditemukan; sediakan reset aman atau pencarian manual. |
| Tidak valid | Ringkasan menautkan error baris/field; fokus ke error pertama; input valid lain dipertahankan. |
| Dilarang | Jelaskan akses tidak tersedia; jangan tampilkan data terlindungi atau akses alternatif tanpa batas. |
| Gagal | Retry jelas sesuai bahasa; jangan menghapus data atau menganggap transaksi pasti rollback. |
| Pengiriman belum pasti | Pertahankan ID operasi; periksa status dan ulangi secara aman; jangan membuat receipt baru tanpa kepastian. |
| Berhasil | Satu receipt, konfirmasi jelas, dan aksi berikutnya yang eksplisit. |
| Dinonaktifkan | Jelaskan alasan aksi tidak tersedia dengan informasi proses yang aksesibel. |

Targetkan WCAG 2.2 AA pada layar baru: label, fokus terlihat, combobox/dialog yang dapat dinavigasi keyboard, pengumuman status yang tidak mengganggu, kontras cukup, dan ukuran target memadai. Pulihkan fokus setelah dialog, cegah submit tak sengaja melalui Enter, akomodasi teks Indonesia panjang, dan gunakan format tanggal/angka sesuai bahasa tanpa mengubah nilai tersimpan. Verifikasi pada 1440px, 768px, dan 390px setelah implementasi disetujui; konsep saat ini hanya PDF statis.
