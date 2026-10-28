import { Request } from 'express';

// Helper to normalize IPv6-mapped IPv4 and localhost
export function normalizeIp(rawIp: string): string {
  let ip = (rawIp || '').trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }
  if (ip === '::1') {
    ip = '127.0.0.1';
  }
  return ip;
}

// Helper to extract clean client IP
export function getClientIp(req: Request): string {
  const isTrustProxy = Boolean(req.app?.get('trust proxy')) ||
    Boolean(process.env.TRUST_PROXY && process.env.TRUST_PROXY !== 'false' && process.env.TRUST_PROXY !== '0');

  let rawIp = '';
  if (isTrustProxy) {
    // When trust proxy is active, Express parses X-Forwarded-For into req.ip safely
    rawIp = req.ip || req.socket.remoteAddress || '127.0.0.1';
  } else {
    // When trust proxy is inactive (default), completely ignore X-Forwarded-For
    rawIp = req.socket.remoteAddress || '127.0.0.1';
  }

  return normalizeIp(rawIp);
}
