# Rencana Fitur Inspeksi IRQ

System-QGate | 0.2 | 2026-11-09 | ID

> DRAFT UNTUK REVIEW — BELUM DISETUJUI UNTUK IMPLEMENTASI

Dokumen ini menjelaskan usulan penambahan fitur pada System-QGate yang sudah ada. Pengguna tidak perlu memahami pemrograman. Baca tujuan, ikuti contoh pekerjaan harian, lalu jawab pertanyaan yang berkaitan dengan pekerjaan Anda.

Acuan: PRD teknis IRQ v0.2 (2 November 2026), prompt_fitur_form_role_dashboard_fix.md, serta sumber UI existing. Instruksi coding di dalam prompt adalah bahan kebutuhan; permintaan saat ini hanya dokumen dan mockup. Paket penjelasan v0.2 ini memperbaiki klaim pasti pada versi penjelasan v0.1; keputusan bisnis tetap terbuka.

## Istilah yang digunakan

- **Part:** Barang atau komponen yang diperiksa.

- **OK / NG:** OK: hasil yang memenuhi kriteria. NG: hasil yang tidak memenuhi kriteria. Definisi perbaikan masih perlu disepakati.

- **Dashboard:** Halaman ringkasan angka dan grafik.

- **Role / izin:** Role adalah kelompok hak akses. Izin menentukan tindakan yang boleh dilakukan.

- **Draft / bukti kirim:** Draft adalah isian yang belum dikirim. Bukti kirim adalah nomor acuan setelah penyimpanan berhasil.

- **Mockup / rekonsiliasi:** Mockup adalah contoh desain. Rekonsiliasi berarti mencocokkan hasil dengan sumber data.

- **Server / API / LAN:** Server mengolah permintaan aplikasi melalui API. LAN adalah jaringan lokal. Cold start adalah permintaan awal setelah layanan baru dijalankan.

## Mengapa fitur ini diperlukan?

Menurut bahan kebutuhan, operator mengisi Google Form; hasil diteruskan ke Google Sheets, dirapikan di Excel, lalu diringkas di Looker Studio. Langkah berulang menyulitkan penelusuran angka, pemilihan part, dan pencatatan jenis cacat. Usulannya: pengisian dan pelaporan dilakukan melalui satu aplikasi, dengan data yang dapat ditelusuri kembali.

- Operator mengisi informasi umum sekali untuk beberapa part.

- Petugas berwenang menelusuri angka ringkasan hingga bukti pengiriman.

- Admin mengatur kelompok akses tanpa mengubah kode untuk setiap role baru.

- Fitur scanner/SOP, workstation, log scan, login, dan MFA existing tetap terlindungi.

## Lingkup yang diajukan untuk disepakati

- **Inti usulan:** Form beberapa part, pencarian part/barcode sesuai perangkat yang disepakati, review sebelum kirim, bukti kirim, riwayat, dashboard terfilter, ekspor berizin, serta UI English dan Indonesia.

- **Usulan dari prompt tambahan:** Role dinamis, pilihan menu dan area, dropdown role aktif pada akun, template Excel akun dinamis, preview impor akun, dan pengaman akses admin terakhir. Rinciannya belum tercakup penuh dalam PRD teknis; perlu keputusan Q08/Q22.

- **Bersyarat:** Detail jenis cacat/Pareto (Q16), histori yang diimpor (Q17), edit/koreksi (Q15), draft lintas reload (Q14), kamera barcode (Q11), dan rumus hasil akhir (Q05).

- **Di luar permintaan saat ini:** Implementasi fitur aplikasi, perubahan database, migrasi/impor nyata, deployment, publikasi, dan perubahan fitur lama yang tidak terkait.

## Siapa melakukan apa?

Empat nama role berikut berasal dari prompt sebagai usulan. PRD teknis sebelumnya memakai Operator/Staff/Admin; pemetaan final dan batas plant/area perlu dikonfirmasi melalui Q08/Q22. Memiliki menu tidak menggantikan pemeriksaan izin pada server.

- **Operator:** Mengisi laporan sendiri; melihat riwayat sendiri dalam area penugasan. Akses dashboard dan koreksi mengikuti keputusan izin.

- **Supervisor / Staff:** Melihat dashboard dan riwayat sesuai lingkup; ekspor/koreksi hanya jika diizinkan.

- **Admin QC:** Usulan pemeliharaan referensi dan pemeriksaan data; pengelolaan akun/role tidak otomatis diberikan.

- **Super Admin:** Usulan pengelolaan role, menu, area, akun, dan impor akun. Hak pengguna existing harus dipetakan tanpa kehilangan akses.

## Kebutuhan fitur dalam bahasa sederhana

- **FR01:** Akses mengikuti akun, izin, kepemilikan data, dan area. Alamat halaman/API yang diketik langsung tetap diperiksa.

- **FR02:** Isi tanggal kerja, shift, jenis inspeksi, area, dan inspector. Usulan inspector mengikuti akun; pelaporan atas nama orang lain menunggu Q09.

