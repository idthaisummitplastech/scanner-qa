import { Request } from 'express';
import net from 'net';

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

function isLoopbackOrPrivateIp(ip: string): boolean {
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

// Helper to extract clean client IP with spoofing protection
export function getClientIp(req: Request): string {
  const isTrustProxy =
    Boolean(req.app?.get('trust proxy')) ||
    Boolean(
      process.env.TRUST_PROXY &&
        process.env.TRUST_PROXY !== 'false' &&
        process.env.TRUST_PROXY !== '0'
    );

  const socketIp = normalizeIp(req.socket?.remoteAddress || '127.0.0.1');

  if (!isTrustProxy) {
    return socketIp;
  }

  const trustCloudflare =
    String(process.env.TRUST_PROXY_CLOUDFLARE || '').toLowerCase() === 'true';

  if (trustCloudflare && isLoopbackOrPrivateIp(socketIp)) {
    const cfIpHeader = req.headers?.['cf-connecting-ip'];
    const rawCfIp = Array.isArray(cfIpHeader) ? cfIpHeader[0] : cfIpHeader;
    if (typeof rawCfIp === 'string' && rawCfIp.trim()) {
      const normalizedCfIp = normalizeIp(rawCfIp);
      if (net.isIP(normalizedCfIp) !== 0) {
        return normalizedCfIp;
      }
    }
  }

  const rawIp = req.ip || socketIp || '127.0.0.1';
  return normalizeIp(rawIp);
}
