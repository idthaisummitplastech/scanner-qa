import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('SEC-07: Centralized JWT_SECRET config and process.exit(1) on missing secret', () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('should call process.exit(1) with clear error message if JWT_SECRET is empty', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Dynamically import config module
    const { getJwtSecret } = await import('../config');
    delete process.env.JWT_SECRET;
    getJwtSecret();

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/FATAL ERROR:.*JWT_SECRET.*missing/i)
    );
  });

  it('should return configured JWT_SECRET when set', async () => {
    process.env.JWT_SECRET = 'my-super-secret-test-key-2026';
    const { getJwtSecret } = await import('../config');
    const secret = getJwtSecret();
    expect(secret).toBe('my-super-secret-test-key-2026');
  });
});
