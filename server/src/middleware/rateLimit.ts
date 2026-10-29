import rateLimit from 'express-rate-limit';
import { getClientIp } from '../utils/ip';

// 5 failed attempts per 5 minutes for /auth/login
export const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5, // 5 failed attempts allowed
  skipSuccessfulRequests: true, // Only count failed requests (status >= 400)
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many failed login attempts. Please try again after 5 minutes.',
  },
});

// 5 failed attempts per 5 minutes for /auth/verify-mfa
export const mfaLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5, // 5 failed attempts allowed
  skipSuccessfulRequests: true, // Only count failed requests (status >= 400)
  keyGenerator: (req) => getClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many failed MFA verification attempts. Please try again after 5 minutes.',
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
