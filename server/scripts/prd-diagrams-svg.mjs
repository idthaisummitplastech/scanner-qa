// High-precision SVG vector diagrams for System-QGate PRD, Flows & PostgreSQL ERD (v2.0.28)
// Every coordinate & text length is calibrated for 1200x540 viewBox with zero overlap.

const DEFS = `
  <defs>
    <marker id="arr-slate" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#475569"/>
    </marker>
    <marker id="arr-teal" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#0f766e"/>
    </marker>
    <marker id="arr-indigo" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#4f46e5"/>
    </marker>
    <marker id="arr-rose" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#e11d48"/>
    </marker>
    <marker id="arr-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#d97706"/>
    </marker>
    <filter id="card-shadow" x="-5%" y="-5%" width="110%" height="115%">
      <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0f172a" flood-opacity="0.08"/>
    </filter>
  </defs>
`;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function erdTable(x, y, w, title, headerColor, cols, badge = '') {
  const rowH = 17.5;
  const headerH = 26;
  const h = headerH + cols.length * rowH + 8;
  const rowsSvg = cols
    .map((c, idx) => {
      const ry = y + headerH + 15 + idx * rowH;
      const isPk = c.startsWith('PK ');
      const isFk = c.startsWith('FK ');
      const tag = isPk ? 'PK' : isFk ? 'FK' : '';
      const label = tag ? c.slice(3) : c;
      const tagColor = isPk ? '#b45309' : '#4f46e5';
      const tagBg = isPk ? '#fef3c7' : '#e0e7ff';
      return `
        ${tag ? `<rect x="${x + 8}" y="${ry - 10.5}" width="22" height="13" rx="3" fill="${tagBg}"/>
        <text x="${x + 19}" y="${ry - 1}" text-anchor="middle" font-size="8.5" font-weight="800" fill="${tagColor}" font-family="Consolas, monospace">${tag}</text>` : ''}
        <text x="${x + (tag ? 35 : 10)}" y="${ry - 1}" font-size="10.2" fill="#1e293b" font-family="Consolas, 'Segoe UI', monospace">${esc(label)}</text>
      `;
    })
    .join('');

  return `
    <g filter="url(#card-shadow)">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>
      <path d="M ${x} ${y + 8} Q ${x} ${y} ${x + 8} ${y} L ${x + w - 8} ${y} Q ${x + w} ${y} ${x + w} ${y + 8} L ${x + w} ${y + headerH} L ${x} ${y + headerH} Z" fill="${headerColor}"/>
      <text x="${x + 10}" y="${y + 17}" font-size="11.2" font-weight="700" fill="#ffffff" font-family="Consolas, 'Segoe UI', monospace">${esc(title)}</text>
      ${badge ? `<rect x="${x + w - 44}" y="${y + 5}" width="36" height="16" rx="4" fill="rgba(255,255,255,0.22)"/><text x="${x + w - 26}" y="${y + 16}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#ffffff">${esc(badge)}</text>` : ''}
      ${rowsSvg}
    </g>
  `;
}

