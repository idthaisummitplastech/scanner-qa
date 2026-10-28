import crypto from 'crypto';

const STREAM_SECRET =
  process.env.STREAM_SECRET ||
  process.env.JWT_SECRET ||
  'system-qgate-enterprise-super-secret-key-2026-secure';

/**
 * Generate HMAC SHA-256 signature for a specific video ID and expiry timestamp
 */
export function signMediaToken(videoId: number, expires: number): string {
  return crypto
    .createHmac('sha256', STREAM_SECRET)
    .update(`${videoId}:${expires}`)
    .digest('hex');
}

/**
 * Generate signed stream URL with query parameters ?token=...&expires=...
 * Default expiration: 1 hour (3600 seconds)
 */
export function generateSignedStreamUrl(videoId: number, expiresInSeconds: number = 3600): string {
  const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const token = signMediaToken(videoId, expires);
  return `/api/videos/stream/${videoId}?token=${token}&expires=${expires}`;
}

/**
 * Verify HMAC signature and expiry for a video streaming request
 */
export function verifyStreamToken(
  videoId: number,
  token?: string,
  expiresStr?: string,
  allowGracePeriodSeconds: number = 0
): boolean {
  if (!token || !expiresStr) {
    return false;
  }

  const expires = parseInt(expiresStr, 10);
  if (isNaN(expires)) {
    return false;
  }

  const now = Math.floor(Date.now() / 1000);
  if (now > expires + allowGracePeriodSeconds) {
    return false; // Token expired
  }

  const expectedSignature = signMediaToken(videoId, expires);

  const tokenBuf = Buffer.from(token, 'hex');
  const expectedBuf = Buffer.from(expectedSignature, 'hex');

  if (tokenBuf.length === 0 || tokenBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(tokenBuf, expectedBuf);
}
