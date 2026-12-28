import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  svgSystemArchitecture,
  svgUserOperationalFlow,
  svgQGateChainFlow,
  svgErdRbacMasterChain,
  svgErdInspectionTransactions,
  svgErdQualityAndGovernance,
  svgDataFlowAndStateMachine,
} from './prd-diagrams-svg.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const DIAGRAMS_DIR = path.join(DOCS_DIR, 'diagrams');
const QA_IMAGES_DIR = path.join(DOCS_DIR, 'qa', 'images');
const TMP_DIR = path.join(REPO_ROOT, '.tmp-prd-deck');

fs.mkdirSync(DIAGRAMS_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

function findBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Chrome or Edge executable not found.');
}

function imgDataUri(filename) {
  const abs = path.join(QA_IMAGES_DIR, filename);
  if (!fs.existsSync(abs)) return '';
  const buf = fs.readFileSync(abs);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

const SHARED_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1280px;
    background: #eef2f6;
    color: #0f172a;
    font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  @page { size: 1280px 720px; margin: 0; }
  .slide {
    width: 1280px;
    height: 720px;
    position: relative;
    overflow: hidden;
    background: #f8fafc;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    break-after: page;
  }
  .slide:last-child { page-break-after: auto; break-after: auto; }
  .slide-header {
    height: 76px;
    padding: 0 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1.5px solid #e2e8f0;
    background: #ffffff;
    flex-shrink: 0;
  }
  .slide-kicker {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.1px;
    text-transform: uppercase;
    color: #0f766e;
    margin-bottom: 3px;
  }
  .slide-title {
    font-size: 22px;
    font-weight: 800;
    color: #0f172a;
    letter-spacing: -0.3px;
  }
  .slide-badge {
    font-size: 11px;
    font-weight: 700;
    padding: 6px 12px;
    border-radius: 999px;
    background: #f0fdfa;
    color: #0f766e;
    border: 1px solid #99f6e4;
  }
  .slide-body {
    flex: 1;
    padding: 20px 40px 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow: hidden;
  }
  .slide-footer {
    height: 36px;
    padding: 0 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: #64748b;
    border-top: 1px solid #e2e8f0;
    background: #ffffff;
    flex-shrink: 0;
  }
  .card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    padding: 15px 18px;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
  }
  .card-teal { border-left: 4px solid #0f766e; }
  .card-indigo { border-left: 4px solid #4f46e5; }
  .card-amber { border-left: 4px solid #d97706; }
  .card-rose { border-left: 4px solid #e11d48; }
  .card-emerald { border-left: 4px solid #059669; }
  .card h3 {
    font-size: 13.5px;
    font-weight: 800;
    color: #0f172a;
    margin-bottom: 6px;
  }
  .card p, .card li {
    font-size: 12px;
    line-height: 1.48;
    color: #334155;
  }
  .card ul { padding-left: 16px; display: flex; flex-direction: column; gap: 4px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .grid-5 { display: grid; grid-template-columns: repeat(5, 1fr); gap: 11px; }
  table.data-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.4px;
    background: #ffffff;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid #cbd5e1;
  }
  table.data-table th {
    background: #0f172a;
    color: #ffffff;
    text-align: left;
    padding: 8px 10px;
    font-weight: 700;
    font-size: 11px;
  }
  table.data-table td {
    padding: 7px 10px;
    border-top: 1px solid #e2e8f0;
    color: #1e293b;
    vertical-align: top;
    line-height: 1.4;
  }
  table.data-table tr:nth-child(even) td { background: #f8fafc; }
  .pill {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 6px;
    font-size: 10px;
    font-weight: 700;
  }
  .pill-teal { background: #ccfbf1; color: #115e59; }
  .pill-indigo { background: #e0e7ff; color: #3730a3; }
  .pill-amber { background: #fef3c7; color: #92400e; }
  .pill-rose { background: #ffe4e6; color: #be123c; }
  .pill-slate { background: #e2e8f0; color: #334155; }
  .kpi-num { font-size: 28px; font-weight: 900; color: #0f766e; font-variant-numeric: tabular-nums; line-height: 1.1; }
  .kpi-lbl { font-size: 11px; font-weight: 700; color: #475569; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.4px; }
  .diagram-frame {
    flex: 1;
    width: 100%;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    padding: 8px;
  }
  .diagram-frame svg {
    width: 100%;
    height: 100%;
    max-height: 556px;
  }
  .screen-card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 3px 10px rgba(15,23,42,0.06);
  }
  .screen-img-wrap {
    height: 215px;
    background: #0f172a;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    border-bottom: 1px solid #e2e8f0;
  }
  .screen-img-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
  }
  .screen-meta { padding: 9px 12px; }
  .screen-meta h4 { font-size: 12.5px; font-weight: 800; color: #0f172a; }
  .screen-meta p { font-size: 11px; color: #475569; margin-top: 2px; line-height: 1.35; }
  code {
    font-family: Consolas, monospace;
    font-size: 10.5px;
    background: #f1f5f9;
    padding: 1px 5px;
    border-radius: 4px;
    color: #0f766e;
  }
`;

function wrapSlide(num, total, kicker, title, badge, bodyHtml) {
  const numStr = String(num).padStart(2, '0');
  const totStr = String(total).padStart(2, '0');
  return `
  <section class="slide">
    <header class="slide-header">
      <div>
        <div class="slide-kicker">${kicker}</div>
        <h1 class="slide-title">${title}</h1>
      </div>
      <div class="slide-badge">${badge}</div>
    </header>
    <div class="slide-body">${bodyHtml}</div>
    <footer class="slide-footer">
      <span>System-QGate v2.0.28 · Product Requirements Document (PRD), System Flow &amp; Database Architecture</span>
      <span style="font-weight:700;color:#0f172a;">Slide ${numStr} / ${totStr}</span>
    </footer>
  </section>`;
}

const TOTAL_SLIDES = 14;

const slides = [
  // SLIDE 1: COVER
  `
  <section class="slide" style="background: linear-gradient(135deg, #091120 0%, #0f172a 55%, #0d3b38 100%); color: #ffffff; justify-content: space-between; padding: 54px 64px;">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <div style="display:flex; align-items:center; gap:14px;">
        <div style="width:48px;height:48px;border-radius:14px;background:linear-gradient(145deg,#14b8a6,#0f766e);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;box-shadow:0 8px 20px rgba(20,184,166,0.35);">QG</div>
        <div>
          <div style="font-size:18px;font-weight:800;letter-spacing:0.3px;">SYSTEM-QGATE</div>
          <div style="font-size:12px;color:#94a3b8;">Quality Gate Inspection · Video SOP · Q-Gate Chain Analytics</div>
        </div>
      </div>
      <div style="padding:8px 16px;border-radius:999px;background:rgba(20,184,166,0.16);border:1px solid rgba(45,212,191,0.45);font-size:12px;font-weight:700;color:#5eead4;">
        Versi 2.0.28 · APK Build 30 · Migrasi DB 001–023
      </div>
    </div>

    <div style="max-width: 960px;">
      <div style="font-size:13px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#2dd4bf;margin-bottom:14px;">
        DOKUMENTASI PRODUK, ALUR OPERASIONAL &amp; ARSITEKTUR DATABASE
      </div>
      <h1 style="font-size:48px;font-weight:900;line-height:1.12;letter-spacing:-0.8px;margin-bottom:20px;">
        PRD, System Flow &amp; PostgreSQL<br/>Database Architecture
      </h1>
      <p style="font-size:17px;line-height:1.6;color:#cbd5e1;max-width:820px;">
        Cetak biru menyeluruh platform kualitas multi-plant (<strong style="color:#fff;">KIIC Karawang, GIIC Cikarang &amp; Customer</strong>) mencakup Web/PWA, APK Android Honeywell EDA52, Q-Gate Chain Analytics, Laporan Scrap, Approval Pengganti, Trouble 4M, CARS, hingga ERD lengkap 51 tabel PostgreSQL.
      </p>
    </div>

    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:14px;">
      <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:12px;padding:14px 16px;">
        <div style="font-size:26px;font-weight:900;color:#2dd4bf;">51</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">Tabel PostgreSQL Aktif</div>
      </div>
      <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:12px;padding:14px 16px;">
        <div style="font-size:26px;font-weight:900;color:#818cf8;">86</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">Relasi Foreign Key</div>
      </div>
      <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:12px;padding:14px 16px;">
        <div style="font-size:26px;font-weight:900;color:#fbbf24;">164</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">Database Indexes</div>
      </div>
      <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:12px;padding:14px 16px;">
        <div style="font-size:26px;font-weight:900;color:#34d399;">6 Role</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">Matriks CRUD + Export</div>
      </div>
      <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:12px;padding:14px 16px;">
        <div style="font-size:26px;font-weight:900;color:#fb7185;">3 Plant</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">KIIC · GIIC · Customer</div>
      </div>
    </div>
  </section>
  `,

  // SLIDE 2: PRD PROBLEM & GOALS
  wrapSlide(
    2,
    TOTAL_SLIDES,
    'PRD · Bagian 1 & 2',
    'Latar Belakang Masalah, Tujuan Produk & Metrik Sukses',
    'Product Requirements',
    `
    <div class="grid-2" style="flex:1;">
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card card-rose">
          <h3>5 Masalah Operasional yang Diselesaikan</h3>
          <ul>
            <li><strong>Input Inspeksi &amp; Scrap Terpisah:</strong> Pencatatan manual/Excel rawan salah ketik, terlambat direkap, dan sulit diaudit.</li>
            <li><strong>Buta Terhadap Asal Cacat (True Origin) &amp; Escape:</strong> Sistem lama hanya mencatat lokasi temuan, bukan area asal cacat (mis. NG Injection lolos ke Painting/Customer) dan rawan double-counting rework.</li>
            <li><strong>Risiko Salah Plant &amp; Area Kerja:</strong> Tanpa kunci GPS + barcode Location, operator KIIC/GIIC berisiko menginput ke plant/part yang keliru.</li>
            <li><strong>Respon Masalah Lambat:</strong> NG berulang (>= 2x/hari), permintaan part pengganti + surat jalan, Trouble 4M, dan CARS belum tersambung real-time.</li>
            <li><strong>Kendala Lapangan &amp; Wi-Fi:</strong> Perlu mode offline antrean otomatis, laser native Honeywell EDA52, dan update APK tanpa uninstall.</li>
          </ul>
        </div>
        <div class="card card-teal">
          <h3>Nilai Utama Produk (Value Proposition)</h3>
          <p>Menyatukan <strong>Scanner Video SOP</strong>, <strong>Input Inspeksi Harian</strong>, <strong>Q-Gate Chain Analytics (RTY/Scrap/PPM)</strong>, <strong>Laporan Scrap</strong>, <strong>Pengganti + 5 Surat Jalan</strong>, dan <strong>Trouble 4M/CARS</strong> dalam 1 sistem real-time yang tahan offline dan aman concurrency.</p>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:12px;">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:28%;">Tujuan Produk</th>
              <th>Metrik Sukses Terukur (Target KPI)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Digitalisasi Input Harian</strong></td>
              <td>&gt;= 95% batch masuk via form live Web/APK dengan <strong>0 data hilang</strong> saat Wi-Fi putus (antrean offline + UUID idempoten).</td>
            </tr>
            <tr>
              <td><strong>Akurasi Q-Gate Chain</strong></td>
              <td>100% template alur menghasilkan 6 metrik otomatis: <strong>Detection NG, True Origin, Escape, RTY, Final Scrap NG &amp; Customer PPM</strong>.</td>
            </tr>
            <tr>
              <td><strong>Zero Salah Plant/Area</strong></td>
              <td>100% Operator terkunci di plant penempatan (<code>KIIC/GIIC/CUSTOMER</code>) + validasi GPS &amp; wajib scan barcode Location.</td>
            </tr>
            <tr>
              <td><strong>Respon Masalah Cepat</strong></td>
              <td>Notifikasi real-time <strong>Re-Occurrence &gt;= 2x/hari</strong>, approval edit &amp; pengganti tercatat nama approver, plus maks. 5 Surat Jalan.</td>
            </tr>
            <tr>
              <td><strong>Keandalan &amp; Skala</strong></td>
              <td>Respon API &lt; 250 ms, <strong>0 DB lock berkepanjangan</strong> (pool + <code>lock_timeout</code> + retry deadlock + 164 index), update APK 100% in-place.</td>
            </tr>
          </tbody>
        </table>
        <div class="grid-3">
          <div class="card" style="text-align:center;padding:12px;">
            <div class="kpi-num">0%</div>
            <div class="kpi-lbl">Data Hilang Offline</div>
          </div>
          <div class="card" style="text-align:center;padding:12px;">
            <div class="kpi-num" style="color:#4f46e5;">6 KPI</div>
            <div class="kpi-lbl">Q-Gate Chain Otomatis</div>
          </div>
          <div class="card" style="text-align:center;padding:12px;">
            <div class="kpi-num" style="color:#059669;">100%</div>
            <div class="kpi-lbl">APK In-Place Update</div>
          </div>
        </div>
      </div>
    </div>
    `
  ),

  // SLIDE 3: PERSONA & RBAC MATRIX
  wrapSlide(
    3,
    TOTAL_SLIDES,
    'PRD · Bagian 3',
    'Persona Pengguna, Matriks Role (CRUD + Export) & Kunci Plant',
    'RBAC & Security',
    `
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:13%;">Peran (Role)</th>
          <th style="width:29%;">Menu &amp; Modul Utama</th>
          <th style="width:32%;">Hak Khusus &amp; Aturan Operasional</th>
          <th style="width:26%;">Kunci Plant &amp; Batasan</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="pill pill-teal">Operator</span></td>
          <td>Scanner Mode, Input Inspeksi, Riwayat Pribadi, Laporan Scrap (pribadi)</td>
          <td>Scan barcode Location wajib; input OK/NG, Origin Area, Disposisi, Checklist Pengganti &amp; 3 foto; edit scrap &amp; ajukan edit inspeksi &lt;= 24 jam.</td>
          <td>Terkunci ketat per Plant (<code>KIIC/GIIC/CUST</code>) + GPS; tanggal Scrap terkunci hari ini; blokir 403 di Q-Gate Chain.</td>
        </tr>
        <tr>
          <td><span class="pill pill-indigo">Leader</span></td>
          <td>Semua menu Operator + Trouble Registration, Laporan Scrap penuh, Alur Q-Gate Chain, Dashboard</td>
          <td>Pilih Location manual; tandai &amp; kelola Trouble 4M; adjust tanggal Laporan Scrap; susun drag-and-drop Q-Gate Chain sesuai matriks role.</td>
          <td>Scope area sesuai pengaturan role; dapat melihat riwayat &amp; scrap tim.</td>
        </tr>
        <tr>
          <td><span class="pill pill-amber">Supervisor</span></td>
          <td>Operasional + Approval Edit &amp; Pengganti + Re-Occurrence + Temp Action + CARS + Alur Q-Gate Chain</td>
          <td>Notifikasi lonceng Re-Occurrence &amp; pengganti; approve + edit qty kirim (nama approver tercatat) + update Status Kirim &amp; upload maks. 5 Surat Jalan.</td>
          <td>Dapat berganti workspace pantau <strong>KIIC &lt;-&gt; GIIC</strong> dari Sidebar &amp; Navbar.</td>
        </tr>
        <tr>
          <td><span class="pill pill-amber">Admin QC</span></td>
          <td>Data Master (KIIC/GIIC), Alur Q-Gate Chain, Cetak Barcode A4, User Management, Import Excel, Approval, CARS</td>
          <td>Kelola Part (+ Filter Model), Salin Master antar Plant anti-duplikat, kelola User &amp; penempatan, CARS Template Builder, Approval &amp; 5 Surat Jalan.</td>
          <td>Memiliki <code>user.manage</code> &amp; <code>inspection.approve</code>, <strong>tanpa</strong> akses <code>role.manage</code>.</td>
        </tr>
        <tr>
          <td><span class="pill pill-slate">GM</span></td>
          <td>Dashboard Inspeksi, Alur Q-Gate Chain, Laporan Scrap</td>
          <td>Pemantauan eksekutif KPI, Q-Gate Chain Analytics (RTY, Final Scrap, Escape, PPM), Repeat NG &amp; tren Scrap lintas plant.</td>
          <td>Tampilan ringkas manajemen; hak aksi mengikuti matriks Super Admin.</td>
        </tr>
        <tr>
          <td><span class="pill pill-rose">Super Admin</span></td>
          <td>Seluruh Menu + Manajemen Role (CRUD+Export), Audit Log, Monitor User Aktif, API Studio, Server/APK Config, SOP</td>
          <td>Atur matriks <code>C | R | U | D | Export</code> tiap role (termasuk grup <code>scrap</code> &amp; <code>qgate_chain</code>), kelola API Keys, ganti URL APK, unduh SOP PDF.</td>
          <td>Dilindungi trigger DB <code>qgate_last_access_admin</code> (tidak bisa dihapus jika terakhir).</td>
        </tr>
      </tbody>
    </table>
    <div class="grid-3" style="margin-top:4px;">
      <div class="card card-teal" style="padding:11px 14px;">
        <h3>Penguncian Plant + GPS</h3>
        <p>Operator KIIC otomatis ditolak bila GPS/Location terdeteksi di GIIC (dan sebaliknya). Pengecualian khusus akun penempatan <strong>Customer/Supplier</strong>.</p>
      </div>
      <div class="card card-indigo" style="padding:11px 14px;">
        <h3>Matriks CRUD + Export Dinamis</h3>
        <p>Di halaman <code>/roles</code>, Super Admin bisa menyalakan/mematikan hak <code>Create</code>, <code>Read</code>, <code>Update</code>, <code>Delete</code>, dan <code>Export</code> per modul dengan preset 1-klik.</p>
      </div>
      <div class="card card-amber" style="padding:11px 14px;">
        <h3>Jejak Approver &amp; Audit Penuh</h3>
        <p>Setiap approval edit, approval pengganti, perubahan master, dan perubahan role mencatat user pelaku &amp; snapshot JSONB ke <code>audit_logs</code>.</p>
      </div>
    </div>
    `
  ),

  // SLIDE 4: SCOPE, USER STORIES & NFR
  wrapSlide(
    4,
    TOTAL_SLIDES,
    'PRD · Bagian 4, 5 & 6',
    'Scope Modul Produk, Non-Goals & Kebutuhan Non-Fungsional',
    'Scope & NFR',
    `
    <div class="grid-3" style="flex:1;">
      <div class="card card-teal" style="display:flex;flex-direction:column;gap:8px;">
        <h3>In-Scope: Operasional &amp; Analitik</h3>
        <ul>
          <li><strong>Scanner &amp; Video SOP:</strong> Putar video kerja otomatis saat barcode Part dipindai; folder video otomatis dibuat saat tambah Part tanpa menimpa video lama.</li>
          <li><strong>Input Inspeksi Harian:</strong> Shift WIB otomatis (08:00–07:59), SME Check, Origin Area auto-suggest, Disposisi NG, First-Pass/Lot, 3 foto/NG, &amp; mode offline.</li>
          <li><strong>Pengganti &amp; 5 Surat Jalan:</strong> Checklist langsung per Jenis NG + Qty, Approval SPV/Admin QC, status Belum/Sudah Dikirim, upload 5 PDF/foto SJ.</li>
          <li><strong>Q-Gate Chain Analytics:</strong> Drag-and-drop Alur Area (paralel), Assign Part (filter Model), RTY, Final Scrap, Escape, Customer PPM &amp; Cross-Tab.</li>
          <li><strong>Laporan Scrap:</strong> SearchableSelect Part + Area Asal opsional, kunci tanggal hari ini &amp; edit 24h bagi Operator, CRUD+Export bagi non-Operator.</li>
        </ul>
      </div>

      <div class="card card-indigo" style="display:flex;flex-direction:column;gap:8px;">
        <h3>In-Scope: Quality Action &amp; Admin</h3>
        <ul>
          <li><strong>Re-Occurrence &amp; Temp Action:</strong> Alert lonceng otomatis &gt;= 2x/hari + Temporary Action multi-part dengan SearchableSelect.</li>
          <li><strong>Trouble 4M &amp; CARS Builder:</strong> 4M Analysis, Containment +24H, CARS Return +3D, Yokotenkai, Effectiveness 3 Bulan, Drag &amp; Drop Template CARS/Shorting + PDF.</li>
          <li><strong>Data Master &amp; Barcode A4:</strong> 7 tab master + <strong>Filter Model searchable</strong>, salin antar plant anti-duplikat, cetak label 1D + QR Code A4.</li>
          <li><strong>Administrasi &amp; Integrasi:</strong> Manajemen Role CRUD+Export, User Placement Drag-and-Drop, Monitor User Aktif, API Studio Read-Only, Server/APK Config, Portal SOP PDF.</li>
        </ul>
      </div>

      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card card-amber">
          <h3>Kebutuhan Non-Fungsional (NFR)</h3>
          <ul>
            <li><strong>Keamanan:</strong> JWT + bcrypt + TOTP MFA, Helmet, Rate Limit, Signed Photo URL, SQL Read-Only di API Studio.</li>
            <li><strong>Anti-Lock Concurrency:</strong> Pool PostgreSQL + <code>lock_timeout</code> + <code>statement_timeout</code> + auto retry deadlock <code>40P01</code> + 4 composite index (<code>021</code>).</li>
            <li><strong>Android APK Standard:</strong> <code>com.qgate.inspection</code> tetap, <code>versionCode 30</code>, keystore SHA-256 konsisten (update in-place tanpa uninstall), native Honeywell AIDC.</li>
            <li><strong>PWA &amp; UX:</strong> Banner update Service Worker otomatis, sidebar solid ber kontras tinggi, Mode Terang &amp; Gelap.</li>
          </ul>
        </div>
        <div class="card card-rose">
          <h3>Non-Goals (Batas Ruang Lingkup)</h3>
          <ul>
            <li>Tidak melakukan write-back otomatis ke ERP/SAP (integrasi pihak ketiga melalui <strong>API Studio Read-Only</strong>).</li>
            <li>Tidak mengelola akuntansi biaya scrap, MRP/inventori gudang, atau payroll.</li>
            <li>Tidak mengizinkan ubah URL server APK sebelum login.</li>
          </ul>
        </div>
      </div>
    </div>
    `
  ),

  // SLIDE 5: SYSTEM ARCHITECTURE DIAGRAM
  wrapSlide(
    5,
    TOTAL_SLIDES,
    'Arsitektur Sistem · Diagram 1',
    'Arsitektur End-to-End System-QGate (Web, APK Honeywell, Express 5 & PostgreSQL)',
    'System Architecture',
    `<div class="diagram-frame">${svgSystemArchitecture()}</div>`
  ),

  // SLIDE 6: USER OPERATIONAL FLOW DIAGRAM
  wrapSlide(
    6,
    TOTAL_SLIDES,
    'Alur Operasional · Diagram 2',
    'User Flow End-to-End Lintas Peran (Operator -> Leader -> SPV/Admin QC -> GM)',
    'Operational Swimlane',
    `<div class="diagram-frame">${svgUserOperationalFlow()}</div>`
  ),

  // SLIDE 7: LIVE UI SCREENSHOT GALLERY
  wrapSlide(
    7,
    TOTAL_SLIDES,
    'Tampilan Antarmuka Aktual',
    'Cuplikan Layar Operasional Utama System-QGate (Web, PWA & APK)',
    'Actual UI Screens',
    `
    <div class="grid-2" style="flex:1;gap:14px;">
      <div class="screen-card">
        <div class="screen-img-wrap">
          <img src="${imgDataUri('03-input-inspeksi-location-part.png')}" alt="Input Inspeksi"/>
        </div>
        <div class="screen-meta">
          <h4>1. Input Inspeksi: Scan Location, Area Otomatis &amp; Part Number</h4>
          <p>Operator scan barcode Location (Honeywell EDA52 / Kamera), Area Kerja &amp; daftar Part otomatis tersaring sesuai Plant aktif.</p>
        </div>
      </div>
      <div class="screen-card">
        <div class="screen-img-wrap">
          <img src="${imgDataUri('04-input-inspeksi-detail-ng-foto.png')}" alt="Detail NG & Foto"/>
        </div>
        <div class="screen-meta">
          <h4>2. Detail Jenis NG, Area Asal (Origin), Disposisi, Pengganti &amp; 3 Foto</h4>
          <p>Auto-suggest Area Asal per Jenis NG, checklist pengganti langsung per defect + Qty, dan kompresi otomatis maks. 3 foto (&lt;= 1 MB).</p>
        </div>
      </div>
      <div class="screen-card">
        <div class="screen-img-wrap">
          <img src="${imgDataUri('07-dashboard-repeat-ng.png')}" alt="Dashboard & Repeat NG"/>
        </div>
        <div class="screen-meta">
          <h4>3. Dashboard Inspeksi, Q-Gate Chain Analytics &amp; Deteksi Repeat NG</h4>
          <p>Menampilkan 8 KPI utama, panel Q-Gate Chain (RTY, Final Scrap, Escape, Customer PPM, Cross-Tab), dan deteksi pola NG berulang.</p>
        </div>
      </div>
      <div class="screen-card">
        <div class="screen-img-wrap">
          <img src="${imgDataUri('08-data-master-dan-barcode.png')}" alt="Data Master & Barcode"/>
        </div>
        <div class="screen-meta">
          <h4>4. Data Master KIIC/GIIC (+ Filter Model), Alur Chain &amp; Cetak Barcode A4</h4>
          <p>Kelola 7 kategori master, saring Part per Model dengan SearchableSelect, salin antar plant anti-duplikat, dan cetak stiker Barcode/QR A4.</p>
        </div>
      </div>
    </div>
    `
  ),

  // SLIDE 8: Q-GATE CHAIN FLOW & ANALYTICS FORMULAS
  wrapSlide(
    8,
    TOTAL_SLIDES,
    'Q-Gate Chain Analytics · Diagram 3',
    'Alur Rantai Kualitas (Dual Location) & 6 Rumus Analitik Tanpa Double-Counting',
    'Q-Gate Chain Engine',
    `<div class="diagram-frame">${svgQGateChainFlow()}</div>`
  ),

  // SLIDE 9: DATA FLOW & STATE MACHINES
  wrapSlide(
    9,
    TOTAL_SLIDES,
    'Alur Data & Transisi Status · Diagram 4',
    'End-to-End Data Lifecycle & 3 State Machine Kritis Operasional',
    'Data Flow & States',
    `<div class="diagram-frame">${svgDataFlowAndStateMachine()}</div>`
  ),

  // SLIDE 10: DATABASE OVERVIEW (5 DOMAINS)
  wrapSlide(
    10,
    TOTAL_SLIDES,
    'Arsitektur Database PostgreSQL 18',
    'Peta 5 Domain Database (51 Tabel · 86 Foreign Keys · 164 Indexes)',
    'Database Overview',
    `
    <div class="grid-5" style="margin-bottom:2px;">
      <div class="card card-indigo" style="padding:12px 14px;">
        <div class="kpi-num" style="color:#4f46e5;">8</div>
        <div class="kpi-lbl">Domain 1 · RBAC</div>
        <p style="font-size:11px;margin-top:6px;">Users, Roles, Permissions, Menus, Area Scopes &amp; Import Ops.</p>
      </div>
      <div class="card card-teal" style="padding:12px 14px;">
        <div class="kpi-num" style="color:#0f766e;">19</div>
        <div class="kpi-lbl">Domain 2 · Master</div>
        <p style="font-size:11px;margin-top:6px;">Workstation, Video SOP, Areas, QGates, Parts, NG, Subparts &amp; Chain Templates.</p>
      </div>
      <div class="card card-amber" style="padding:12px 14px;">
        <div class="kpi-num" style="color:#b45309;">11</div>
        <div class="kpi-lbl">Domain 3 · Transaksi</div>
        <p style="font-size:11px;margin-top:6px;">Batches, Lines, Defects, Photos, Edit Req, Scrap, Delivery &amp; Import Excel.</p>
      </div>
      <div class="card card-rose" style="padding:12px 14px;">
        <div class="kpi-num" style="color:#be123c;">6</div>
        <div class="kpi-lbl">Domain 4 · Quality</div>
        <p style="font-size:11px;margin-top:6px;">Temporary Actions + Photos, Trouble 4M, CARS Templates, Reports &amp; Lampiran.</p>
      </div>
      <div class="card" style="border-left:4px solid #0f172a;padding:12px 14px;">
        <div class="kpi-num" style="color:#0f172a;">7</div>
        <div class="kpi-lbl">Domain 5 · Governance</div>
        <p style="font-size:11px;margin-top:6px;">Audit JSONB, Live Sessions, API Studio, Runtime Config &amp; Migrations.</p>
      </div>
    </div>

    <div class="grid-2" style="flex:1;">
      <div class="card">
        <h3>Prinsip Desain Skema Database</h3>
        <ul>
          <li><strong>Immutable Historical Snapshots:</strong> Kolom <code>working_area_name_snapshot</code>, <code>part_number</code>, <code>ng_type_name_snapshot</code>, <code>origin_area_name_snapshot</code> disimpan di transaksi agar perubahan nama di Master tidak merusak laporan historis.</li>
          <li><strong>Idempotensi Anti-Dobel:</strong> <code>operation_id</code> (UUID unik) pada <code>inspection_batches</code>, <code>inspection_edit_requests</code>, dan job impor mencegah duplikasi saat retry/sinkronisasi offline.</li>
          <li><strong>Backward-Compatible 100%:</strong> Seluruh kolom baru (<code>replacement</code>, <code>origin_area_id</code>, <code>disposition</code>, <code>is_first_pass</code>, <code>flow_template_id</code>) nullable atau ber-default aman bagi data lama.</li>
          <li><strong>Proteksi Integritas:</strong> Trigger <code>qgate_last_access_admin</code> mencegah penghapusan Super Admin terakhir; <code>barcode_folders</code> memakai unik <code>(plant, barcode)</code> agar video SOP lama tetap utuh.</li>
        </ul>
      </div>

      <div class="card">
        <h3>Index Kritis Concurrency &amp; Performa Tinggi (164 Index)</h3>
        <table class="data-table" style="font-size:10.8px;">
          <thead>
            <tr>
              <th>Nama Index / Constraint</th>
              <th>Fungsi Performa &amp; Anti-Lock</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>inspection_batches_active_plant_date_idx</code></td>
              <td>Partial index (<code>status='active'</code>) untuk filter Dashboard &amp; Chain cepat.</td>
            </tr>
            <tr>
              <td><code>inspection_lines_part_number_batch_idx</code></td>
              <td>Percepat deteksi Re-Occurrence, Repeat NG &amp; pencarian part.</td>
            </tr>
            <tr>
              <td><code>inspection_lines_replacement_req_idx</code></td>
              <td>Partial index khusus antrean notifikasi &amp; persetujuan Form C Pengganti.</td>
            </tr>
            <tr>
              <td><code>inspection_line_defects_origin_area_idx</code></td>
              <td>Akselerasi agregasi True Origin Rate, Escape Rate &amp; Cross-Tab.</td>
            </tr>
            <tr>
              <td><code>users_username_ci / email_ci / employee_ci</code></td>
              <td>Unique case-insensitive mencegah duplikasi akun lintas kapitalisasi.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    `
  ),

  // SLIDE 11: ERD DOMAIN 1 & 2
  wrapSlide(
    11,
    TOTAL_SLIDES,
    'ERD Database · Diagram 5 (Bagian 1/3)',
    'ERD Domain 1 & 2: Access Control (RBAC), Workstation, Master Data & Q-Gate Chain',
    'ERD · 27 Tabel',
    `<div class="diagram-frame">${svgErdRbacMasterChain()}</div>`
  ),

  // SLIDE 12: ERD DOMAIN 3
  wrapSlide(
    12,
    TOTAL_SLIDES,
    'ERD Database · Diagram 6 (Bagian 2/3)',
    'ERD Domain 3: Transaksi Inspeksi, Defects, Foto, Pengganti, Scrap & Delivery PPM',
    'ERD · 11 Tabel',
    `<div class="diagram-frame">${svgErdInspectionTransactions()}</div>`
  ),

  // SLIDE 13: ERD DOMAIN 4 & 5
  wrapSlide(
    13,
    TOTAL_SLIDES,
    'ERD Database · Diagram 7 (Bagian 3/3)',
    'ERD Domain 4 & 5: Temporary Action, Trouble 4M, CARS, Audit, Presence & API Studio',
    'ERD · 13 Tabel',
    `<div class="diagram-frame">${svgErdQualityAndGovernance()}</div>`
  ),

  // SLIDE 14: API CONTRACTS, MIGRATIONS & PROD READINESS
  wrapSlide(
    14,
    TOTAL_SLIDES,
    'Kontrak API & Kesiapan Produksi',
    'Peta API Endpoint, Riwayat Migrasi 001–023 & Checklist Naik ke Production',
    'Go-Live Readiness',
    `
    <div class="grid-2" style="flex:1;">
      <div style="display:flex;flex-direction:column;gap:10px;">
        <h3 style="font-size:13px;font-weight:800;color:#0f172a;">Kontrak API Utama (Express 5 · JSON + Multipart)</h3>
        <table class="data-table" style="font-size:10.7px;">
          <thead>
            <tr><th style="width:34%;">Endpoint Prefix</th><th>Fungsi &amp; Guard RBAC</th></tr>
          </thead>
          <tbody>
            <tr><td><code>/api/auth/*</code></td><td>Login JWT, MFA TOTP, refresh profil &amp; menu akses</td></tr>
            <tr><td><code>/api/master/*</code></td><td>CRUD Master KIIC/GIIC (+ filter <code>model</code>), Copy Plant, Import Excel</td></tr>
            <tr><td><code>/api/qgate-chain/*</code></td><td>Flow Template drag-drop, Assign Part, Origin Defaults (<code>qgate_chain.*</code>)</td></tr>
            <tr><td><code>/api/inspections/*</code></td><td>Input batch idempoten, foto, edit 24h, pengganti + 5 Surat Jalan</td></tr>
            <tr><td><code>/api/inspection-dashboard/*</code></td><td>8 KPI, Q-Gate Chain Analytics, Repeat NG, Delivery PPM, Export 3-sheet</td></tr>
            <tr><td><code>/api/scrap/*</code></td><td>Laporan Scrap (Operator today/24h lock; non-Op CRUD + Export)</td></tr>
            <tr><td><code>/api/reoccurrence</code> · <code>/temp-actions</code> · <code>/troubles</code> · <code>/cars</code></td><td>Alert berulang, Temp Action multi-part, Trouble 4M, CARS Builder</td></tr>
            <tr><td><code>/api/roles</code> · <code>/users</code> · <code>/audit</code> · <code>/api-studio</code> · <code>/sop</code></td><td>Matriks CRUD+Export, Penempatan User, Audit, Read-Only API, SOP PDF</td></tr>
          </tbody>
        </table>
      </div>

      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card card-teal">
          <h3>Peta Evolusi Migrasi Database (001 -&gt; 023)</h3>
          <ul>
            <li><strong>001–004:</strong> Fondasi User, RBAC, Roles, Permissions, Menus, Audit Logs &amp; Unique CI Indexes.</li>
            <li><strong>005–009:</strong> Master IRQ, Transaksi Inspeksi, Staging Excel Import, Dashboard &amp; Audit Indexes.</li>
            <li><strong>010–013:</strong> Pemisahan KIIC/GIIC, QGates, Subparts, Foto, Plant GPS/Customer, Cetak Barcode, Admin QC User Manage.</li>
            <li><strong>014–017:</strong> Foto per Defect, Trouble Registration, Leader/GM, Live Presence, API Studio, App Server Config.</li>
            <li><strong>018–020:</strong> Re-Occurrence, Temp Action, Trouble 4M, CARS, Form C Pengganti &amp; Approval Admin QC.</li>
            <li><strong>021–023:</strong> 4 Concurrency Indexes, Laporan Scrap (<code>scrap_reports</code>), &amp; Fondasi Q-Gate Chain (<code>process_flow_*</code>, <code>customer_delivery_logs</code>).</li>
          </ul>
        </div>
        <div class="card card-amber">
          <h3>Urutan Aman Naik ke Production (<code>development</code> -&gt; <code>main</code>)</h3>
          <ul>
            <li><strong>1. Pre-Flight &amp; Backup:</strong> Audit read-only (<code>docs/prod-sql-migration-guide.md</code>), stop PM2, <code>pg_dump</code> DB + backup <code>uploads/</code>.</li>
            <li><strong>2. Apply Migrasi:</strong> Jalankan runner <code>003</code>–<code>020</code> lalu SQL <code>021</code>–<code>023</code> sebagai <code>&lt;DB_OWNER_PROD&gt;</code>, lanjutkan <code>GRANT</code> &amp; 11 query verifikasi.</li>
            <li><strong>3. Merge &amp; Smoke Test:</strong> Merge ke <code>main</code> (auto-deploy PM2 <code>:3010</code>), verifikasi health check, video SOP lama utuh, &amp; APK v2.0.28 in-place.</li>
          </ul>
        </div>
      </div>
    </div>
    `
  ),
];

function buildFullHtml(slideList) {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8"/>
  <title>System-QGate v2.0.28 — PRD, Flow &amp; Database Architecture</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${slideList.join('\n')}
</body>
</html>`;
}

function buildStandaloneDiagramHtml(title, subtitle, svgMarkup) {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1280px; height: 640px; overflow: hidden;
      background: #ffffff;
      font-family: 'Segoe UI', system-ui, sans-serif;
      display: flex; flex-direction: column;
    }
    .hdr {
      height: 68px; padding: 0 32px;
      background: linear-gradient(90deg, #0f172a, #0f766e);
      color: #fff; display: flex; align-items: center; justify-content: space-between;
    }
    .hdr h1 { font-size: 19px; font-weight: 800; }
    .hdr p { font-size: 11.5px; color: #ccfbf1; margin-top: 2px; }
    .hdr .tag { font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 999px; background: rgba(255,255,255,0.16); }
    .wrap { flex: 1; padding: 14px 24px; display: flex; align-items: center; justify-content: center; background: #f8fafc; }
    .wrap svg { width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </div>
    <div class="tag">System-QGate v2.0.28</div>
  </div>
  <div class="wrap">${svgMarkup}</div>
</body>
</html>`;
}

const browser = findBrowser();
console.log(`Using browser: ${browser}`);

// 1. Write full HTML deck and print vector PDF (14 pages, 16:9)
const deckHtmlPath = path.join(TMP_DIR, 'deck.html');
const outPdfPath = path.join(DOCS_DIR, 'System-QGate-PRD-Flow-Database.pdf');
fs.writeFileSync(deckHtmlPath, buildFullHtml(slides), 'utf8');

execFileSync(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-pdf-header-footer',
    `--print-to-pdf=${outPdfPath}`,
    pathToFileURL(deckHtmlPath).href,
  ],
  { stdio: 'inherit' }
);
console.log(`Generated PDF: ${outPdfPath} (${fs.statSync(outPdfPath).size.toLocaleString()} bytes)`);

// 2. Render 7 standalone crisp high-res PNG diagrams (2x scale = 2560x1280)
const standaloneDiagrams = [
  ['01-system-architecture.png', 'Arsitektur Sistem End-to-End System-QGate', 'Web/PWA · Android APK Honeywell EDA52 · Express 5 API · PostgreSQL 18 (51 Tabel)', svgSystemArchitecture()],
  ['02-user-operational-flow.png', 'User Flow Operasional Lintas Peran', 'Swimlane Operator -> Leader -> Supervisor & Admin QC -> GM & Super Admin', svgUserOperationalFlow()],
  ['03-qgate-chain-analytics-flow.png', 'Alur Q-Gate Chain & 6 Rumus Analitik Kualitas', 'Dual Location (Detection Gate vs Origin Area), Panah Escape, RTY, Final Scrap & Customer PPM', svgQGateChainFlow()],
  ['04-erd-rbac-master-chain.png', 'ERD Database Domain 1 & 2 — RBAC, Workstation, Master Data & Q-Gate Chain', '27 Tabel Aktif PostgreSQL (Relasi PK/FK, M:N & Template Alur Proses)', svgErdRbacMasterChain()],
  ['05a-erd-inspection-transactions.png', 'ERD Database Domain 3 — Transaksi Inspeksi, Defects, Foto, Scrap & Delivery PPM', '11 Tabel Inti Transaksi Harian + Composite Concurrency Indexes', svgErdInspectionTransactions()],
  ['05b-erd-quality-and-governance.png', 'ERD Database Domain 4 & 5 — Temporary Action, Trouble 4M, CARS & Governance', '13 Tabel Tindak Lanjut Kualitas, Audit JSONB, Live Presence & API Studio', svgErdQualityAndGovernance()],
  ['06-data-flow-and-state-machine.png', 'Alur Data End-to-End & 3 State Machine Kritis', 'Capture -> Validasi -> ACID PostgreSQL -> Notifikasi & Analitik + Transisi Status', svgDataFlowAndStateMachine()],
];

for (const [fname, title, sub, svg] of standaloneDiagrams) {
  const htmlPath = path.join(TMP_DIR, `${fname}.html`);
  const pngPath = path.join(DIAGRAMS_DIR, fname);
  fs.writeFileSync(htmlPath, buildStandaloneDiagramHtml(title, sub, svg), 'utf8');
  execFileSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=2',
      '--window-size=1280,640',
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'pipe' }
  );
  console.log(`Generated diagram PNG: ${fname}`);
}

// 3. Render 14 Full-HD slide PNGs (1280x720 @ 1.5x = 1920x1080) & pack into PPTX
const slidesPngDir = path.join(TMP_DIR, 'slides-png');
fs.mkdirSync(slidesPngDir, { recursive: true });

for (let i = 0; i < slides.length; i++) {
  const num = String(i + 1).padStart(2, '0');
  const htmlPath = path.join(TMP_DIR, `slide-${num}.html`);
  const pngPath = path.join(slidesPngDir, `slide-${num}.png`);
  fs.writeFileSync(htmlPath, buildFullHtml([slides[i]]), 'utf8');
  execFileSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=1.5',
      '--window-size=1280,720',
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'pipe' }
  );
}
console.log(`Rendered ${slides.length} Full-HD slide PNGs.`);

const outPptxPath = path.join(DOCS_DIR, 'System-QGate-PRD-Flow-Database.pptx');
const packerScript = path.join(__dirname, 'pack-slides-to-pptx.py');
execFileSync('python', [packerScript, slidesPngDir, outPptxPath], { stdio: 'inherit' });

// Clean up temporary render folder
fs.rmSync(TMP_DIR, { recursive: true, force: true });
console.log('Done! Temporary files cleaned.');
