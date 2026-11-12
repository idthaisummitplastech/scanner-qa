# Analisis sumber dan usulan kontrak data

Versi 0.2 | 2 November 2026 | Bahasa Indonesia (ID) | Bukti read-only dan usulan pemetaan

## 1. Peran workbook dan alur asal data

| Sumber | Isi yang diamati | Usulan penggunaan |
| --- | --- | --- |
| S1: KIIC IRQ RESPONSES, Form Responses 1-4 | Respons Google Form melebar dengan blok part tujuh kolom berulang; 3,323 / 1,801 / 496 / 714 baris respons tidak kosong | Bukti mentah; jangan menjumlahkan berdasarkan baris respons atau sembarang menggabungkan dengan fakta hasil konversi. |
| S2: Convert Pre-paration, DATABASE | 1,339 baris katalog berisi, 785 part number berbeda, 1,339 label gabungan berbeda | Kandidat dropdown/master katalog, menunggu penyelesaian konflik dan persetujuan status aktif. |
| S2: INPUT, 1, 2 | Input mentah berulang dan tahap antara berformula; sheet 2 memperkaya baris hasil pemecahan dari DATABASE | Bukti proses konversi, bukan populasi inspeksi independen tambahan. |
| S2: INPUT NG, 1 NG, 2 NG | Input defect dan tahap transformasi antara | Bukti kebutuhan rincian defect opsional. |
| S3: Record IRQ, 01. Internal and Supplier | 53,292 baris inspeksi tidak kosong dengan kuantitas dan rincian defect berulang opsional | Kandidat terkuat sumber fakta dashboard existing; belum dikonfirmasi sebagai sumber Looker aktual. |
| S3: 01. Seperate Problem | 536 baris tidak kosong pada tingkat rincian defect; total inspeksi berulang pada baris defect | Kandidat analisis defect saja; jangan menjumlahkan OK/NG/repair berulang sebagai inspeksi baru. |
| S3: DATABASE | 73 label jenis NG tidak kosong | Kandidat referensi defect; pengelompokan sebagian besar perlu review bisnis. |

Ekstraksi S1 menemukan masing-masing 20,281 / 10,995 / 3,695 / 6,732 blok part berisi. Ini jumlah hasil ekstraksi struktur, bukan jumlah produksi yang sudah dideduplikasi atau disetujui. Dimensi baris workbook mencakup sel kosong/berformat; gunakan data berisi dan asal data, bukan max_row saja.

Bukti konversi: S2 sheet 2!S2 mengambil timestamp INPUT melalui INDEX/INDIRECT dan key tahap antara; 2!Z2 memetakan label gabungan part terhadap DATABASE!K:K ke DATABASE!C:C; 2!AE2 mengambil customer dari DATABASE!G:G. Sheet 1!SE2 menjumlahkan rentang tahap antara terbatas SG2:SG101. Pengamatan ini mendukung usulan alur mentah -> dipecah/diperkaya -> digabungkan, tetapi tidak membuktikan hubungan langsung otomatis atau cakupan histori lengkap. Formula/cache tersimpan diperiksa tanpa penghitungan ulang.

Dashboard dapat menggunakan S3, versi Google Sheet, sumber campuran, atau dataset lain. Hanya konfigurasi sumber dan konfirmasi requester yang dapat memastikannya (Q04/Q17). Kemiripan nama file atau kolom tidak membuktikan hubungan tersebut.

## 2. Pemetaan formulir ke data

Nama field asli dipertahankan agar dapat dicocokkan dengan sumber; penjelasan penyimpanan diterjemahkan.

