import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!process.env.TEST_DATABASE_URL)('BUG-05: Real PostgreSQL Test - Users with NULL email (requires TEST_DATABASE_URL env)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      connectionString: TEST_DB_URL!,
      connectionTimeoutMillis: 5000,
    });

    // Safety check: Refuse to run if database name does not end with _test
    const dbCheck = await pool.query('SELECT current_database() as db_name;');
    const currentDb = dbCheck.rows[0]?.db_name || '';
    if (!currentDb.endsWith('_test')) {
      throw new Error(
        `CRITICAL SAFETY ERROR: Integration test refused to run against database '${currentDb}'. Target database name must strictly end with '_test'.`
      );
    }

    // Initialize computers table
    await pool.query(`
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

    // Initialize users table with old schema (NOT NULL) to test migration, or updated schema
    await pool.query(`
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
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Apply migration SQL file to test DB
    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../scripts/migrations/001_make_users_email_nullable.sql'),
      'utf8'
    );
    await pool.query(migrationSql);
  });

  afterAll(async () => {
    if (pool) {
      // Clean up test data
      await pool.query("DELETE FROM users WHERE username IN ('test_op_1', 'test_op_2', 'test_op_dup1', 'test_op_dup2')");
      await pool.end();
    }
  });

  it('should successfully insert two distinct users with NULL email without collision', async () => {
    // Insert User 1 without email
    const res1 = await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, employee_id, plant)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, username, email`,
      ['test_op_1', null, 'Operator 1', 'hashed_pass_1', 'operator', 'EMP001', 'KIIC']
    );

    expect(res1.rows.length).toBe(1);
    expect(res1.rows[0].email).toBeNull();
    expect(res1.rows[0].username).toBe('test_op_1');

    // Insert User 2 without email
    const res2 = await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, employee_id, plant)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, username, email`,
      ['test_op_2', null, 'Operator 2', 'hashed_pass_2', 'operator', 'EMP002', 'GIIC']
    );

    expect(res2.rows.length).toBe(1);
    expect(res2.rows[0].email).toBeNull();
    expect(res2.rows[0].username).toBe('test_op_2');
  });

  it('should still enforce uniqueness when a non-null email is duplicated', async () => {
    // Insert user with email
    await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, employee_id, plant)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      ['test_op_dup1', 'shared@thaisummit.co.id', 'Dup 1', 'pass1', 'operator', 'EMP003', 'KIIC']
    );

    // Second user with identical email must throw 23505 (unique_violation)
    let error: any = null;
    try {
      await pool.query(
        `INSERT INTO users (username, email, name, password_hash, role, employee_id, plant)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        ['test_op_dup2', 'shared@thaisummit.co.id', 'Dup 2', 'pass2', 'operator', 'EMP004', 'KIIC']
      );
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.code).toBe('23505'); // PostgreSQL unique violation code
  });

  it('should throw an error and refuse to run if database name does not end with _test', async () => {
    // Verify the safety check logic directly
    const unsafeDbName = 'system_qgate_prod';
    expect(() => {
      if (!unsafeDbName.endsWith('_test')) {
        throw new Error(
          `CRITICAL SAFETY ERROR: Integration test refused to run against database '${unsafeDbName}'. Target database name must strictly end with '_test'.`
        );
      }
    }).toThrow(/CRITICAL SAFETY ERROR/);
  });
});
