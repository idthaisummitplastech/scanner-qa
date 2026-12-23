import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { getClientIp } from '../utils/ip';
import { cleanText } from '../irq/validation';

const router = Router();
router.use(requireAuth);

const VALID_PLATFORMS = ['web', 'android_apk', 'pwa'] as const;
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;
let lastPresencePruneAt = 0;

function parseDeviceLabel(ua: string, explicitLabel?: unknown): string {
    const cleanExplicit = cleanText(explicitLabel, 140);
    if (cleanExplicit) return cleanExplicit;
    if (/EDA52/i.test(ua)) return 'Honeywell EDA52';
    if (/Android/i.test(ua)) {
        const m = ua.match(/Android\s[\d.]+;\s*([^;)]+)/i);
        return m ? `Android · ${m[1].trim().slice(0, 60)}` : 'Android Mobile';
    }
    if (/Firefox/i.test(ua)) return 'Firefox Desktop';
    if (/Edg\//i.test(ua)) return 'Microsoft Edge';
    if (/Chrome/i.test(ua)) return 'Google Chrome';
    if (/Safari/i.test(ua)) return 'Safari';
    return 'Browser Desktop';
}

// Authenticated client heartbeat (called on route change + every 35s from Web & APK)
router.post('/heartbeat', async (req: Request, res: Response) => {
    try {
        const user = req.user!;
        const sessionKey = cleanText(req.body?.session_key, 120);
        if (!sessionKey || sessionKey.length < 8) {
            return res.status(400).json({ success: false, message: 'session_key tidak valid.' });
        }
        const rawPlatform = typeof req.body?.platform === 'string' ? req.body.platform.toLowerCase() : 'web';
        const platform = (VALID_PLATFORMS as readonly string[]).includes(rawPlatform) ? rawPlatform : 'web';
        const currentRoute = cleanText(req.body?.current_route, 200) || '/';
        const plant = cleanText(req.body?.plant || user.plant || 'KIIC', 20).toUpperCase();
        const ua = cleanText(req.headers['user-agent'] || '', 400);
        const deviceLabel = parseDeviceLabel(ua, req.body?.device_label);
        const ip = getClientIp(req).slice(0, 64);

        await pool.query(
            `INSERT INTO user_live_sessions (
                session_key, user_id, platform, device_label, current_route, plant, ip_address, user_agent, started_at, last_seen_at, is_online
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now(), true)
             ON CONFLICT (session_key) DO UPDATE
             SET user_id = EXCLUDED.user_id,
                 platform = EXCLUDED.platform,
                 device_label = EXCLUDED.device_label,
                 current_route = EXCLUDED.current_route,
                 plant = EXCLUDED.plant,
                 ip_address = EXCLUDED.ip_address,
                 user_agent = EXCLUDED.user_agent,
                 last_seen_at = now(),
                 is_online = true`,
            [sessionKey, user.id, platform, deviceLabel, currentRoute, plant, ip, ua]
        );
        return res.json({ success: true, server_time: new Date().toISOString() });
    } catch (error) {
        console.error('Presence heartbeat error:', error);
        return res.status(500).json({ success: false, message: 'Gagal memperbarui status kehadiran.' });
    }
});

// Mark session offline cleanly on logout
router.post('/offline', async (req: Request, res: Response) => {
    try {
        const user = req.user!;
        const sessionKey = cleanText(req.body?.session_key, 120);
        if (sessionKey) {
            await pool.query(
                'UPDATE user_live_sessions SET is_online = false, last_seen_at = now() WHERE session_key = $1 AND user_id = $2',
                [sessionKey, user.id]
            );
        }
        return res.json({ success: true });
    } catch {
        return res.json({ success: true });
    }
});

// Super Admin live user monitoring dashboard feed
router.get('/active', requirePermission('session.monitor', 'active.users'), async (req: Request, res: Response) => {
    try {
        const platformFilter = typeof req.query.platform === 'string' ? req.query.platform.trim().toLowerCase() : '';
        const plantFilter = typeof req.query.plant === 'string' ? req.query.plant.trim().toUpperCase() : '';
        const onlyOnline = req.query.online_only === 'true';

        // Prune sessions older than 7 days at most once every 10 minutes to avoid write amplification during 15s polling
        const nowMs = Date.now();
        if (nowMs - lastPresencePruneAt >= PRUNE_INTERVAL_MS) {
            lastPresencePruneAt = nowMs;
            void pool
                .query("DELETE FROM user_live_sessions WHERE last_seen_at < now() - interval '7 days'")
                .catch(() => undefined);
        }

        const params: unknown[] = [];
        const conds: string[] = ["s.last_seen_at >= now() - interval '24 hours'"];

        if ((VALID_PLATFORMS as readonly string[]).includes(platformFilter)) {
            params.push(platformFilter);
            conds.push(`s.platform = $${params.length}`);
        }
        if (['KIIC', 'GIIC', 'CUSTOMER'].includes(plantFilter)) {
            params.push(plantFilter);
            conds.push(`upper(s.plant) = $${params.length}`);
        }
        if (onlyOnline) {
            conds.push("s.is_online = true AND s.last_seen_at >= now() - interval '3 minutes'");
        }

        const rowsRes = await pool.query(
            `SELECT
                s.session_key, s.user_id, u.username, u.name, u.employee_id,
                r.name AS role_name, u.assigned_computer_code,
                s.platform, s.device_label, s.current_route, s.plant,
                s.ip_address, s.started_at, s.last_seen_at,
                (s.is_online = true AND s.last_seen_at >= now() - interval '3 minutes') AS currently_online,
                EXTRACT(EPOCH FROM (now() - s.last_seen_at))::int AS idle_seconds
             FROM user_live_sessions s
             JOIN users u ON u.id = s.user_id
             LEFT JOIN roles r ON r.id = u.role_id
             WHERE ${conds.join(' AND ')}
             ORDER BY (s.is_online = true AND s.last_seen_at >= now() - interval '3 minutes') DESC, s.last_seen_at DESC
             LIMIT 300`,
            params
        );

        const sessions = rowsRes.rows;
        const onlineSessions = sessions.filter((s) => s.currently_online);
        const uniqueOnlineUsers = new Set(onlineSessions.map((s) => s.user_id)).size;

        return res.json({
            success: true,
            server_time: new Date().toISOString(),
            summary: {
                online_sessions: onlineSessions.length,
                unique_users_online: uniqueOnlineUsers,
                online_web: onlineSessions.filter((s) => s.platform === 'web').length,
                online_apk: onlineSessions.filter((s) => s.platform === 'android_apk').length,
                online_pwa: onlineSessions.filter((s) => s.platform === 'pwa').length,
                recent_24h_sessions: sessions.length,
                kiic_online: onlineSessions.filter((s) => String(s.plant).toUpperCase() === 'KIIC').length,
                giic_online: onlineSessions.filter((s) => String(s.plant).toUpperCase() === 'GIIC').length,
                customer_online: onlineSessions.filter((s) => String(s.plant).toUpperCase() === 'CUSTOMER').length,
            },
            sessions,
        });
    } catch (error) {
        console.error('Active presence fetch error:', error);
        return res.status(500).json({ success: false, message: 'Gagal memuat data user aktif.' });
    }
});

export default router;
