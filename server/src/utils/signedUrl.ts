import crypto from 'crypto';
import { STREAM_SECRET } from '../config';

export const MAX_STREAM_LIFETIME = 24 * 3600; // Maximum session lifetime: 24 hours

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
 * Generate signed stream URL with query parameters ?token=...&expires=...&orig_iat=...
 * Default expiration: 1 hour (3600 seconds)
 */
export function generateSignedStreamUrl(
  videoId: number,
  expiresInSeconds: number = 3600,
  origIat?: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const expires = now + expiresInSeconds;
  const originalIat = origIat || now;
  const token = signMediaToken(videoId, expires);
  return `/api/videos/stream/${videoId}?token=${token}&expires=${expires}&orig_iat=${originalIat}`;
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

export function signInspectionPhotoToken(photoId: number, expires: number): string {
  return crypto
    .createHmac('sha256', STREAM_SECRET)
    .update(`photo:${photoId}:${expires}`)
    .digest('hex');
}

export function generateSignedPhotoUrl(
  photoId: number,
  expiresInSeconds: number = 3600
): string {
  const now = Math.floor(Date.now() / 1000);
  const expires = now + expiresInSeconds;
  const token = signInspectionPhotoToken(photoId, expires);
  return `/api/inspections/photos/${photoId}?token=${token}&expires=${expires}`;
}

export function verifyInspectionPhotoToken(
  photoId: number,
  token?: string,
  expiresStr?: string
): boolean {
  if (!token || !expiresStr) {
    return false;
  }
  const expires = parseInt(expiresStr, 10);
  if (isNaN(expires)) {
    return false;
  }
  const now = Math.floor(Date.now() / 1000);
  if (now > expires) {
    return false;
  }
  const expectedSignature = signInspectionPhotoToken(photoId, expires);
  const tokenBuf = Buffer.from(token, 'hex');
  const expectedBuf = Buffer.from(expectedSignature, 'hex');
  if (tokenBuf.length === 0 || tokenBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(tokenBuf, expectedBuf);
}