- **FR03:** Part dipilih dari katalog yang disetujui. Nomor part yang sama dapat memiliki varian area/supplier; data lama dan konflik tidak digabung sembarangan.

- **FR04:** Cari atau scan part. Jika tidak ditemukan, tampilkan petunjuk; jika lebih dari satu kecocokan, minta pengguna memilih. Scan IRQ tidak menjalankan video SOP.

- **FR05:** Tambah/hapus baris part. Setiap baris berisi metode, part, OK, NG, repair, dan catatan. Usulan maksimum 50 baris perlu Q13.

- **FR06:** Jumlah harus berupa bilangan bulat tidak negatif; isian kosong berbeda dari nol. Hubungan repair dengan NG belum final (Q05).

- **FR07:** Tinjau semua baris sebelum kirim. Usulan: satu isian salah menolak seluruh pengiriman, menandai kolom salah, dan mempertahankan isian untuk diperbaiki (Q13).

- **FR08:** Untuk satu pengiriman, sistem memakai satu kode agar pengiriman ulang yang sama dapat dikenali. Setelah berhasil tersimpan, pengguna menerima bukti kirim. Pengulangan yang sama tidak membuat catatan kedua. Jika waktu tunggu habis, hasil belum pasti; periksa status sebelum mengirim ulang.

- **FR09:** Riwayat menampilkan bukti kirim, tanggal kerja, waktu kirim, dan rincian. Default 20 baris per halaman; usulan maksimum 100. Koreksi dan jejak perubahan mengikuti Q15.

- **FR10:** Dashboard menampilkan total OK, NG, dan repair terpisah. Filter serta grafik mengikuti kesepakatan; total tidak boleh berlipat karena satu part memiliki beberapa jenis cacat.

- **FR11:** Pengguna berizin dapat menelusuri dan mengekspor hasil sesuai filter dan area akses. Isi/batas ekspor ditentukan di Q19.

- **FR12:** Fitur baru memakai English saat pertama digunakan dan menyediakan Bahasa Indonesia. Ganti bahasa menjaga isian, posisi pekerjaan, filter, dan proses yang sedang berjalan.

- **FR13:** Sediakan petunjuk saat kosong, memuat, salah isian, koneksi gagal, sesi berakhir, atau izin ditolak. Penyimpanan draft lintas sesi perlu Q14.

- **FR14:** Simpan jejak pelaku, waktu, sumber, dan perubahan sesuai kebijakan retensi yang disetujui; jangan menyimpan password di log.

### Usulan tambahan dari prompt — perlu keputusan lingkup

- **P01 · Q08/Q22:** Role dapat dibuat/diubah/disalin/dinonaktifkan; admin memilih izin, menu, dan area. Cegah peningkatan izin sendiri dan hilangnya admin terakhir. Perubahan akses harus berlaku pada sesi aktif sesuai kebijakan yang disepakati.

- **P02 · Q22:** Role aktif baru muncul di pilihan akun dan template Excel terbaru. Template memakai daftar role terstruktur, termasuk jika lebih dari 60 role; role tidak aktif/usang dan akun duplikat dilaporkan sebelum impor.

- **P03 · Q09/Q10/Q17/Q21:** Master data dan kandidat nama inspector ganda ditinjau admin. Impor akun berbeda dari impor part dan histori; masing-masing memerlukan preview, validasi, izin, serta laporan hasil.

## Contoh angka: jangan menghitung repair dua kali

Contoh untuk berdiskusi, bukan data produksi: dua baris berikut menghasilkan OK 22, NG 5, repair 3.

| Part | OK | NG | Repair |
| --- | --- | --- | --- |
| Part A | 12 | 2 | 1 |
| Part B | 10 | 3 | 2 |
| Total | 22 | 5 | 3 |

Jika repair berasal dari NG awal yang sama, jumlah diperiksa = 22 + 5 = 27; OK akhir = 22 + 3 = 25; NG tersisa = 5 − 3 = 2. Jangan menjumlahkan 22 + 5 + 3 sebagai jumlah diperiksa. Ini belum rumus final: analisis existing menemukan 1.693 baris histori dengan repair > NG. Requester perlu menjelaskan maknanya melalui Q05/Q06 sebelum rumus dan validasi diterapkan. Tanpa data, persentase ditampilkan sebagai “belum tersedia”.

## Arah tampilan dan cara mencoba

Mengikuti warna navy dan teal pada UI existing, dengan judul jelas, petunjuk singkat, kartu angka, serta formulir berkelompok. Desktop memakai sidebar; pada layar kecil navigasi menjadi daftar tautan ringkas yang tetap dapat digunakan. Form menjadi satu kolom dan tabel dapat digeser di dalam panel. Target pemeriksaan desain: 1440, 768, dan 390 piksel.

1. Buka mockups/index.html. Pilih halaman dan bahasa melalui kontrol di bagian atas.

2. Lihat Dashboard, Form Inspeksi, Riwayat, Role, lalu Akun & Impor.

3. Kolom contoh dapat diubah untuk menilai keterbacaan. Tombol bisnis bertanda contoh dinonaktifkan; tidak menyimpan, memfilter, mengimpor, atau mengekspor data.

