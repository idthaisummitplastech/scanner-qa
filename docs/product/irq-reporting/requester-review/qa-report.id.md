# QA paket penjelasan requester IRQ

9 November 2026 | Versi penjelasan 0.2 | Draft untuk review, bukan persetujuan implementasi

## Hasil yang diperiksa

- Empat PDF: paket penjelasan EN/ID masing-masing 16 halaman; kuesioner EN/ID masing-masing 10 halaman dengan 28 field. Sumber Markdown kedua bahasa disediakan.
- Rekonsiliasi prompt terhadap PRD teknis v0.2 menemukan rumus repair, detail NG, draft lintas sesi, koreksi 24 jam, empat nama role, dan impor semua histori belum boleh dipastikan. Paket revisi menandainya bersyarat; P01–P03 menandai tambahan prompt yang memerlukan keputusan lingkup.
- Review editorial terpisah menemukan tabel Markdown, penomoran standalone, percabangan pembuatan akun/impor, serta istilah teknis. Tiga masalah struktur diperbaiki; sebagian istilah teknis tetap ada dengan penjelasan/konteks dan bantuan IT pada kuesioner. [Bukti](review-editorial.md).
- ID FR01–FR14, AC01–AC12, RU01–RU07, F01–F04, serta Q01–Q24 diselaraskan antarbahasa. RU adalah skenario requester, terpisah dari U01–U22 teknis existing. Tinjauan isi tidak menemukan perbedaan lingkup yang disengaja. Pemeriksaan otomatis kesetaraan ID dan key locale lulus; belum ada validasi terminologi independen oleh requester.
- Seluruh 52 halaman PDF dirender menggunakan PyMuPDF. Contact sheet seluruh halaman dan detail flow, kriteria penerimaan, kuesioner, serta contoh field terisi ditinjau visual; tidak ditemukan clipping/overlap pada sampel detail atau anomali pagination pada contact sheet. Pemeriksaan posisi kata tidak menemukan teks di luar halaman. Screenshot di PDF adalah ringkasan visual; gunakan HTML untuk membaca detail layar.
- Kedua kuesioner memiliki Q01–Q24 dan 4 kolom reviewer: field kanonis cocok dengan 28 Widget, appearance normal tersedia, dan seluruh nilai awal kosong. Uji isi–simpan–baca ulang pada salinan sementara memastikan 56 nilai field/widget sesuai. Sampel halaman terisi kedua bahasa dirender dan diperiksa.
- Enam halaman HTML diperiksa dengan Chrome headless terisolasi: 1440, 768, dan 390 piksel, masing-masing EN/ID (36 kombinasi). Tidak teramati overflow dokumen, key terjemahan hilang, exception browser, atau request HTTP eksternal. Main form dan panduan mobile serta screenshot desktop ditinjau visual. Tidak semua bagian layar diperiksa manual pada setiap kombinasi.
- Uji pemilih bahasa: awal English tanpa preferensi, 10 kali bolak-balik mempertahankan nilai dan identitas input, jumlah kontrol tetap, preferensi setelah reload/navigasi, serta storage ditolak tetap dapat digunakan. Skip link dapat dicapai dengan keyboard. Ini bukan audit aksesibilitas lengkap.

## Perintah dan bukti

`python build_review_pack.py`; `python build_mockups.py`; `node verify_preview.cjs`; runtime Python PDF existing menjalankan `build_pdfs.py`; Python dengan PyMuPDF/pypdf/Pillow menjalankan `verify_documents.py`. Path script relatif terhadap folder ini. Penanda PDF dijalankan sekali dengan edit / 4 output sebelum authoring. Resolver BMAD, graph identity/freshness/coverage, dan pembacaan sumber Sidebar/CSS/manifest dilakukan read-only.

[preview-verification.json](preview-verification.json), [document-verification.json](document-verification.json), dan [pdf-verification.json](pdf-verification.json) menyimpan hasil terstruktur. Cakupan graph best-effort lima path tidak mencatat gap; bukan bukti kelengkapan repositori. Pemeriksaan baseline file tracked serta kebersihan akhir dicatat di `handoff-verification.json`.

## Batas verifikasi

Mockup adalah desain statis dengan pemilih bahasa lokal. Tombol bisnis sengaja dinonaktifkan; filter, pengiriman, hak akses nyata, transaksi, retry, impor/ekspor, barcode, serta penyimpanan draft belum diimplementasikan atau diuji. AC dan UAT adalah rencana, bukan hasil pengujian software. Tidak ada lint/build/unit/integrasi/E2E aplikasi, benchmark, koneksi DB, migrasi, impor produksi, deployment, atau merge yang dijalankan. Tidak ada dependency aplikasi ditambahkan. Shell sandbox dan node_repl awal gagal mulai; proses lokal terbatas pada workspace dijalankan melalui eskalasi yang disetujui otomatis. Render memakai runtime yang tersedia, tanpa instalasi.

Artefak render/field uji dan scratch milik tugas dibersihkan setelah pemeriksaan; screenshot contoh pada `pdf/assets`, script generator/verifikasi, serta JSON hasil dipertahankan sebagai deliverable yang dapat digunakan ulang. File pre-existing tidak dibersihkan massal. Kebutuhan requester dan persetujuan implementasi masih terbuka.
