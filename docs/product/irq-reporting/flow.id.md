# Alur pengguna

Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Usulan - menunggu keputusan requester

## 1. Alur operator

Aktor: operator terautentikasi dan API. Titik masuk: menu IRQ baru; scanner publik existing tetap tersedia menurut aturan saat ini. Hasil berhasil: receipt stabil untuk satu batch dengan beberapa baris inspeksi.

```mermaid
flowchart TD
    A[Buka Laporan IRQ] --> B{Sudah login dan memiliki izin?}
    B -->|Tidak| C[Alur login / MFA / ganti password existing]
    C --> B
    B -->|Ya| D[Isi tanggal kerja, shift, inspector, jenis, dan area]
    D --> E[Tambah part melalui pencarian atau lookup barcode read-only]
    E --> F{Hasil aktif yang diizinkan?}
    F -->|Tidak ada| G[Pertahankan baris; koreksi scan atau cari manual]
    G --> E
    F -->|Beberapa| H[Pilih konteks / varian secara eksplisit]
    H --> I[Isi metode, OK, NG, repair, dan keterangan]
    F -->|Satu| I
    I --> J{Tambah part lagi?}
    J -->|Ya| E
    J -->|Tidak| K[Review konteks, baris, dan jumlah mentah]
    K --> L{Semua baris valid?}
    L -->|Tidak| M[Tampilkan error baris dan pertahankan draft]
    M --> I
    L -->|Ya| N[Kirim sekali dengan ID operasi tetap]
    N --> O{Hasil commit?}
    O -->|Ditolak / rollback| M
    O -->|Timeout belum pasti| P[Periksa receipt / retry aman dengan ID sama]
    P --> O
    O -->|Terkonfirmasi| Q[Tampilkan receipt; bersihkan hanya draft terkonfirmasi]
    Q --> R[Lihat laporan atau mulai laporan baru secara sengaja]
```

Konteks bersama diisi sekali. Setiap baris memiliki ID client stabil dan kuantitas tersendiri. Memilih bahasa, scan part, mengubah filter, atau Enter scanner tidak mengirim baris. Penghapusan baris berisi meminta konfirmasi atau menyediakan pembatalan. Perubahan konteks memvalidasi ulang baris tanpa diam-diam menghapusnya.

Scan berulang hanya memperbarui baris terpilih setelah lookup disengaja; tidak menambah baris duplikat, menaikkan kuantitas, atau memanggil endpoint scan lama. Barcode tidak dikenal/ambigu tidak boleh diam-diam memilih part lain. Scan kamera bergantung pada perangkat dan persyaratan secure origin (Q11).

## 2. Status pengiriman dan pemulihan

Draft -> validasi -> siap direview -> sedang dikirim -> terkonfirmasi. Error validasi kembali ke draft. Rollback yang diketahui kembali ke draft yang dapat diedit. Respons hilang masuk ke hasil-belum-diketahui dengan payload dan ID operasi tetap. Jangan menghapus draft, membuat key baru, atau menyarankan pengiriman sebagai transaksi baru selama hasil belum pasti.

Rekonsiliasi status terikat pada pelaku terautentikasi dan hash request. Upaya serentak diserialisasi melalui batas keunikan operasi pada database. Pengulangan operasi berhasil mengembalikan receipt asli. Key sama dengan payload berubah menghasilkan konflik; maksud pengiriman yang diedit dan valid memperoleh key baru hanya setelah hasil sebelumnya diselesaikan. Operator boleh melaporkan part sama lagi kemudian sebagai laporan baru yang sah.

Saat sesi kedaluwarsa, ikuti autentikasi existing; pulihkan draft hanya menurut kebijakan yang disetujui requester. Pergantian pengguna/lingkup tidak boleh menampilkan draft tersimpan milik operator lain pada workstation bersama. Respons 403 tidak boleh membuka pelaporan tanpa batas. Respons 429 memberi petunjuk pemulihan tanpa otomatis mengalokasikan transaksi baru.

## 3. Alur pelaporan staff

```mermaid
flowchart TD
    A[Buka Dashboard IRQ] --> B[Periksa lingkup pelaporan]
    B --> C[Pilih rentang tanggal kerja dan filter]
    C --> D{Data yang diizinkan tersedia?}
    D -->|Tidak ada data| E[Jelaskan hasil kosong dan tawarkan reset]
    E --> C
    D -->|Pengambilan gagal| F[Pertahankan filter; tampilkan retry]
    F --> C
    D -->|Ya| G[Baca total KPI dan tren yang disetujui]
    G --> H[Buka rincian grafik]
    H --> I[Baris inspeksi dengan pagination server]
    I --> J[Periksa receipt dan asal data]
    G --> K[Ekspor data terfilter yang diizinkan]
```

Dashboard menggunakan baris inspeksi sebagai dasar kuantitas; rincian defect opsional diagregasi terpisah berdasarkan ID baris. Tampilkan filter tanggal kerja dan waktu refresh data terakhir yang berhasil. Hasil lintas jenis inspeksi tidak berarti unit part unik kecuali metrik tersebut disetujui eksplisit. Ekspor memakai filter dan izin sama, serta menjelaskan apakah seluruh baris terfilter atau pilihan terbatas yang disetujui disertakan.

## 4. Alur admin dan katalog

Titik masuk: pengelolaan pengguna admin existing serta usulan halaman master data IRQ. Admin menetapkan role/lingkup yang disetujui, melihat preview katalog Excel, meninjau label/varian ambigu dan baris tidak valid, lalu menyimpan master data yang disetujui secara eksplisit. Asal impor dan versi tidak aktif tetap dapat ditelusuri. Impor ulang tidak boleh membuat duplikat. Impor fakta inspeksi historis adalah operasi terpisah yang disetujui beserta rekonsiliasi; mengunggah tiga workbook bukan perintah untuk menggabungkannya.

Akses staff ke dashboard baru tidak membuka dashboard scan, pengelolaan video, pengguna, atau komputer existing yang khusus admin. Perubahan role mengikuti kebijakan refresh/pencabutan sesi yang eksplisit (Q22).

## 5. Alur bahasa dan koreksi

English merupakan bahasa awal fitur baru tanpa preferensi tersimpan. Selector English / Bahasa Indonesia yang terlihat mengganti teks di tempat. Semua baris, konteks fokus, kuantitas, dan status pengiriman tertunda tetap terjaga; API menerima ID serta nilai kanonis. Penyimpanan browser yang tidak tersedia ditangani aman tanpa menghambat alur.

Koreksi catatan tersimpan sengaja menunggu Q15: requester harus memilih edit langsung dengan audit, catatan amendemen/pembatalan, atau permintaan yang ditinjau staff. Draft alur ini tidak mengizinkan penghapusan diam-diam atau antrean approval wajib. Jika koreksi disertakan, dashboard dan ekspor harus menerapkan kebijakan catatan berlaku/batal secara konsisten sambil menjaga jejak audit.
