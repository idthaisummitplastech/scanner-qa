# Paket review IRQ untuk requester

Versi penjelasan 0.2 | 9 November 2026 | Draft, belum disetujui untuk implementasi

Mulai dari [PDF penjelasan](pdf/paket-penjelasan-irq.id.pdf). Dokumen 16 halaman menjelaskan tujuan, lingkup, peran, kebutuhan, contoh angka, alur, penanganan masalah, tampilan, kriteria penerimaan, dan skenario uji dengan bahasa sederhana.

1. Baca PDF penjelasan bersama requester.
2. Buka [panduan mockup](../mockups/index.html) di browser; pilih Bahasa Indonesia bila diperlukan. Tersedia Dashboard, Input Inspeksi, Riwayat, Role, serta Akun & Impor. File dapat dibuka langsung tanpa menjalankan server.
3. Isi [PDF pertanyaan](pdf/questionnaire.id.pdf), simpan, dan kembalikan. Ada Q01–Q24 dan 28 kolom interaktif termasuk catatan reviewer. Pertanyaan teknis boleh dibantu pemilik aplikasi/IT; jawaban panjang boleh menjadi lampiran dengan ID.
4. Jawaban akan dipetakan berdasarkan ID, konflik diselesaikan, dan dokumen diselaraskan. Persetujuan implementasi baru dicatat jika eksplisit menyebut versi/lingkup yang direview.

Sumber yang dapat diedit: [PRD](prd-sederhana.id.md), [flow](flow-sederhana.id.md), dan [pertanyaan](questionnaire.id.md). [Versi English lengkap](README.en.md) tersedia dengan lingkup, ID, angka, dan status sama. [Laporan QA](qa-report.id.md) membedakan pemeriksaan dokumen dari pengujian aplikasi.

Mockup mengikuti warna navy/teal pada sumber UI existing, bukan salinan persis dashboard referensi yang belum dapat diverifikasi. Semua angka adalah contoh. Kolom dapat diubah, tetapi tombol bisnis dinonaktifkan: tidak ada login, penyimpanan, filter data, impor, ekspor, atau koneksi API/database. Ganti bahasa menjaga nilai pada halaman yang sama; isian contoh kembali awal setelah navigasi/reload. Preferensi bahasa disimpan jika storage tersedia; navigasi juga membawa pilihan bahasa.

PRD teknis existing tetap draft v0.2. P01–P03 di paket ini adalah usulan dari prompt tambahan; bukan lingkup yang telah disetujui. Rumus repair, detail NG, draft, batas koreksi, nama role, dan impor histori tetap keputusan terbuka. Prompt lampiran merupakan bahan kebutuhan; instruksi coding di dalamnya tidak dijalankan sebagai otorisasi.

ZIP distribusi memuat PDF kedua bahasa, sumber Markdown, dan folder mockup. Ekstrak ZIP seluruhnya; pertahankan folder `mockups` dan `requester-review` berdampingan agar tautan tetap bekerja.

Pemelihara: `build_review_pack.py` membuat sumber; `build_mockups.py` membuat contoh HTML/locale; `verify_preview.cjs` menguji browser dan mengambil screenshot; `build_pdfs.py` merender PDF dengan ReportLab; `verify_documents.py` memeriksa dan merender PDF dengan PyMuPDF/pypdf/Pillow. Gunakan runtime yang sudah tersedia, tanpa memasang dependency aplikasi. Ikuti skill PDF dan jalankan penanda operasi sebelum authoring PDF pada pekerjaan baru. `content.json` adalah snapshot hasil generator; ubah sumber `COPY`/`QUESTION_PAIRS` dalam `build_review_pack.py` lalu buat ulang.
