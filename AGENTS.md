# System-QGate Project Memory & Engineering Rules

## Project
- Proyek lanjutan menggunakan TypeScript, React/Vite, Capacitor Android, Express, PostgreSQL (pg) dan npm di Windows.
- Instal dari root dengan `npm ci`, `npm --prefix client ci` dan `npm --prefix server ci`.
- Jalankan `npm run dev` untuk client dan server. Build keduanya dengan `npm run build`.
- Jalankan `npm test` untuk Vitest server. Integrasi membutuhkan basis data uji terpisah. Skrip test default client belum berisi tes.
- Jalankan `npm run lint` untuk kedua modul. Untuk typecheck jalankan `npx tsc --noEmit` di masing-masing direktori `client` dan `server`.

## Android APK In-Place Update Standard (Wajib)
- **Package / `applicationId`**: `com.qgate.inspection` (JANGAN pernah diubah).
- **Selalu naikkan `versionCode` (`+1`)** pada setiap build APK baru di `client/android/app/build.gradle` (saat ini: `versionCode 26`, `versionName "2.0.24"`), lalu sinkronkan dengan `server/apk-releases/release.json` dan `.github/workflows/build-android-apk.yml`.
- **Signing Keystore Konsisten**: Setiap build lokal/rilis berikutnya harus menggunakan signing key yang sama agar pengguna di HP Android & Honeywell EDA52 cukup **timpa install (update langsung)** tanpa harus uninstall terlebih dahulu (data URL server, draft inspeksi, antrean offline, dan sesi login tetap tersimpan).
  - Jangan mengganti jalur tanda tangan (`debug.keystore` vs `qgate-release.jks`) diam-diam tanpa memberi tahu pengguna terlebih dahulu, karena perubahan signature memaksa 1× uninstall.
  - Untuk rilis produksi permanen lintas mesin / GitHub Actions, gunakan 1 keystore permanen melalui `client/android/keystore.properties` (gitignored) dan GitHub Secrets (`QGATE_KEYSTORE_BASE64`, `QGATE_KEYSTORE_PASSWORD`, `QGATE_KEY_ALIAS`, `QGATE_KEY_PASSWORD`).
- **Honeywell EDA52 Native Scanner**: Pertahankan bridge native di `client/android/app/src/main/java/com/qgate/inspection/MainActivity.java` (izin `com.honeywell.decode.permission.DECODE`, AIDC `ACTION_CLAIM_SCANNER` / `ACTION_CONTROL_SCANNER` / `ACTION_RELEASE_SCANNER` ke `com.intermec.datacollectionservice`, `@JavascriptInterface window.QGateHoneywell`, BroadcastReceiver Honeywell Intent + `KeyEvent.ACTION_MULTIPLE` + izin runtime `CAMERA` + `setDecorFitsSystemWindows(true)`) serta penerima `inputMode="none"` di `InspectionForm.tsx` dan listener `qgate:hardware-scan`.

## Release & Branch Discipline
- Branch kerja aktif: `development` (backup tersimpan di `backup-development-20261210`; jangan sentuh `main` tanpa instruksi eksplisit).
- Setiap selesai menambah/mengubah menu atau fitur, selalu perbarui SOP Pengguna (`docs/qa/SOP-Pengguna-System-QGate.md`) dan regenerate PDF (`node server/scripts/generate-user-sop-pdf.mjs`).
- Setiap migrasi SQL baru wajib dicatat di `docs/prod-sql-migration-guide.md` dan `docs/merge-to-main-checklist.md`.
