import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('SEC-07: Centralized JWT_SECRET & STREAM_SECRET config and process.exit(1) validation', () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalStreamSecret = process.env.STREAM_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
    process.env.STREAM_SECRET = originalStreamSecret;
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('should call process.exit(1) with clear error message if JWT_SECRET is empty', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => { }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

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

  it('should call process.exit(1) if STREAM_SECRET is missing in production mode', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => { }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

    process.env.NODE_ENV = 'production';
    delete process.env.STREAM_SECRET;

    const { getStreamSecret } = await import('../config');
    getStreamSecret('jwt-secret-key-12345');

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/FATAL ERROR:.*STREAM_SECRET.*missing/i)
    );
  });

  it('should call process.exit(1) if STREAM_SECRET equals JWT_SECRET in production mode', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => { }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

    process.env.NODE_ENV = 'production';
    process.env.STREAM_SECRET = 'identical-secret-key-shared-12345';

    const { getStreamSecret } = await import('../config');
    getStreamSecret('identical-secret-key-shared-12345');

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/FATAL ERROR:.*STREAM_SECRET must be different from JWT_SECRET/i)
    );
  });

  it('should return STREAM_SECRET when set and distinct in production mode', async () => {
    process.env.NODE_ENV = 'production';
    process.env.STREAM_SECRET = 'distinct-stream-secret-key-99999';

    const { getStreamSecret } = await import('../config');
    const secret = getStreamSecret('distinct-jwt-secret-key-11111');

    expect(secret).toBe('distinct-stream-secret-key-99999');
  });
});
