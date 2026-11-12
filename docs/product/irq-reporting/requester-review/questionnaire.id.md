# Pertanyaan untuk requester

0.2 | 2026-11-09 | DRAFT UNTUK REVIEW — BELUM DISETUJUI UNTUK IMPLEMENTASI

Isi questionnaire.id.pdf atau questionnaire.en.pdf; keduanya memakai Q01–Q24 yang sama. Jawaban boleh salah satu bahasa. Prioritas: arti repair (Q05/Q06), role dan impor akun (Q08/Q22), form/detail NG (Q03/Q16), tanggal shift malam (Q07), katalog (Q10/Q21), draft/koreksi (Q14/Q15), dan histori (Q17). Dashboard, ekspor, perangkat, performa, serta penanggung jawab juga perlu ditetapkan.

Status saat ini: belum ada persetujuan implementasi. Kuesioner terisi atau setuju pada tampilan tidak otomatis menyetujui seluruh kebutuhan. Setelah jawaban diselaraskan, tampilkan versi/lingkup final untuk persetujuan eksplisit. Migrasi produksi dan deployment memerlukan izin tersendiri.

Penghambat inti: Q05/Q06 (arti repair dan inspeksi ulang), Q08/Q09 (izin dan identitas), serta Q13 (cara kirim). Keputusan lingkup/form/perangkat Q01–Q04/Q07/Q10–Q12 dan persetujuan Q23/Q24 juga diperlukan sesuai rilis. Q14–Q22 menghambat fitur terkait jika dimasukkan. Jika belum tahu jawabannya, tulis “belum diputuskan”; lampiran panjang memakai ID yang sama.

## Q01. Proyek yang dilanjutkan

Acuan kebutuhan terdampak: C01, AC01, T02

Apakah System-QGate di repo ini aplikasi yang benar? Siapa pemiliknya, revisi mana, dan di mana lingkungan uji?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q02. Area penggunaan awal

Acuan kebutuhan terdampak: FR01-FR04, AC08

Area/plant/departemen mana yang memakai rilis awal? Apakah KIIC saja? Jelaskan akses ke area supplier atau label GIIC.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q03. Form lengkap

Acuan kebutuhan terdampak: C04, FR02, FR05, FR13

Lampirkan semua halaman form dan percabangannya. Kolom mana wajib/opsional? Pilihan apa berubah ketika jenis inspeksi atau area berubah?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q04. Contoh dashboard tepercaya

Acuan kebutuhan terdampak: C07, FR10, AC07

Berikan gambar seluruh dashboard, sumber setiap angka/grafik, rumus, dan satu periode dengan total yang telah diperiksa.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q05. Arti OK, NG, dan repair

Acuan kebutuhan terdampak: FR06, FR10, AC02, AC03, AC07

Apakah repair berasal dari NG pada laporan yang sama, laporan sebelumnya, atau hasil terpisah? Contoh OK 22, NG 5, repair 3: angka akhir apa yang benar? Bolehkah semua-nol dan berapa batas jumlah?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q06. Pemeriksaan ulang

Acuan kebutuhan terdampak: FR10, AC07

Apakah pemeriksaan awal dan ulang dihitung bersama atau terpisah? Bagaimana mencegah satu barang dihitung sebagai beberapa barang unik?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q07. Tanggal dan shift malam

Acuan kebutuhan terdampak: FR02, FR10, AC07

Untuk shift yang melewati tengah malam, tanggal kerja mengikuti hari apa? Sebutkan jam shift, zona waktu, batas tanggal lampau/mendatang, dan penanganan tanggal histori yang menyimpang.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q08. Siapa boleh melakukan apa

Acuan kebutuhan terdampak: FR01, AC08

Setujui/ubah nama role dan hak membuat, melihat, mengekspor, mengoreksi, mengelola master, akun, role, menu, dan area. Berikan batas plant/area per role. Pilihan empat role masih usulan.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q09. Nama inspector

Acuan kebutuhan terdampak: FR01, FR02, FR14

Haruskah inspector selalu akun yang login? Jika boleh atas nama orang lain, siapa berwenang dan jejak apa diperlukan? Siapa memutuskan nama historis yang sebenarnya orang sama?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q10. Katalog dan part ganda

Acuan kebutuhan terdampak: FR03, FR04, AC04, AC12

Katalog mana yang resmi/aktif dan siapa pemiliknya? Bagaimana memilih nomor part sama dengan area/supplier/model berbeda, termasuk referensi tidak aktif dan pemetaan area?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q11. Barcode dan alat

Acuan kebutuhan terdampak: FR04, AC04, AC11

Berikan hasil scan mentah beberapa barcode, termasuk yang ambigu. Alatnya USB, ketik manual, atau kamera? Sebutkan format kode, akhiran/prefix, dan aturan alias.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q12. Part berulang

