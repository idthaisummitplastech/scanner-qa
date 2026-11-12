# Rencana teknis Tahap 3

Versi1.0 · 11 November2026 · lingkup telah [disetujui](approval.id.md), implementasi selesai; lihat QA untuk bukti dan batas. Acuan perilaku final tetap SPEK DETAIL3.4–3.8 di Downloads; dokumen tersebut tidak diperbarui.

Tujuan: admin dapat mengatur role dan akses, menugaskan role dinamis ke user, serta mengimpor user dengan pratinjau tanpa password Excel. Dashboard inspeksi, form dan master tetap tahap selanjutnya. A01–A07 dari Tahap2 dipertahankan, termasuk Operator Migrasi, scope log, pengecualian scanner dan dua flag kebijakan akun.

## Alur dan arah tampilan

1. Super Admin membuka Manajemen Role → daftar dengan pencarian/paginasi → tambah/ubah/salin role → isi nama/deskripsi/status dan dua opsi kebijakan akun → pilih permission per grup, referensi area dan menu → periksa pratinjau sidebar/peringatan → simpan. Perubahan tersedia langsung untuk penugasan user.
2. User Management tetap memakai halaman/modal yang sudah ada → dropdown role aktif dari server dan status akun → validasi sesuai dua flag role → simpan dengan audit. Role assignment yang sudah nonaktif ditampilkan berlabel agar admin dapat menggantinya.
3. Admin berizin user.import mengunduh template dinamis → mengisi tanpa password → unggah xlsx → melihat status/alasan per baris dan peringatan template usang → impor baris valid → menerima password acak sekali → user login dan wajib mengganti password. Retry memakai identitas operasi yang sama; hasil tak pasti diperiksa tanpa menampilkan ulang password.
4. Navigasi mengambil menu server pada navigasi/fokus/refresh. Permission/menu yang dicabut segera menolak API; halaman Tidak punya akses menjelaskan kegagalan dan memberi jalan ke Profil. Tanpa menu tersedia, login menuju Profil. Inspection-only role belum mendapat tautan inspeksi sampai Tahap5.

Warna, tipografi dan komponen mengikuti UI existing dan mockup final: panel gelap/toska dengan state terang mengikuti tema yang sudah ada. Daftar user/role memakai paginasi server default20/max100. Form role memuat matriks berkelompok, pemilihan menu+peringatan auto-centang permission dan pratinjau. Desktop menampilkan panel berdampingan bila cukup lebar; mobile menumpuk, tabel memiliki area scroll yang berlabel. Label/fokus keyboard, status pending/disabled, error per field, kosong dan sukses harus jelas. Tombol tindakan non-submit bertipe button; pending mutation tidak dapat dikirim berulang. Bahasa UI baru Indonesia sesuai prompt utama; tidak memperluas lokalisasi layar lama.

## Tugas dan penerimaan

- [x] AC01 API Role CRUD/copy/status, katalog permission/menu dan scope, daftar aktif dinamis; larangan hapus role system/terpakai.
- [x] AC02 Guard requirePermission per tindakan di server, DB terkini, menu endpoint dan akses langsung403/halaman terlarang; kompatibilitas videos.ts tanpa mengedit berkas itu.
- [x] AC03 Perluasan user role_id/is_active, dua flag, status role nonaktif dan pagination; preserve password/MFA/workstation user lama.
- [x] AC04 Template dinamis hidden sheet/named range/data validation untuk60+role, metadata dan petunjuk; hanya user.import. Preview hanya baca, validasi email/duplikat/role/kebijakan,5MB/2000baris dan penolakan template password/formula/prefix berbahaya.
- [x] AC05 Commit satu transaksi, revalidasi actor/target, idempotensi dan rekonsiliasi status; random password kuat sekali, hash tersimpan, first-login change.
- [x] AC06 Anti escalation dan lock-out akun+role+menu, termasuk konkurensi; audit perubahan aman tanpa secret; migration004 eksplisit/rollback,003 tidak diubah.
- [x] AC07 UI role, perluasan user, sidebar endpoint, pemutakhiran sesi dan fallback; hanya menu Role/User baru diaktifkan.
- [x] AC08 Test wajib2a/2b, regresi lama dan browser Operator Assembly sampai login; bukti terpisah dari DB asli; dokumen EN/ID dan cleanup.

Given role aktif baru, when form user/template dibuka, then role muncul tanpa deploy dan role tidak valid/nonaktif ditolak server. Given perubahan menu/permission, when sesi yang sama bernavigasi/mengakses API, then akses DB terbaru berlaku. Given mutasi paralel/berulang atau aktor terbatas, then tidak ada lockout/escalation/duplikasi atau secret di audit. Given user/fitur lama, when regression dijalankan, then scanner/streaming, log workstation dan login tetap bekerja.

## Keputusan implementasi dan batas

Pisahkan service role, akun, import, audit dan repository dari handler/presentasi; gunakan class service bila membantu kontrak/transaksi, fungsi murni untuk validator, dan komposisi sesuai Express/React. Tidak ada framework atau dependency baru. Semua SQL berparameter. Mutasi akses memakai lock transaksi bersama dan membaca ulang aktor di dalam transaksi untuk mencegah race. Area memakai referensi nama yang tertulis di spesifikasi; bukan implementasi master atau asumsi mapping kode supplier. Permission dibaca DB per request; JWT hanya identitas. role teks legacy tetap untuk kompatibilitas, tidak menjadi otoritas.

Simpan migration004 baru dan runner eksplisit bila perlu skema idempotensi/index/invariant; jangan mengubah checksum SQL003 yang sudah diterapkan pengguna. Apply hanya dilakukan pada DB test selama pekerjaan ini. Runner tidak auto-apply ketika aplikasi mulai. Root merekam baseline86berkas setelah Tahap2 dan hash videos.ts untuk review delta Tahap3. Working tree bersama dipertahankan, tanpa staging/commit/deploy.

Target login≤1detik dan daftar berpaginasi≤1detik diukur lokal pada fixture dengan batas pengukuran yang dicatat. Tidak ada klaim latency produksi; volume/concurrency representatif dan batas hosting belum diketahui. Verifikasi mencakup klik ganda, retry, kehilangan respons/status operasi dan permission/menu berubah, sesuai risiko tindakan. Tidak membangun form/dashboard inspeksi untuk memenuhi uji yang berada di tahap berikutnya.

Verifikasi11 November2026:151/151 test,13 skenario browser fixture dan10 langkah browser backend nyata lulus. Recovery menyimpan ID dan payload pratinjau bertanda tangan per actor dalam sessionStorage, tanpa password. Batas arsip5MB/24MB expanded serta node XML diperiksa sebelum parser. Dry-run004 melaporkan konflik identifier CI; hentikan apply bila ready=false.
