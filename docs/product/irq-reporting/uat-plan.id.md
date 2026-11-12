# Rencana verifikasi penerimaan dan regresi

Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Rencana pemeriksaan - bukan test aplikasi yang sudah dijalankan

## 1. Persiapan test dan persetujuan

Gunakan database PostgreSQL terisolasi yang telah dipastikan, akun nonproduksi setiap role/lingkup, varian katalog fixture yang disetujui, serta kontrol metrik yang diketahui. Catat versi browser/perangkat, revisi repositori, versi DB, ukuran dataset, dan konkurensi. Pastikan startup server/test tidak dapat mencapai produksi. Requester memastikan aturan makna data dan menyaksikan UAT sebelum izin rilis.

## 2. Skenario test

| ID | Skenario dan hasil yang diharapkan | Kriteria |
| --- | --- | --- |
| U01 | Login melalui password/MFA/kewajiban ganti password existing; hasil dan pembatasan sama dengan baseline. | AC01 |
| U02 | Operator mengisi konteks dan dua part 12/2/1 serta 10/3/2; review dan receipt menampilkan dua baris dengan jumlah mentah 22/5/3. | AC02 |
| U03 | Tambah/edit/hapus baris, ubah konteks, dan ganti EN/ID; identitas baris serta nilai tetap; ketidaksesuaian part/konteks ditandai. | AC02, AC06 |
| U04 | Field wajib kosong, angka negatif/pecahan/melebihi batas, ID tidak valid, dan referensi tidak aktif gagal pada client/API langsung; tidak ada commit. Uji nol terpisah dari kosong serta kebijakan semua-nol yang disetujui. | AC03 |
| U05 | Scan tepat memilih satu varian berizin. Scan tak dikenal mempertahankan input dengan pemulihan. PN ambigu meminta pilihan varian eksplisit. Nol di depan tetap. | AC04 |
| U06 | Enter scanner, scan berulang, dan toggle bahasa tidak pernah mengirim form, menambah baris duplikat, menaikkan kuantitas, atau memicu scan/media lama. | AC04, AC06 |
| U07 | Klik ganda, Enter berulang, dan request serentak dengan key identik dari dua client hanya membuat satu batch/receipt. | AC05 |
| U08 | Simulasikan commit lalu respons hilang; status/retry key sama mengembalikan receipt asli. Key sama dengan payload berbeda berkonflik; maksud baru kemudian dengan key baru berhasil. | AC05 |
| U09 | Paksa satu baris tidak valid atau error DB di tengah batch; transaksi menyimpan nol batch/baris; rollback dan retry konsisten. | AC03, AC05 |
| U10 | Ganti bahasa saat tertunda, setelah validasi gagal, timeout, dan berhasil; satu siklus event/receipt, data bisnis tetap, dan pesan terjemahan lengkap. | AC05, AC06 |
| U11 | Tanpa preferensi tersimpan default English; pilihan bertahan setelah navigasi/reload; penolakan storage tidak membuat crash. Periksa key, interpolasi, tanggal, dan lang dokumen. | AC06 |
| U12 | Akses anonim, pemilik/role/plant/area salah ditolak di semua endpoint baru termasuk lookup, status operasi, detail, dashboard, dan ekspor. Manipulasi lingkup/inspector client tidak menimpa izin server. | AC08 |
| U13 | Staff menggunakan fitur IRQ disetujui tetapi tidak mengakses dashboard/media/pengguna/komputer admin lama; update/impor role menolak role tidak valid, bukan mengonversi diam-diam. Verifikasi kebijakan sesi. | AC01, AC08 |
| U14 | Fixture diketahui berisi satu baris inspeksi dan dua rincian defect: total baris dihitung sekali. Dua baris sah berbeda dengan kuantitas identik tetap dihitung keduanya. | AC07 |
| U15 | Rumus repair disetujui, penyebut nol, filter re-check, batas tanggal, dan shift tengah malam cocok pada dashboard, drilldown, serta ekspor. Metrik belum disetujui tetap tidak tersedia. | AC07 |
| U16 | Telusuri >20 baris dengan perubahan sorting/filter; request berbatas dan urutan deterministik; tanpa unduh seluruh dataset. Periksa count berizin serta insert bersamaan. | AC09 |
| U17 | Ekspor seluruh baris terfilter yang disetujui, bukan halaman saat ini saja; bandingkan total dan ID. Keterangan menyerupai formula tetap literal. Periksa batas hasil besar dan pesan gagal. | AC07, AC09 |
| U18 | Preview impor menolak varian ambigu, tanggal tidak valid, dan kuantitas belum jelas; impor berulang aman; salinan sumber tumpang tindih tidak diam-diam memuat fakta dua kali. | AC12 |
| U19 | Skenario koreksi/pembatalan mengikuti kebijakan disetujui dengan jejak audit dan hasil dashboard konsisten. Tanpa penghapusan diam-diam. | AC07 |
| U20 | Penggunaan keyboard saja, fokus, combobox, dialog, dan pengumuman status; layout 1440/768/390px pada EN/ID; label/keterangan panjang tidak menutupi kontrol. | AC11 |
| U21 | Ukur login, pencarian part, daftar, commit batch, dan dashboard terhadap anggaran disetujui dengan data/konkurensi representatif; simpan p50/p95 dan keterbatasan. | AC10 |
| U22 | Jalankan regresi scan SOP USB/kamera/manual lama, MATCH/NOT_FOUND, media berulang, pengikatan workstation, riwayat/ekspor scan, pengelolaan media/pengguna, dan MFA. | AC01 |

Skenario kamera membutuhkan konfirmasi secure origin dan izin perangkat; dokumentasi deployment saat ini memakai HTTP di belakang IIS. Jika tidak tersedia, uji jalur manual/USB dan laporkan pemeriksaan kamera terhambat, bukan lulus.

## 3. Lapisan verifikasi dan perintah

Test domain/API: validasi, role/lingkup, kode error, populasi metrik, dan kebijakan transaksi. Integrasi PostgreSQL: idempotensi serentak, atomicity, FK/keunikan, batas tanggal, dan join. UI/E2E: edit baris, resolusi barcode, bahasa/state tertunda, pemulihan sesi, dan akses responsif. Performa: waktu request representatif dan query plan pada staging.

Perintah existing untuk diperiksa/dijalankan setelah persetujuan dan setup aman: npm.cmd run lint; npm.cmd run build; npm.cmd test. Server memakai Vitest; test client saat ini hanya mencetak placeholder. Harness frontend/E2E nyata tidak diasumsikan ada. Catat kegagalan baseline sebelum perubahan fitur; build berhasil saja bukan verifikasi alur.

## 4. Gerbang rilis

Setiap kriteria disetujui memiliki bukti; defect terbuka dicatat dengan severity dan reproduksi; persetujuan UAT requester tercatat; rollback ditinjau; izin deployment eksplisit. Tidak ada test dalam rencana ini yang diklaim telah dijalankan pada tugas perencanaan. qa-report.md menyajikan pemeriksaan dokumen saja.
