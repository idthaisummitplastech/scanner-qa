import { Router, Request, Response } from 'express';
import QRCode from 'qrcode';
import type { PoolClient } from 'pg';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { stationLimiter } from '../middleware/rateLimit';
import { audit, errorResponse, fail } from '../access/administration';
import { cleanText, isSystemSuperAdmin } from '../irq/validation';
import { ensureTroubleBootstrap } from '../irq/troubleBootstrap';
import { findLatestApkRelease } from './appRelease';

const router = Router();

const VALID_MODES = ['lan_dev', 'internet', 'auto'] as const;
type ServerMode = (typeof VALID_MODES)[number];

const DEFAULT_PRIMARY_URL = 'http://192.168.2.10:3011';

interface RuntimeConfigRow {
    primary_server_url: string;
    public_internet_url: string;
    fallback_server_urls: string[];
    active_mode: ServerMode;
    force_switch_clients: boolean;
    apk_version_label: string;
    apk_release_notes: string;
    updated_at: string;
    updated_by_name?: string | null;
}

function isPrivateOrLocalHost(hostname: string): boolean {
    const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (host === 'localhost' || host === '::1') return true;
    if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (match172) {
        const second = Number(match172[1]);
        if (second >= 16 && second <= 31) return true;
    }
    if (!host.includes('.') && /^[a-z0-9-]+$/i.test(host)) return true;
    return /\.(local|lan|internal)$/i.test(host);
}

function validateOriginUrl(raw: unknown, allowEmpty = false): string {
    const trimmed = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
    if (!trimmed) {
        if (allowEmpty) return '';
        fail(400, 'Alamat server tidak boleh kosong (contoh: http://192.168.2.10:3011 atau https://qgate.perusahaan.com).');
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        fail(400, `Format URL "${trimmed}" tidak valid. Gunakan awalan http:// atau https://.`);
        throw new Error('Invalid URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        fail(400, 'Protokol server hanya mendukung http:// (Wi-Fi lokal) atau https:// (domain internet).');
    }
    if (parsed.username || parsed.password) {
        fail(400, 'URL server tidak boleh berisi username atau password.');
    }
    if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
        fail(400, 'Masukkan alamat origin saja tanpa path tambahan (contoh: https://qgate.perusahaan.com).');
    }
    const host = parsed.hostname.toLowerCase();
    if (/^169\.254\./.test(host)) {
        fail(400, 'Alamat IP link-local/metadata tidak diizinkan.');
    }
    if (parsed.protocol === 'http:' && !isPrivateOrLocalHost(host)) {
        fail(400, 'URL internet publik wajib memakai HTTPS (https://...). HTTP hanya untuk jaringan lokal pabrik.');
    }
    return parsed.origin;
}

function computeEffectiveUrl(cfg: RuntimeConfigRow): string {
    if (cfg.active_mode === 'internet' && cfg.public_internet_url) {
        return cfg.public_internet_url;
    }
    if (cfg.active_mode === 'auto' && cfg.public_internet_url) {
        return cfg.public_internet_url;
    }
    return cfg.primary_server_url || DEFAULT_PRIMARY_URL;
}

async function readRuntimeConfig(): Promise<RuntimeConfigRow> {
    try {
        const exists = await pool.query(
            "SELECT to_regclass(current_schema() || '.app_runtime_config') IS NOT NULL AS ok"
        );
        if (!exists.rows[0]?.ok) {
            return {
                primary_server_url: DEFAULT_PRIMARY_URL,
                public_internet_url: '',
                fallback_server_urls: [DEFAULT_PRIMARY_URL],
                active_mode: 'lan_dev',
                force_switch_clients: true,
                apk_version_label: '2.0.0',
                apk_release_notes: '',
                updated_at: new Date().toISOString(),
                updated_by_name: null,
            };
        }
        const res = await pool.query(
            `SELECT c.primary_server_url, c.public_internet_url, c.fallback_server_urls,
                    c.active_mode, c.force_switch_clients, c.apk_version_label,
                    c.apk_release_notes, c.updated_at, u.name AS updated_by_name
             FROM app_runtime_config c
             LEFT JOIN users u ON u.id = c.updated_by
             WHERE c.id = 1`
        );
        if (!res.rowCount) {
            return {
                primary_server_url: DEFAULT_PRIMARY_URL,
                public_internet_url: '',
                fallback_server_urls: [DEFAULT_PRIMARY_URL],
                active_mode: 'lan_dev',
                force_switch_clients: true,
                apk_version_label: '2.0.0',
                apk_release_notes: '',
                updated_at: new Date().toISOString(),
                updated_by_name: null,
            };
        }
        const row = res.rows[0];
        return {
            primary_server_url: row.primary_server_url || DEFAULT_PRIMARY_URL,
            public_internet_url: row.public_internet_url || '',
            fallback_server_urls: Array.isArray(row.fallback_server_urls) ? row.fallback_server_urls : [],
            active_mode: (VALID_MODES as readonly string[]).includes(row.active_mode)
                ? (row.active_mode as ServerMode)
                : 'lan_dev',
            force_switch_clients: Boolean(row.force_switch_clients),
            apk_version_label: row.apk_version_label || '2.0.0',
            apk_release_notes: row.apk_release_notes || '',
            updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
            updated_by_name: row.updated_by_name || null,
        };
    } catch {
        return {
            primary_server_url: DEFAULT_PRIMARY_URL,
            public_internet_url: '',
            fallback_server_urls: [DEFAULT_PRIMARY_URL],
            active_mode: 'lan_dev',
            force_switch_clients: true,
            apk_version_label: '2.0.0',
            apk_release_notes: '',
            updated_at: new Date().toISOString(),
            updated_by_name: null,
        };
    }
}

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

