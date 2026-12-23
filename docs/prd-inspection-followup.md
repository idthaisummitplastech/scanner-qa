# Permintaan pengganti dan tindak lanjut
Operator customer/vendor perlu mencatat kebutuhan pengganti tanpa salah memilih part. Super Admin dapat membantu. Targetnya setiap permintaan terkait tepat satu baris NG, menerima notifikasi ke SPV, Admin QC, dan Super Admin, dapat diedit dari Riwayat Input, serta memiliki approval yang mencatat nama approver.
- Jika B berisi NG (`Total NG > 0`), termasuk saat `Repair OK == Total NG`, saat operator customer/vendor atau Super Admin membuka C, part mengikuti B. Qty Pengganti minimal 1 dan boleh lebih besar dari Total NG. Jenis NG boleh kosong atau lebih dari satu.
- Jika kerusakan tidak dapat diperbaiki, saat disimpan sistem mencatat permintaan otomatis. Tanpa keputusan C, B tetap bisa disimpan.
- Permintaan pengganti masuk ke notifikasi lonceng dan tab Permintaan Pengganti di Riwayat Input bagi Supervisor, Admin QC, dan Super Admin. Persetujuan maupun penolakan (baik permintaan pengganti maupun pengajuan edit) wajib mencatat dan menampilkan nama approver beserta waktunya.
- Form C dapat diedit ulang dari Riwayat Input (Ajukan Ubah oleh operator vendor atau Edit Langsung oleh SPV, Admin QC, dan Super Admin).
- Jika satu area menangani beberapa part, saat operator menyimpan tindakan pertama, area tetap tersedia untuk part berikut. Detail menampilkan tindakan tersimpan, Form C beserta status & nama approver, riwayat approval edit, dan registrasi trouble.
Validasi akses di server, pertahankan draft dan data lama. Pencatatan permintaan tidak mencakup pengiriman fisik.
