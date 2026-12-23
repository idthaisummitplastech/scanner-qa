import type { PoolClient } from "pg";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import path from "path";
import fs from "fs";
import { DATABASE_URL } from "./config";
import {
  attachPoolErrorHandler,
  buildResilientPoolConfig,
  resolvePoolMax,
} from "./utils/dbResilience";

interface ColumnSpec {
  name: string;
  definition: string;
}

interface IndexSpec {
  name: string;
  sql: string;
}

/** Create a base table only when it does not already exist in the active schema. */
async function ensureTableExists(
  client: PoolClient,
  tableName: string,
  createSql: string,
): Promise<void> {
  const res = await client.query<{ tbl: string | null }>(
    `SELECT to_regclass(quote_ident(current_schema()) || '.' || quote_ident($1)) AS tbl`,
    [tableName],
  );
  if (!res.rows[0]?.tbl) {
    await client.query(createSql);
  }
}

/** Add only missing columns so non-owner roles do not trigger no-op ALTER TABLE DDL. */
async function ensureColumns(
  client: PoolClient,
  tableName: string,
  columns: ColumnSpec[],
): Promise<void> {
  const res = await client.query<{ column_name: string }>(
    `SELECT a.attname AS column_name
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND c.relname = $1
       AND a.attnum > 0
       AND NOT a.attisdropped`,
    [tableName],
  );
  const existing = new Set(res.rows.map((r) => r.column_name));
  for (const col of columns) {
    if (!existing.has(col.name)) {
      await client.query(
        `ALTER TABLE ${tableName} ADD COLUMN IF NOT EXISTS ${col.name} ${col.definition}`,
      );
    }
  }
}

/** Create an index only if it is absent from pg_indexes in the active schema. */
async function ensureIndex(
  client: PoolClient,
  indexName: string,
  createSql: string,
): Promise<void> {
  const res = await client.query(
    `SELECT 1 FROM pg_indexes WHERE schemaname = current_schema() AND indexname = $1`,
    [indexName],
  );
  if (res.rowCount === 0) {
    await client.query(createSql);
  }
}

/** Drop a legacy constraint only when it still exists on the table. */
async function dropConstraintIfExists(
  client: PoolClient,
  tableName: string,
  constraintName: string,
): Promise<void> {
  const res = await client.query(
    `SELECT 1
     FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = current_schema() AND t.relname = $1 AND c.conname = $2`,
    [tableName, constraintName],
  );
  if ((res.rowCount ?? 0) > 0) {
    await client.query(
      `ALTER TABLE ${tableName} DROP CONSTRAINT IF EXISTS ${constraintName}`,
    );
  }
}

export const pool = new Pool(
  buildResilientPoolConfig({
    connectionString: DATABASE_URL,
    max: resolvePoolMax("DB_POOL_MAX", 25, 5, 80),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    applicationName: "qgate-api",
  }),
);
attachPoolErrorHandler(pool, "main");

export const UPLOAD_DIR = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || "./uploads",
);

