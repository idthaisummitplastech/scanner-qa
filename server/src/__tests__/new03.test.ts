import { describe, it, expect, vi, afterEach } from 'vitest';

describe('NEW-03: DATABASE_URL validation without hardcoded fallback', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('getDatabaseUrl exits with code 1 when DATABASE_URL is empty', async () => {
    // Mock dotenv so it doesn't reload from .env
    vi.doMock('dotenv', () => ({ default: { config: () => {} }, config: () => {} }));

    // Set NODE_ENV to development and clear DATABASE_URL
    const origNodeEnv = process.env.NODE_ENV;
    const origDbUrl = process.env.DATABASE_URL;
    process.env.NODE_ENV = 'development';
    delete process.env.DATABASE_URL;

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { getDatabaseUrl } = await import('../config');
    getDatabaseUrl();

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('DATABASE_URL')
    );

    // Restore
    if (origDbUrl !== undefined) process.env.DATABASE_URL = origDbUrl;
    process.env.NODE_ENV = origNodeEnv || 'test';
  });

  it('getDatabaseUrl returns the URL when DATABASE_URL is set', async () => {
    vi.doMock('dotenv', () => ({ default: { config: () => {} }, config: () => {} }));

    const origNodeEnv = process.env.NODE_ENV;
    const origDbUrl = process.env.DATABASE_URL;
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_URL = 'postgresql://testuser:testpass@localhost:5432/mydb';
    process.env.JWT_SECRET = 'test-jwt-secret-for-new03-test-32chars!!';

    const { getDatabaseUrl } = await import('../config');
    const result = getDatabaseUrl();
    expect(result).toBe('postgresql://testuser:testpass@localhost:5432/mydb');

    // Restore
    if (origDbUrl !== undefined) process.env.DATABASE_URL = origDbUrl;
    else delete process.env.DATABASE_URL;
    process.env.NODE_ENV = origNodeEnv || 'test';
  });

  it('db.ts no longer contains hardcoded database credentials', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const dbSource = fs.readFileSync(
      path.resolve(__dirname, '../db.ts'),
      'utf-8'
    );
    // Must NOT contain the old hardcoded fallback
    expect(dbSource).not.toContain('sydit');
    expect(dbSource).not.toContain('syditsp');
    expect(dbSource).not.toContain('postgresql://sydit');
    // Must import DATABASE_URL from config
    expect(dbSource).toContain('DATABASE_URL');
    expect(dbSource).toContain('./config');
  });
});
