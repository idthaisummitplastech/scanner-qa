# Deployment System-QGate di Belakang IIS (Reverse Proxy)

Dokumen ini berisi checklist dan konfigurasi untuk menjalankan System-QGate
di belakang Microsoft IIS sebagai reverse proxy.

---

## Arsitektur

```
┌──────────────────────┐       ┌────────────────────────────┐
│   Client Browser     │       │    Server Windows          │
│   (PC Operator LAN)  │       │                            │
│                      │  HTTP │  ┌──────────────────────┐  │
│  http://192.168.X.XX ├──────►│  │  IIS (port 3010)     │  │
│        :3010         │       │  │  ARR + URL Rewrite   │  │
│                      │       │  └──────┬───────────────┘  │
└──────────────────────┘       │         │ reverse proxy    │
                               │         ▼                  │
                               │  ┌──────────────────────┐  │
                               │  │ Node.js (port 5001)  │  │
                               │  │ Express + PostgreSQL │  │
                               │  └──────────────────────┘  │
                               └────────────────────────────┘
```

- **IIS** mendengarkan di port **3010** (bisa disesuaikan).
- **Node.js** mendengarkan di port **5001** (hanya localhost).
- Protokol: **HTTP saja** (HSTS TIDAK diaktifkan).

---

## Prasyarat

