import { Pool } from "pg";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";

dotenv.config();

const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://sydit:syditsp@localhost:5432/system_qgate";

export const pool = new Pool({
  connectionString,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5001,
});

export const UPLOAD_DIR = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || "./uploads",
);

// Ensure base upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export async function initDb() {
  const client = await pool.connect();
  try {
    console.log("Connecting to PostgreSQL database: system_qgate...");

    await client.query("BEGIN");

    // 1. Computers / Workstations table
    await client.query(`
      CREATE TABLE IF NOT EXISTS computers (
        computer_code VARCHAR(50) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        location VARCHAR(100),
        ip_address VARCHAR(45),
        is_active BOOLEAN DEFAULT true,
        last_seen_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // 2. Users table with MFA, Employee ID, and Assigned Workstation
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(100) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        password_hash TEXT NOT NULL,
        role VARCHAR(20) DEFAULT 'operator',
        employee_id VARCHAR(50),
        assigned_computer_code VARCHAR(50) REFERENCES computers(computer_code) ON UPDATE CASCADE ON DELETE SET NULL,
        mfa_enabled BOOLEAN DEFAULT false,
        mfa_secret VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Migrations for existing deployments
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_computer_code VARCHAR(50) REFERENCES computers(computer_code) ON UPDATE CASCADE ON DELETE SET NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id ON users(employee_id) WHERE employee_id IS NOT NULL;
    `);

    // 3. Barcode Folders table
    await client.query(`
      CREATE TABLE IF NOT EXISTS barcode_folders (
        id SERIAL PRIMARY KEY,
        barcode VARCHAR(100) UNIQUE NOT NULL,
        part_name VARCHAR(150),
        description TEXT,
        folder_path TEXT NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // 4. Folder Videos table
    await client.query(`
      CREATE TABLE IF NOT EXISTS folder_videos (
        id SERIAL PRIMARY KEY,
        folder_id INTEGER REFERENCES barcode_folders(id) ON DELETE CASCADE,
        barcode VARCHAR(100) NOT NULL,
        filename VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_size BIGINT NOT NULL,
        mime_type VARCHAR(50) NOT NULL,
        media_type VARCHAR(10) DEFAULT 'video' NOT NULL,
        display_duration_seconds INTEGER DEFAULT 10,
        sort_order INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Migration: add media_type, display_duration_seconds, sort_order for existing deployments
    await client.query(`
      ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS media_type VARCHAR(10) DEFAULT 'video' NOT NULL;
      ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS display_duration_seconds INTEGER DEFAULT 10;
      ALTER TABLE folder_videos ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;
    `);

    // 5. Scan Logs table
    await client.query(`
      CREATE TABLE IF NOT EXISTS scan_logs (
        id BIGSERIAL PRIMARY KEY,
        computer_code VARCHAR(50) REFERENCES computers(computer_code) ON UPDATE CASCADE ON DELETE SET NULL,
        computer_name VARCHAR(100) NOT NULL,
        barcode VARCHAR(100) NOT NULL,
        folder_id INTEGER REFERENCES barcode_folders(id) ON DELETE SET NULL,
        status VARCHAR(20) NOT NULL, -- 'MATCH' or 'NOT_FOUND'
        videos_count INTEGER DEFAULT 0,
        ip_address VARCHAR(45),
        user_agent TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Indexes for high performance querying and log reporting
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_scan_logs_created_at ON scan_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_scan_logs_computer ON scan_logs(computer_code);
      CREATE INDEX IF NOT EXISTS idx_scan_logs_barcode ON scan_logs(barcode);
      CREATE INDEX IF NOT EXISTS idx_barcode_folders_barcode ON barcode_folders(barcode);
      CREATE INDEX IF NOT EXISTS idx_folder_videos_folder_id ON folder_videos(folder_id);
    `);

    // Seed default admin user if none exists
    const adminCheck = await client.query(
      `SELECT id FROM users WHERE username = 'admin' LIMIT 1`,
    );
    if (adminCheck.rows.length === 0) {
      const defaultPasswordHash = await bcrypt.hash("Admin123!", 10);
      await client.query(
        `
        INSERT INTO users (username, email, name, password_hash, role, mfa_enabled)
        VALUES ('admin', 'admin@qgate.local', 'System Administrator', $1, 'admin', false)
      `,
        [defaultPasswordHash],
      );
      console.log("Seeded default admin user: admin / Admin123!");
    }

    // Seed sample operator user with Employee ID 1530.09.26 if none exists
    const operatorCheck = await client.query(
      `SELECT id FROM users WHERE employee_id = '1530.09.26' OR username = '1530.09.26' LIMIT 1`,
    );
    if (operatorCheck.rows.length === 0) {
      const defaultOpPassword = await bcrypt.hash("Itsp@2026", 10);
      await client.query(
        `
        INSERT INTO users (username, email, name, password_hash, role, employee_id, assigned_computer_code, mfa_enabled)
        VALUES ('1530.09.26', 'operator@qgate.local', 'Line Operator 1530.09.26', $1, 'operator', '1530.09.26', 'PC-LINE-01', false)
      `,
        [defaultOpPassword],
      );
      console.log(
        "Seeded sample operator user: 1530.09.26 / Itsp@2026 (Assigned to PC-LINE-01)",
      );
    }

    // Seed default workstations if none exist
    const compCheck = await client.query(
      `SELECT computer_code FROM computers LIMIT 1`,
    );
    if (compCheck.rows.length === 0) {
      await client.query(`
        INSERT INTO computers (computer_code, name, location, is_active)
        VALUES 
          ('PC-LINE-01', 'QGate Station - Line 1 Finishing', 'Line 1 Plant A', true),
          ('PC-LINE-02', 'QGate Station - Line 2 Assembly', 'Line 2 Plant A', true),
          ('PC-PACKING-01', 'QGate Station - Final Packing', 'Warehouse Gate', true)
      `);
      console.log(
        "Seeded default workstations: PC-LINE-01, PC-LINE-02, PC-PACKING-01",
      );
    }

    await client.query("COMMIT");
    console.log("PostgreSQL schema initialized successfully for System-QGate.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Error during database initialization:", error);
    throw error;
  } finally {
    client.release();
  }
}
