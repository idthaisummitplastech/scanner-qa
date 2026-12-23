# Alur inspeksi
```mermaid
flowchart LR
 B["Baris NG (walau Repair OK = NG)"] --> A{Vendor/Customer atau Super Admin}
 A -->|Ya| C["Form C: Keputusan + Qty Pengganti (boleh > NG)"]
 C -->|Ya atau tidak dapat diperbaiki| R["Permintaan Pengganti (Pending)"]
 R --> S[Simpan inspeksi]
 C -->|Tidak atau kosong| S
 A -->|Tidak| S
 S --> N["Notifikasi Lonceng: SPV, Admin QC, Super Admin"]
 S --> H[Riwayat Input]
 H --> E["Edit Form C / Qty (Ajukan Ubah atau Edit Langsung)"]
 E --> P["Approval SPV / Admin QC / Super Admin (Catat Nama Approver)"]
 N --> P
 H --> T[Temp. Action per part di area yang sama]
 H --> G[Trouble Registration]
 T --> D[Detail]
 G --> D
 P --> D
```
Satu batch memiliki banyak baris dan banyak tindakan. API simpan menerima replacement opsional per baris (termasuk Qty Pengganti yang boleh lebih besar dari Total NG, serta tetap aktif walau Repair OK sama dengan Total NG). Server menghitung status permintaan, mengirim notifikasi ke SPV, Admin QC, dan Super Admin, serta mencatat nama approver pada setiap persetujuan/penolakan. API detail membaca tindakan berdasarkan batch_id, tanpa mencocokkan area saja.
