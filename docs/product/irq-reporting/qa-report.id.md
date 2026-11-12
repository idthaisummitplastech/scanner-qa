# Laporan QA dokumentasi

2 November 2026 (Asia/Jakarta) | IRQ Reporting v0.2 | Bahasa Indonesia (ID) | Perencanaan bilingual terverifikasi; implementasi belum dimulai

## 1. Keluaran dan lingkup

Padanan English/Indonesia lengkap mencakup PRD, flow, usulan UI, pemetaan data, rencana teknis, prompt implementasi, UAT, kuesioner, indeks, dan catatan persetujuan. Lingkup bisnis dan status implementasi belum disetujui tetap sama.

| PDF kanonis | Halaman EN | Halaman ID |
| --- | --- | --- |
| Paket review requester | 17 | 18 |
| Kuesioner interaktif | 10 | 10 |
| Panduan teknis | 9 | 9 |

Enam PDF kanonis berjumlah 73 halaman. Setiap kuesioner memiliki Q01-Q24 dan 32 kolom. Tiga PDF tanpa suffix sengaja menjadi salinan English terbaru identik byte untuk tab/tautan existing. Sumber .en.md/.id.md menyertainya; sumber tanpa suffix tetap salinan English kecuali README bilingual. source-analysis.json adalah bukti bersama; nilai/identifier sumber tetap literal.

## 2. Pemeriksaan aktual revisi ini

| Pemeriksaan | Bukti teramati |
| --- | --- |
| Terjemahan | Membaca sumber asli dan meninjau padanan Indonesia lengkap: lingkup, rumus, asumsi, izin, jalur gagal, serta batas persetujuan. Label sumber dan identifier kode/API sengaja dipertahankan. |
| Kesetaraan | Memeriksa 10 pasangan sebelum laporan QA ini: ID/jumlah bagian sama, tanpa angka khusus satu bahasa, string endpoint API dan topologi edge Mermaid cocok. Q01-Q24 memiliki referensi kebutuhan sama. |
| Versi dan kelengkapan | Keduanya v0.2 / 2 November 2026; locale PDF en-US/id-ID. Ekstraksi memastikan FR01-FR14, AC01-AC12, Q01-Q24, dan U01-U22 pada PDF terkait; tanpa jawaban uji atau karakter pengganti rusak. |
| Render | Poppler merender 73 halaman; seluruh contact sheet dan detail flow, UI, keputusan, serta contoh form terisi ditinjau. Satu baris akhir prompt yang terpisah diperbaiki dan diperiksa ulang. Tidak terlihat clipping/overlap pada hasil akhir; pdfplumber tidak menemukan karakter keluar halaman. |
| Integritas formulir | Tiap kuesioner memiliki 32 field kanonis kosong, 32 Widget halaman cocok, posisi valid, dan appearance normal. Nama sama antarbahasa; instruksi/tooltip diterjemahkan. |
| Uji simpan-baca | Mengisi 32 kolom per bahasa pada salinan sementara, menyimpan, dan membuka ulang. Seluruh 64 nilai kanonis/widget cocok input dengan appearance normal. Sampel terisi tiap bahasa dirender dan diperiksa. Form yang diserahkan kosong dan interaktif. |
| Pekerjaan existing | Membandingkan hash 96 file tracked dengan baseline: 0 berubah. Diff UserManagement.tsx existing tetap 7 penambahan / 3 penghapusan; .vscode/ dan docs/qa/ terjaga. |
| Sumber dan ignore | SHA-256 3/3 workbook tetap. git check-ignore memastikan contoh server/.env dan client/dist diabaikan, deliverable sumber/PDF Indonesia dapat dilacak. .gitignore tidak diubah. |
| Kompatibilitas | Tiga PDF tanpa suffix identik byte dengan padanan English; path existing kini memuat v0.2. |

Perintah aktual: Python bundled menjalankan tmp/pdfs/irq-bilingual/build.py dan verify.py; Poppler pdftoppm, pypdf, pdfplumber, dan Pillow bundled; git diff --stat, git status --short, git check-ignore --no-index, serta perbandingan SHA-256. Penanda PDF dijalankan sekali dengan edit / expected-output-count 9. Script, render, PDF terisi, dan log sementara dibersihkan setelah verifikasi. verification-results.json menyimpan bukti terstruktur berguna tanpa jawaban uji.

## 3. Bukti sebelumnya yang dipertahankan

Versi 0.1 memeriksa manifest, sumber route/auth/pengguna/db/scanner terkait, README, deployment, dan QA lama. Query codebase-memory serta pemeriksaan cakupan mencakup 12 path bukti tanpa gap tercatat, dilengkapi pembacaan sumber; bukti graph tetap best-effort dan cakupan parsial client/index.html tidak dijadikan acuan. Panggilan struktural tidak diulang untuk terjemahan saja.

Analisis openpyxl read-only mencakup 3 workbook, baris berisi, kandidat pilihan, anomali kuantitas/tanggal, dan formula terpilih. Tidak ada penyimpanan/penghitungan ulang workbook; peringatan ekstensi validasi data tidak didukung dicatat. Verifikasi lama mencakup 36 halaman PDF English dan 32 kolom; jumlah dokumen kini mengikuti pengukuran terbaru di atas.

## 4. Keterbatasan

- Upaya akses dashboard awal gagal; tampilan persis, konfigurasi sumber, dan kesetaraan belum diketahui (Q04). Hanya dua gambar form tersedia; percabangan/pilihan lengkap memerlukan Q03.
- Makna repair, konflik katalog, tanggal menyimpang, tumpang tindih sumber, dan izin belum terjawab. Terjemahan tidak menyelesaikan kebutuhan atau memberi persetujuan.
- Angka bisnis mempertahankan notasi sumber agar mudah dibandingkan. Sebagian label sumber, data, dan identifier sengaja tidak diterjemahkan. Belum ada approval terminologi independen dari requester.
- Uji simpan-baca dan render PDF tidak memverifikasi semua viewer. Gunakan pembaca pendukung form, simpan, lalu kembalikan salah satu bahasa; gunakan lampiran ber-ID untuk jawaban panjang.
- Konsep UI statis. UI aplikasi, perangkat barcode, API, transaksi DB, atau alur responsif/runtime belum diimplementasikan maupun diuji.
- Lint/build/unit/integrasi/E2E aplikasi, benchmark, koneksi produksi, impor, migrasi, dan deployment tidak dijalankan. UAT masih rencana; tidak ada jaminan nol bug atau latensi.

## 5. Gerbang berikutnya

AC01-AC12 tetap kriteria software usulan yang belum dijalankan. QA ini hanya memverifikasi dokumen. Isi salah satu bahasa kuesioner; ID sama memetakan jawaban ke kedua versi. Selesaikan penghambat, selaraskan dokumen, dan setujui lingkup/versi secara eksplisit sebelum coding. Kedua catatan persetujuan mencatat belum ada izin implementasi.