export function svgSystemArchitecture() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <!-- Column Backgrounds -->
  <rect x="18" y="18" width="236" height="504" rx="12" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1.3"/>
  <text x="136" y="42" text-anchor="middle" font-size="12" font-weight="800" fill="#0f766e" letter-spacing="0.8">1. CLIENT LAYER</text>

  <rect x="282" y="18" width="230" height="504" rx="12" fill="#eef2ff" stroke="#c7d2fe" stroke-width="1.3"/>
  <text x="397" y="42" text-anchor="middle" font-size="12" font-weight="800" fill="#3730a3" letter-spacing="0.8">2. EDGE &amp; API GATEWAY</text>

  <rect x="540" y="18" width="320" height="504" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3"/>
  <text x="700" y="42" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a" letter-spacing="0.8">3. EXPRESS 5 DOMAIN SERVICES</text>

  <rect x="888" y="18" width="294" height="504" rx="12" fill="#fffbeb" stroke="#fde68a" stroke-width="1.3"/>
  <text x="1035" y="42" text-anchor="middle" font-size="12" font-weight="800" fill="#92400e" letter-spacing="0.8">4. DATA, STORAGE &amp; OPS</text>

  <!-- Layer 1 Cards -->
  <g filter="url(#card-shadow)">
    <rect x="34" y="64" width="204" height="122" rx="10" fill="#ffffff" stroke="#0f766e" stroke-width="1.5"/>
    <rect x="34" y="64" width="204" height="28" rx="10" fill="#0f766e"/>
    <text x="136" y="83" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">Web App &amp; PWA</text>
    <text x="48" y="112" font-size="11" fill="#334155">• React 19 + TypeScript + Vite</text>
    <text x="48" y="131" font-size="11" fill="#334155">• Service Worker Auto-Update</text>
    <text x="48" y="150" font-size="11" fill="#334155">• Offline Master Cache &amp; Queue</text>
    <text x="48" y="169" font-size="11" fill="#334155">• Light &amp; Dark Mode (WCAG AA)</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="34" y="206" width="204" height="148" rx="10" fill="#ffffff" stroke="#0d9488" stroke-width="1.5"/>
    <rect x="34" y="206" width="204" height="28" rx="10" fill="#0d9488"/>
    <text x="136" y="225" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">Android APK v2.0.28 (30)</text>
    <text x="48" y="254" font-size="11" fill="#334155">• Capacitor 6 (com.qgate.inspection)</text>
    <text x="48" y="273" font-size="11" fill="#334155">• Native Honeywell EDA52 Bridge</text>
    <text x="48" y="292" font-size="11" fill="#334155">• AIDC Intent Laser + Camera</text>
    <text x="48" y="311" font-size="11" fill="#334155">• GPS Plant Lock (KIIC/GIIC)</text>
    <text x="48" y="330" font-size="11" fill="#0f766e" font-weight="700">• In-Place Update (No Uninstall)</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="34" y="374" width="204" height="128" rx="10" fill="#ffffff" stroke="#64748b" stroke-width="1.3"/>
    <rect x="34" y="374" width="204" height="28" rx="10" fill="#334155"/>
    <text x="136" y="393" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">External &amp; Peripherals</text>
    <text x="48" y="422" font-size="11" fill="#334155">• USB Barcode Gun (Workstation)</text>
    <text x="48" y="441" font-size="11" fill="#334155">• Printer Stiker Barcode A4 PDF</text>
    <text x="48" y="460" font-size="11" fill="#334155">• ERP / Power BI (API Key)</text>
    <text x="48" y="479" font-size="11" fill="#334155">• Supervisor / Admin Browser</text>
  </g>

  <!-- Layer 2 Cards -->
  <g filter="url(#card-shadow)">
    <rect x="298" y="64" width="198" height="114" rx="10" fill="#ffffff" stroke="#4f46e5" stroke-width="1.5"/>
    <rect x="298" y="64" width="198" height="28" rx="10" fill="#4f46e5"/>
    <text x="397" y="83" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">IIS Reverse Proxy / PM2</text>
    <text x="312" y="112" font-size="11" fill="#334155">• Prod :3010 · Dev :3011</text>
    <text x="312" y="131" font-size="11" fill="#334155">• TRUST_PROXY=1 (Real IP)</text>
    <text x="312" y="150" font-size="11" fill="#334155">• Zero-Downtime PM2 Reload</text>
    <text x="312" y="168" font-size="11" fill="#334155">• LAN Wi-Fi + Internet HTTPS</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="298" y="198" width="198" height="162" rx="10" fill="#ffffff" stroke="#4338ca" stroke-width="1.5"/>
    <rect x="298" y="198" width="198" height="28" rx="10" fill="#4338ca"/>
    <text x="397" y="217" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">Security &amp; RBAC Guard</text>
    <text x="312" y="246" font-size="11" fill="#334155">• JWT + bcryptjs + TOTP MFA</text>
    <text x="312" y="265" font-size="11" fill="#334155">• Helmet CSP + Strict CORS</text>
    <text x="312" y="284" font-size="11" fill="#334155">• Rate Limiter &amp; Lockout</text>
    <text x="312" y="303" font-size="11" fill="#334155">• Granular CRUD + Export RBAC</text>
    <text x="312" y="322" font-size="11" fill="#334155">• Signed Photo / Video URL</text>
    <text x="312" y="341" font-size="11" fill="#334155">• Multer + file-type Magic Check</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="298" y="380" width="198" height="122" rx="10" fill="#ffffff" stroke="#0284c7" stroke-width="1.3"/>
    <rect x="298" y="380" width="198" height="28" rx="10" fill="#0284c7"/>
    <text x="397" y="399" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">Concurrency &amp; Resilience</text>
    <text x="312" y="428" font-size="11" fill="#334155">• UUID operation_id Idempotency</text>
    <text x="312" y="447" font-size="11" fill="#334155">• statement_timeout &amp; lock_timeout</text>
    <text x="312" y="466" font-size="11" fill="#334155">• Auto Deadlock Retry (40P01)</text>
    <text x="312" y="485" font-size="11" fill="#334155">• Async Non-Blocking Disk I/O</text>
  </g>

  <!-- Layer 3 Domain Services (2x4 grid) -->
  <g filter="url(#card-shadow)">
    <rect x="556" y="64" width="138" height="96" rx="9" fill="#f0fdfa" stroke="#0f766e" stroke-width="1.3"/>
    <text x="625" y="88" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f766e">Inspections &amp; Form C</text>
    <text x="566" y="109" font-size="10.3" fill="#334155">• Batch + Lines + Defects</text>
    <text x="566" y="126" font-size="10.3" fill="#334155">• Replacement &amp; 5 SJ</text>
    <text x="566" y="143" font-size="10.3" fill="#334155">• Edit Approval (24h)</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="706" y="64" width="138" height="96" rx="9" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.3"/>
    <text x="775" y="88" text-anchor="middle" font-size="11.5" font-weight="800" fill="#3730a3">Q-Gate Chain Engine</text>
    <text x="716" y="109" font-size="10.3" fill="#334155">• Flow Template Builder</text>
    <text x="716" y="126" font-size="10.3" fill="#334155">• RTY · Escape · PPM</text>
    <text x="716" y="143" font-size="10.3" fill="#334155">• Origin x Detection</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="556" y="176" width="138" height="96" rx="9" fill="#fff1f2" stroke="#e11d48" stroke-width="1.3"/>
    <text x="625" y="200" text-anchor="middle" font-size="11.5" font-weight="800" fill="#be123c">Quality Actions</text>
    <text x="566" y="221" font-size="10.3" fill="#334155">• Re-Occurrence Alert</text>
    <text x="566" y="238" font-size="10.3" fill="#334155">• Temporary Action</text>
    <text x="566" y="255" font-size="10.3" fill="#334155">• Trouble 4M &amp; CARS</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="706" y="176" width="138" height="96" rx="9" fill="#fffbeb" stroke="#d97706" stroke-width="1.3"/>
    <text x="775" y="200" text-anchor="middle" font-size="11.5" font-weight="800" fill="#b45309">Laporan Scrap</text>
    <text x="716" y="221" font-size="10.3" fill="#334155">• Operator Today Lock</text>
    <text x="716" y="238" font-size="10.3" fill="#334155">• Origin Area Opsional</text>
    <text x="716" y="255" font-size="10.3" fill="#334155">• Excel Export &amp; Audit</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="556" y="288" width="138" height="96" rx="9" fill="#f8fafc" stroke="#475569" stroke-width="1.3"/>
    <text x="625" y="312" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f172a">Master &amp; Barcode</text>
    <text x="566" y="333" font-size="10.3" fill="#334155">• Part + Filter Model</text>
    <text x="566" y="350" font-size="10.3" fill="#334155">• Copy Plant KIIC/GIIC</text>
    <text x="566" y="367" font-size="10.3" fill="#334155">• Video SOP &amp; A4 PDF</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="706" y="288" width="138" height="96" rx="9" fill="#ecfdf5" stroke="#059669" stroke-width="1.3"/>
    <text x="775" y="312" text-anchor="middle" font-size="11.5" font-weight="800" fill="#047857">Dashboard &amp; Import</text>
    <text x="716" y="333" font-size="10.3" fill="#334155">• 8 KPI &amp; Repeat NG</text>
    <text x="716" y="350" font-size="10.3" fill="#334155">• ExcelJS 3-Sheet Export</text>
    <text x="716" y="367" font-size="10.3" fill="#334155">• Staging Import Excel</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="556" y="400" width="288" height="102" rx="9" fill="#f1f5f9" stroke="#64748b" stroke-width="1.3"/>
    <text x="700" y="422" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f172a">Admin, Telemetry &amp; Integrasi</text>
    <text x="568" y="444" font-size="9.8" fill="#334155">• Role CRUD+Export (/roles) · Users (/users)</text>
    <text x="568" y="463" font-size="9.8" fill="#334155">• Live Presence (/active-users) · Audit JSONB</text>
    <text x="568" y="482" font-size="9.8" fill="#334155">• API Studio Read-Only · Server/APK · SOP PDF</text>
  </g>

  <!-- Layer 4 Data & Storage -->
  <g filter="url(#card-shadow)">
    <rect x="904" y="64" width="262" height="186" rx="10" fill="#ffffff" stroke="#d97706" stroke-width="1.6"/>
    <rect x="904" y="64" width="262" height="30" rx="10" fill="#b45309"/>
    <text x="1035" y="84" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">PostgreSQL 18 (system_qgate)</text>
    <text x="918" y="114" font-size="11.2" font-weight="700" fill="#0f172a">51 Tabel · 86 FK · 164 Indexes</text>
    <text x="918" y="135" font-size="10.8" fill="#334155">• Migrasi Terkelola 001 -> 023</text>
    <text x="918" y="154" font-size="10.8" fill="#334155">• Immutable Snapshots di Transaksi</text>
    <text x="918" y="173" font-size="10.8" fill="#334155">• Trigger Anti-Hapus Super Admin</text>
    <text x="918" y="192" font-size="10.8" fill="#334155">• JSONB Replacement, CARS &amp; Audit</text>
    <text x="918" y="211" font-size="10.8" fill="#334155">• 4 Composite Concurrency Indexes</text>
    <text x="918" y="230" font-size="10.8" fill="#b45309" font-weight="700">• pg_dump Backup + Rollback Plan</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="904" y="270" width="262" height="118" rx="10" fill="#ffffff" stroke="#0f766e" stroke-width="1.4"/>
    <rect x="904" y="270" width="262" height="28" rx="10" fill="#0f766e"/>
    <text x="1035" y="289" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">Local Media Storage (/uploads)</text>
    <text x="918" y="317" font-size="10.8" fill="#334155">• Video SOP per Part (KIIC / GIIC)</text>
    <text x="918" y="336" font-size="10.8" fill="#334155">• Foto Detail NG (<= 1 MB, 3/NG)</text>
    <text x="918" y="355" font-size="10.8" fill="#334155">• Lampiran 5 Surat Jalan &amp; CARS</text>
    <text x="918" y="374" font-size="10.8" fill="#334155">• APK Release Binary + SOP PDF</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="904" y="408" width="262" height="94" rx="10" fill="#ffffff" stroke="#475569" stroke-width="1.3"/>
    <rect x="904" y="408" width="262" height="28" rx="10" fill="#1e293b"/>
    <text x="1035" y="427" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">CI/CD &amp; Deployment</text>
    <text x="918" y="454" font-size="10.8" fill="#334155">• development -> Dev Runner (:3011)</text>
    <text x="918" y="473" font-size="10.8" fill="#334155">• main -> Prod PM2 Runner (:3010)</text>
    <text x="918" y="492" font-size="10.8" fill="#334155">• GitHub Action Build Android APK</text>
  </g>

  <!-- Connector Arrows -->
  <line x1="238" y1="125" x2="296" y2="125" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <line x1="238" y1="278" x2="296" y2="278" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <line x1="238" y1="438" x2="296" y2="438" stroke="#475569" stroke-width="2" marker-end="url(#arr-slate)"/>

  <line x1="496" y1="125" x2="554" y2="125" stroke="#4f46e5" stroke-width="2.2" marker-end="url(#arr-indigo)"/>
  <line x1="496" y1="278" x2="554" y2="278" stroke="#4f46e5" stroke-width="2.2" marker-end="url(#arr-indigo)"/>
  <line x1="496" y1="445" x2="554" y2="445" stroke="#4f46e5" stroke-width="2.2" marker-end="url(#arr-indigo)"/>

  <line x1="844" y1="150" x2="902" y2="150" stroke="#d97706" stroke-width="2.2" marker-end="url(#arr-amber)"/>
  <line x1="844" y1="328" x2="902" y2="328" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <line x1="844" y1="452" x2="902" y2="452" stroke="#475569" stroke-width="2" marker-end="url(#arr-slate)"/>
