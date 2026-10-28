-- Migration 001: Allow nullable email for users (BUG-05)
-- Purpose: Support operator/user accounts without email addresses without unique constraint collisions

-- Step 1: Normalize any existing empty string emails to NULL to satisfy unique constraint
UPDATE users SET email = NULL WHERE email = '';

-- Step 2: Drop NOT NULL constraint on email column
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
