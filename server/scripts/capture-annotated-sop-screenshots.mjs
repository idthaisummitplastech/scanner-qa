import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SERVER_ROOT, '..');
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'qa', 'images');

const require = createRequire(import.meta.url);
const { chromium } = require('C:/laragon/bin/nodejs/node-v22/node_modules/playwright');
const jwt = require(path.join(SERVER_ROOT, 'node_modules', 'jsonwebtoken'));
const { JWT_SECRET } = require(path.join(SERVER_ROOT, 'dist', 'config.js'));
const { pool } = require(path.join(SERVER_ROOT, 'dist', 'db.js'));

const BASE_URL = process.env.SOP_BASE_URL || 'http://127.0.0.1:3012';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const VIEWPORT = { width: 1440, height: 920 };
const SCALE = 1.5; // crisp 2160px retina PNG, lightweight for A4 PDF
const SOP_ONLY = String(process.env.SOP_ONLY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const isSelectedShot = (filename) => SOP_ONLY.length === 0 || SOP_ONLY.some((token) => filename.startsWith(token));

fs.mkdirSync(OUT_DIR, { recursive: true });

async function getSuperAdminId() {
    const res = await pool.query(
        `SELECT u.id, u.username, r.name AS role_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE LOWER(TRIM(r.name)) = 'super admin' AND COALESCE(u.is_active, true) = true
         ORDER BY u.id ASC
         LIMIT 1`
    );
    if (!res.rows[0]) {
        throw new Error('Tidak ditemukan user Super Admin aktif untuk pengambilan screenshot SOP.');
    }
    return res.rows[0];
}

/**
 * Draws crisp numbered highlight circles/boxes over exact DOM coordinates (no text pills obscuring UI),
 * then composites a crisp bottom legend bar directly onto the saved PNG so non-IT users immediately see
 * each numbered step without any overlap or truncated labels.
 */
async function annotateAndCapture(page, compositorPage, filename, callouts, customWidth = VIEWPORT.width) {
    if (!isSelectedShot(filename)) return;
    await page.waitForTimeout(450);

    const results = await page.evaluate((specs) => {
        const prev = document.getElementById('__sop_annotate_root');
        if (prev) prev.remove();

        const vw = window.innerWidth;
        const vh = window.innerHeight;

        const root = document.createElement('div');
        root.id = '__sop_annotate_root';
        Object.assign(root.style, {
            position: 'fixed',
            inset: '0',
            width: `${vw}px`,
            height: `${vh}px`,
            pointerEvents: 'none',
            zIndex: '2147483647',
            fontFamily: 'Inter, Segoe UI, Arial, sans-serif',
        });

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', String(vw));
        svg.setAttribute('height', String(vh));
        Object.assign(svg.style, {
            position: 'absolute',
            inset: '0',
            width: '100%',
            height: '100%',
            overflow: 'visible',
        });

        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.innerHTML = `
            <filter id="sopGlow" x="-25%" y="-25%" width="150%" height="150%">
                <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.28" />
            </filter>
        `;
        svg.appendChild(defs);
        root.appendChild(svg);

        function isVisible(el) {
            if (!el) return false;
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
            const r = el.getBoundingClientRect();
            return r.width > 4 && r.height > 4 && r.bottom > 2 && r.top < vh - 2 && r.right > 2 && r.left < vw - 2;
        }

        function clampRectToViewport(r) {
            const left = Math.max(4, r.left);
            const top = Math.max(4, r.top);
            const right = Math.min(vw - 4, r.right);
            const bottom = Math.min(vh - 4, r.bottom);
            if (right - left < 8 || bottom - top < 8) return null;
            return { left, top, right, bottom, width: right - left, height: bottom - top };
        }

        function matchSpec(spec) {
            // 1. Multi-selector union bounding box (for groups of sibling controls/buttons/cards)
            if (Array.isArray(spec.unionSelectors)) {
                const rects = [];
                for (const item of spec.unionSelectors) {
                    const sel = typeof item === 'string' ? item : item.selector;
                    const txtFilter = typeof item === 'string' ? null : item.textIncludes;
                    const els = Array.from(document.querySelectorAll(sel)).filter((el) => {
                        if (!isVisible(el)) return false;
                        if (txtFilter && !(el.textContent || '').toLowerCase().includes(txtFilter.toLowerCase())) return false;
                        return true;
                    });
                    for (const el of els) {
                        const r = el.getBoundingClientRect();
                        if (r.width < vw * 0.96 && r.height < vh * 0.75) {
                            rects.push(r);
                        }
                    }
                }
                if (rects.length > 0) {
                    const union = {
                        left: Math.min(...rects.map((r) => r.left)),
                        top: Math.min(...rects.map((r) => r.top)),
                        right: Math.max(...rects.map((r) => r.right)),
                        bottom: Math.max(...rects.map((r) => r.bottom)),
                    };
                    return clampRectToViewport(union);
                }
            }

            // 2. Strict CSS selector (+ optional text/svg filters) — never falls back to huge wrappers!
            if (spec.selector) {
                const all = Array.from(document.querySelectorAll(spec.selector));
                const matches = all.filter((el) => {
                    if (!isVisible(el)) return false;
                    const r = el.getBoundingClientRect();
                    if (r.width > vw * 0.95 && r.height > vh * 0.85) return false;
                    if (spec.hasSvgClass && !el.querySelector(`svg.${spec.hasSvgClass}`)) return false;
                    if (spec.textAny && Array.isArray(spec.textAny)) {
                        const txt = (el.textContent || '').toLowerCase();
                        if (!spec.textAny.some((n) => txt.includes(n.toLowerCase()))) return false;
                    }
                    if (spec.textIncludes) {
                        if (!(el.textContent || '').toLowerCase().includes(spec.textIncludes.toLowerCase())) return false;
                    }
                    return true;
                });
                if (matches.length > 0) {
                    const el = spec.nth ? matches[spec.nth] || matches[0] : matches[0];
                    const target = spec.closest ? el.closest(spec.closest) || el : el;
                    return clampRectToViewport(target.getBoundingClientRect());
                }
            }

            // 3. Explicit text matching on headings/labels/buttons when selector omitted
            if (spec.textExact || spec.textIncludes || spec.textAny) {
                const needles = spec.textAny
                    ? spec.textAny.map((s) => s.toLowerCase())
                    : [(spec.textExact || spec.textIncludes).toLowerCase()];
                const candidates = Array.from(
                    document.querySelectorAll('button, a, label, span, h1, h2, h3, th, td, input, select')
                ).filter((el) => {
                    if (!isVisible(el)) return false;
                    const txt = (el.textContent || '').trim().toLowerCase();
                    if (!txt) return false;
                    if (spec.textExact) return needles.some((n) => txt === n);
                    return needles.some((n) => txt.includes(n));
                });
                candidates.sort((a, b) => {
                    const ra = a.getBoundingClientRect();
                    const rb = b.getBoundingClientRect();
                    return ra.width * ra.height - rb.width * rb.height;
                });
                if (candidates[0]) {
                    const targetEl = spec.closest ? candidates[0].closest(spec.closest) || candidates[0] : candidates[0];
                    const r = targetEl.getBoundingClientRect();
                    if (r.width < vw * 0.95 && r.height < vh * 0.85) {
                        return clampRectToViewport(r);
                    }
                }
            }
            return null;
        }

        const placedBadges = [];
        const report = [];

        function badgesOverlap(a, b) {
            return !(a.right + 4 < b.left || a.left - 4 > b.right || a.bottom + 4 < b.top || a.top - 4 > b.bottom);
        }

        specs.forEach((spec, idx) => {
            const rawRect = matchSpec(spec);
            const numText = String(spec.num || idx + 1);
            if (!rawRect) {
                report.push({ num: numText, label: spec.label, found: false });
                return;
            }

            const pad = spec.pad ?? 6;
            const left = Math.max(4, rawRect.left - pad);
            const top = Math.max(4, rawRect.top - pad);
            const right = Math.min(vw - 4, rawRect.right + pad);
            const bottom = Math.min(vh - 4, rawRect.bottom + pad);
            const width = Math.max(18, right - left);
            const height = Math.max(18, bottom - top);

            const color = spec.color || '#dc2626';
            const fillColor = spec.fill === 'none'
                ? 'none'
                : color === '#d97706' ? 'rgba(245, 158, 11, 0.08)' : 'rgba(239, 68, 68, 0.08)';
            const radius = spec.shape === 'oval'
                ? Math.min(999, Math.min(width, height) / 2)
                : Math.min(16, Math.min(width, height) / 4);

            // Outer crisp white halo so red/amber ring pops cleanly against teal/slate/dark backgrounds
            const halo = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            halo.setAttribute('x', String(left));
            halo.setAttribute('y', String(top));
            halo.setAttribute('width', String(width));
            halo.setAttribute('height', String(height));
            halo.setAttribute('rx', String(radius));
            halo.setAttribute('fill', fillColor);
            halo.setAttribute('stroke', '#ffffff');
            halo.setAttribute('stroke-width', '6.5');
            halo.setAttribute('stroke-opacity', '0.94');
            svg.appendChild(halo);

            // Vivid highlight ring
            const ring = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            ring.setAttribute('x', String(left));
            ring.setAttribute('y', String(top));
            ring.setAttribute('width', String(width));
            ring.setAttribute('height', String(height));
            ring.setAttribute('rx', String(radius));
            ring.setAttribute('fill', 'none');
            ring.setAttribute('stroke', color);
            ring.setAttribute('stroke-width', '3.5');
            ring.setAttribute('filter', 'url(#sopGlow)');
            svg.appendChild(ring);

            // Smart corner numbered badge placement that never collides with earlier badges
            const badgeSize = 28;
            const cornerCandidates = [
                { x: left - 12, y: top - 12 },
                { x: right - badgeSize + 12, y: top - 12 },
                { x: left - 12, y: bottom - badgeSize + 12 },
                { x: right - badgeSize + 12, y: bottom - badgeSize + 12 },
                { x: left + width / 2 - badgeSize / 2, y: top - 16 },
                { x: right + 6, y: top + height / 2 - badgeSize / 2 },
            ];
            if (spec.preferCorner === 'bottom-left') {
                cornerCandidates.unshift({ x: left - 12, y: bottom - badgeSize + 12 });
            } else if (spec.preferCorner === 'bottom-right') {
                cornerCandidates.unshift({ x: right - badgeSize + 12, y: bottom - badgeSize + 12 });
            }
            let bx = cornerCandidates[0].x;
            let by = cornerCandidates[0].y;
            for (const cand of cornerCandidates) {
                const cx = Math.max(4, Math.min(vw - badgeSize - 4, cand.x));
                const cy = Math.max(4, Math.min(vh - badgeSize - 4, cand.y));
                const box = { left: cx, top: cy, right: cx + badgeSize, bottom: cy + badgeSize };
                if (!placedBadges.some((b) => badgesOverlap(b, box))) {
                    bx = cx;
                    by = cy;
                    placedBadges.push(box);
                    break;
                }
            }
            if (placedBadges.length <= idx) {
                bx = Math.max(4, Math.min(vw - badgeSize - 4, bx));
                by = Math.max(4, Math.min(vh - badgeSize - 4, by));
                placedBadges.push({ left: bx, top: by, right: bx + badgeSize, bottom: by + badgeSize });
            }

            const dot = document.createElement('div');
            dot.textContent = numText;
            Object.assign(dot.style, {
                position: 'fixed',
                left: `${bx}px`,
                top: `${by}px`,
                width: `${badgeSize}px`,
                height: `${badgeSize}px`,
                borderRadius: '999px',
                background: color,
                border: '2.5px solid #ffffff',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '13.5px',
                fontWeight: '800',
                boxShadow: '0 4px 10px rgba(15, 23, 42, 0.36)',
            });
            root.appendChild(dot);

            report.push({ num: numText, label: spec.label, found: true });
        });

        document.body.appendChild(root);
        return report;
    }, callouts);

    const shotBuffer = await page.screenshot({ type: 'png' });

    await page.evaluate(() => {
        const el = document.getElementById('__sop_annotate_root');
        if (el) el.remove();
    });

    // Composite a clean crisp white legend bar right underneath the screenshot so every number (1, 2, 3...)
    // has its full Indonesian instruction right inside the image without covering ANY UI control.
    const dataUri = `data:image/png;base64,${shotBuffer.toString('base64')}`;
    const isNarrow = customWidth <= 560;
    await compositorPage.setViewportSize({ width: customWidth, height: 1400 });
    const legendHtml = `
        <!doctype html>
        <html>
        <head>
        <meta charset="utf-8" />
        <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body {
                background: #f8fafc;
                font-family: Inter, "Segoe UI", Arial, sans-serif;
                width: ${customWidth}px;
                overflow: hidden;
            }
            .frame {
                border: 2px solid #cbd5e1;
                background: #ffffff;
                overflow: hidden;
            }
            .shot {
                display: block;
                width: 100%;
                height: auto;
                border-bottom: 2px solid #cbd5e1;
            }
            .legend {
                padding: ${isNarrow ? '10px 12px' : '14px 20px'};
                background: #ffffff;
                display: grid;
                grid-template-columns: ${isNarrow ? '1fr' : 'repeat(2, minmax(0, 1fr))'};
                gap: ${isNarrow ? '8px' : '10px 24px'};
            }
            .item {
                display: flex;
                align-items: center;
                gap: 10px;
                font-size: ${isNarrow ? '12px' : '14px'};
                font-weight: 600;
                color: #0f172a;
                line-height: 1.35;
            }
            .badge {
                width: 24px;
                height: 24px;
                border-radius: 999px;
                color: #ffffff;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                font-size: 12.5px;
                font-weight: 800;
                flex-shrink: 0;
            }
        </style>
        </head>
        <body>
            <div class="frame" id="wrap">
                <img class="shot" src="${dataUri}" />
                <div class="legend">
                    ${callouts
                        .map((c, idx) => {
                            const num = c.num || idx + 1;
                            const bg = c.color || '#dc2626';
                            const cleanText = String(c.label || '').replace(/^\d+\.\s*/, '');
                            return `<div class="item"><span class="badge" style="background:${bg}">${num}</span><span>${cleanText}</span></div>`;
                        })
                        .join('')}
                </div>
            </div>
        </body>
        </html>
    `;

    await compositorPage.setContent(legendHtml, { waitUntil: 'load' });
    const wrapLoc = compositorPage.locator('#wrap');
    const outPath = path.join(OUT_DIR, filename);
    await wrapLoc.screenshot({ path: outPath, type: 'png' });

    console.log(`[SOP Capture] ${filename}:`, results.map((r) => `${r.num}:${r.found ? 'OK' : 'MISS'}`).join(', '));
}

async function run() {
    const superAdmin = await getSuperAdminId();
    const token = jwt.sign({ id: superAdmin.id }, JWT_SECRET, { expiresIn: '2h' });
    console.log(`Menggunakan akun QA "${superAdmin.username}" (id=${superAdmin.id}) untuk capture SOP...`);

    const browser = await chromium.launch({
        executablePath: CHROME_PATH,
        headless: true,
        args: ['--disable-gpu', '--no-sandbox'],
    });

    try {
        const compositorCtx = await browser.newContext({
            viewport: { width: VIEWPORT.width, height: 1200 },
            deviceScaleFactor: SCALE,
        });
        const compositorPage = await compositorCtx.newPage();

        // 1. Login Page (unauthenticated, Light mode)
        {
            const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
            await ctx.addInitScript(() => {
                localStorage.setItem('qgate_theme', 'light');
                localStorage.removeItem('qgate_token');
            });
            const page = await ctx.newPage();
            await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
            await page.fill('input[name="username"], input[autocomplete="username"]', '12345');
            await page.fill('input[type="password"]', 'KataSandiContoh');
            await annotateAndCapture(page, compositorPage, '01-login-screen.png', [
                { num: 1, selector: 'input[name="username"], input[autocomplete="username"]', label: 'Isi NIK atau Username resmi akun Anda' },
                { num: 2, selector: 'input[type="password"]', label: 'Isi Password (tersimpan aman lewat Pengelola Sandi Browser)' },
                { num: 3, selector: 'label', textIncludes: 'Ingat NIK', label: 'Centang agar NIK / Username otomatis terisi lain waktu' },
                { num: 4, selector: 'button[type="submit"]', label: 'Klik tombol Masuk setelah Username & Password terisi', color: '#d97706' },
            ]);
            await ctx.close();
        }

        // Authenticated Super Admin context
        const authCtx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
        await authCtx.addInitScript((jwtToken) => {
            localStorage.setItem('qgate_theme', 'light');
            localStorage.setItem('qgate_token', jwtToken);
        }, token);
        const page = await authCtx.newPage();

        // 2. Main Shell & Two-Level Auto-Hide Side Nav + Top Navbar Shortcuts
        await page.goto(`${BASE_URL}/inspections`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(600);
        const opsRailBtn = page.locator('aside button', { hasText: 'Ops' }).first();
        if (await opsRailBtn.isVisible().catch(() => false)) {
            await opsRailBtn.hover();
            await page.waitForTimeout(350);
        }
        await annotateAndCapture(page, compositorPage, '02-navigasi-utama.png', [
            { num: 1, selector: 'aside button', textIncludes: 'Ops', label: 'Arahkan kursor / klik kategori Side Nav (Ops, Plant, Admin)' },
            { num: 2, selector: 'aside a[href="/trouble-registration"]', closest: 'div.space-y-1, nav, div.rounded-2xl', label: 'Panel menu melayang otomatis menutup setelah halaman dipilih' },
            {
                num: 3,
                unionSelectors: ['header a[href="/inspections/new"]', 'header a[href="/trouble-registration"]'],
                label: 'Shortcut cepat bilah atas ke Input Inspeksi & Trouble Registration',
            },
            {
                num: 4,
                unionSelectors: [
                    { selector: 'header button', textIncludes: 'Mbps' },
                    'header button:has(svg.lucide-bell)',
                ],
                label: 'Indikator kecepatan koneksi jaringan & Lonceng Notifikasi Supervisor',
                color: '#d97706',
            },
            { num: 5, selector: 'header button', textAny: ['Super Admin', 'Administrator', 'QA'], label: 'Menu Akun kanan atas (Portal SOP, Ganti Sandi, Keluar)' },
        ]);
        await page.mouse.move(950, 450);
        await page.waitForTimeout(400);

        // 3. Input Inspeksi - Top: Location -> Area Kerja -> Part Number
        await page.goto(`${BASE_URL}/inspections/new`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const locSelect3 = page.locator('select').filter({ hasText: /Pilih Location|Location/i }).first();
        if (await locSelect3.isVisible().catch(() => false)) {
            const locOpts = await locSelect3.locator('option').allInnerTexts();
            const validIdx = locOpts.findIndex((t, idx) => idx > 0 && t.trim() && !/pilih/i.test(t));
            if (validIdx > 0) {
                await locSelect3.selectOption({ index: validIdx });
                await page.waitForTimeout(450);
            }
        }
        await annotateAndCapture(page, compositorPage, '03-input-inspeksi-location-part.png', [
            { num: 1, selector: 'button', textIncludes: 'Scan Kamera Location', label: 'Scan barcode Location pakai Kamera HP atau tombol fisik laser EDA52' },
            { num: 2, selector: 'select', textAny: ['Location', 'QGate', 'KIIC', 'GIIC'], label: 'Kolom Location muncul paling awal (Operator pakai scan; Leader+ bisa pilih manual)' },
            { num: 3, selector: 'main input[placeholder*="Otomatis terisi"], main select[aria-label*="Area Kerja"], main [data-error-key="working_area_id"] input', label: 'Area Kerja otomatis terisi & tersimpan sampai scan Location baru', color: '#d97706' },
            { num: 4, selector: '[data-error-key="line-0-part_variant_id"] input', label: 'Scan / cari Part Number dulu agar Total OK, Total NG & Detail NG terbuka' },
        ]);

        // 4. Input Inspeksi - Bottom: Total NG > 0 -> Rincian Jenis NG, Spesifik Part NG, Foto per Detail NG & Kirim
        const partInput = page.locator('[data-error-key="line-0-part_variant_id"] input').first();
        if (await partInput.isVisible().catch(() => false)) {
            await partInput.click();
            await page.waitForTimeout(550);
            const firstOptionBtn = page.locator('[data-error-key="line-0-part_variant_id"] div.divide-y button').first();
            if (await firstOptionBtn.isVisible().catch(() => false)) {
                await firstOptionBtn.click();
                await page.waitForTimeout(450);
            }
        }
        const totalNgInput = page.locator('[data-error-key="line-0-total_ng"] input[type="number"]').first();
        if ((await totalNgInput.isVisible().catch(() => false)) && !(await totalNgInput.isDisabled().catch(() => true))) {
            await totalNgInput.fill('1');
            await page.waitForTimeout(500);
        }
        await page.locator('[data-error-key="line-0-defects"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await annotateAndCapture(page, compositorPage, '04-input-inspeksi-detail-ng-foto.png', [
            { num: 1, selector: '[data-error-key="line-0-defect-0-ng_type_id"] select', label: 'Pilih Jenis NG (jenis tersering pada part tampil paling atas)' },
            { num: 2, selector: '[data-error-key="line-0-defect-0-ng_type_id"] + div select', label: 'Pilih Spesifik Part NG dari dropdown master subpart', color: '#d97706' },
            { num: 3, selector: '[data-error-key="line-0-defect-0-photos"]', label: 'Unggah maks. 3 Foto Bukti untuk Detail NG ini (maks. 1 MB/foto)' },
            { num: 4, selector: 'button[type="submit"], button', textIncludes: 'Kirim Data Inspeksi', label: 'Klik Kirim Data (isian part otomatis reset, Location & Area tetap)' },
        ]);

        // 5. Riwayat Input & Tandai Trouble + Ekspor + Antrean Approval
        await page.goto(`${BASE_URL}/inspections`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(600);
        await annotateAndCapture(page, compositorPage, '05-riwayat-dan-trouble-toggle.png', [
            { num: 1, selector: 'button', textIncludes: 'Ekspor', label: 'Unduh Riwayat Input dalam format Excel (.xlsx), CSV, atau PDF' },
            { num: 2, selector: 'button', textIncludes: 'Antrean Approval', label: 'Tab Antrean Approval Perubahan & konfirmasi Supervisor', color: '#d97706' },
            {
                num: 3,
                unionSelectors: ['select[aria-label="Filter Plant"]', 'select[aria-label="Filter Status Trouble"]', 'button:has(svg.lucide-sliders-horizontal)'],
                label: 'Saring Plant (KIIC/GIIC/Customer), Status Trouble, Tanggal & Shift',
            },
            { num: 4, selector: 'button', textIncludes: 'Tandai Trouble', label: 'Checklist Tandai Trouble untuk masukkan batch ke Trouble Registration (Leader+)' },
        ]);

        // 6. Trouble Registration
        await page.goto(`${BASE_URL}/trouble-registration`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(600);
        await annotateAndCapture(page, compositorPage, '06-trouble-registration.png', [
            {
                num: 1,
                selector: 'div.grid',
                textIncludes: 'Total',
                label: 'Ringkasan kasus (Total, Open, Investigasi, Countermeasure, Closed, Critical)',
            },
            { num: 2, selector: 'button', textIncludes: 'Ekspor', label: 'Ekspor daftar Trouble Registration ke Excel, CSV, atau PDF' },
            { num: 3, selector: 'thead input[type="checkbox"]', label: 'Centang baris kasus untuk membuka Hapus Massal (Bulk Delete)', color: '#d97706' },
            { num: 4, selector: 'button', textIncludes: 'Kelola', label: 'Klik Kelola untuk isi Status, Severity, PIC, Root Cause & Countermeasure' },
        ]);

        // 7. Dashboard Inspeksi & Repeat NG (Scroll carefully so filter bar AND Repeat NG both show!)
        await page.goto(`${BASE_URL}/inspection-dashboard`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(800);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(350);
        await annotateAndCapture(page, compositorPage, '07-dashboard-repeat-ng.png', [
            {
                num: 1,
                selector: 'div.grid',
                textIncludes: 'Semua Plant',
                label: 'Filter Plant (KIIC / GIIC / Customer) & Rentang Tanggal Periode',
            },
            { num: 2, selector: 'button', textIncludes: 'Unduh Excel', label: 'Unduh laporan Dashboard KPI & rincian Pareto (.xlsx)', color: '#d97706' },
            {
                num: 3,
                selector: 'h2, h3',
                textIncludes: 'Deteksi NG Berulang',
                closest: 'section.rounded-2xl',
                label: 'Deteksi Repeat NG — Klik part/grafik untuk buka Popup Kronologi & Foto NG',
            },
        ]);

        // 8. Data Master & Cetak Barcode A4 & Salin KIIC <-> GIIC
        await page.goto(`${BASE_URL}/master/kiic`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(600);
        const firstMasterCb = page.locator('tbody input[type="checkbox"]').first();
        if (await firstMasterCb.isVisible().catch(() => false)) {
            await firstMasterCb.check();
            await page.waitForTimeout(300);
        }
        await annotateAndCapture(page, compositorPage, '08-data-master-dan-barcode.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'button', textIncludes: 'Part Master' },
                    { selector: 'button', textIncludes: 'Spesifik Part NG' },
                    { selector: 'button', textIncludes: 'Jenis NG' },
                    { selector: 'button', textIncludes: 'Area Kerja' },
                    { selector: 'button', textIncludes: 'Referensi' },
                ],
                label: '6 Tab Data Master (Part, Spesifik Part NG, Jenis NG, Location, Area Kerja, Referensi)',
            },
            { num: 2, selector: 'main a[href*="/barcodes/"]', textIncludes: 'Cetak Barcode', label: 'Buka menu Cetak Label Barcode & QR Code siap cetak kertas A4' },
            { num: 3, selector: 'button', textIncludes: 'Impor KIIC', label: 'Impor Excel KIIC / GIIC (otomatis buat folder /videos)', color: '#d97706' },
            {
                num: 4,
                unionSelectors: [
                    { selector: 'button', textIncludes: 'Salin ke GIIC' },
                    { selector: 'button', textIncludes: 'Salin ke KIIC' },
                    { selector: 'button', textIncludes: 'Hapus Terpilih' },
                ],
                label: 'Salin massal ke GIIC/KIIC (anti-duplikat) & Hapus Terpilih dengan proteksi',
            },
        ]);

        // 9. Server & APK Config + Admin Side Nav (Khusus Super Admin)
        await page.goto(`${BASE_URL}/server-config`, { waitUntil: 'networkidle' });
        await page.evaluate(() => window.scrollTo(0, 140));
        await page.waitForTimeout(450);
        const adminRailBtn = page.locator('aside button', { hasText: 'Admin' }).first();
        if (await adminRailBtn.isVisible().catch(() => false)) {
            await adminRailBtn.hover();
            await page.waitForTimeout(350);
        }
        await annotateAndCapture(page, compositorPage, '09-admin-server-dan-sop.png', [
            { num: 1, selector: 'aside button', textIncludes: 'Admin', label: 'Kategori Admin Side Nav (Monitor User, API Studio, Server Config, SOP)' },
            { num: 2, selector: 'aside a[href="/sop"]', label: 'Menu Panduan & Unduh SOP (hanya tampil & bisa diakses Super Admin)', color: '#d97706' },
            { num: 3, selector: 'button', textIncludes: 'Simpan & Terapkan Konfigurasi', label: 'Simpan URL Server (LAN <-> Internet) & sinkronisasi otomatis ke semua APK' },
            { num: 4, selector: 'img[alt*="QR Konfigurasi"]', label: 'QR Code Config untuk dipindai di APK (khusus Super Admin setelah login)' },
        ]);
        await page.mouse.move(950, 450);
        await page.waitForTimeout(400);

        // 10. Portal & Unduh SOP (/sop)
        await page.goto(`${BASE_URL}/sop`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(900);
        await annotateAndCapture(page, compositorPage, '10-portal-unduh-sop.png', [
            { num: 1, selector: 'main button', textIncludes: 'Unduh PDF', label: 'Unduh Dokumen SOP lengkap bergambar & tabel dalam format PDF' },
            { num: 2, selector: 'main button', textIncludes: 'Versi Teks', label: 'Unduh versi Markdown (.md) untuk arsip teks', color: '#d97706' },
            { num: 3, selector: 'main input[placeholder*="Cari"]', label: 'Cari topik atau kata kunci cepat di dalam isi SOP' },
            { num: 4, selector: '#sop-reader-content', label: 'Area pratinjau SOP (gulir roda mouse/sentuh & klik gambar untuk zoom)' },
        ]);

        // 11. Cetak Barcode & QR Code A4 (/barcodes/kiic)
        await page.goto(`${BASE_URL}/barcodes/kiic`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const firstBarcodeCb = page.locator('main section div.divide-y > div').first();
        if (await firstBarcodeCb.isVisible().catch(() => false)) {
            await firstBarcodeCb.click();
            await page.waitForTimeout(300);
        }
        await annotateAndCapture(page, compositorPage, '11-cetak-barcode-a4.png', [
            {
                num: 1,
                selector: 'main nav[aria-label*="barcode"]',
                label: 'Pilih kategori label (Part, Area Kerja, Spesifik Part NG, Location, Jenis NG)',
            },
            {
                num: 2,
                selector: 'main section div.divide-y > div',
                label: 'Pilih item master & atur jumlah salinan label yang masuk antrean cetak',
                color: '#d97706',
            },
            { num: 3, selector: 'main button', textIncludes: 'Unduh PDF A4', label: 'Unduh lembar PDF ukuran A4 berisi Barcode 1D + QR Code siap tempel' },
            { num: 4, selector: 'main button', textIncludes: 'Cetak Langsung', label: 'Cetak langsung ke printer label / A4 dari browser' },
        ]);

        // 12. Monitor User Aktif (/active-users)
        await page.goto(`${BASE_URL}/active-users`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        await annotateAndCapture(page, compositorPage, '12-monitor-user-aktif.png', [
            { num: 1, selector: 'main div.grid', textIncludes: 'User Online', label: 'Ringkasan user aktif real-time (Web, APK Android, PWA & Plant)' },
            {
                num: 2,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Semua Platform' },
                    { selector: 'main button', textIncludes: 'PWA' },
                    'main select',
                ],
                label: 'Saring berdasarkan Platform (Web / APK / PWA) atau Plant',
                color: '#d97706',
            },
            { num: 3, selector: 'main label', textIncludes: 'Online Saja', label: 'Tampilkan hanya pengguna yang aktif dalam 3 menit terakhir' },
            { num: 4, selector: 'main table, main div.divide-y', label: 'Daftar perangkat (mis. Honeywell EDA52), halaman aktif, IP & waktu aktivitas' },
        ]);

        // 13. API Studio (/api-studio)
        await page.goto(`${BASE_URL}/api-studio`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const apiFormBtn = page.locator('main button:has-text("Uji Query")').first();
        if (await apiFormBtn.isVisible().catch(() => false)) {
            await apiFormBtn.scrollIntoViewIfNeeded();
            await page.waitForTimeout(300);
        }
        await annotateAndCapture(page, compositorPage, '13-api-studio.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Endpoint & Query' },
                    { selector: 'main button', textIncludes: 'API Keys' },
                    { selector: 'main button', textIncludes: 'Log Akses' },
                ],
                label: 'Tab Endpoint Query Builder, API Keys rahasia & Log Akses IT eksternal',
            },
            { num: 2, selector: 'main textarea', label: 'Editor query SQL SELECT (mode baca-saja/Read-Only, aman dari ubah data)', color: '#d97706' },
            { num: 3, selector: 'main button', textIncludes: 'Uji Query', label: 'Uji Query untuk melihat pratinjau hasil data sebelum dipublikasikan' },
            {
                num: 4,
                selector: 'main button',
                textAny: ['Publikasikan', 'Simpan Perubahan', 'Simpan Endpoint'],
                label: 'Publikasikan atau simpan perubahan endpoint API untuk tim IT eksternal',
            },
        ]);

        // 14. Manajemen User & Penempatan Operator (/users)
        await page.goto(`${BASE_URL}/users`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        await annotateAndCapture(page, compositorPage, '14-user-management-penempatan.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Daftar User' },
                    { selector: 'main button', textIncludes: 'Penempatan Operator' },
                ],
                label: 'Tab Daftar User & tab Penempatan Operator (Drag & Drop KIIC/GIIC/Customer)',
            },
            {
                num: 2,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Semua' },
                    { selector: 'main button', textIncludes: 'KIIC' },
                    { selector: 'main button', textIncludes: 'GIIC' },
                    { selector: 'main button', textIncludes: 'Customer' },
                ],
                label: 'Filter penempatan akun (Operator terkunci ketat ke Plant pilihannya)',
                color: '#d97706',
            },
            { num: 3, selector: 'main button', textIncludes: 'Tambah User', label: 'Tambah akun operator/staff baru (dapat dipakai Admin QC & Super Admin)' },
            { num: 4, selector: 'main tbody tr', label: 'Kelola akun: edit penempatan, kunci/buka blokir login, reset sandi & hapus' },
        ]);

        // 15. Public Scanner Mode (/scan)
        await page.goto(`${BASE_URL}/scan`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const scannerTabBtn = page.locator('main button', { hasText: 'Scanner' }).first();
        if (await scannerTabBtn.isVisible().catch(() => false)) {
            await scannerTabBtn.click();
            await page.waitForTimeout(350);
        }
        await annotateAndCapture(page, compositorPage, '15-scanner-dan-video.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Kamera' },
                    { selector: 'main button', textIncludes: 'Scanner' },
                ],
                label: 'Pilih mode Kamera HP atau Laser Scanner Honeywell (anti-bentrok hardware)',
            },
            { num: 2, selector: 'main input[aria-label*="Honeywell"]', label: 'Kotak penerima tembakan laser Honeywell EDA52 / Barcode Gun USB', color: '#d97706' },
            { num: 3, selector: 'main div.rounded-2xl', textIncludes: 'Verification', closest: 'div.lg\\:col-span-7, div.rounded-2xl', label: 'Panel kanan otomatis memutar video SOP kerja sesuai Part Number yang dipindai' },
        ]);

        // 16. Unduh APK Android & Update Tanpa Uninstall (/download-app)
        await page.goto(`${BASE_URL}/download-app`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        await annotateAndCapture(page, compositorPage, '16-download-apk-update.png', [
            { num: 1, selector: 'span', textIncludes: 'APK Siap Unduh', label: 'Info versi rilis APK aktif (update timpa langsung tanpa perlu uninstall)' },
            { num: 2, selector: 'a[download], a[href*="app-release/apk"]', textIncludes: 'System-QGate.apk', label: 'Klik tombol hijau untuk mengunduh file System-QGate.apk langsung ke HP / Honeywell' },
            { num: 3, selector: 'button', textIncludes: 'Salin Link Unduhan', label: 'Salin link unduhan APK untuk dibagikan via WhatsApp / grup tim', color: '#d97706' },
            { num: 4, selector: 'svg, img', closest: 'div.rounded-2xl, div.rounded-xl', textIncludes: 'QR', label: 'Scan QR Code langsung dari kamera HP untuk mengunduh APK' },
        ]);

        // 17. Tampilan Mobile / APK Honeywell EDA52 (430x860 + Floating Bottom Dock)
        {
            const mCtx = await browser.newContext({
                viewport: { width: 430, height: 940 },
                deviceScaleFactor: SCALE,
            });
            await mCtx.addInitScript((jwtToken) => {
                localStorage.setItem('qgate_theme', 'light');
                localStorage.setItem('qgate_token', jwtToken);
            }, token);
            const mPage = await mCtx.newPage();
            await mPage.goto(`${BASE_URL}/inspections/new`, { waitUntil: 'networkidle' });
            await mPage.waitForTimeout(700);
            const mLocSel = mPage.locator('main select').filter({ hasText: /Pilih Location|Location/i }).first();
            if (await mLocSel.isVisible().catch(() => false)) {
                const mOpts = await mLocSel.locator('option').allInnerTexts();
                const mIdx = mOpts.findIndex((t, idx) => idx > 0 && t.trim() && !/pilih/i.test(t));
                if (mIdx > 0) {
                    await mLocSel.selectOption({ index: mIdx });
                    await mPage.waitForTimeout(400);
                }
            }
            await mPage.evaluate(() => window.scrollTo(0, 315));
            await mPage.waitForTimeout(350);
            await annotateAndCapture(
                mPage,
                compositorPage,
                '17-mobile-apk-bottom-dock.png',
                [
                    { num: 1, selector: 'main button', textIncludes: 'Scan Kamera Location', label: 'Tombol scan barcode Location dengan kamera HP / laser samping EDA52' },
                    { num: 2, selector: 'main input[placeholder*="Otomatis terisi"], main select[aria-label*="Area Kerja"]', label: 'Kolom Area Kerja otomatis terisi saat Location dipilih/dipindai', color: '#d97706' },
                    { num: 3, selector: 'nav[aria-label*="Navigasi"], nav.fixed.bottom-0, div.fixed.bottom-3 nav, nav.fixed', label: 'Floating Bottom Tab Bar (navigasi 1 sentuhan: Input, Riwayat, Trouble, Dashboard)' },
                ],
                430
            );
            await mCtx.close();
        }

        // 18. Monitor Re-Occurrence Problem & Master Quality Report (/reoccurrence)
        await page.goto(`${BASE_URL}/reoccurrence`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(750);
        await annotateAndCapture(page, compositorPage, '18-reoccurrence-monitor.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Excel' },
                    { selector: 'main button', textIncludes: 'CSV' },
                    { selector: 'main button', textIncludes: 'PDF' },
                ],
                label: 'Ekspor laporan Re-Occurrence & Master Quality Report ke Excel, CSV, atau PDF',
            },
            {
                num: 2,
                unionSelectors: [
                    { selector: 'main select' },
                    { selector: 'main input[type="date"]' },
                ],
                label: 'Filter aktual berdasarkan Plant (KIIC/GIIC/Customer), Part, Jenis NG, Spesifik & Tanggal',
                color: '#d97706',
            },
            {
                num: 3,
                unionSelectors: [{ selector: 'main .reocc-kpi-card' }],
                label: 'Kartu KPI Manajemen (jumlah Part, Kombinasi Part+NG+Spesifik, Jenis NG & Spesifik)',
                fill: 'none',
            },
            {
                num: 4,
                selector: 'header button[aria-label*="Notifikasi"]',
                label: 'Lonceng Alert Re-Occurrence (>= 2x/hari) & Approval Edit untuk Non-Operator',
                color: '#d97706',
            },
            {
                num: 5,
                unionSelectors: [{ selector: 'main button.glass-card' }],
                label: 'Tile ringkasan per Plant (KIIC / GIIC / Customer) tampil sebagai kartu putih ber-border jelas di Mode Terang',
                fill: 'none',
            },
        ]);

        // 19. Temporary Action Mandiri di Riwayat Input (/inspections)
        await page.goto(`${BASE_URL}/inspections`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const taBtn = page.locator('main button', { hasText: 'Temp. Action' }).first();
        if (await taBtn.isVisible().catch(() => false)) {
            await taBtn.click();
            await page.waitForTimeout(550);
            await annotateAndCapture(page, compositorPage, '19-temporary-action-drawer.png', [
                { num: 1, selector: '[role="dialog"] button', textIncludes: 'Scan Barcode Area', label: 'Pilih atau scan barcode Area Kerja & Part (otomatis mengisi Part Name & Model)' },
                { num: 2, unionSelectors: [{ selector: '[role="dialog"] input[type="number"]' }], label: 'Isi angka hasil sortir mandiri (Total OK, Total NG, Total OK Repair)', color: '#d97706' },
                { num: 3, selector: '[role="dialog"] button', textIncludes: 'Tambah / Ambil Foto', label: 'Unggah hingga 3 foto bukti Temporary Action (maks. 1 MB/foto) tanpa mengubah data Operator' },
                { num: 4, selector: '[role="dialog"] button[type="submit"]', label: 'Simpan Temporary Action — otomatis muncul di Dashboard Inspeksi lengkap dengan nama PIC' },
            ]);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
        }

        // 20. Trouble Registration Terpadu: Evaluasi, 4M Analysis & Action Plan (/trouble-registration)
        await page.goto(`${BASE_URL}/trouble-registration`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        let kelolaBtn = page.locator('main button:visible', { hasText: 'Kelola' }).first();
        if (!(await kelolaBtn.isVisible().catch(() => false)) && isSelectedShot('20-trouble-4m-action-plan.png')) {
            // If no trouble record exists yet, register first active batch so modal can be demonstrated
            const firstBatchRes = await pool.query("SELECT id FROM inspection_batches WHERE status = 'active' ORDER BY id DESC LIMIT 1");
            if (firstBatchRes.rows[0]?.id) {
                await fetch(`${BASE_URL}/api/trouble/toggle`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ batch_id: firstBatchRes.rows[0].id, register: true }),
                }).catch(() => {});
                await page.reload({ waitUntil: 'networkidle' });
                await page.waitForTimeout(650);
                kelolaBtn = page.locator('main button:visible', { hasText: 'Kelola' }).first();
            }
        }
        if (await kelolaBtn.isVisible().catch(() => false)) {
            await kelolaBtn.click();
            await page.waitForTimeout(500);
            await annotateAndCapture(page, compositorPage, '20-trouble-4m-action-plan.png', [
                {
                    num: 1,
                    unionSelectors: [
                        { selector: '[role="dialog"] button', textIncludes: '1. Kejadian' },
                        { selector: '[role="dialog"] button', textIncludes: '2. Problem' },
                        { selector: '[role="dialog"] button', textIncludes: '3. Action Plan' },
                    ],
                    label: 'Navigasi cepat 3 bagian: Kejadian & Evaluasi, Problem & 4M, Action Plan & Status',
                },
                { num: 2, selector: '[role="dialog"] span', textIncludes: 'Occurance Place', closest: 'div.grid', label: 'Data kejadian otomatis dari input Operator (Occurance Place, Process, Date, Shift)', color: '#d97706' },
                {
                    num: 3,
                    unionSelectors: [
                        { selector: '[role="dialog"] div.rounded-xl', textIncludes: 'Production Operator' },
                        { selector: '[role="dialog"] div.rounded-xl', textIncludes: 'Quality Inspector' },
                        { selector: '[role="dialog"] div.rounded-xl', textIncludes: 'Inspector Evaluation' },
                    ],
                    label: 'Input manual evaluasi Production Operator, Quality Inspector (Founding/Outflow) & Repeated Claim',
                },
                { num: 4, selector: '[role="dialog"] button[type="submit"]', label: 'Simpan seluruh investigasi 4M, jadwal otomatis (+24H/+3D), Yokotenkai & Status sekaligus' },
            ]);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
        }

        // 21. Modul CARS, Shorting Reports & Drag-and-Drop Template Builder (/cars)
        if (isSelectedShot('21-cars-template-builder.png')) {
            await page.setViewportSize({ width: VIEWPORT.width, height: 1250 });
        }
        await page.goto(`${BASE_URL}/cars`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(650);
        const builderTab = page.locator('main button', { hasText: 'Template Builder' }).first();
        if (await builderTab.isVisible().catch(() => false)) {
            await builderTab.click();
            await page.waitForTimeout(500);
        }
        if (isSelectedShot('21-cars-template-builder.png')) {
            await page.evaluate(() => window.scrollTo(0, 170));
            await page.waitForTimeout(350);
        }
        await annotateAndCapture(page, compositorPage, '21-cars-template-builder.png', [
            {
                num: 1,
                unionSelectors: [
                    { selector: 'main button', textIncludes: 'Release CARS' },
                    { selector: 'main button', textIncludes: 'Shorting Reports' },
                    { selector: 'main button', textIncludes: 'CARS Answer' },
                    { selector: 'main button', textIncludes: 'Template Builder' },
                ],
                label: '4 tab utama: Release CARS, Shorting Reports, CARS Answer & Investigation, Template Builder',
            },
            { num: 2, selector: 'main h3', textIncludes: 'Palet Elemen Form', closest: 'div.glass-card', label: 'Palet Elemen Form: tarik (drag) atau klik elemen untuk menambah field ke kanvas', color: '#d97706', fill: 'none' },
            { num: 3, selector: 'main h3', textIncludes: 'Properti Elemen Terpilih', closest: 'div.glass-card', label: 'Properti Elemen Terpilih: ubah tipe, label, placeholder, opsi, kolom tabel & status wajib isi', fill: 'none' },
            { num: 4, selector: '[aria-label="Pratinjau langsung template"]', label: 'Pratinjau Langsung Template (Real-Time): tab Simulasi Form & Tampilan Dokumen langsung mengikuti perubahan', color: '#d97706', fill: 'none' },
            { num: 5, selector: 'main button', textIncludes: 'Simpan Template', label: 'Simpan Template / Update Template untuk menyimpan draf & mengatur template default', preferCorner: 'bottom-left' },
            { num: 6, selector: 'main button', textIncludes: 'Preview', label: 'Tombol Preview (atau Perbesar di panel pratinjau) membuka modal Preview Template interaktif', preferCorner: 'bottom-left' },
        ]);

        await authCtx.close();
        await compositorCtx.close();
    } finally {
        await browser.close();
        await pool.end();
    }
}

run().catch((err) => {
    console.error('[SOP Capture ERROR]', err);
    process.exit(1);
});
