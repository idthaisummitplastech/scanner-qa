import dotenv from 'dotenv';
import path from 'path';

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

// Centralized DATABASE_URL
export const DATABASE_URL: string =
  process.env.NODE_ENV === 'test'
    ? (process.env.DATABASE_URL?.trim() || 'postgresql://postgres:postgres@localhost:5432/system_qgate_test')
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
