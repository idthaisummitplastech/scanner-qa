import rateLimit, { MemoryStore } from 'express-rate-limit';
import { getClientIp } from '../utils/ip';

// Independent memory stores for authentication rate limiting (login & MFA)
export const loginRateLimitStore = new MemoryStore();
export const mfaRateLimitStore = new MemoryStore();

// Track failed login attempts by user identifier (username, email, employee_id) and IP
interface FailedAttemptRecord {
  ip: string;
  attempts: number;
  lastAttemptAt: number;
}

const failedAttemptsByAccount = new Map<string, FailedAttemptRecord>();
const accountsByIp = new Map<string, Set<string>>();
const FAILED_ATTEMPT_TTL_MS = 60 * 60 * 1000; // 1 hour
const FAILED_ATTEMPT_MAX_ENTRIES = 5000;

function pruneStaleFailedAttempts(): void {
  const cutoff = Date.now() - FAILED_ATTEMPT_TTL_MS;
  for (const [id, rec] of failedAttemptsByAccount.entries()) {
    if (rec.lastAttemptAt < cutoff) {
      failedAttemptsByAccount.delete(id);
      const set = accountsByIp.get(rec.ip);
      if (set) {
        set.delete(id);
        if (set.size === 0) accountsByIp.delete(rec.ip);
      }
    }
  }
}

const pruneTimer = setInterval(pruneStaleFailedAttempts, 15 * 60 * 1000);
pruneTimer.unref();

export function recordFailedLoginAttempt(identifier: string, ip: string): void {
  if (!identifier) return;
  if (failedAttemptsByAccount.size >= FAILED_ATTEMPT_MAX_ENTRIES) {
    pruneStaleFailedAttempts();
    if (failedAttemptsByAccount.size >= FAILED_ATTEMPT_MAX_ENTRIES) {
      failedAttemptsByAccount.clear();
      accountsByIp.clear();
    }
  }
  const cleanId = identifier.trim().toLowerCase();
  const existing = failedAttemptsByAccount.get(cleanId);
  failedAttemptsByAccount.set(cleanId, {
    ip,
    attempts: (existing ? existing.attempts : 0) + 1,
    lastAttemptAt: Date.now(),
  });

  if (!accountsByIp.has(ip)) {
    accountsByIp.set(ip, new Set());
  }
  accountsByIp.get(ip)!.add(cleanId);
}

export function clearFailedLoginAttempt(identifier: string): void {
  if (!identifier) return;
  const cleanId = identifier.trim().toLowerCase();
  const record = failedAttemptsByAccount.get(cleanId);
  if (record) {
    failedAttemptsByAccount.delete(cleanId);
    const accs = accountsByIp.get(record.ip);
    if (accs) {
      accs.delete(cleanId);
      if (accs.size === 0) accountsByIp.delete(record.ip);
    }
  }
}

export async function resetLockout(options: {
  ip?: string;
  identifiers?: string[];
}): Promise<{ resetCount: number; resetIps: string[] }> {
  const ipsToReset = new Set<string>();

  if (options.ip && options.ip.trim()) {
    ipsToReset.add(options.ip.trim());
  }

  if (options.identifiers) {
    for (const id of options.identifiers) {
      if (!id) continue;
      const cleanId = id.trim().toLowerCase();
      const record = failedAttemptsByAccount.get(cleanId);
      if (record && record.ip) {
        ipsToReset.add(record.ip);
      }
      failedAttemptsByAccount.delete(cleanId);
    }
  }

  for (const ip of ipsToReset) {
    await loginRateLimitStore.resetKey(ip);
    await mfaRateLimitStore.resetKey(ip);
    accountsByIp.delete(ip);
  }

  return {
    resetCount: ipsToReset.size,
    resetIps: Array.from(ipsToReset),
  };
}

export async function resetAllAuthLockouts(): Promise<void> {
  await loginRateLimitStore.resetAll();
  await mfaRateLimitStore.resetAll();
  failedAttemptsByAccount.clear();
  accountsByIp.clear();
}

export async function getActiveLockouts(): Promise<Array<{
  ip: string;
  identifiers: string[];
  totalHits?: number;
  resetTime?: Date;
}>> {
  const result: Array<{ ip: string; identifiers: string[]; totalHits?: number; resetTime?: Date }> = [];
  for (const [ip, idSet] of accountsByIp.entries()) {
    const record = await loginRateLimitStore.get(ip);
    if (record && record.totalHits >= 5) {
      result.push({
        ip,
        identifiers: Array.from(idSet),
        totalHits: record.totalHits,
        resetTime: record.resetTime,
      });
    }
  }
  return result;
}

// 5 failed attempts per 5 minutes for /auth/login
export const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5, // 5 failed attempts allowed
  skipSuccessfulRequests: true, // Only count failed requests (status >= 400)
  store: loginRateLimitStore,
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many failed login attempts. Please try again after 5 minutes or contact an Administrator to reset your wait time.',
  },
});

// 5 failed attempts per 5 minutes for /auth/verify-mfa
export const mfaLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5, // 5 failed attempts allowed
  skipSuccessfulRequests: true, // Only count failed requests (status >= 400)
  store: mfaRateLimitStore,
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many failed MFA verification attempts. Please try again after 5 minutes or contact an Administrator to reset your wait time.',
  },
});

// Loose limiter for factory line barcode scanning: 300 scans per minute per client IP
// High enough to never disrupt normal factory floor production scanning, while blocking DoS floods
export const scanLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 300, // 300 scans per minute
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Scan rate limit exceeded. Please wait a moment.',
  },
});

// Rate limiter for workstation registration and auto-detection: 30 requests per minute per client IP
export const stationLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Station request rate limit exceeded. Please wait a moment before retrying.',
  },
});

// Lightweight ping & server burst benchmark limiter: 180 req/min per IP
export const networkPingLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 180,
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Terlalu banyak permintaan ping jaringan. Coba lagi sebentar lagi.',
  },
});

// Bandwidth probe limiter (<=512KB download / <=256KB upload): 30 probes/min per IP
export const networkProbeLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Batas uji kecepatan jaringan tercapai. Tunggu 1 menit lalu coba lagi.',
  },
});