router.get('/endpoint', stationLimiter, async (_req: Request, res: Response) => {
    try {
        const cfg = await readRuntimeConfig();
        const effectiveUrl = computeEffectiveUrl(cfg);
        const candidates = Array.from(
            new Set(
                [
                    effectiveUrl,
                    cfg.public_internet_url,
                    cfg.primary_server_url,
                    ...cfg.fallback_server_urls,
                ].filter(Boolean)
            )
        );
        return res.json({
            success: true,
            primary_server_url: cfg.primary_server_url,
            public_internet_url: cfg.public_internet_url,
            fallback_server_urls: cfg.fallback_server_urls,
            active_mode: cfg.active_mode,
            effective_url: effectiveUrl,
            failover_candidates: candidates,
            force_switch_clients: cfg.force_switch_clients,
            apk_version_label: cfg.apk_version_label,
            updated_at: cfg.updated_at,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

async function assertSuperAdminActor(roleId: number): Promise<void> {
    const isSuper = await isSystemSuperAdmin(roleId, pool);
    if (!isSuper) {
        fail(403, 'Hanya Super Admin yang diizinkan mengakses atau mengubah konfigurasi server APK.');
    }
}

router.get(
    '/',
    requireAuth,
    requirePermission('server.config', 'app.server_config'),
    async (req: Request, res: Response) => {
        try {
            await assertSuperAdminActor(req.user!.role_id);
            await ensureTroubleBootstrap(pool);
            const cfg = await readRuntimeConfig();
            const effectiveUrl = computeEffectiveUrl(cfg);
            const qrPayload = `QGATE_SERVER::${effectiveUrl}`;
            const qrDataUrl = await QRCode.toDataURL(qrPayload, {
                width: 240,
                margin: 2,
                color: { dark: '#0f172a', light: '#ffffff' },
            });
            const apkRelease = findLatestApkRelease();
            return res.json({
                success: true,
                config: {
                    ...cfg,
                    effective_url: effectiveUrl,
                },
                qr_payload: qrPayload,
                qr_data_url: qrDataUrl,
                apk_release: apkRelease,
            });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.put(
    '/',
    requireAuth,
    requirePermission('server.config', 'app.server_config'),
    async (req: Request, res: Response) => {
        const client: PoolClient = await pool.connect();
        try {
            await assertSuperAdminActor(req.user!.role_id);
            await ensureTroubleBootstrap(pool);
            const actor = req.user!;
            const before = await readRuntimeConfig();

            const primaryUrl = validateOriginUrl(req.body?.primary_server_url || before.primary_server_url, false);
            const internetUrl = validateOriginUrl(req.body?.public_internet_url ?? before.public_internet_url, true);
            const modeRaw = typeof req.body?.active_mode === 'string' ? req.body.active_mode.trim().toLowerCase() : before.active_mode;
            if (!(VALID_MODES as readonly string[]).includes(modeRaw)) {
                fail(400, 'Mode koneksi server tidak valid. Pilih: LAN Dev, Internet Publik, atau Auto.');
            }
            const activeMode = modeRaw as ServerMode;
            if (activeMode === 'internet' && !internetUrl) {
                fail(400, 'Masukkan URL Internet Publik (https://...) terlebih dahulu sebelum mengaktifkan mode Internet.');
            }

            const rawFallbacks: unknown[] = Array.isArray(req.body?.fallback_server_urls)
                ? req.body.fallback_server_urls
                : typeof req.body?.fallback_server_urls === 'string'
                  ? req.body.fallback_server_urls.split(/[\n,]+/)
                  : before.fallback_server_urls;

            const fallbacks = Array.from(
                new Set(
                    rawFallbacks
                        .map((item) => (typeof item === 'string' ? item.trim() : ''))
                        .filter(Boolean)
                        .slice(0, 6)
                        .map((u) => validateOriginUrl(u, false))
                )
            );
            if (!fallbacks.includes(primaryUrl)) {
                fallbacks.unshift(primaryUrl);
            }

            const forceSwitch =
                req.body?.force_switch_clients !== undefined
                    ? Boolean(req.body.force_switch_clients)
                    : before.force_switch_clients;
            const apkVersion = cleanText(req.body?.apk_version_label || before.apk_version_label || '2.0.0', 40) || '2.0.0';
            const apkNotes = cleanText(req.body?.apk_release_notes ?? before.apk_release_notes, 1000);

            await client.query('BEGIN');
            await client.query(
                `INSERT INTO app_runtime_config (
                    id, primary_server_url, public_internet_url, fallback_server_urls,
                    active_mode, force_switch_clients, apk_version_label, apk_release_notes,
                    updated_by, updated_at
                 ) VALUES (1, $1, $2, $3::text[], $4, $5, $6, $7, $8, now())
                 ON CONFLICT (id) DO UPDATE
                 SET primary_server_url = EXCLUDED.primary_server_url,
                     public_internet_url = EXCLUDED.public_internet_url,
                     fallback_server_urls = EXCLUDED.fallback_server_urls,
                     active_mode = EXCLUDED.active_mode,
                     force_switch_clients = EXCLUDED.force_switch_clients,
                     apk_version_label = EXCLUDED.apk_version_label,
                     apk_release_notes = EXCLUDED.apk_release_notes,
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()`,
                [primaryUrl, internetUrl, fallbacks, activeMode, forceSwitch, apkVersion, apkNotes, actor.id]
            );
            await audit(client, actor.id, 'app_config.update', 'app_runtime_config', 1, before, {
                primary_server_url: primaryUrl,
                public_internet_url: internetUrl,
                active_mode: activeMode,
                force_switch_clients: forceSwitch,
            });
            await client.query('COMMIT');

            const updated = await readRuntimeConfig();
            const effectiveUrl = computeEffectiveUrl(updated);
            const qrPayload = `QGATE_SERVER::${effectiveUrl}`;
            const qrDataUrl = await QRCode.toDataURL(qrPayload, {
                width: 240,
                margin: 2,
                color: { dark: '#0f172a', light: '#ffffff' },
            });

            return res.json({
                success: true,
                config: { ...updated, effective_url: effectiveUrl },
                qr_payload: qrPayload,
                qr_data_url: qrDataUrl,
                message:
                    activeMode === 'internet'
                        ? `Konfigurasi disimpan! Seluruh APK Android yang online akan otomatis beralih ke ${effectiveUrl}.`
                        : `Konfigurasi server aktif (${effectiveUrl}) berhasil disimpan.`,
            });
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            return respondError(res, error);
        } finally {
            client.release();
        }
    }
);

router.post(
    '/test-url',
    requireAuth,
    requirePermission('server.config', 'app.server_config'),
    async (req: Request, res: Response) => {
        try {
            await assertSuperAdminActor(req.user!.role_id);
            const targetOrigin = validateOriginUrl(req.body?.url, false);
            const started = Date.now();
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            try {
                const probe = await fetch(`${targetOrigin}/api/health`, {
                    method: 'GET',
                    signal: controller.signal,
                    headers: { Accept: 'application/json' },
                });
                const latencyMs = Math.max(1, Date.now() - started);
                const body = (await probe.json().catch(() => null)) as { status?: string; app?: string } | null;
                if (probe.ok && body?.status === 'online') {
                    return res.json({
                        success: true,
                        ok: true,
                        normalized: targetOrigin,
                        latency_ms: latencyMs,
                        status_code: probe.status,
                        app: body.app || 'System-QGate',
                        message: `Berhasil terhubung ke ${body.app || 'System-QGate'} (${latencyMs} ms).`,
                    });
                }
                return res.json({
                    success: true,
                    ok: false,
                    normalized: targetOrigin,
                    latency_ms: latencyMs,
                    status_code: probe.status,
                    message: `Alamat merespons HTTP ${probe.status}, tetapi bukan backend System-QGate yang valid.`,
                });
            } catch (err) {
                const latencyMs = Math.max(1, Date.now() - started);
                const isAbort = err instanceof Error && err.name === 'AbortError';
                return res.json({
                    success: true,
                    ok: false,
                    normalized: targetOrigin,
                    latency_ms: latencyMs,
                    message: isAbort
                        ? 'Koneksi melewati batas waktu (>5 detik). Pastikan tunnel/port terbuka dan dapat dijangkau.'
                        : 'Server tidak dapat dijangkau dari jaringan ini. Periksa alamat URL, DNS, atau firewall.',
                });
            } finally {
                clearTimeout(timer);
            }
        } catch (error) {
            return respondError(res, error);
        }
    }
);

export default router;