</svg>
  `;
}

export function svgUserOperationalFlow() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <!-- 4 Swimlanes -->
  <rect x="16" y="16" width="1168" height="122" rx="10" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1.2"/>
  <rect x="16" y="16" width="118" height="122" rx="10" fill="#0f766e"/>
  <text x="75" y="72" text-anchor="middle" font-size="12.5" font-weight="800" fill="#fff">OPERATOR</text>
  <text x="75" y="90" text-anchor="middle" font-size="10" fill="#ccfbf1">Web / APK EDA52</text>

  <rect x="16" y="148" width="1168" height="118" rx="10" fill="#eef2ff" stroke="#c7d2fe" stroke-width="1.2"/>
  <rect x="16" y="148" width="118" height="118" rx="10" fill="#4f46e5"/>
  <text x="75" y="202" text-anchor="middle" font-size="12.5" font-weight="800" fill="#fff">LEADER</text>
  <text x="75" y="220" text-anchor="middle" font-size="10" fill="#e0e7ff">Pengawas Shift</text>

  <rect x="16" y="276" width="1168" height="132" rx="10" fill="#fffbeb" stroke="#fde68a" stroke-width="1.2"/>
  <rect x="16" y="276" width="118" height="132" rx="10" fill="#b45309"/>
  <text x="75" y="335" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">SUPERVISOR</text>
  <text x="75" y="353" text-anchor="middle" font-size="11.5" font-weight="700" fill="#fef3c7">&amp; ADMIN QC</text>

  <rect x="16" y="418" width="1168" height="106" rx="10" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1.2"/>
  <rect x="16" y="418" width="118" height="106" rx="10" fill="#0f172a"/>
  <text x="75" y="466" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">GM &amp;</text>
  <text x="75" y="484" text-anchor="middle" font-size="11" font-weight="700" fill="#94a3b8">SUPER ADMIN</text>

  <!-- LANE 1: OPERATOR -->
  <g filter="url(#card-shadow)">
    <rect x="154" y="34" width="150" height="86" rx="9" fill="#ffffff" stroke="#0f766e" stroke-width="1.4"/>
    <text x="229" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f766e">1. Login &amp; Scan Loc</text>
    <text x="229" y="75" text-anchor="middle" font-size="10.2" fill="#334155">NIK/Password + GPS</text>
    <text x="229" y="91" text-anchor="middle" font-size="10.2" fill="#334155">Tembak Barcode Location</text>
    <text x="229" y="107" text-anchor="middle" font-size="9.8" fill="#0f766e" font-weight="600">Auto-kunci Area &amp; Plant</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="330" y="34" width="194" height="86" rx="9" fill="#ffffff" stroke="#0f766e" stroke-width="1.4"/>
    <text x="427" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f766e">2. Input Inspeksi &amp; NG</text>
    <text x="427" y="75" text-anchor="middle" font-size="10.2" fill="#334155">Scan Part -> OK/NG &amp; Jenis NG</text>
    <text x="427" y="91" text-anchor="middle" font-size="10.2" fill="#334155">Origin Area + Disposisi + 3 Foto</text>
    <text x="427" y="107" text-anchor="middle" font-size="9.8" fill="#b45309" font-weight="600">Checklist Pengganti Part/Subpart</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="550" y="34" width="166" height="86" rx="9" fill="#ffffff" stroke="#0284c7" stroke-width="1.4"/>
    <text x="633" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0369a1">3. Online / Offline Sync</text>
    <text x="633" y="75" text-anchor="middle" font-size="10.2" fill="#334155">Online: POST ACID DB</text>
    <text x="633" y="91" text-anchor="middle" font-size="10.2" fill="#334155">Offline: Antrean Lokal</text>
    <text x="633" y="107" text-anchor="middle" font-size="9.8" fill="#0369a1" font-weight="600">Auto-Sync + Jam Shift Asli</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="744" y="34" width="186" height="86" rx="9" fill="#ffffff" stroke="#0f766e" stroke-width="1.4"/>
    <text x="837" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f766e">4. Riwayat &amp; Koreksi 24h</text>
    <text x="837" y="75" text-anchor="middle" font-size="10.2" fill="#334155">Lihat riwayat milik sendiri</text>
    <text x="837" y="91" text-anchor="middle" font-size="10.2" fill="#334155">Ajukan edit inspeksi &lt;= 24h</text>
    <text x="837" y="107" text-anchor="middle" font-size="9.8" fill="#475569">Kirim notifikasi ke SPV/Admin</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="956" y="34" width="208" height="86" rx="9" fill="#ffffff" stroke="#d97706" stroke-width="1.4"/>
    <text x="1060" y="57" text-anchor="middle" font-size="11.5" font-weight="700" fill="#b45309">5. Laporan Scrap &amp; Video</text>
    <text x="1060" y="75" text-anchor="middle" font-size="10.2" fill="#334155">Input Scrap (Tgl terkunci hari ini)</text>
    <text x="1060" y="91" text-anchor="middle" font-size="10.2" fill="#334155">Edit scrap sendiri &lt;= 24h</text>
    <text x="1060" y="107" text-anchor="middle" font-size="9.8" fill="#0f766e">Scanner Mode -> Putar Video SOP</text>
  </g>

  <!-- LANE 2: LEADER -->
  <g filter="url(#card-shadow)">
    <rect x="154" y="166" width="214" height="82" rx="9" fill="#ffffff" stroke="#4f46e5" stroke-width="1.4"/>
    <text x="261" y="189" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3730a3">Inspeksi &amp; Scrap Area</text>
    <text x="261" y="208" text-anchor="middle" font-size="10.2" fill="#334155">Boleh pilih Location manual</text>
    <text x="261" y="225" text-anchor="middle" font-size="10.2" fill="#334155">Adjust tanggal Laporan Scrap</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="412" y="166" width="236" height="82" rx="9" fill="#ffffff" stroke="#e11d48" stroke-width="1.4"/>
    <text x="530" y="189" text-anchor="middle" font-size="11.5" font-weight="700" fill="#be123c">Tandai Trouble Registration</text>
    <text x="530" y="208" text-anchor="middle" font-size="10.2" fill="#334155">Dari Riwayat / Repeat NG</text>
    <text x="530" y="225" text-anchor="middle" font-size="10.2" fill="#334155">Catat 4M, Containment +24H &amp; PIC</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="692" y="166" width="224" height="82" rx="9" fill="#ffffff" stroke="#4f46e5" stroke-width="1.4"/>
    <text x="804" y="189" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3730a3">Susun Alur Q-Gate Chain</text>
    <text x="804" y="208" text-anchor="middle" font-size="10.2" fill="#334155">Drag-and-drop Area per Tahap</text>
    <text x="804" y="225" text-anchor="middle" font-size="10.2" fill="#334155">Assign Part &amp; Origin Defaults</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="956" y="166" width="208" height="82" rx="9" fill="#ffffff" stroke="#4f46e5" stroke-width="1.4"/>
    <text x="1060" y="189" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3730a3">Pantau Dashboard Shift</text>
    <text x="1060" y="208" text-anchor="middle" font-size="10.2" fill="#334155">KPI, Pareto, Escape Rate</text>
    <text x="1060" y="225" text-anchor="middle" font-size="10.2" fill="#334155">Export Laporan Excel</text>
  </g>

  <!-- LANE 3: SUPERVISOR & ADMIN QC -->
  <g filter="url(#card-shadow)">
    <rect x="154" y="294" width="226" height="96" rx="9" fill="#ffffff" stroke="#b45309" stroke-width="1.4"/>
    <text x="267" y="317" text-anchor="middle" font-size="11.5" font-weight="700" fill="#b45309">Approval Edit &amp; Pengganti</text>
    <text x="267" y="336" text-anchor="middle" font-size="10.2" fill="#334155">Terima notif lonceng real-time</text>
    <text x="267" y="353" text-anchor="middle" font-size="10.2" fill="#334155">Edit Qty kirim &amp; catat Approver</text>
    <text x="267" y="370" text-anchor="middle" font-size="10.2" fill="#0f766e" font-weight="600">Status Kirim + 5 Surat Jalan</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="404" y="294" width="234" height="96" rx="9" fill="#ffffff" stroke="#e11d48" stroke-width="1.4"/>
    <text x="521" y="317" text-anchor="middle" font-size="11.5" font-weight="700" fill="#be123c">Re-Occurrence &amp; Temp Action</text>
    <text x="521" y="336" text-anchor="middle" font-size="10.2" fill="#334155">Alert otomatis >= 2x NG/hari</text>
    <text x="521" y="353" text-anchor="middle" font-size="10.2" fill="#334155">Input Temp Action Multi-Part</text>
    <text x="521" y="370" text-anchor="middle" font-size="10.2" fill="#334155">Eskalasi ke Trouble 4M</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="662" y="294" width="234" height="96" rx="9" fill="#ffffff" stroke="#b45309" stroke-width="1.4"/>
    <text x="779" y="317" text-anchor="middle" font-size="11.5" font-weight="700" fill="#b45309">CARS &amp; Shorting Reports</text>
    <text x="779" y="336" text-anchor="middle" font-size="10.2" fill="#334155">Drag &amp; Drop Template Builder</text>
    <text x="779" y="353" text-anchor="middle" font-size="10.2" fill="#334155">Release CARS + Cetak PDF</text>
    <text x="779" y="370" text-anchor="middle" font-size="10.2" fill="#334155">Upload CARS Answer / Report</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="920" y="294" width="244" height="96" rx="9" fill="#ffffff" stroke="#0f766e" stroke-width="1.4"/>
    <text x="1042" y="317" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f766e">Master KIIC/GIIC &amp; User</text>
    <text x="1042" y="336" text-anchor="middle" font-size="10.2" fill="#334155">Part + Filter Model + Copy Plant</text>
    <text x="1042" y="353" text-anchor="middle" font-size="10.2" fill="#334155">Cetak Barcode A4 &amp; Import Excel</text>
    <text x="1042" y="370" text-anchor="middle" font-size="10.2" fill="#334155">Penempatan User KIIC/GIIC/Cust</text>
  </g>

  <!-- LANE 4: GM & SUPER ADMIN -->
  <g filter="url(#card-shadow)">
    <rect x="154" y="434" width="318" height="74" rx="9" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"/>
    <text x="313" y="457" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">GM Executive Quality View</text>
    <text x="313" y="476" text-anchor="middle" font-size="10.2" fill="#334155">Dashboard Q-Gate Chain (RTY · Final Scrap · PPM)</text>
    <text x="313" y="493" text-anchor="middle" font-size="10.2" fill="#334155">Repeat NG &amp; Riwayat Laporan Scrap Lintas Plant</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="500" y="434" width="320" height="74" rx="9" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"/>
    <text x="660" y="457" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">Super Admin RBAC &amp; Audit</text>
    <text x="660" y="476" text-anchor="middle" font-size="10.2" fill="#334155">Matriks Role CRUD+Export · Audit Log JSONB</text>
    <text x="660" y="493" text-anchor="middle" font-size="10.2" fill="#334155">Monitor User Online Web/PWA/APK Real-Time</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="848" y="434" width="316" height="74" rx="9" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"/>
    <text x="1006" y="457" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">Integrasi &amp; Konfigurasi Sistem</text>
    <text x="1006" y="476" text-anchor="middle" font-size="10.2" fill="#334155">API Studio Read-Only (ERP / BI) · Server/APK Config</text>
    <text x="1006" y="493" text-anchor="middle" font-size="10.2" fill="#334155">Portal Unduh SOP PDF &amp; Rilis APK In-Place</text>
  </g>

  <!-- Flow Arrows -->
  <line x1="304" y1="77" x2="328" y2="77" stroke="#0f766e" stroke-width="2" marker-end="url(#arr-teal)"/>
  <line x1="524" y1="77" x2="548" y2="77" stroke="#0f766e" stroke-width="2" marker-end="url(#arr-teal)"/>
  <line x1="716" y1="77" x2="742" y2="77" stroke="#0f766e" stroke-width="2" marker-end="url(#arr-teal)"/>
  <line x1="930" y1="77" x2="954" y2="77" stroke="#0f766e" stroke-width="2" marker-end="url(#arr-teal)"/>

  <!-- Cross-lane arrows (routed cleanly through gutters, zero card overlap) -->
  <path d="M 633 120 L 633 142 L 530 142 L 530 164" fill="none" stroke="#e11d48" stroke-width="1.8" marker-end="url(#arr-rose)"/>
  <path d="M 837 120 L 837 142 L 670 142 L 670 268 L 267 268 L 267 292" fill="none" stroke="#d97706" stroke-width="1.8" stroke-dasharray="5 3" marker-end="url(#arr-amber)"/>
  <line x1="530" y1="248" x2="530" y2="292" stroke="#e11d48" stroke-width="1.8" marker-end="url(#arr-rose)"/>
  <line x1="638" y1="342" x2="660" y2="342" stroke="#b45309" stroke-width="1.8" marker-end="url(#arr-amber)"/>
  <path d="M 1060 248 L 1060 268 L 1175 268 L 1175 471 L 1166 471" fill="none" stroke="#4f46e5" stroke-width="1.7" stroke-dasharray="4 3" marker-end="url(#arr-indigo)"/>
  <path d="M 313 390 L 313 432" fill="none" stroke="#0f172a" stroke-width="1.8" marker-end="url(#arr-slate)"/>
</svg>
  `;
}

