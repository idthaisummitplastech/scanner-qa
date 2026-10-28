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

// Centralized JWT_SECRET
export const JWT_SECRET: string =
  process.env.NODE_ENV === 'test'
    ? (process.env.JWT_SECRET?.trim() || 'test-jwt-secret-key-for-unit-testing')
    : getJwtSecret();

// Centralized STREAM_SECRET (defaults to JWT_SECRET if not explicitly configured)
export const STREAM_SECRET: string = process.env.STREAM_SECRET?.trim() || JWT_SECRET;
