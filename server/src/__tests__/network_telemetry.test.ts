import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { pool } from '../db';
import networkRouter, { trackApiRequestLoad } from '../routes/network';

describe('Network Telemetry & Intranet/Internet-Safe Speed Probe API', () => {
    const app = express();
    app.use(trackApiRequestLoad);
    app.use('/api/network', networkRouter);

    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('returns non-cached operational ping telemetry with DB latency and scope', async () => {
        vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 } as never);

        const res = await request(app).get('/api/network/ping');
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toContain('no-store');
        expect(res.body.ok).toBe(true);
        expect(res.body.dbOk).toBe(true);
        expect(typeof res.body.dbLatencyMs).toBe('number');
        expect(typeof res.body.serverProcessMs).toBe('number');
        expect(['optimal', 'moderate', 'busy']).toContain(res.body.loadLevel);
        expect(['intranet', 'internet']).toContain(res.body.connectionScope);
    });

    it('serves bounded incompressible binary download probe capped at 512 KB', async () => {
        const normalRes = await request(app)
            .get('/api/network/probe?bytes=32768')
            .buffer(true)
            .parse((r, cb) => {
                const chunks: Buffer[] = [];
                r.on('data', (c: Buffer) => chunks.push(c));
                r.on('end', () => cb(null, Buffer.concat(chunks)));
            });
        expect(normalRes.status).toBe(200);
        expect(normalRes.headers['cache-control']).toContain('no-store');
        expect(normalRes.body.length).toBe(32768);

        // Oversized request is clamped safely to 512 KB (524288 bytes)
        const clampedRes = await request(app)
            .get('/api/network/probe?bytes=99999999')
            .buffer(true)
            .parse((r, cb) => {
                const chunks: Buffer[] = [];
                r.on('data', (c: Buffer) => chunks.push(c));
                r.on('end', () => cb(null, Buffer.concat(chunks)));
            });
        expect(clampedRes.status).toBe(200);
        expect(clampedRes.body.length).toBe(524288);
    });

    it('accepts bounded upload probe and rejects oversized payload > 260 KB', async () => {
        const okPayload = Buffer.alloc(65536, 0xab);
        const okRes = await request(app)
            .post('/api/network/probe')
            .set('Content-Type', 'application/octet-stream')
            .send(okPayload);
        expect(okRes.status).toBe(200);
        expect(okRes.body.ok).toBe(true);
        expect(okRes.body.receivedBytes).toBe(65536);

        const tooBig = Buffer.alloc(300 * 1024, 0xcd);
        const rejectRes = await request(app)
            .post('/api/network/probe')
            .set('Content-Type', 'application/octet-stream')
            .send(tooBig);
        expect(rejectRes.status).toBe(413);
    });
});
