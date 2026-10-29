import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../index';

describe('NEW-07: Helmet security headers with hsts: false for HTTP deployment', () => {
  it('should set security headers (nosniff, frameguard) and NOT include HSTS', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);

    // nosniff must be present
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    // frameguard must be present
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');

    // HSTS must NOT be set because deployment is HTTP only
    expect(res.headers['strict-transport-security']).toBeUndefined();

    // Cross-Origin-Resource-Policy must allow media streaming
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });
});