export function svgQGateChainFlow() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <!-- Top Banner: Escape Arrows Area -->
  <rect x="20" y="18" width="1160" height="278" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3"/>
  <text x="40" y="42" font-size="12" font-weight="800" fill="#0f766e" letter-spacing="0.6">RANTAI PROSES Q-GATE CHAIN (CONTOH TEMPLATE PAINTED · MENDUKUNG CABANG PARALEL)</text>
  <text x="1160" y="42" text-anchor="end" font-size="10.8" fill="#64748b">Panah Merah = Escape / Outflow (Cacat berasal dari hulu, baru terdeteksi di hilir)</text>

  <!-- Escape Curved Arrows (Red) -->
  <path d="M 145 112 C 145 56, 565 56, 565 112" fill="none" stroke="#e11d48" stroke-width="2.2" stroke-dasharray="6 3" marker-end="url(#arr-rose)"/>
  <rect x="305" y="55" width="124" height="20" rx="6" fill="#fff1f2" stroke="#fda4af"/>
  <text x="367" y="69" text-anchor="middle" font-size="10" font-weight="800" fill="#be123c">Escape: Inj -> Paint</text>

  <path d="M 595 112 C 595 54, 1055 54, 1055 112" fill="none" stroke="#e11d48" stroke-width="2.2" stroke-dasharray="6 3" marker-end="url(#arr-rose)"/>
  <rect x="760" y="53" width="142" height="20" rx="6" fill="#fff1f2" stroke="#fda4af"/>
  <text x="831" y="67" text-anchor="middle" font-size="10" font-weight="800" fill="#be123c">Escape: Paint -> Customer</text>

  <!-- 5 Stage Boxes -->
  <!-- Stage 1 -->
  <g filter="url(#card-shadow)">
    <rect x="40" y="114" width="190" height="162" rx="10" fill="#f0fdfa" stroke="#0f766e" stroke-width="1.6"/>
    <rect x="40" y="114" width="190" height="28" rx="10" fill="#0f766e"/>
    <text x="135" y="133" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">TAHAP 1 · INJECTION</text>
    <text x="135" y="160" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">KIIC Injection Floor</text>
    <text x="135" y="177" text-anchor="middle" font-size="10" fill="#475569">Input Awal (Initial Input)</text>
    <rect x="52" y="190" width="166" height="74" rx="7" fill="#ffffff" stroke="#ccfbf1"/>
    <text x="62" y="208" font-size="10.2" fill="#334155">• Detection NG %</text>
    <text x="62" y="225" font-size="10.2" fill="#b45309" font-weight="700">• True Origin (On-Site + Esc)</text>
    <text x="62" y="242" font-size="10.2" fill="#047857" font-weight="700">• FPY₁ = OK₁ / Checked₁</text>
    <text x="62" y="258" font-size="10.2" fill="#be123c">• Escape Out -> Hilir</text>
  </g>

  <!-- Stage 2 -->
  <g filter="url(#card-shadow)">
    <rect x="262" y="114" width="190" height="162" rx="10" fill="#f8fafc" stroke="#64748b" stroke-width="1.4" stroke-dasharray="5 3"/>
    <rect x="262" y="114" width="190" height="28" rx="10" fill="#475569"/>
    <text x="357" y="133" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">TAHAP 2 · LASER</text>
    <text x="357" y="160" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">KIIC Laser Scoring</text>
    <text x="357" y="177" text-anchor="middle" font-size="10" fill="#64748b">Opsional / Auto-Skip jika 0 cek</text>
    <rect x="274" y="190" width="166" height="74" rx="7" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="284" y="210" font-size="10.2" fill="#475569">Jika 0 qty pada part polos:</text>
    <text x="284" y="228" font-size="10.2" fill="#0f766e" font-weight="700">• Dilewati otomatis</text>
    <text x="284" y="246" font-size="10.2" fill="#475569">• Tidak merusak perkalian</text>
    <text x="284" y="260" font-size="10.2" fill="#475569">  RTY berantai</text>
  </g>

  <!-- Stage 3 -->
  <g filter="url(#card-shadow)">
    <rect x="484" y="114" width="190" height="162" rx="10" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.6"/>
    <rect x="484" y="114" width="190" height="28" rx="10" fill="#4f46e5"/>
    <text x="579" y="133" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">TAHAP 3 · PAINTING</text>
    <text x="579" y="160" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">Painting &amp; Buffing</text>
    <text x="579" y="177" text-anchor="middle" font-size="10" fill="#475569">Deteksi + Asal Cacat Cat</text>
    <rect x="496" y="190" width="166" height="74" rx="7" fill="#ffffff" stroke="#c7d2fe"/>
    <text x="506" y="208" font-size="10.2" fill="#334155">• Detection NG %</text>
    <text x="506" y="225" font-size="10.2" fill="#b45309" font-weight="700">• Origin: Paint vs Inj</text>
    <text x="506" y="242" font-size="10.2" fill="#047857" font-weight="700">• FPY₃ = OK₃ / Checked₃</text>
    <text x="506" y="258" font-size="10.2" fill="#be123c">• Escape Out -> Assy/Cust</text>
  </g>

  <!-- Stage 4 (Parallel) -->
  <g filter="url(#card-shadow)">
    <rect x="706" y="114" width="212" height="162" rx="10" fill="#f0fdfa" stroke="#0d9488" stroke-width="1.6"/>
    <rect x="706" y="114" width="212" height="28" rx="10" fill="#0d9488"/>
    <text x="812" y="133" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">TAHAP 4 · ASSEMBLY (PARALEL)</text>
    <rect x="718" y="150" width="90" height="32" rx="6" fill="#ffffff" stroke="#14b8a6"/>
    <text x="763" y="170" text-anchor="middle" font-size="10.2" font-weight="700" fill="#0f766e">AS1 (1st Fl)</text>
    <rect x="816" y="150" width="90" height="32" rx="6" fill="#ffffff" stroke="#14b8a6"/>
    <text x="861" y="170" text-anchor="middle" font-size="10.2" font-weight="700" fill="#0f766e">AS2 (2nd Fl)</text>
    <rect x="718" y="190" width="188" height="74" rx="7" fill="#ffffff" stroke="#ccfbf1"/>
    <text x="728" y="208" font-size="10.2" fill="#334155">• Gabung AS1 + AS2 di Tahap 4</text>
    <text x="728" y="225" font-size="10.2" fill="#047857" font-weight="700">• FPY₄ = ΣOK₄ / ΣChecked₄</text>
    <text x="728" y="242" font-size="10.2" fill="#334155">• Disposisi: Rework / Scrap</text>
    <text x="728" y="258" font-size="10.2" fill="#be123c">• Lolos akhir -> Claim Cust</text>
  </g>

  <!-- Stage 5 -->
  <g filter="url(#card-shadow)">
    <rect x="950" y="114" width="210" height="162" rx="10" fill="#fff1f2" stroke="#e11d48" stroke-width="1.6"/>
    <rect x="950" y="114" width="210" height="28" rx="10" fill="#be123c"/>
    <text x="1055" y="133" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">TAHAP 5 · CUSTOMER</text>
    <text x="1055" y="160" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">MMKI / ADM / HPM</text>
    <text x="1055" y="177" text-anchor="middle" font-size="10" fill="#475569">External Area &amp; Delivery Log</text>
    <rect x="962" y="190" width="186" height="74" rx="7" fill="#ffffff" stroke="#fecdd3"/>
    <text x="972" y="208" font-size="10.2" fill="#334155">• Qty Delivery (DO Log)</text>
    <text x="972" y="225" font-size="10.2" fill="#be123c" font-weight="700">• Qty Claim Customer</text>
    <text x="972" y="242" font-size="10.2" fill="#4f46e5" font-weight="700">• Customer PPM Real-Time</text>
    <text x="972" y="258" font-size="10.2" fill="#334155">• Masuk Final Scrap NG</text>
  </g>

  <!-- Forward Stage Arrows -->
  <line x1="230" y1="195" x2="260" y2="195" stroke="#0f766e" stroke-width="2.5" marker-end="url(#arr-teal)"/>
  <line x1="452" y1="195" x2="482" y2="195" stroke="#0f766e" stroke-width="2.5" marker-end="url(#arr-teal)"/>
  <line x1="674" y1="195" x2="704" y2="195" stroke="#0f766e" stroke-width="2.5" marker-end="url(#arr-teal)"/>
  <line x1="918" y1="195" x2="948" y2="195" stroke="#0f766e" stroke-width="2.5" marker-end="url(#arr-teal)"/>

  <!-- Bottom 6 Formula Cards (2 rows x 3 cols) -->
  <g filter="url(#card-shadow)">
    <rect x="20" y="314" width="374" height="98" rx="10" fill="#ffffff" stroke="#0f766e" stroke-width="1.3"/>
    <text x="36" y="338" font-size="12" font-weight="800" fill="#0f766e">1. End-to-End First-Pass NG Rate (RTY)</text>
    <text x="36" y="362" font-size="11.2" font-weight="700" fill="#0f172a" font-family="Consolas, monospace">RTY = FPY₁ × FPY₂ × ... × FPYₙ</text>
    <text x="36" y="381" font-size="11.2" font-weight="700" fill="#0f766e" font-family="Consolas, monospace">E2E First-Pass NG = (1 - RTY) × 100%</text>
    <text x="36" y="400" font-size="10" fill="#64748b">Hanya memakai baris is_first_pass = true; tahap 0 cek dilewati.</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="413" y="314" width="374" height="98" rx="10" fill="#ffffff" stroke="#e11d48" stroke-width="1.3"/>
    <text x="429" y="338" font-size="12" font-weight="800" fill="#be123c">2. Final Scrap NG Rate (No Double-Count)</text>
    <text x="429" y="362" font-size="10.8" font-weight="700" fill="#0f172a" font-family="Consolas, monospace">Final Scrap = Menu Scrap + Defect SCRAP + Claim</text>
    <text x="429" y="381" font-size="11" font-weight="700" fill="#be123c" font-family="Consolas, monospace">Rate = (Final Scrap / Initial Input Awal) × 100%</text>
    <text x="429" y="400" font-size="10" fill="#64748b">Part yang di-rework &amp; OK tidak dihitung sebagai cacat final.</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="806" y="314" width="374" height="98" rx="10" fill="#ffffff" stroke="#4f46e5" stroke-width="1.3"/>
    <text x="822" y="338" font-size="12" font-weight="800" fill="#3730a3">3. Customer PPM</text>
    <text x="822" y="364" font-size="11.2" font-weight="700" fill="#0f172a" font-family="Consolas, monospace">PPM = (Qty Claim / Qty Delivery) × 1,000,000</text>
    <text x="822" y="384" font-size="10.2" fill="#475569">Sumber: customer_delivery_logs (fallback: NG area Customer)</text>
    <text x="822" y="400" font-size="10" fill="#64748b">Mendukung pelacakan lintas tanggal pada Basis Lot/DO.</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="20" y="426" width="374" height="96" rx="10" fill="#ffffff" stroke="#334155" stroke-width="1.2"/>
    <text x="36" y="450" font-size="12" font-weight="800" fill="#0f172a">4. Detection NG Rate (per Gate / Area)</text>
    <text x="36" y="474" font-size="11" font-weight="700" fill="#334155" font-family="Consolas, monospace">Detection % = (Total NG / (OK + NG)) × 100%</text>
    <text x="36" y="495" font-size="10" fill="#64748b">Mengukur kepekaan Q-Gate menemukan cacat di pos tersebut.</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="413" y="426" width="374" height="96" rx="10" fill="#ffffff" stroke="#d97706" stroke-width="1.2"/>
    <text x="429" y="450" font-size="12" font-weight="800" fill="#b45309">5. True Origin Rate (Performa Asli Proses)</text>
    <text x="429" y="474" font-size="10.8" font-weight="700" fill="#334155" font-family="Consolas, monospace">Origin % = ((On-Site + Escaped) / Checked) × 100%</text>
    <text x="429" y="495" font-size="10" fill="#64748b">Cacat asal Inj yg ketemu di Paint tetap dibebankan ke Injection.</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="806" y="426" width="374" height="96" rx="10" fill="#ffffff" stroke="#be123c" stroke-width="1.2"/>
    <text x="822" y="450" font-size="12" font-weight="800" fill="#be123c">6. Escape / Outflow Rate &amp; Cross-Tab</text>
    <text x="822" y="474" font-size="10.8" font-weight="700" fill="#334155" font-family="Consolas, monospace">Escape % = (Escaped NG / (OK + Repair)) × 100%</text>
    <text x="822" y="495" font-size="10" fill="#64748b">Matriks Origin × Detection memisahkan data Legacy secara transparan.</text>
  </g>
