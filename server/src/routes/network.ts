import express, { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db';
import { getClientIp } from '../utils/ip';
import { networkPingLimiter, networkProbeLimiter } from '../middleware/rateLimit';

const router = Router();

// Strictly bounded probe sizes so this endpoint can never become a bandwidth amplification vector
const MIN_PROBE_BYTES = 16 * 1024; // 16 KB
const DEFAULT_PROBE_BYTES = 256 * 1024; // 256 KB
const MAX_DOWNLOAD_PROBE_BYTES = 512 * 1024; // 512 KB max
const MAX_UPLOAD_PROBE_BYTES = 260 * 1024; // 260 KB max

// Pre-allocated incompressible pseudo-random payload (zero per-request allocation, prevents proxy gzip inflation)
const PROBE_PAYLOAD = (() => {
    const buf = Buffer.allocUnsafe(MAX_DOWNLOAD_PROBE_BYTES);
    let seed = 0x51a7e913;
    for (let i = 0; i < buf.length; i += 4) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        buf.writeUInt32LE(seed >>> 0, i);
    }
    return buf;
})();

let inFlightApiRequests = 0;
let recentWindowRequests = 0;
let windowStartedAt = Date.now();
let lastRequestsPerSec = 0;

export function trackApiRequestLoad(req: Request, res: Response, next: NextFunction): void {
    if (!req.path.startsWith('/api/')) {
        next();
        return;
    }
    const now = Date.now();
    const elapsedMs = now - windowStartedAt;
    if (elapsedMs >= 5000) {
        lastRequestsPerSec = Number(((recentWindowRequests * 1000) / elapsedMs).toFixed(1));
        recentWindowRequests = 0;
        windowStartedAt = now;
    }
    recentWindowRequests += 1;
    inFlightApiRequests += 1;

    let decremented = false;
    const done = () => {
        if (!decremented) {
            decremented = true;
            inFlightApiRequests = Math.max(0, inFlightApiRequests - 1);
        }
    };
    res.on('finish', done);
    res.on('close', done);
    next();
}

function setNoCacheHeaders(res: Response): void {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, no-transform');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
}

function detectConnectionScope(req: Request): 'intranet' | 'internet' {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    const cfRay = req.headers['cf-ray'];
    if (cfRay) return 'internet';

    const ip = (getClientIp(req) || '').trim().toLowerCase().replace(/^::ffff:/, '');
    if (
        !ip ||
        ip === '::1' ||
        ip === 'localhost' ||
        ip.startsWith('127.') ||
        ip.startsWith('10.') ||
        ip.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
        ip.startsWith('fc') ||
        ip.startsWith('fd') ||
        ip.startsWith('fe80:')
    ) {
        // Still classify public HTTPS tunnel/proxy hostnames as internet if non-private host
        const host = String(req.headers.host || '').split(':')[0].toLowerCase();
        if (
            host &&
            host !== 'localhost' &&
            host !== '127.0.0.1' &&
            !/^(\d{1,3}\.){3}\d{1,3}$/.test(host) &&
            !host.endsWith('.local') &&
            !host.endsWith('.lan') &&
            !host.endsWith('.internal') &&
            (forwardedProto === 'https' || req.secure)
        ) {
            return 'internet';
        }
        return 'intranet';
    }
    return 'internet';
}

// 1. Lightweight Ping + Safe Server/DB Operational Telemetry (Zero Sensitive Leaks)
router.get('/ping', networkPingLimiter, async (req: Request, res: Response) => {
    setNoCacheHeaders(res);
    const startNs = process.hrtime.bigint();
    const includeDb = req.query.db !== '0';

    let dbOk = true;
    let dbLatencyMs: number | null = null;
    if (includeDb) {
        const dbStart = process.hrtime.bigint();
        try {
            await pool.query('SELECT 1');
            dbLatencyMs = Number(
                (Number(process.hrtime.bigint() - dbStart) / 1_000_000).toFixed(2)
            );
        } catch {
            dbOk = false;
            dbLatencyMs = null;
        }
    }

    const serverProcessMs = Number(
        (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2)
    );
    const loadLevel: 'optimal' | 'moderate' | 'busy' =
        !dbOk || (dbLatencyMs !== null && dbLatencyMs > 150) || inFlightApiRequests > 40
            ? 'busy'
            : (dbLatencyMs !== null && dbLatencyMs > 40) || inFlightApiRequests > 15
              ? 'moderate'
              : 'optimal';

    res.json({
        ok: true,
        serverTime: Date.now(),
        serverProcessMs,
        dbOk,
        dbLatencyMs,
        inFlightRequests: inFlightApiRequests,
        recentRps: lastRequestsPerSec,
        loadLevel,
        connectionScope: detectConnectionScope(req),
        uptimeSeconds: Math.floor(process.uptime()),
    });
});

// 2. Bounded Incompressible Download Speed Probe (16 KB .. 512 KB)
router.get('/probe', networkProbeLimiter, (req: Request, res: Response) => {
    setNoCacheHeaders(res);
    const rawBytes = Number(req.query.bytes);
    const size = Number.isFinite(rawBytes)
        ? Math.min(MAX_DOWNLOAD_PROBE_BYTES, Math.max(MIN_PROBE_BYTES, Math.floor(rawBytes)))
        : DEFAULT_PROBE_BYTES;

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Content-Encoding', 'identity');
    res.status(200).send(PROBE_PAYLOAD.subarray(0, size));
});

// 3. Bounded Upload Speed Probe (<= 260 KB, immediately discarded in RAM)
router.post(
    '/probe',
    networkProbeLimiter,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_PROBE_BYTES }),
    (req: Request, res: Response) => {
        setNoCacheHeaders(res);
        const startNs = process.hrtime.bigint();
        const receivedBytes = Buffer.isBuffer(req.body)
            ? req.body.length
            : typeof req.body === 'string'
              ? Buffer.byteLength(req.body)
              : 0;
        const serverProcessMs = Number(
            (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2)
        );
        res.json({
            ok: true,
            receivedBytes,
            serverProcessMs,
            serverTime: Date.now(),
        });
    }
);

export default router;