| Field formulir | Bukti | Usulan penyimpanan kanonis |
| --- | --- | --- |
| Working Date | S4/S5; S1 B; S3 B | working_date sebagai DATE; kebijakan zona waktu pelaporan disetujui requester |
| Working Shift | S1 C; S3 C | shift_id; normalisasi label ditinjau eksplisit |
| Inspector Name | S1 D; S3 D | inspector_user_id atau referensi inspector yang disetujui; actor_user_id terpisah |
| Inspection Type | S1 E; S3 E | inspection_type_id |
| Working Area | S1 F; S3 F | working_area_id dengan lingkup plant yang diizinkan |
| Method Checking | S1 berulang G/N/U...; S3 G | line.method_id |
| Part Number | S1 berulang H/O/V...; S2 DATABASE C/K; S3 H | line.part_variant_id beserta snapshot; part number kanonis sebagai teks |
| Total OK | S1 berulang I/P/W...; S3 N | line.initial_ok_qty; makna akhir memerlukan Q05 |
| Total NG | S1 berulang J/Q/X...; S3 O | line.initial_ng_qty |
| Total OK Instant Repair | S1 berulang K/R/Y...; S3 P | line.instant_repair_qty; hubungan dengan NG awal belum diselesaikan |
| Remarks | S1 berulang L/S/Z...; S3 Q | line.remarks opsional, teks biasa dengan panjang terbatas |
| Timestamp | S1 A; S3 A | timestamp sumber historis berbeda dari submitted_at TIMESTAMPTZ baru |
| Ada Tambahan? | S1 M/T/AA... | Kontrol UI Tambah part; jangan simpan Yes/No sebagai fakta bisnis |

Setiap blok berulang yang berisi harus dibaca menurut pemetaan kelompok header, bukan menganggap hanya blok pertama relevan. Pertahankan hash workbook sumber, sheet, baris, dan posisi blok/kolom untuk impor historis. Layout sheet berbeda sehingga pemetaan per sheet harus divalidasi sebelum commit.

## 3. Kandidat dropdown dan ambiguitas

Shift teramati: Day Shift, Night Shift, serta variasi kapitalisasi Day shift / Night shift pada data gabungan. Usulan kode kanonis DAY/NIGHT dengan label terjemahan bergantung pada Q07; jam batas shift belum diketahui.

Jenis inspeksi teramati: Initial Check at Internal KIIC; Initial Check at Supplier; Re-Check at Customer; Re-Check at Logistic. Metode teramati: 100% Check; Sampling Check; SME Check. Jangan mengembangkan singkatan SME atau mengubah maknanya tanpa konfirmasi.

Area kerja teramati mencakup KIIC Assembly 1st Floor; KIIC Assy and Bulb 2nd Floor; KIIC Injection Floor; KIIC Incoming Floor; KIIC Painting and Buffing Floor; KIIC Laser Scoring Floor; PT. MJI; PT. Frina; PT. Senopati; PT. MMKI. S1 juga memiliki KIIC Painting, Buffing & Bulb Floor. Label tersebut bisa merupakan nama historis atau area berbeda; semuanya kandidat, bukan daftar dropdown otoritatif yang lengkap.

Kolom A:M S2 DATABASE: NO.; CHECK AREA; PART NUMBER; MATERIAL DESCRIPTION; MODEL; PRODUCT TYPE; CUSTOMER; DELIVERY BY; SUPPLIER NAME; SUPPLIER NICK NAME; UNIQUE CODE; REDUDANCE PN; REDUDANCE UC. K adalah label tampilan gabungan, bukan bukti barcode yang dapat dibaca mesin. L/M merupakan indikator redundansi sumber, bukan primary key atau kuantitas yang diimpor sebagai inspeksi.

Sebanyak 505 nilai part number berbeda muncul lebih dari sekali. Part number saja bukan key varian unik. Bahkan CHECK AREA + PART NUMBER memiliki dua kombinasi duplikat: DCT + 8011C013XA dan LGC + 7211A481XA, dengan label model/deskripsi berbeda. Gunakan ID varian stabil dan keputusan konflik eksplisit; jangan deduplikasi dengan mengambil baris pertama. Kode area AS1/AS2/DCT/INC/INJ/LGC/PNT tidak otomatis setara dengan nama area UI atau lingkup izin.

Kolom alias barcode eksplisit belum diberikan. Minta hasil scan mentah, prefix, suffix, dan separator persis (Q11). Jangan menghapus nol depan, tanda baca, atau spasi bermakna. Entri barcode_folders existing mendukung media SOP dan bukan otomatis katalog inspeksi baru. Hubungan opsional harus ditinjau; pemilihan melalui scan tidak boleh mengharuskan folder video tersedia.