</svg>
  `;
}

export function svgErdRbacMasterChain() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <!-- Domain Zones -->
  <rect x="14" y="14" width="372" height="512" rx="11" fill="#eef2ff" stroke="#c7d2fe" stroke-width="1.2"/>
  <text x="200" y="35" text-anchor="middle" font-size="11.5" font-weight="800" fill="#3730a3">DOMAIN 1 · ACCESS CONTROL &amp; RBAC (8 TABEL)</text>

  <rect x="402" y="14" width="372" height="512" rx="11" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1.2"/>
  <text x="588" y="35" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f766e">DOMAIN 2A · WORKSTATION, VIDEO &amp; AREA (9 TABEL)</text>

  <rect x="790" y="14" width="396" height="512" rx="11" fill="#fffbeb" stroke="#fde68a" stroke-width="1.2"/>
  <text x="988" y="35" text-anchor="middle" font-size="11.5" font-weight="800" fill="#92400e">DOMAIN 2B · PART MASTER &amp; Q-GATE CHAIN (10 TABEL)</text>

  <!-- Domain 1 Tables -->
  ${erdTable(28, 48, 166, 'roles', '#4338ca', [
    'PK id',
    'name (unique)',
    'is_system / is_active',
    'workstation_bound',
    'requires_employee_id',
  ])}
  ${erdTable(208, 48, 166, 'users', '#3730a3', [
    'PK id',
    'FK role_id -> roles',
    'username / emp_id',
    'plant (KIIC/GIIC/CUST)',
    'FK customer_area_id',
    'FK assigned_computer',
    'mfa_enabled / active',
  ])}
  ${erdTable(28, 198, 166, 'permissions', '#4f46e5', [
    'PK id',
    'key (unique)',
    'label',
    'group (scrap/chain)',
  ])}
  ${erdTable(208, 224, 166, 'role_permissions', '#6366f1', [
    'FK role_id -> roles',
    'FK permission_id -> perms',
  ], 'M:N')}
  ${erdTable(28, 326, 166, 'menu_registry', '#4f46e5', [
    'PK key',
    'FK parent_key -> self',
    'route · sort_order',
    'FK required_permission',
    'is_active / is_available',
  ])}
  ${erdTable(208, 326, 166, 'role_menus', '#6366f1', [
    'FK role_id -> roles',
    'FK menu_key -> menu',
  ], 'M:N')}
  ${erdTable(208, 412, 166, 'role_area_scopes', '#6366f1', [
    'FK role_id -> roles',
    'FK working_area_id',
    'area_reference',
  ])}
  ${erdTable(28, 456, 166, 'user_import_ops', '#64748b', [
    'PK operation_id (UUID)',
    'FK actor_user_id',
  ])}

  <!-- Domain 2A Tables -->
  ${erdTable(416, 48, 168, 'computers', '#0f766e', [
    'PK computer_code',
    'name · location',
    'plant (KIIC/GIIC)',
    'ip_address · last_seen',
  ])}
  ${erdTable(594, 48, 168, 'barcode_folders', '#0f766e', [
    'PK id',
    'barcode · plant (UQ)',
    'part_name · folder_path',
    'FK created_by -> users',
  ])}
  ${erdTable(416, 174, 168, 'scan_logs', '#0d9488', [
    'PK id (bigint)',
    'FK computer_code',
    'FK folder_id -> folders',
    'barcode · plant · status',
  ])}
  ${erdTable(594, 174, 168, 'folder_videos', '#0d9488', [
    'PK id',
    'FK folder_id -> folders',
    'filename · media_type',
    'sort_order · duration',
  ])}
  ${erdTable(416, 298, 176, 'inspection_working_areas', '#0f766e', [
    'PK id',
    'code · name',
    'area_type (int/ext)',
    'plant · site_plant',
    'source_check_areas[]',
    'part_scope_mode',
  ])}
  ${erdTable(602, 298, 160, 'inspection_qgates', '#0d9488', [
    'PK id',
    'code · name · plant',
    'FK working_area_id',
    'is_active · sort_order',
  ])}
  ${erdTable(416, 446, 346, 'Reference Masters (3 Tabel)', '#334155', [
    'inspection_shifts (code, start_time 08:00/20:00)',
    'inspection_types (initial / recheck) · inspection_methods',
  ])}

  <!-- Domain 2B Tables -->
  ${erdTable(804, 48, 184, 'part_variants', '#b45309', [
    'PK id',
    'part_number · plant',
    'model · customer',
    'check_area_code',
    'FK flow_template_id',
    'material_description',
    'unique_code · is_active',
  ])}
  ${erdTable(1000, 48, 174, 'process_flow_templates', '#d97706', [
    'PK id',
    'plant · code (UQ)',
    'name · description',
    'is_default · is_active',
  ])}
  ${erdTable(1000, 172, 174, 'process_flow_stages', '#d97706', [
    'PK id',
    'FK template_id',
    'stage_order · label',
    'FK working_area_id',
    'is_optional',
  ])}
  ${erdTable(804, 214, 184, 'Part Relasi (4 Tabel)', '#92400e', [
    'part_variant_areas (M:N)',
    'part_variant_subparts (M:N)',
    'part_ng_types (M:N)',
    'part_barcode_aliases (1:N)',
  ])}
  ${erdTable(804, 336, 184, 'ng_types & subparts', '#b45309', [
    'ng_types (id, code, name,',
    '  ng_group, plant)',
    'subparts (id, code, name,',
    '  plant, is_active)',
  ])}
  ${erdTable(1000, 314, 174, 'ng_type_origin_defaults', '#d97706', [
    'PK ng_type_id, plant',
    'FK ng_type_id -> ng_types',
    'FK origin_area_id -> area',
  ])}
  ${erdTable(804, 444, 370, 'master_import_operations', '#64748b', [
    'PK operation_id (UUID) · FK actor_user_id',
    'import_target · inserted_count · updated_count',
  ])}

  <!-- Key Cross-Relation Lines (routed cleanly through empty corridors) -->
  <line x1="194" y1="88" x2="206" y2="88" stroke="#4338ca" stroke-width="1.8" marker-end="url(#arr-indigo)"/>
  <line x1="594" y1="145" x2="594" y2="172" stroke="#0f766e" stroke-width="1.8" marker-end="url(#arr-teal)"/>
  <line x1="500" y1="145" x2="500" y2="172" stroke="#0f766e" stroke-width="1.8" marker-end="url(#arr-teal)"/>
  <line x1="602" y1="350" x2="594" y2="350" stroke="#0f766e" stroke-width="1.8" marker-end="url(#arr-teal)"/>
  <line x1="988" y1="126" x2="998" y2="126" stroke="#d97706" stroke-width="1.8" marker-end="url(#arr-amber)"/>
  <line x1="1087" y1="145" x2="1087" y2="170" stroke="#d97706" stroke-width="1.8" marker-end="url(#arr-amber)"/>
  <line x1="896" y1="194" x2="896" y2="212" stroke="#b45309" stroke-width="1.8" marker-end="url(#arr-amber)"/>
  <line x1="988" y1="365" x2="998" y2="365" stroke="#d97706" stroke-width="1.8" marker-end="url(#arr-amber)"/>
  <path d="M 1000 207 L 782 207 L 782 288 L 504 288 L 504 296" fill="none" stroke="#0f766e" stroke-width="1.6" stroke-dasharray="4 3" marker-end="url(#arr-teal)"/>
  <path d="M 374 440 L 394 440 L 394 340 L 414 340" fill="none" stroke="#4f46e5" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arr-indigo)"/>
</svg>
  `;
}