// Ensure base upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export async function initDb(databasePool: Pool = pool) {
  const client = await databasePool.connect();
  let dbName = "unknown";
  let dbUser = "unknown";
  try {
    const meta = await client.query<{ db_name: string; db_user: string }>(
      "SELECT current_database() AS db_name, current_user AS db_user",
    );
    dbName = meta.rows[0]?.db_name || dbName;
    dbUser = meta.rows[0]?.db_user || dbUser;
    console.log(`Connecting to PostgreSQL database: ${dbName} (user: ${dbUser})...`);

    await client.query("BEGIN");

    // 1. Computers / Workstations table
    await ensureTableExists(
      client,
      "computers",
      `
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
      `,
    );

    // 2. Users table with MFA, Employee ID, and Assigned Workstation
    await ensureTableExists(
      client,
      "users",
      `
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(100) UNIQUE,
        name VARCHAR(100) NOT NULL,
        password_hash TEXT NOT NULL,
        role VARCHAR(20) DEFAULT 'operator',
        employee_id VARCHAR(50),
        assigned_computer_code VARCHAR(50) REFERENCES computers(computer_code) ON UPDATE CASCADE ON DELETE SET NULL,
        plant VARCHAR(20) DEFAULT 'KIIC',
        mfa_enabled BOOLEAN DEFAULT false,
        mfa_secret VARCHAR(100),
        must_change_password BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      `,
    );

    // Migrations for existing deployments
    await ensureColumns(client, "users", [
      { name: "employee_id", definition: "VARCHAR(50)" },
      {
        name: "assigned_computer_code",
        definition:
          "VARCHAR(50) REFERENCES computers(computer_code) ON UPDATE CASCADE ON DELETE SET NULL",
      },
      { name: "plant", definition: "VARCHAR(20) DEFAULT 'KIIC'" },
      { name: "must_change_password", definition: "BOOLEAN NOT NULL DEFAULT false" },
    ]);
    await ensureIndex(
      client,
      "idx_users_employee_id",
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id ON users(employee_id) WHERE employee_id IS NOT NULL",
    );

    // 3. Barcode Folders table
    await ensureTableExists(
      client,
      "barcode_folders",
      `
      CREATE TABLE IF NOT EXISTS barcode_folders (
        id SERIAL PRIMARY KEY,
        barcode VARCHAR(100) NOT NULL,
        plant VARCHAR(20) DEFAULT 'KIIC',
        part_name VARCHAR(150),
        description TEXT,
        folder_path TEXT NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      `,
    );

    // Migrations for barcode_folders plant separation
    await ensureColumns(client, "barcode_folders", [
      { name: "plant", definition: "VARCHAR(20) DEFAULT 'KIIC'" },
    ]);
    await dropConstraintIfExists(
      client,
      "barcode_folders",
      "barcode_folders_barcode_key",
    );
    await ensureIndex(
      client,
      "idx_barcode_folders_plant_barcode",
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_barcode_folders_plant_barcode ON barcode_folders(plant, barcode)",
    );

    // 4. Folder Videos table
    await ensureTableExists(
      client,
      "folder_videos",
      `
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
      `,
    );

    // Migration: add media_type, display_duration_seconds, sort_order for existing deployments
    await ensureColumns(client, "folder_videos", [
      { name: "media_type", definition: "VARCHAR(10) DEFAULT 'video' NOT NULL" },
      { name: "display_duration_seconds", definition: "INTEGER DEFAULT 10" },
      { name: "sort_order", definition: "INTEGER DEFAULT 0" },
    ]);

    // 5. Scan Logs table
    await ensureTableExists(
      client,
      "scan_logs",
      `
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
      `,
    );

    // Indexes for high performance querying and log reporting
    const indexes: IndexSpec[] = [
      {
        name: "idx_scan_logs_created_at",
        sql: "CREATE INDEX IF NOT EXISTS idx_scan_logs_created_at ON scan_logs(created_at DESC)",
      },
      {
        name: "idx_scan_logs_computer",
        sql: "CREATE INDEX IF NOT EXISTS idx_scan_logs_computer ON scan_logs(computer_code)",
      },
      {
        name: "idx_scan_logs_barcode",
        sql: "CREATE INDEX IF NOT EXISTS idx_scan_logs_barcode ON scan_logs(barcode)",
      },
      {
        name: "idx_barcode_folders_barcode",
        sql: "CREATE INDEX IF NOT EXISTS idx_barcode_folders_barcode ON barcode_folders(barcode)",
      },
      {
        name: "idx_folder_videos_folder_id",
        sql: "CREATE INDEX IF NOT EXISTS idx_folder_videos_folder_id ON folder_videos(folder_id)",
      },
    ];
    for (const idx of indexes) {
      await ensureIndex(client, idx.name, idx.sql);
    }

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

    await client.query("COMMIT");
    console.log(`PostgreSQL schema initialized successfully for ${dbName}.`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const pgCode =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    const pgMsg =
      error instanceof Error ? error.message : String(error);
    console.error("Error during database initialization:", error);
    console.error(
      `[initDb FAIL] db='${dbName}' user='${dbUser}' code='${pgCode}' message='${pgMsg}'`,
    );
    if (pgCode === "42501") {
      console.error(
        `[initDb HINT] Login pgAdmin sebagai 'postgres' di database '${dbName}', lalu jalankan GRANT + OWNER TO '${dbUser}'.`,
      );
    }
    throw error;
  } finally {
    client.release();
  }
}
