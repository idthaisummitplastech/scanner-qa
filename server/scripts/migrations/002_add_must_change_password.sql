-- Migration 002: Add must_change_password column to users table
-- Purpose: Force password change on first login when user is created or reset with system default password
-- JANGAN DIJALANKAN KE DB PRODUKSI SECARA OTOMATIS

ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