4. Pemilih bahasa dapat dicoba dan preferensinya disimpan bila penyimpanan browser tersedia. Satu mockup mempertahankan nilai saat bahasa diganti; navigasi/reload tidak menyimpan isian contoh.

## Bagaimana menilai fitur sudah sesuai nanti?

- **AC01:** Scanner/SOP, workstation, log, login, MFA, dan akses existing lulus pemeriksaan regresi terkait.

- **AC02:** Dua part contoh tersimpan dalam satu bukti kirim: tepat dua baris; total mentah 22 / 5 / 3.

- **AC03:** Isian kosong wajib, negatif/pecahan, part nonaktif, dan area salah ditolak dengan penjelasan yang sesuai bahasa.

- **AC04:** Scan cocok, tidak dikenal, dan ambigu diperlakukan benar; tidak menjalankan SOP atau menambah jumlah otomatis.

- **AC05:** Klik/Enter berulang, request bersamaan, dan respons hilang menghasilkan satu batch untuk satu maksud; maksud baru yang sah tetap dapat dibuat.

- **AC06:** Semua teks baru tersedia EN/ID; ganti bahasa menjaga state dan proses serta preferensi bertahan jika storage tersedia.

- **AC07:** Riwayat, dashboard, rincian, dan ekspor cocok dengan contoh hitung yang disepakati; rincian NG tidak menggandakan total.

- **AC08:** Akses langsung tanpa izin, pemilik/plant/area salah ditolak, termasuk ekspor dan pencarian part.

- **AC09:** Daftar panjang memakai pencarian/filter/urutan/pagination server; default 20 dan batas maksimum diterapkan.

- **AC10:** Ukur target performa dengan data dan kondisi uji yang dinyatakan; hasil di luar target atau belum diuji dilaporkan.

- **AC11:** Desktop 1440, tablet 768, mobile 390; keyboard, fokus, error, dan terjemahan panjang dapat digunakan.

- **AC12:** Impor yang disetujui memiliki preview, asal data, rekonsiliasi, dan proteksi pengulangan; tidak mengimpor produksi otomatis.

### Target kecepatan untuk dibahas, belum hasil pengukuran

Usulan kondisi uji: 100.000 baris inspeksi, 1.339 label part, 20 pengguna bersamaan, LAN, aplikasi/database aktif. Target p95 (95 dari 100 request): login normal ≤1 detik; pencarian part ≤300 ms API; riwayat ≤700 ms API; dashboard satu bulan dan kirim 50 baris ≤1,5 detik API. MFA, jaringan, dan cold start dilaporkan terpisah; keamanan tidak dikurangi. Batas hosting aktual dan volume nyata menunggu Q20.

## Skenario mencoba bersama requester setelah implementasi

- **RU01 · Operator:** Isi dua part contoh, review, kirim, buka bukti dan riwayat; cocokkan total 22 / 5 / 3 (AC02).

- **RU02 · Operator:** Kosongkan field wajib, isi angka tidak valid, atau pilih area/part tidak sesuai; periksa pesan dan tidak ada simpan parsial (AC03/08).

- **RU03 · Operator:** Klik cepat, Enter berulang, koneksi lambat/timeout, lalu cek status/retry; ganti bahasa sebelum/saat/setelah gagal. Periksa jumlah catatan di server (AC05/06).

- **RU04 · Staff:** Filter tanggal/area, telusuri rincian, ekspor berizin; cocokkan dengan dataset kecil termasuk part dengan beberapa defect (AC07/09).

- **RU05 · Admin — usulan:** Buat role Operator Assembly, batasi area/menu, tetapkan akun. Coba URL yang dilarang dan perubahan akses saat sesi aktif (P01, AC08).

- **RU06 · Admin — usulan:** Unduh template setelah role baru dibuat; preview impor akun termasuk role nonaktif, akun duplikat, template lama, 60+ role, dan dry-run tanpa simpan (P02).

- **RU07 · Semua peran:** Coba kedua bahasa, keyboard, desktop/tablet/HP, preferensi setelah reload; jalankan regresi fitur existing dan ukur performa (AC01/06/10/11).

## Apa yang perlu diputuskan berikutnya?

Isi questionnaire.id.pdf atau questionnaire.en.pdf; keduanya memakai Q01–Q24 yang sama. Jawaban boleh salah satu bahasa. Prioritas: arti repair (Q05/Q06), role dan impor akun (Q08/Q22), form/detail NG (Q03/Q16), tanggal shift malam (Q07), katalog (Q10/Q21), draft/koreksi (Q14/Q15), dan histori (Q17). Dashboard, ekspor, perangkat, performa, serta penanggung jawab juga perlu ditetapkan.

Status saat ini: belum ada persetujuan implementasi. Kuesioner terisi atau setuju pada tampilan tidak otomatis menyetujui seluruh kebutuhan. Setelah jawaban diselaraskan, tampilkan versi/lingkup final untuk persetujuan eksplisit. Migrasi produksi dan deployment memerlukan izin tersendiri.