## 4. Pengamatan kualitas data

- S3 memiliki 1,693 baris dengan repair numerik melebihi NG numerik. Q05 harus menetapkan apakah ini pemulihan sah dari pelaporan sebelumnya, makna kategori, atau kandidat koreksi.
- Rentang tanggal kerja teramati S1 mencakup 2019-09-12 sampai 2028-08-03 pada Form Responses 1 dan tanggal 2016-07-14 pada Form Responses 2. Jangan diam-diam memperbaiki atau mengimpor tanggal di luar periode yang dimaksud.
- S1 Form Responses 1 memiliki 199 blok part berisi tanpa metode pemeriksaan. Beberapa blok juga memiliki kuantitas kosong/bukan angka (2/3/0/2 teramati pada empat sheet). Jangan mengganti kosong menjadi nol tanpa aturan yang disetujui.
- S3 01. Seperate Problem!A2:Q3 mengulangi konteks dan total inspeksi yang sama, sedangkan R:T berubah dari Dust 17 menjadi Scratch 10. Menjumlahkan N:P kedua baris menggandakan kuantitas inspeksi. Kuantitas defect juga dapat bertumpang tindih pada unit fisik sehingga total Pareto tidak otomatis merupakan unit NG unik.
- Manufacturer dan field delivery/supplier memiliki makna sumber berbeda. Nilai Manufactured By S3 yang kosong tidak boleh ditebak dari DELIVERY BY atau SUPPLIER NAME S2 tanpa Q21.

Jumlah tersebut adalah pengamatan read-only pada salinan yang diberikan. Angka tidak membuktikan kelengkapan, kebenaran, keunikan unit fisik, atau kesetaraan dashboard sepenuhnya. Statistik dan hash rinci berada pada source-analysis.json; tidak ada workbook disimpan atau dihitung ulang. Pembaca mengeluarkan peringatan ekstensi validasi data tidak didukung; tidak ada penulisan sehingga validasi asli tetap utuh.

## 5. Usulan entitas dan aturan agregasi

Gunakan kembali users dan referensi identitas yang diizinkan. Tambahkan entitas IRQ terisolasi: pilihan referensi, varian part, alias barcode opsional, batch, baris inspeksi, baris defect opsional, job/asal impor, dan peristiwa audit koreksi. Nama/tipe akhir ditetapkan pada desain teknis yang disetujui.

Batch menyimpan konteks bersama, pelaku, inspector, lingkup, waktu kirim, dan identitas operasi. Baris menyimpan ID stabil, varian/snapshot part, metode, kuantitas, serta keterangan. Baris defect mengacu ke satu baris inspeksi dan memuat jenis defect serta makna kuantitas yang disetujui. Koreksi tidak boleh menghapus peristiwa asli.

Total dashboard diagregasi sekali per baris inspeksi yang memenuhi syarat. Agregasi defect dilakukan terpisah sebelum join ke total baris, atau gunakan query independen. Jangan menggunakan DISTINCT pada kuantitas untuk menyamarkan join yang menggandakan: baris sah dengan nilai identik tetap harus dihitung. Selaraskan populasi re-check, impor, dan status batal/dikoreksi dengan filter yang disetujui.

## 6. Usulan impor historis

Pilih satu sumber fakta kanonis dan tanggal batas yang disetujui. Tampilkan preview hasil pemetaan dan konflik identitas. Pertahankan hash/lokasi sumber, tolak/karantina baris belum terselesaikan, dan rekonsiliasi total per sumber/periode/jenis terhadap kontrol yang disetujui. Gunakan batas keunikan asal data untuk proteksi impor ulang; file bernama berbeda yang tumpang tindih membutuhkan rekonsiliasi eksplisit, bukan deduplikasi hash file saja. Setujui apakah inspector/part historis yang tidak lengkap menjadi referensi arsip.

Tidak ada catatan historis, baris katalog, akun, atau perubahan database produksi yang diimpor selama perencanaan.