export function svgErdInspectionTransactions() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <rect x="14" y="14" width="1172" height="332" rx="12" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1.3"/>
  <text x="32" y="36" font-size="11.5" font-weight="800" fill="#0f766e">DOMAIN 3A · TRANSAKSI INSPEKSI HARIAN, DETAIL NG, FOTO BUKTI, FORM C PENGGANTI &amp; APPROVAL</text>

  <rect x="14" y="358" width="1172" height="168" rx="12" fill="#fffbeb" stroke="#fde68a" stroke-width="1.3"/>
  <text x="32" y="380" font-size="11.5" font-weight="800" fill="#92400e">DOMAIN 3B · LAPORAN SCRAP, CUSTOMER DELIVERY (PPM) &amp; IMPORT EXCEL HISTORIS</text>

  <!-- Main Inspection Chain -->
  ${erdTable(28, 50, 232, 'inspection_batches', '#0f766e', [
    'PK id · receipt_code (UQ)',
    'operation_id (UUID idempoten)',
    'plant · working_date · status',
    'FK shift_id · FK qgate_id',
    'FK working_area_id (Detection)',
    'FK actor_user_id / inspector',
    'source_type (form/excel)',
    'client_submitted_at (offline)',
    'FK import_job_id',
    'area / shift / qgate snapshots',
  ], '30 cols')}

  ${erdTable(294, 50, 234, 'inspection_lines', '#0d9488', [
    'PK id · line_order',
    'FK batch_id -> batches',
    'FK part_variant_id -> parts',
    'FK method_id · FK subpart_id',
    'part_number · model · customer',
    'total_ok · total_ng · repair',
    'is_first_pass (RTY)',
    'lot_no · kanban_id · do_number',
    'replacement (JSONB + 5 SJ)',
    'historical_anomaly_flag',
  ], '28 cols')}

  ${erdTable(562, 50, 236, 'inspection_line_defects', '#0f766e', [
    'PK id',
    'FK line_id -> lines',
    'FK ng_type_id -> ng_types',
    'FK subpart_id -> subparts',
    'ng_qty · repair_ok_qty',
    'FK origin_area_id (Chain!)',
    'origin_area_name_snapshot',
    'disposition (REWORK/SCRAP/',
    '  SORTING/CONCESSION)',
    'specified_ng_part',
  ], '14 cols')}

  ${erdTable(832, 50, 178, 'inspection_line_photos', '#0284c7', [
    'PK id',
    'FK batch_id -> batches',
    'FK line_id -> lines',
    'FK defect_id -> defects',
    'photo_order (1..3)',
    'storage_path · mime_type',
    'file_size (<= 1 MB)',
    'FK uploaded_by -> users',
  ])}

  ${erdTable(1024, 50, 148, 'inspection_edit_req', '#4f46e5', [
    'PK id',
    'FK batch_id',
    'operation_id (UUID)',
    'FK requested_by',
    'before_snapshot',
    'proposed_payload',
    'status (pend/appr/rej)',
    'FK reviewed_by',
  ])}

  <!-- Bottom Row: Scrap, Delivery, Imports -->
  ${erdTable(28, 392, 270, 'scrap_reports', '#b45309', [
    'PK id · plant · report_date',
    'FK part_variant_id -> part_variants',
    'part_number · model · customer · qty',
    'FK origin_area_id · origin_snapshot',
    'FK created_by · created_by_name · notes',
  ], '19 cols')}

  ${erdTable(322, 392, 272, 'customer_delivery_logs', '#4f46e5', [
    'PK id · plant · delivery_date',
    'customer · do_number',
    'FK part_variant_id -> part_variants',
    'qty_delivery · qty_claim (PPM)',
    'FK created_by · created_by_name',
  ], '15 cols')}

  ${erdTable(618, 392, 260, 'irq_import_jobs', '#475569', [
    'PK id · operation_id (UUID)',
    'FK actor_user_id · file_sha256',
    'source_format · status',
    'total_rows · valid_rows · anomaly',
    'created_at · committed_at',
  ], '23 cols')}

  ${erdTable(902, 392, 270, 'irq_import_staging & aliases', '#64748b', [
    'irq_import_staging (FK job_id, chunk_index,',
    '  rows_json JSONB)',
    'inspector_aliases (historical_name,',
    '  FK mapped_user_id, merged_into_label)',
  ])}

  <!-- Arrows -->
  <line x1="260" y1="150" x2="292" y2="150" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <text x="276" y="142" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0f766e">1:N</text>

  <line x1="528" y1="150" x2="560" y2="150" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <text x="544" y="142" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0f766e">1:N</text>

  <line x1="798" y1="150" x2="830" y2="150" stroke="#0284c7" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <text x="814" y="142" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0284c7">1:3</text>

  <path d="M 144 268 L 144 332 L 1098 332 L 1098 228" fill="none" stroke="#4f46e5" stroke-width="1.8" stroke-dasharray="5 3" marker-end="url(#arr-indigo)"/>
  <text x="390" y="324" text-anchor="middle" font-size="9.8" font-weight="700" fill="#4f46e5">batch_id -> inspection_edit_requests (Approval Edit Operator 24 Jam)</text>

  <line x1="878" y1="452" x2="900" y2="452" stroke="#475569" stroke-width="1.8" marker-end="url(#arr-slate)"/>

  <!-- Highlight pill for Concurrency Indexes (kept clear of x=1098 vertical line) -->
  <rect x="650" y="264" width="386" height="58" rx="9" fill="#ffffff" stroke="#0f766e" stroke-width="1.2"/>
  <text x="664" y="281" font-size="10.2" font-weight="800" fill="#0f766e">Concurrency &amp; Chain Indexes (020–023)</text>
  <text x="664" y="297" font-size="9.4" fill="#334155" font-family="Consolas, monospace">• active_plant_date · part_number_batch · replacement_req</text>
  <text x="664" y="312" font-size="9.4" fill="#334155" font-family="Consolas, monospace">• edit_req_batch_status · defects_origin · scrap_origin</text>
