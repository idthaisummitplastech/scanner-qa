# Panduan tool project

Versi 1.0 — 2 November 2026 — status: setup terverifikasi dengan keterbatasan yang dicatat di [QA](qa-report.md).

## Pembagian tanggung jawab

| Komponen | Versi | Status dan lokasi |
| --- | --- | --- |
| BMAD-METHOD | 6.12.4 stabil | Workflow utama project; `_bmad/`, 29 skill di `.agents/skills/bmad-*` |
| Superpowers | 7.0.1 | Lima skill pendukung global, digunakan secara eksplisit; `C:/Users/user/.codex/skills/` |
| GitHub Spec Kit | 1.2.5 stabil | CLI global tersedia dan referensi lokal; workflow project belum diinisialisasi |
| OpenSpec | 1.16.0 stabil | CLI global tersedia dan referensi lokal; workflow project belum diinisialisasi |
| Graphify | 0.9.100 dengan ekstra SQL | CLI global terisolasi dan skill project `.codex/skills/graphify/`; pendukung opsional |
| codebase-memory | Instalasi yang sudah tersedia | Tool utama untuk eksplorasi struktur dan hubungan kode |

Repo referensi berada di `C:/Users/user/.codex/reference-repos/`, bukan di Git project. Versi, commit, dan status indeks tersimpan di `registry.json` pada direktori tersebut. Status setup project juga dicatat di [setup-state.json](setup-state.json).

**Keterbatasan referensi Spec Kit:** checkout dan CLI sudah versi stabil 1.2.5, tetapi pembaruan graph referensinya dibatalkan setelah percobaan ekstraksi tidak selesai dan log mencatat crash parser. Graph `ref-spec-kit` masih berasal dari snapshot development sebelumnya. Baca sumber checkout stabil secara langsung; jangan mengandalkan graph lama sebagai bukti versi 1.2.5. Tiga graph referensi lainnya berstatus ready dengan cakupan fast yang terbatas.

Tidak semua workflow diaktifkan bersamaan. Persetujuan eksplisit PRD dan flow tetap wajib sebelum implementasi aplikasi. Dokumen IRQ di `docs/product/irq-reporting/` tetap draft v0.2; jawaban requester dan persetujuan implementasi belum diterima.

## Instalasi dan konfigurasi

BMAD dipasang dengan installer resmi `bmad-method@6.12.4`, modul `bmm`, integrasi `codex`, tanpa shims. Konfigurasi tim berada di `_bmad/custom/config.toml`; preferensi pribadi di `config.user.toml` diabaikan Git. Bahasa komunikasi adalah Bahasa Indonesia dan dokumen requester harus lengkap dalam EN serta ID. Lokasi planning dan implementasi diarahkan ke dokumentasi project yang sudah ada.

Superpowers dipasang dengan helper resmi Codex `skill-installer` dari tag `v7.0.1`. Hanya lima skill berikut yang dipasang: `systematic-debugging`, `test-driven-development`, `verification-before-completion`, `requesting-code-review`, dan `receiving-code-review`. Bootstrap lifecycle Superpowers tidak diaktifkan. Metadata kelimanya menetapkan `allow_implicit_invocation: false`; aturan project juga membatasi penggunaannya secara eksplisit.

Runtime `uv 0.13.6` terisolasi di `C:/Users/user/.codex/tools/bmad-python/Scripts/uv.exe`. Graphify dipasang dengan `uv tool install` menggunakan package resmi `graphifyy[sql]==0.9.100`. CLI ada di `C:/Users/user/.local/bin/graphify.exe`, environment di `C:/Users/user/AppData/Roaming/uv/tools/graphifyy`. Kedua direktori executable ditambahkan ke PATH pengguna; buka terminal baru untuk mewarisinya. Tidak ada dependency aplikasi yang ditambahkan.

Spec Kit tersedia melalui instalasi resmi `uv tool` dari `git+https://github.com/github/spec-kit.git@v1.2.5`, dengan executable `C:/Users/user/.local/bin/specify.exe`. OpenSpec tersedia melalui package npm global `@fission-ai/openspec@1.16.0` di `C:/laragon/bin/nodejs/node-v22/node_modules/@fission-ai/openspec`, dengan command `openspec.cmd`. Kedua CLI lulus pemeriksaan versi dan help. Keduanya disiapkan untuk penggunaan opsional; tidak ada `specify init`, `openspec init`, atau workflow project tambahan yang dijalankan.

