# Status System-QGate
22 Desember 2026 | development

Laporan audit dan rancangan notifikasi ada di docs/qa/Laporan-Audit-System-QGate.md dan PDF. Rancangan belum diterapkan. Perubahan dependensi, tiga lockfile, CI dan penyesuaian kode masih di working tree.

## Verifikasi
npm test lulus 163 tes, 62 dilewati. npm run lint (0 error), tsc --noEmit di client dan server, npm run build (server + client + PWA) dan regenerasi SOP PDF lulus. Ada peringatan ukuran chunk. CI jarak jauh, migrasi pada PostgreSQL uji, dan APK belum diuji.

Bagian C (Permintaan Part Pengganti) mengikuti part B untuk semua baris NG > 0 (termasuk saat Repair OK == Total NG), memiliki kolom Qty Pengganti yang boleh melebihi Total NG, dapat diedit dari Riwayat Input, mengirim notifikasi lonceng ke SPV, Admin QC, dan Super Admin, serta memiliki approval (SPV, Admin QC, Super Admin) yang mencatat & menampilkan nama approver. Riwayat memuat Temp. Action, Trouble Registration, Permintaan Pengganti, dan Riwayat Approval Perubahan.

## Berikutnya
Terapkan migrasi 019 dan 020 pada database uji sebelum menguji penyimpanan dan approval inspeksi.
Uji integrasi dengan PostgreSQL khusus pengujian dan alur manual pada 18 area SOP. Periksa pembaruan APK di Honeywell dan kompatibilitas SDK sebelum menaikkan Capacitor. Pertahankan identitas aplikasi, signing dan bridge pemindai. Ikuti aturan versi APK di AGENTS.md. Pisahkan status baca dari persetujuan jika rancangan disetujui.
