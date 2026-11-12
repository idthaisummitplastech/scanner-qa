# Rencana teknis dan status Tahap 2

Versi 1.0 · 9 November 2026 · scope [disetujui](approval.id.md); implementasi untuk review.

1. [x] AC migrasi: katalog lima role, permission namespace terpisah, enam menu legacy dan tujuh menu belum tersedia. SQL 003 menambah skema akses, scope area referensi stabil dan status akun. Runner transaksi+lock+checksum+history, dry-run SELECT saja, seed idempotent dan rollback menolak konfigurasi berubah.
2. [x] AC preservasi: hanya role_id dipetakan untuk legacy admin/operator; unknown dilaporkan. Field legacy dipertahankan. Writer lama menjaga role_id/role teks konsisten; role teks sama tidak mengubah assignment dinamis. Kebijakan Employee ID/workstation divalidasi dari DB untuk akun/penugasan baru.
3. [x] AC auth: repository akses terpisah, DB aktif setiap request; permission+menu guard kompatibilitas; MFA-pending, akun/role nonaktif dan kegagalan DB ditolak. JWT lama tetap kompatibel sebagai identitas saja untuk endpoint terlindungi dalam scope.
4. [x] AC log: own memaksa penugasan, kosong bila belum ditugaskan; all lintas workstation; izin ekspor server; paging default 20 dan urutan deterministik.
5. [x] AC landing: password biasa dan MFA memilih menu tersedia pertama atau profil; wajib ganti password ke profil terlindungi. Profil Bahasa Indonesia, sidebar mengikuti menu yang diizinkan pada UI legacy; kontrol login diberi guard in-flight tunggal. UI role/import dinamis tetap ditunda.
6. [x] AC legacy template: penolakan409 dengan petunjuk migrasi, tanpa memproses password Excel. Download template lama juga dihentikan.
7. [x] Verifikasi: mock akses eksplisit pada suite lama, test auth/scope baru dan schema PostgreSQL _test unik. Test lengkap, typecheck/build, lint dan snapshot file protected. [QA](qa-report.id.md) memisahkan bukti aktual dan batasan.

Implementasi mengikuti modul fungsi TypeScript/Express yang sudah ada: repository data, katalog aturan murni dan middleware terpisah. Abstraksi class/inheritance tambahan tidak diperlukan untuk query dan handler stateless; tanggung jawab tetap kohesif dan komposisional. Tidak ada perubahan framework/dependency.

Budget target login application-controlled ≤1 detik dipertahankan sebagai sasaran produk, tetapi p95 produksi, beban konkuren, latensi provider eksternal, cold start dan batas hosting belum diukur pada Tahap 2. Test lokal tidak dijadikan klaim performa produksi. Dataset bukti terdiri dari5 akun fixture; validasi volume besar menunggu workload representatif. Transaksi migrasi merupakan operasi eksplisit di luar request interaktif.

Verifikasi akhir 10 November 2026:130 test server dan7 skenario browser lulus; temuan review ditutup atau dicatat sebagai pekerjaan Tahap3. Dry-run akun asli berlangsung read-only; tidak ada apply/down DB aplikasi.