Graphify yang dimaksud adalah [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify), dengan package PyPI `graphifyy` (dua huruf y). Integrasi project menggunakan `graphify install --project --platform codex`. Hook PreToolUse yang dibuat installer dihapus setelah dipastikan hanya berisi hook Graphify, dan instruksi upstream yang mewajibkan Graphify lebih dahulu disesuaikan dengan prioritas codebase-memory. Tidak ada watcher, server MCP tambahan, atau git hook Graphify yang diaktifkan. Mengulang installer dapat membuat ulang konfigurasi upstream; periksa kembali hook dan AGENTS.md setelah pembaruan.

## Penggunaan

- Orientasi BMAD: minta `$bmad-help`. Untuk melanjutkan PRD, gunakan `$bmad-prd` dengan menunjuk dokumen yang sudah ada; jangan membuat ulang scope tanpa kebutuhan.
- Setelah scope disetujui: pilih skill BMAD yang sesuai. Panggil helper Superpowers secara eksplisit jika diperlukan, misalnya `$systematic-debugging` atau `$verification-before-completion`.
- Spec Kit/OpenSpec: baca bagian referensi yang relevan saja. Inisialisasi workflow tambahan perlu instruksi tersendiri; jangan menjalankan beberapa lifecycle secara otomatis.
- Untuk struktur kode, gunakan skill `codebase-memory`, periksa identitas project, freshness dan coverage, lalu baca sumber pada area yang belum terindeks.
- Gunakan `$graphify` hanya jika Graphify memang dipilih untuk tugas tersebut. Perintah berikut membangun ulang graph kode lokal tanpa backend LLM:

```powershell
$env:GRAPHIFY_BACKEND = 'none'
graphify extract . --code-only --max-workers 2
graphify query 'PublicScanner' --budget 500
```

Jika PATH terminal lama belum diperbarui, gunakan path absolut CLI di atas. `.graphifyignore` membatasi ekstraksi ke kode yang relevan; `.gitignore` tetap dihormati. Jangan memakai `--no-gitignore`, mengaktifkan semantic extraction, atau memasukkan secrets, dependency, uploads, output build, maupun repo referensi.

Graph lokal terakhir memuat 85 file kode, 450 node dan 1.090 edge. Parser TSX melaporkan ekstraksi parsial di `client/src/pages/VideoManagement.tsx` sekitar baris 599; CSS/BAT dan dokumen tidak tercakup. Graph bukan bukti kebenaran atau kelengkapan kode. Hasil query penting tetap harus diverifikasi pada sumber.

## Melanjutkan pada chat berikutnya

Gunakan instruksi berikut:

> Baca aturan global, AGENTS.md project, docs/tooling/SETUP.id.md dan qa-report.md. BMAD stabil adalah workflow utama; Superpowers hanya helper eksplisit, Spec Kit/OpenSpec referensi, dan codebase-memory alat struktur utama. Baca PRD, flow, approval log serta QA IRQ yang sudah ada. Laporkan status dan keputusan yang masih terbuka. Jangan implementasi fitur sebelum persetujuan scope; jangan instal ulang tool yang sudah tersedia.

Discovery Codex sudah menemukan 29 skill BMAD, lima skill Superpowers, dan Graphify tanpa error. Jika sesi lama belum menampilkannya, mulai sesi baru sebelum mempertimbangkan instalasi ulang. Persiapan tool dan indexing tidak menjamin penghematan kuota atau bebas bug.

## Sumber resmi

[BMAD stabil](https://github.com/bmad-code-org/BMAD-METHOD/tree/V6.12), [instalasi BMAD](https://docs.bmad-method.org/start/install-bmad/), [Superpowers](https://github.com/obra/superpowers), [Spec Kit](https://github.com/github/spec-kit), [OpenSpec](https://github.com/Fission-AI/OpenSpec), [Graphify](https://github.com/Graphify-Labs/graphify), [uv](https://docs.astral.sh/uv/getting-started/installation/), dan [metadata skill Codex](https://learn.chatgpt.com/docs/build-skills).