</svg>
  `;
}

export function svgErdQualityAndGovernance() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <rect x="14" y="12" width="1172" height="292" rx="12" fill="#fff1f2" stroke="#fecdd3" stroke-width="1.3"/>
  <text x="32" y="33" font-size="11.5" font-weight="800" fill="#be123c">DOMAIN 4 · QUALITY ACTIONS (TEMPORARY ACTION, TROUBLE 4M &amp; CARS / SHORTING REPORTS — 6 TABEL)</text>

  <rect x="14" y="314" width="1172" height="214" rx="12" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1.3"/>
  <text x="32" y="335" font-size="11.5" font-weight="800" fill="#0f172a">DOMAIN 5 · GOVERNANCE, AUDIT LOG, LIVE PRESENCE, API STUDIO &amp; RUNTIME CONFIG (7 TABEL)</text>

  <!-- Domain 4 -->
  ${erdTable(28, 46, 214, 'inspection_temp_actions', '#be123c', [
    'PK id · plant',
    'FK batch_id -> batches',
    'FK working_area_id',
    'FK part_variant_id',
    'part_number · model',
    'total_ok / ng / repair',
    'action_notes · FK created_by',
  ], '16 cols')}

  ${erdTable(28, 224, 214, 'temp_action_photos', '#e11d48', [
    'PK id · FK temp_action_id',
    'photo_order · storage_path',
  ])}

  ${erdTable(272, 46, 248, 'trouble_registrations', '#be123c', [
    'PK id · FK batch_id (UQ)',
    'plant · status · severity',
    'title · kind_of_problem',
    '4M Analysis (Man/Mach/Mat/Met)',
    'containment_24h · cars_ret_3d',
    'countermeasure_adoption_3d',
    'lesson_learned · yokotenkai',
    'doc_review · effectiveness_3m',
    'FK registered_by · updated_by',
  ], '44 cols')}

  ${erdTable(552, 46, 200, 'cars_templates', '#4f46e5', [
    'PK id',
    'template_type (cars/short)',
    'name · description',
    'schema_json (Drag&Drop)',
    'is_default · is_active',
    'FK created_by · updated_by',
  ])}

  ${erdTable(782, 46, 200, 'cars_reports', '#3730a3', [
    'PK id · report_number',
    'report_type · plant',
    'FK template_id -> templates',
    'FK trouble_id -> troubles',
    'template_schema_snapshot',
    'part_number · title · status',
    'form_data_json (JSONB)',
    'FK created_by · updated_by',
  ], '18 cols')}

  ${erdTable(1004, 46, 168, 'cars_attachments', '#6366f1', [
    'PK id',
    'FK report_id -> reports',
    'FK trouble_id -> troubles',
    'category · plant · title',
    'original_name · mime',
    'storage_path · file_size',
    'FK uploaded_by -> users',
  ])}

  <!-- Domain 5 -->
  ${erdTable(28, 350, 220, 'audit_logs', '#0f172a', [
    'PK id (bigint)',
    'FK actor_user_id -> users',
    'action · entity_type · entity_id',
    'plant (KIIC/GIIC/CUST)',
    'before_value (JSONB)',
    'after_value (JSONB)',
    'created_at (indexed)',
  ])}

  ${erdTable(264, 350, 214, 'user_live_sessions', '#0f766e', [
    'PK session_key',
    'FK user_id -> users',
    'platform (web/apk/pwa)',
    'device_label · plant',
    'current_route · ip_address',
    'last_seen_at · is_online',
  ])}

  ${erdTable(494, 350, 218, 'external_api_endpoints', '#0369a1', [
    'PK id · slug (unique)',
    'name · category · max_rows',
    'sql_query (SELECT Only!)',
    'default_params (JSONB)',
    'is_active · FK created_by',
  ])}

  ${erdTable(728, 350, 210, 'external_api_keys & logs', '#0284c7', [
    'api_keys (id, key_prefix,',
    '  key_hash, allowed_endpoints)',
    'api_logs (id, endpoint_slug,',
    '  FK api_key_id, status_code,',
    '  row_count, duration_ms)',
  ])}

  ${erdTable(954, 350, 218, 'runtime & migrations', '#334155', [
    'app_runtime_config (1 row:',
    '  primary/public_url, mode,',
    '  force_switch_clients, apk)',
    'qgate_schema_migrations',
    '  (id, checksum, applied_at)',
  ])}

  <!-- Arrows Domain 4 (attached directly to card borders, zero detached lines) -->
  <line x1="135" y1="203" x2="135" y2="222" stroke="#be123c" stroke-width="1.8" marker-end="url(#arr-rose)"/>
  <line x1="242" y1="128" x2="270" y2="128" stroke="#be123c" stroke-width="1.8" stroke-dasharray="4 3" marker-end="url(#arr-rose)"/>
  <line x1="752" y1="114" x2="780" y2="114" stroke="#4f46e5" stroke-width="2" marker-end="url(#arr-indigo)"/>
  <line x1="982" y1="114" x2="1002" y2="114" stroke="#4f46e5" stroke-width="2" marker-end="url(#arr-indigo)"/>
  <path d="M 520 218 L 766 218 L 766 170 L 780 170" fill="none" stroke="#be123c" stroke-width="1.8" marker-end="url(#arr-rose)"/>
  <path d="M 396 238 L 396 276 L 1088 276 L 1088 204" fill="none" stroke="#6366f1" stroke-width="1.6" stroke-dasharray="4 3" marker-end="url(#arr-indigo)"/>

  <!-- Arrows Domain 5 -->
  <line x1="712" y1="414" x2="726" y2="414" stroke="#0284c7" stroke-width="1.8" marker-end="url(#arr-teal)"/>
</svg>
  `;
}

