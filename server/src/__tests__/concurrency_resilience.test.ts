import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../index';
import { pool } from '../db';
import { accessPool } from '../access/repository';
import { errorResponse } from '../access/administration';
import {
    buildResilientPoolConfig,
    mapResiliencePgError,
    runWithDeadlockRetry,
} from '../utils/dbResilience';
import { findLatestApkRelease } from '../routes/appRelease';

describe('High-concurrency & anti-DB-lock resilience', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('attaches pool error listeners to both main pool and accessPool to prevent uncaught crash', () => {
        expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);
        expect(accessPool.listenerCount('error')).toBeGreaterThanOrEqual(1);
    });

    it('builds PostgreSQL pool config with lock_timeout, statement_timeout, and idle_in_transaction_session_timeout in non-test env', () => {
        const prevEnv = process.env.NODE_ENV;
        try {
            process.env.NODE_ENV = 'production';
            const cfg = buildResilientPoolConfig({
                connectionString: 'postgresql://user:pass@localhost:5432/db',
                max: 25,
                lockTimeoutMs: 8000,
                statementTimeoutMs: 30000,
                idleInTransactionTimeoutMs: 30000,
                applicationName: 'qgate-api',
            });
            expect(cfg.max).toBe(25);
            expect(cfg.keepAlive).toBe(true);
            expect(cfg.options).toContain('-c lock_timeout=8000');
            expect(cfg.options).toContain('-c statement_timeout=30000');
            expect(cfg.options).toContain('-c idle_in_transaction_session_timeout=30000');
        } finally {
            process.env.NODE_ENV = prevEnv;
        }
    });

    it('retries transient PostgreSQL deadlock (40P01) automatically and resolves without 500', async () => {
        let attempts = 0;
        const result = await runWithDeadlockRetry(
            async () => {
                attempts += 1;
                if (attempts < 3) {
                    const err = Object.assign(new Error('deadlock detected'), { code: '40P01' });
                    throw err;
                }
                return { ok: true, attempts };
            },
            { maxRetries: 2, baseDelayMs: 5, label: 'test-deadlock' }
        );
        expect(result).toEqual({ ok: true, attempts: 3 });
    });

    it('does not retry non-transient errors (e.g. unique violation 23505)', async () => {
        let attempts = 0;
        await expect(
            runWithDeadlockRetry(
                async () => {
                    attempts += 1;
                    throw Object.assign(new Error('duplicate key'), { code: '23505' });
                },
                { maxRetries: 2, baseDelayMs: 5, label: 'test-unique' }
            )
        ).rejects.toThrow('duplicate key');
        expect(attempts).toBe(1);
    });

    it('maps lock_timeout (55P03), deadlock (40P01), statement_timeout (57014), and too_many_connections (53300) cleanly', () => {
        expect(errorResponse(Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })).status).toBe(503);
        expect(errorResponse(Object.assign(new Error('deadlock detected'), { code: '40P01' })).status).toBe(503);
        expect(errorResponse(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })).status).toBe(504);
        expect(errorResponse(Object.assign(new Error('sorry, too many clients already'), { code: '53300' })).status).toBe(503);
        expect(mapResiliencePgError(new Error('timeout exceeded when trying to connect'))?.status).toBe(503);
    });

    it('serves /api/health without touching DB and /api/health/ready with pool telemetry', async () => {
        const liveness = await request(app).get('/api/health');
        expect(liveness.status).toBe(200);
        expect(liveness.body.status).toBe('online');

        vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 } as never);
        const ready = await request(app).get('/api/health/ready');
        expect(ready.status).toBe(200);
        expect(ready.body.status).toBe('ready');
        expect(ready.body.dbOk).toBe(true);
        expect(ready.body.pools?.main).toBeDefined();
        expect(ready.body.pools?.access).toBeDefined();
    });

    it('returns 503 degraded on /api/health/ready when DB query fails', async () => {
        vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('connection refused'));
        const ready = await request(app).get('/api/health/ready');
        expect(ready.status).toBe(503);
        expect(ready.body.status).toBe('degraded');
        expect(ready.body.dbOk).toBe(false);
    });

    it('handles burst concurrent requests to /api/health and APK metadata without blocking', async () => {
        const burst = await Promise.all(
            Array.from({ length: 20 }, () => request(app).get('/api/health'))
        );
        expect(burst.every((res) => res.status === 200)).toBe(true);

        const r1 = findLatestApkRelease();
        const r2 = findLatestApkRelease();
        if (r1 && r2) {
            expect(r1.sha256).toBe(r2.sha256);
            expect(r1.versionCode).toBe(r2.versionCode);
        }
    });
});