1. **Windows Server** atau Windows 10/11 Pro dengan fitur IIS diaktifkan.
2. **Node.js** v18+ terinstal.
3. **PostgreSQL** terinstal dan database `system_qgate` sudah dibuat.
4. **IIS Modules:**
   - [Application Request Routing (ARR)](https://www.iis.net/downloads/microsoft/application-request-routing)
   - [URL Rewrite](https://www.iis.net/downloads/microsoft/url-rewrite)

---

## Checklist Konfigurasi

### 1. Site IIS (Port 3010)

- Buat site baru di IIS Manager, binding ke port **3010** (semua IP atau IP LAN spesifik).
- Physical path: arahkan ke folder `client/dist` (hasil build frontend).
- **Atau**, jika Node melayani static files juga, arahkan ke folder kosong dan
  biarkan semua request diteruskan ke Node.

### 2. ARR / URL Rewrite → Reverse Proxy ke Node

Buat rule URL Rewrite di site IIS:

```xml
<system.webServer>
  <rewrite>
    <rules>
      <rule name="ReverseProxy" stopProcessing="true">
        <match url="(.*)" />
        <action type="Rewrite" url="http://localhost:5001/{R:1}" />
        <serverVariables>
          <set name="HTTP_X_FORWARDED_FOR" value="{REMOTE_ADDR}" />
          <set name="HTTP_X_FORWARDED_HOST" value="{HTTP_HOST}" />
          <set name="HTTP_X_FORWARDED_PROTO" value="http" />
        </serverVariables>
      </rule>
    </rules>
  </rewrite>
</system.webServer>
```

> **Penting:** Pastikan `X-Forwarded-For` diisi dengan `{REMOTE_ADDR}` (IP klien asli).

### 3. Response Buffering

Matikan response buffering agar streaming video dan Range request (HTTP 206)
tidak tersendat:

- Di ARR Proxy settings: **uncheck** "Enable Disk Cache" dan "Buffer Response".
- Atau via `web.config`:
  ```xml
  <proxy enabled="true" reverseRewriteHostInResponseHeaders="false"
         timeout="00:05:00" responseBufferLimit="0" />
  ```

### 4. Upload Size Limit

Naikkan batas ukuran upload sesuai kebutuhan video:

```xml
<system.webServer>
  <security>
    <requestFiltering>
      <!-- 500 MB dalam bytes -->
      <requestLimits maxAllowedContentLength="524288000" />
    </requestFiltering>
  </security>
</system.webServer>
```

Dan di `system.web`:
```xml
<system.web>
  <httpRuntime maxRequestLength="512000" /> <!-- KB -->
</system.web>
```

### 5. Proxy Timeout

Pastikan timeout proxy cukup panjang untuk upload video besar:

```xml
<proxy timeout="00:05:00" />
```

### 6. Variabel Lingkungan (`server/.env`)

```env
PORT=5001
DATABASE_URL=postgresql://user:password@localhost:5432/system_qgate
JWT_SECRET=<string-acak-minimal-32-karakter>
STREAM_SECRET=<string-acak-berbeda-dari-jwt-secret>
UPLOAD_DIR=./uploads
CORS_ORIGIN=http://192.168.X.XX:3010
TRUST_PROXY=1
```

> **TRUST_PROXY=1** — Satu hop (IIS). Express akan membaca IP klien dari
> header `X-Forwarded-For` yang disisipkan oleh IIS.

### 7. Node.js sebagai Windows Service

Gunakan [PM2](https://pm2.keymetrics.io/) atau [NSSM](https://nssm.cc/):

**PM2:**
```powershell
npm install -g pm2
pm2 start server/dist/index.js --name system-qgate
pm2 save
pm2-startup install   # (atau gunakan pm2-windows-startup)
```

**NSSM:**
```powershell
nssm install SystemQGate "C:\Program Files\nodejs\node.exe" "D:\path\to\server\dist\index.js"
nssm set SystemQGate AppDirectory "D:\path\to\scanner-quality"
nssm set SystemQGate AppEnvironmentExtra "NODE_ENV=production"
nssm start SystemQGate
```

### 8. Firewall: Blok Port 5001 dari LAN

Port Node (5001) **TIDAK BOLEH** diakses dari PC lain di jaringan.
Hanya IIS (di localhost) yang boleh mengaksesnya.

```powershell
# Blok inbound port 5001 dari semua sumber kecuali localhost
New-NetFirewallRule -DisplayName "Block Node 5001 from LAN" `
  -Direction Inbound -Protocol TCP -LocalPort 5001 `
  -RemoteAddress Any -Action Block

# Izinkan dari localhost saja
New-NetFirewallRule -DisplayName "Allow Node 5001 localhost" `
  -Direction Inbound -Protocol TCP -LocalPort 5001 `
  -RemoteAddress 127.0.0.1 -Action Allow
```

### 9. HTTP Saja (Tidak Ada HSTS)

Karena environment ini menggunakan HTTP saja (bukan HTTPS), **HSTS tidak
diaktifkan**. Helmet di Express sudah dikonfigurasi tanpa HSTS.

### 10. Vite Dev Server

**Vite dev server TIDAK BOLEH berjalan di server produksi.** Pastikan hanya
`node dist/index.js` yang dijalankan. Frontend disajikan dari folder
`client/dist` (hasil `npm run build`).

---

## Verifikasi Pasca-Deploy

Jalankan tes berikut dari **PC lain di LAN** (bukan server):

### 1. Port 5001 Tertutup dari LAN

```powershell
Test-NetConnection -ComputerName 192.168.X.XX -Port 5001
# Hasil: TcpTestSucceeded : False  ✓
```

### 2. Port 3010 Terbuka dari LAN

```powershell
Test-NetConnection -ComputerName 192.168.X.XX -Port 3010
# Hasil: TcpTestSucceeded : True  ✓
```

### 3. Aplikasi Berfungsi via IIS

```powershell
# Dari browser PC operator:
# http://192.168.X.XX:3010         → Halaman login
# http://192.168.X.XX:3010/api/health  → {"status":"online",...}
```

### 4. IP Klien Terdeteksi dengan Benar

Setelah login dan melakukan scan, periksa di log/dashboard bahwa IP yang
tercatat adalah IP PC operator (misal `192.168.1.50`), **bukan** `127.0.0.1`
atau `::1`.

### 5. Upload dan Streaming Video

- Upload video (mp4/webm) melalui admin panel → berhasil.
- Scan barcode di workstation → video SOP tampil dan berputar.
- Coba akses langsung `/uploads/...` → 404 Not Found.
- Stream tanpa token → 403 Forbidden.

---

## Troubleshooting

| Masalah | Kemungkinan Penyebab | Solusi |
|---------|---------------------|--------|
| 502 Bad Gateway | Node belum jalan di port 5001 | Cek service PM2/NSSM |
| Upload gagal (413) | IIS `maxAllowedContentLength` terlalu kecil | Naikkan limit di `web.config` |
| Semua IP tercatat `127.0.0.1` | `TRUST_PROXY` belum di-set | Set `TRUST_PROXY=1` di `.env` |
| Video buffering / timeout | Response buffering aktif di ARR | Matikan buffer, naikkan timeout |
| Rate limit 429 semua workstation | `TRUST_PROXY` mati, semua IP = proxy IP | Set `TRUST_PROXY=1` |