Acuan kebutuhan terdampak: FR05, FR07, AC02, AC05

Bolehkah part sama muncul dua kali dalam satu kirim/hari/shift? Dipisah atau digabung? Perlukah nomor lot, line, atau alasan?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q13. Batas dan cara kirim

Acuan kebutuhan terdampak: FR05-FR08, AC02, AC03, AC05

Setujui maksimum 50 part atau tentukan batas lain, batas angka/catatan, review dan bukti kirim. Jika satu baris salah, seluruh kiriman ditolak atau sebagian disimpan?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q14. Draft dan PC bersama

Acuan kebutuhan terdampak: FR08, FR13, AC05, AC06

Haruskah isian pulih setelah reload, logout, pindah perangkat, atau koneksi putus? Disimpan di perangkat atau server per akun? Tentukan masa simpan, privasi PC bersama, dan jika storage tidak tersedia.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q15. Koreksi dan persetujuan

Acuan kebutuhan terdampak: FR09, FR14, AC07

Siapa boleh mengoreksi/membatalkan, berapa lama, dan perlukah alasan/review petugas? Apakah laporan harus disetujui sebelum masuk dashboard? Jangan anggap 24 jam sudah final.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q16. Detail jenis cacat

Acuan kebutuhan terdampak: FR05, FR10, AC07

Apakah jenis NG, jumlah, repair per jenis, dan sub-part wajib diisi operator? Satu barang boleh memiliki beberapa cacat? Bagaimana mencocokkan rincian dengan total, serta daftar/kelompok NG resmi?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q17. Histori yang dipindahkan

Acuan kebutuhan terdampak: FR03, FR10, AC12

Apakah histori diimpor? Tentukan workbook/sheet resmi, periode, cutoff, tumpang tindih, total pembanding, pemilik koreksi, dan penanganan data kosong/part atau inspector tidak cocok.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q18. Isi dan pembaruan dashboard

Acuan kebutuhan terdampak: FR10, AC07, AC10

Pilih grafik/filter, rincian yang bisa dibuka, periode awal, target/peringatan, dan cara refresh. Cukup tombol Refresh atau perlu berkala berapa detik? Berikan contoh hasil benar.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q19. Ekspor

Acuan kebutuhan terdampak: FR11, AC07, AC09

Kolom/sheet, bahasa, filter, dan batas ukuran/baris Excel apa yang dibutuhkan? Perlukah ekspor PDF aplikasi? Siapa berhak dan data sensitif apa dikecualikan?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q20. Kecepatan dan lingkungan

Acuan kebutuhan terdampak: AC10, technical plan

Konfirmasikan hosting/IIS/Node/PostgreSQL, HTTPS, timeout/proxy, perkiraan jumlah data/pengguna serentak, jaringan, dan perangkat. Tinjau target kecepatan pada PRD; belum ada hasil pengukuran.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q21. Informasi part

Acuan kebutuhan terdampak: FR03, FR10, AC07, AC12

Dari kolom sumber mana nama, model, status, manufacturer, customer, supplier, dan DELIVERY BY diambil? Bolehkah kosong? Apakah perubahan master mengubah tampilan histori atau histori tetap?

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q22. Akun, role, dan impor akun

Acuan kebutuhan terdampak: FR01, AC01, AC08; P01–P02

Siapa mengelola akun/role/menu/area dan perubahan sesi aktif? Setujui/tolak role dinamis, dropdown role aktif, template Excel akun terbaru dengan role aktif, preview/error duplikat dan template lama. Pertahankan MFA/ganti password dan akses akun existing.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q23. Tampilan, bahasa, dan perangkat

Acuan kebutuhan terdampak: FR12, AC06, AC11

Tinjau mockup, branding, kepadatan, aksesibilitas, perangkat/browser UAT, dan reviewer istilah. Aturan pengguna: English awal + Indonesia untuk fitur baru; prompt lampiran Indonesia saja belum menjadi keputusan. Konfirmasikan cakupan kamera.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Q24. Penanggung jawab dan keputusan

Acuan kebutuhan terdampak: FR14, release gate

Siapa pemilik kebutuhan/data, penyetuju uji dan implementasi? Berapa retensi laporan/audit/draft, akses data sensitif, penghambat, dan hal yang ditunda? Jawaban bukan otomatis izin coding.

Jawaban / keputusan / penanggung jawab:

____________________________________________________________

## Catatan review

Nama, jabatan, dan kewenangan:

Versi dan dokumen yang direview:

Keputusan: klarifikasi saja / revisi / persetujuan eksplisit dengan lingkup:

Lingkup, pengecualian, syarat, keputusan terbuka, dan kata persetujuan sebenarnya (jika ada):
