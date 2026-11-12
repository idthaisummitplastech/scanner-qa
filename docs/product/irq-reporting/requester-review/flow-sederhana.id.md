# Alur pekerjaan sehari-hari

System-QGate | 0.2 | 2026-11-09 | ID

> DRAFT UNTUK REVIEW — BELUM DISETUJUI UNTUK IMPLEMENTASI

## F01 · Operator mengirim hasil

```mermaid
flowchart TD
  N0["Masuk"]
  N1["Isi informasi umum"]
  N2["Tambahkan part"]
  N3["Periksa kembali"]
  N4["Kirim sekali"]
  N5["Terima bukti"]
  N0 --> N1 --> N2 --> N3
  N3 --> D{"Isian benar?"}
  D -->|Tidak| N2
  D -->|Ya| N4
  N4 --> N5
  N4 -->|Respons belum pasti| C["Periksa status / retry aman dengan identitas yang sama"]
  C --> N4
```

1. **Masuk:** Login dengan pengamanan existing; pilih Input Inspeksi jika memiliki izin.

2. **Isi informasi umum:** Pilih tanggal kerja, shift, jenis inspeksi, dan area. Pastikan inspector benar.

3. **Tambahkan part:** Cari/scan dan pilih varian part yang benar. Masukkan OK, NG, repair, dan catatan; ulangi untuk part berikutnya.

4. **Periksa kembali:** Lihat semua baris. Detail jenis cacat ditambahkan jika kebijakannya disetujui (Q16).

5. **Kirim sekali:** Selama proses, tampilkan status dan cegah pengiriman berulang. Jika salah, perbaiki kolom yang ditandai.

6. **Terima bukti:** Setelah berhasil, tampilkan nomor bukti kirim; hasil dapat dibuka dari Riwayat.

## F02 · Staff memantau kualitas

```mermaid
flowchart TD
  N0["Buka Dashboard IRQ"]
  N1["Pilih filter"]
  N2["Baca dan telusuri"]
  N3["Perbarui / ekspor"]
  N0 --> N1
  N1 --> N2
  N2 --> N3
```

1. **Buka Dashboard IRQ:** Akses mengikuti izin dan lingkup.

2. **Pilih filter:** Tanggal kerja, shift, area, dan part; filter tambahan menunggu Q04/Q18.

3. **Baca dan telusuri:** Lihat OK/NG/repair; buka rincian terfilter jika diizinkan. Rumus turunan menunggu kesepakatan.

4. **Perbarui / ekspor:** Refresh mengambil data yang sudah berhasil disimpan. Ekspor memerlukan izin; pembaruan berkala belum diputuskan.

## F03 · Admin mengatur akses (usulan P01/P02)

```mermaid
flowchart TD
  N0["Buat role"]
  N1["Periksa akses"]
  N2["Tetapkan ke akun"]
  N3["Pratinjau impor"]
  N0 --> N1 --> D{"Pilih cara membuat akun"}
  D -->|Akun satu per satu| N2
  D -->|Impor Excel akun| N3
```

1. **Buat role:** Misalnya Operator Assembly; pilih izin, menu, dan area yang diperbolehkan.

2. **Periksa akses:** Pastikan menu sesuai izin dan tidak menghilangkan akses admin terakhir.

3. **Tetapkan ke akun:** Pilih role aktif saat membuat/mengubah akun. Alternatif: unduh template akun terbaru.

4. **Pratinjau impor:** Upload template; periksa baris valid/error dan alasan sebelum konfirmasi. Perubahan nyata mengikuti izin implementasi kelak.

## F04 · Koreksi / impor histori (bersyarat)

```mermaid
flowchart TD
  N0["Ajukan kebutuhan"]
  N1["Review petugas berwenang"]
  N2["Periksa hasil"]
  N3["Laksanakan setelah disetujui"]
  N0 --> N1
  N1 --> N2
  N2 --> N3
```

1. **Ajukan kebutuhan:** Tunjukkan bukti kirim yang salah atau sumber histori dan periode yang dibutuhkan.

2. **Review petugas berwenang:** Koreksi mengikuti Q15; impor mengikuti Q17. Tidak ada batas edit 24 jam yang otomatis disetujui.

3. **Periksa hasil:** Koreksi berjejak audit. Impor diuji tanpa menyimpan dahulu dan dicocokkan dengan sumber; konflik tidak ditimpa diam-diam.

4. **Laksanakan setelah disetujui:** Tindakan nyata memerlukan kebijakan dan otorisasi yang sesuai; ulang impor harus memiliki proteksi duplikasi.

## 7. Jika terjadi masalah, apa yang dilihat pengguna?

- **Isian belum benar:** Tandai kolom/baris dan jelaskan perbaikannya. Pada usulan pengiriman utuh, belum ada data tersimpan.

- **Part tidak ditemukan / ambigu:** Pertahankan isian dan minta cari lagi atau pilih varian yang benar; jangan menebak part pertama.

- **Klik Kirim berulang:** Tampilkan proses dan gunakan identitas operasi yang sama untuk maksud yang sama; hasilnya harus diuji di UI dan penyimpanan.

- **Respons hilang / timeout:** Tampilkan “hasil belum pasti”; cek status bukti kirim atau retry aman, jangan langsung membuat pengiriman baru.

- **Ganti bahasa saat mengisi:** Nilai, baris part, filter, dan proses tetap sama. Tombol bahasa tidak mengirim formulir.

- **Tidak ada data / izin ditolak:** Tampilkan pesan jelas dan langkah berikutnya. Jangan menampilkan grafik rusak atau data di luar kewenangan.

- **Halaman tertutup / sesi habis:** Pemulihan lintas reload/logout belum dijanjikan. Putuskan lokasi draft, masa simpan, dan privasi PC bersama melalui Q14.

Status saat ini: belum ada persetujuan implementasi. Kuesioner terisi atau setuju pada tampilan tidak otomatis menyetujui seluruh kebutuhan. Setelah jawaban diselaraskan, tampilkan versi/lingkup final untuk persetujuan eksplisit. Migrasi produksi dan deployment memerlukan izin tersendiri.