export function svgDataFlowAndStateMachine() {
  return `
<svg viewBox="0 0 1200 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" font-family="'Segoe UI', system-ui, sans-serif">
  ${DEFS}
  <rect width="1200" height="540" rx="14" fill="#f8fafc"/>

  <!-- TOP: DATA LIFECYCLE PIPELINE -->
  <rect x="18" y="18" width="1164" height="194" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3"/>
  <text x="36" y="42" font-size="12" font-weight="800" fill="#0f766e" letter-spacing="0.6">A. ALUR DATA END-TO-END (REQUEST -> VALIDASI -> ACID POSTGRESQL -> NOTIFIKASI &amp; ANALITIK)</text>

  <g filter="url(#card-shadow)">
    <rect x="34" y="60" width="196" height="130" rx="10" fill="#f0fdfa" stroke="#0f766e" stroke-width="1.5"/>
    <text x="132" y="83" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f766e">1. Capture Input</text>
    <text x="48" y="105" font-size="10.4" fill="#334155">• Laser EDA52 / Kamera</text>
    <text x="48" y="123" font-size="10.4" fill="#334155">• UUID operation_id</text>
    <text x="48" y="141" font-size="10.4" fill="#334155">• Kompres foto <= 1 MB</text>
    <text x="48" y="159" font-size="10.4" fill="#334155">• Offline Queue Fallback</text>
    <text x="48" y="177" font-size="10.2" fill="#0f766e" font-weight="700">InspectionForm / Scrap</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="264" y="60" width="204" height="130" rx="10" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.5"/>
    <text x="366" y="83" text-anchor="middle" font-size="11.5" font-weight="800" fill="#3730a3">2. Validasi &amp; Guard</text>
    <text x="278" y="105" font-size="10.4" fill="#334155">• JWT + RBAC Permission</text>
    <text x="278" y="123" font-size="10.4" fill="#334155">• Plant &amp; GPS Area Scope</text>
    <text x="278" y="141" font-size="10.4" fill="#334155">• Validasi OK/NG &amp; File</text>
    <text x="278" y="159" font-size="10.4" fill="#334155">• Cek 24h Window Operator</text>
    <text x="278" y="177" font-size="10.2" fill="#3730a3" font-weight="700">auth.ts · validation.ts</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="502" y="60" width="212" height="130" rx="10" fill="#fffbeb" stroke="#d97706" stroke-width="1.5"/>
    <text x="608" y="83" text-anchor="middle" font-size="11.5" font-weight="800" fill="#b45309">3. ACID Transaction</text>
    <text x="516" y="105" font-size="10.4" fill="#334155">• BEGIN ... COMMIT/ROLLBACK</text>
    <text x="516" y="123" font-size="10.4" fill="#334155">• lock_timeout + retry 40P01</text>
    <text x="516" y="141" font-size="10.4" fill="#334155">• Snapshot Nama Master</text>
    <text x="516" y="159" font-size="10.4" fill="#334155">• Insert audit_logs JSONB</text>
    <text x="516" y="177" font-size="10.2" fill="#b45309" font-weight="700">PostgreSQL 18 + /uploads</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="748" y="60" width="194" height="130" rx="10" fill="#fff1f2" stroke="#e11d48" stroke-width="1.5"/>
    <text x="845" y="83" text-anchor="middle" font-size="11.5" font-weight="800" fill="#be123c">4. Triggers &amp; Alert</text>
    <text x="762" y="105" font-size="10.4" fill="#334155">• Re-Occurrence >= 2x/hari</text>
    <text x="762" y="123" font-size="10.4" fill="#334155">• Notif Approval Edit</text>
    <text x="762" y="141" font-size="10.4" fill="#334155">• Notif Pengganti Form C</text>
    <text x="762" y="159" font-size="10.4" fill="#334155">• Auto Folder /videos</text>
    <text x="762" y="177" font-size="10.2" fill="#be123c" font-weight="700">reoccurrence.ts · Navbar</text>
  </g>

  <g filter="url(#card-shadow)">
    <rect x="976" y="60" width="190" height="130" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.5"/>
    <text x="1071" y="83" text-anchor="middle" font-size="11.5" font-weight="800" fill="#047857">5. Output &amp; BI</text>
    <text x="990" y="105" font-size="10.4" fill="#334155">• Dashboard + Chain RTY</text>
    <text x="990" y="123" font-size="10.4" fill="#334155">• ExcelJS 3-Sheet Export</text>
    <text x="990" y="141" font-size="10.4" fill="#334155">• PDF CARS &amp; Barcode A4</text>
    <text x="990" y="159" font-size="10.4" fill="#334155">• API Studio Read-Only</text>
    <text x="990" y="177" font-size="10.2" fill="#047857" font-weight="700">chainAnalytics · dashboard</text>
  </g>

  <line x1="230" y1="125" x2="262" y2="125" stroke="#0f766e" stroke-width="2.2" marker-end="url(#arr-teal)"/>
  <line x1="468" y1="125" x2="500" y2="125" stroke="#4f46e5" stroke-width="2.2" marker-end="url(#arr-indigo)"/>
  <line x1="714" y1="125" x2="746" y2="125" stroke="#d97706" stroke-width="2.2" marker-end="url(#arr-amber)"/>
  <line x1="942" y1="125" x2="974" y2="125" stroke="#e11d48" stroke-width="2.2" marker-end="url(#arr-rose)"/>

  <!-- BOTTOM: 3 STATE MACHINES -->
  <!-- SM 1: Edit Request -->
  <rect x="18" y="232" width="372" height="290" rx="12" fill="#ffffff" stroke="#c7d2fe" stroke-width="1.3"/>
  <rect x="18" y="232" width="372" height="32" rx="12" fill="#4f46e5"/>
  <text x="204" y="253" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">B1. STATE: APPROVAL EDIT INSPEKSI (24 JAM)</text>

  <rect x="104" y="286" width="200" height="44" rx="22" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.5"/>
  <text x="204" y="305" text-anchor="middle" font-size="11.5" font-weight="800" fill="#3730a3">PENDING</text>
  <text x="204" y="321" text-anchor="middle" font-size="9.8" fill="#475569">Operator ajukan koreksi &lt;= 24h</text>

  <rect x="38" y="388" width="150" height="54" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.5"/>
  <text x="113" y="410" text-anchor="middle" font-size="11.5" font-weight="800" fill="#047857">APPROVED</text>
  <text x="113" y="427" text-anchor="middle" font-size="9.6" fill="#334155">Apply payload + Audit</text>

  <rect x="220" y="388" width="150" height="54" rx="10" fill="#fff1f2" stroke="#e11d48" stroke-width="1.5"/>
  <text x="295" y="410" text-anchor="middle" font-size="11.5" font-weight="800" fill="#be123c">REJECTED</text>
  <text x="295" y="427" text-anchor="middle" font-size="9.6" fill="#334155">Data asli utuh + catatan</text>

  <path d="M 164 330 L 113 386" fill="none" stroke="#059669" stroke-width="2" marker-end="url(#arr-teal)"/>
  <path d="M 244 330 L 295 386" fill="none" stroke="#e11d48" stroke-width="2" marker-end="url(#arr-rose)"/>
  <text x="204" y="476" text-anchor="middle" font-size="10.2" fill="#475569">Approver: Supervisor · Admin QC · Super Admin</text>
  <text x="204" y="495" text-anchor="middle" font-size="10" fill="#64748b">before_snapshot &amp; reviewed_by tersimpan permanen</text>

  <!-- SM 2: Replacement & Delivery -->
  <rect x="414" y="232" width="372" height="290" rx="12" fill="#ffffff" stroke="#99f6e4" stroke-width="1.3"/>
  <rect x="414" y="232" width="372" height="32" rx="12" fill="#0f766e"/>
  <text x="600" y="253" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">B2. STATE: PART PENGGANTI &amp; 5 SURAT JALAN</text>

  <rect x="464" y="284" width="272" height="44" rx="10" fill="#fffbeb" stroke="#d97706" stroke-width="1.5"/>
  <text x="600" y="303" text-anchor="middle" font-size="11.2" font-weight="800" fill="#b45309">REQUESTED · BELUM DIKIRIM</text>
  <text x="600" y="319" text-anchor="middle" font-size="9.8" fill="#475569">Checklist per Jenis NG (Part / Spesifik + Qty)</text>

  <rect x="464" y="362" width="272" height="48" rx="10" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.5"/>
  <text x="600" y="382" text-anchor="middle" font-size="11.2" font-weight="800" fill="#3730a3">APPROVED (QTY BISA DIEDIT)</text>
  <text x="600" y="399" text-anchor="middle" font-size="9.8" fill="#475569">Nama Approver + Waktu Tercatat Otomatis</text>

  <rect x="464" y="444" width="272" height="54" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.6"/>
  <text x="600" y="466" text-anchor="middle" font-size="11.5" font-weight="800" fill="#047857">SUDAH DIKIRIM</text>
  <text x="600" y="484" text-anchor="middle" font-size="9.8" fill="#334155">Upload 1 s.d. 5 Dokumen PDF / Foto Surat Jalan</text>

  <line x1="600" y1="328" x2="600" y2="360" stroke="#4f46e5" stroke-width="2" marker-end="url(#arr-indigo)"/>
  <line x1="600" y1="410" x2="600" y2="442" stroke="#059669" stroke-width="2" marker-end="url(#arr-teal)"/>

  <!-- SM 3: Trouble 4M & CARS -->
  <rect x="810" y="232" width="372" height="290" rx="12" fill="#ffffff" stroke="#fecdd3" stroke-width="1.3"/>
  <rect x="810" y="232" width="372" height="32" rx="12" fill="#be123c"/>
  <text x="996" y="253" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">B3. STATE: TROUBLE 4M &amp; CARS LIFECYCLE</text>

  <rect x="860" y="280" width="272" height="40" rx="10" fill="#fff1f2" stroke="#e11d48" stroke-width="1.5"/>
  <text x="996" y="298" text-anchor="middle" font-size="11.2" font-weight="800" fill="#be123c">1. OPEN</text>
  <text x="996" y="313" text-anchor="middle" font-size="9.6" fill="#475569">Tandai dari Riwayat / Alert Re-Occurrence</text>

  <rect x="860" y="340" width="272" height="42" rx="10" fill="#fffbeb" stroke="#d97706" stroke-width="1.5"/>
  <text x="996" y="358" text-anchor="middle" font-size="11.2" font-weight="800" fill="#b45309">2. IN PROGRESS (4M + +24H)</text>
  <text x="996" y="374" text-anchor="middle" font-size="9.6" fill="#475569">Containment, Temporary Action &amp; Release CARS</text>

  <rect x="860" y="402" width="272" height="42" rx="10" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.5"/>
  <text x="996" y="420" text-anchor="middle" font-size="11.2" font-weight="800" fill="#3730a3">3. MONITORING (+3D &amp; 3 BLN)</text>
  <text x="996" y="436" text-anchor="middle" font-size="9.6" fill="#475569">CARS Answer, Adoption, Yokotenkai &amp; Review</text>

  <rect x="860" y="464" width="272" height="40" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="1.6"/>
  <text x="996" y="482" text-anchor="middle" font-size="11.2" font-weight="800" fill="#047857">4. CLOSED (VERIFIED)</text>
  <text x="996" y="497" text-anchor="middle" font-size="9.6" fill="#334155">Effectiveness 3 Bulan Terpenuhi + Arsip PDF</text>

  <line x1="996" y1="320" x2="996" y2="338" stroke="#d97706" stroke-width="2" marker-end="url(#arr-amber)"/>
  <line x1="996" y1="382" x2="996" y2="400" stroke="#4f46e5" stroke-width="2" marker-end="url(#arr-indigo)"/>
  <line x1="996" y1="444" x2="996" y2="462" stroke="#059669" stroke-width="2" marker-end="url(#arr-teal)"/>
</svg>
  `;
}
