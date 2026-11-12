import dotenv from 'dotenv';
import path from 'path';
import { validatePasswordComplexity } from './utils/password';

// Load environment files
dotenv.config();
dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config({ path: path.join(process.cwd(), 'server/.env') });

/**
 * Retrieve and validate the JWT_SECRET environment variable.
 * If JWT_SECRET is empty or missing, terminates immediately with process.exit(1)
 * and logs a descriptive error message.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    console.error('FATAL ERROR: JWT_SECRET environment variable is missing or empty.');
    console.error('Please configure a strong, random JWT_SECRET in server/.env before starting the application.');
    process.exit(1);
    return '';
  }
  return secret;
}

/**
 * Retrieve and validate the STREAM_SECRET environment variable.
 * In production mode (NODE_ENV === 'production'):
 * - STREAM_SECRET must be set and non-empty.
 * - STREAM_SECRET must be distinct from JWT_SECRET (defense in depth).
 * If invalid, terminates immediately with process.exit(1).
 */
export function getStreamSecret(jwtSecret: string): string {
  const secret = process.env.STREAM_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!secret) {
      console.error('FATAL ERROR: STREAM_SECRET environment variable is missing or empty in production mode.');
      console.error('Please configure a strong, random STREAM_SECRET in server/.env distinct from JWT_SECRET before starting.');
      process.exit(1);
      return '';
    }
    if (secret === jwtSecret) {
      console.error('FATAL ERROR: STREAM_SECRET must be different from JWT_SECRET in production mode.');
      process.exit(1);
      return '';
    }
    return secret;
  }
  return secret || (process.env.NODE_ENV === 'test' ? 'test-stream-secret-key-for-unit-testing-distinct' : 'system-qgate-dev-stream-secret-distinct-key-2026');
}

/**
 * Retrieve and validate DATABASE_URL.
 * In non-test environments, DATABASE_URL must be set in .env.
 * Terminates with process.exit(1) if missing.
 */
export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error('FATAL ERROR: DATABASE_URL environment variable is missing or empty.');
    console.error('Please configure DATABASE_URL in server/.env (e.g. postgresql://user:pass@localhost:5432/system_qgate).');
    process.exit(1);
    return '';
  }
  return url;
}

export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) return 'postgresql://unit:unit@127.0.0.1:1/qgate_unit_test';
  if (!decodeURIComponent(new URL(url).pathname).endsWith('_test')) throw new Error('Test database name must end with _test.');
  return url;
}

// Centralized DATABASE_URL
export const DATABASE_URL: string =
  process.env.NODE_ENV === 'test'
    ? getTestDatabaseUrl()
    : getDatabaseUrl();

// Centralized JWT_SECRET
export const JWT_SECRET: string =
  process.env.NODE_ENV === 'test'
    ? (process.env.JWT_SECRET?.trim() || 'test-jwt-secret-key-for-unit-testing')
    : getJwtSecret();

// Centralized STREAM_SECRET
export const STREAM_SECRET: string =
  process.env.NODE_ENV === 'test'
    ? (process.env.STREAM_SECRET?.trim() || 'test-stream-secret-key-for-unit-testing-distinct')
    : getStreamSecret(JWT_SECRET);

/**
 * Retrieve and validate default user password from environment (SEC-09 / Item 1).
 * In production mode (NODE_ENV === 'production'):
 * - DEFAULT_USER_PASSWORD must be configured and satisfy password complexity.
 * - If missing or weak, exits immediately with code 1.
 * In development and test modes:
 * - Falls back to a safe non-production test password.
 */
export function getDefaultUserPassword(): string {
  const envPassword = process.env.DEFAULT_USER_PASSWORD?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!envPassword) {
      console.error('FATAL ERROR: DEFAULT_USER_PASSWORD environment variable is missing or empty in production mode.');
      console.error('Please configure a strong DEFAULT_USER_PASSWORD in server/.env before starting.');
      process.exit(1);
      return '';
    }
    const check = validatePasswordComplexity(envPassword);
    if (!check.valid) {
      console.error(`FATAL ERROR: DEFAULT_USER_PASSWORD does not meet complexity requirements: ${check.message}`);
      process.exit(1);
      return '';
    }
    return envPassword;
  }

  if (envPassword) {
    const check = validatePasswordComplexity(envPassword);
    if (!check.valid) {
      console.warn(`WARNING: DEFAULT_USER_PASSWORD does not meet complexity requirements: ${check.message}`);
    }
    return envPassword;
  }

  // Safe development/test fallback meeting complexity requirements
  return 'DevTestPass#2026';
}
