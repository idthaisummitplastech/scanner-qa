import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db';
import { requireAdmin } from '../middleware/auth';

const router = Router();

// All user management routes require ADMIN role
router.use(requireAdmin);

// 1. List all users
router.get('/', async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT id, username, email, name, role, employee_id, assigned_computer_code, mfa_enabled, created_at, updated_at
      FROM users
      ORDER BY id ASC
    `);
    return res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('List users error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve users list.' });
  }
});

// 2. Create new user (Admin only)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { username, email, name, password, role, employee_id, assigned_computer_code } = req.body;

    const cleanRole = role === 'admin' ? 'admin' : 'operator';
    const cleanEmployeeId = employee_id ? employee_id.trim() : null;
    const cleanUsername = (username ? username.trim() : (cleanEmployeeId || '')).toLowerCase();
    const cleanEmail = (email ? email.trim() : (cleanEmployeeId ? `${cleanEmployeeId.replace(/[^a-zA-Z0-9]/g, '')}@qgate.local` : '')).toLowerCase();
    const cleanName = name ? name.trim() : '';
    const cleanAssignedComputer = assigned_computer_code ? assigned_computer_code.trim().toUpperCase() : null;

    if (!cleanUsername || !cleanName) {
      return res.status(400).json({ success: false, message: 'Name and Username / Employee ID are required.' });
    }

    if (cleanRole === 'operator' && !cleanEmployeeId) {
      return res.status(400).json({ success: false, message: 'Employee ID is required for operator accounts (e.g. 1530.09.26).' });
    }

    // Default password for users is 'Itsp@2026', minimum 8 characters
    const effectivePassword = password && password.trim() ? password.trim() : 'Itsp@2026';
    if (effectivePassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
    }

    // Check duplicate username, email, or employee_id
    const check = await pool.query(
      `SELECT id FROM users 
       WHERE username = $1 
          OR (email = $2 AND $2 != '') 
          OR (employee_id IS NOT NULL AND employee_id = $3) 
       LIMIT 1`,
      [cleanUsername, cleanEmail, cleanEmployeeId]
    );

    if (check.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Username, email, or Employee ID is already registered.' });
    }

    const passwordHash = await bcrypt.hash(effectivePassword, 10);

    const insertResult = await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, employee_id, assigned_computer_code, mfa_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, false)
       RETURNING id, username, email, name, role, employee_id, assigned_computer_code, mfa_enabled, created_at`,
      [cleanUsername, cleanEmail, cleanName, passwordHash, cleanRole, cleanEmployeeId, cleanAssignedComputer]
    );

    return res.status(201).json({
      success: true,
      message: `User '${cleanUsername}' successfully created. Default password: ${password ? '(custom)' : 'Itsp@2026'}.`,
      user: insertResult.rows[0]
    });
  } catch (error) {
    console.error('Create user error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create new user.' });
  }
});

// 3. Update user details & role
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { email, name, role, employee_id, assigned_computer_code } = req.body;

    const existing = await pool.query(`SELECT id, username FROM users WHERE id = $1`, [userId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const cleanRole = role === 'admin' ? 'admin' : 'operator';
    const cleanEmployeeId = employee_id !== undefined ? (employee_id ? employee_id.trim() : null) : undefined;
    const cleanAssignedComputer = assigned_computer_code !== undefined ? (assigned_computer_code ? assigned_computer_code.trim().toUpperCase() : null) : undefined;

    // Check duplicate employee_id if being updated
    if (cleanEmployeeId) {
      const dupCheck = await pool.query(
        `SELECT id FROM users WHERE employee_id = $1 AND id != $2 LIMIT 1`,
        [cleanEmployeeId, userId]
      );
      if (dupCheck.rows.length > 0) {
        return res.status(400).json({ success: false, message: 'Employee ID is already in use by another user.' });
      }
    }

    const result = await pool.query(
      `UPDATE users 
       SET email = COALESCE($1, email), 
           name = COALESCE($2, name), 
           role = $3,
           employee_id = CASE WHEN $4::text IS NOT NULL THEN $5 ELSE employee_id END,
           assigned_computer_code = CASE WHEN $6::text IS NOT NULL THEN $7 ELSE assigned_computer_code END,
           updated_at = NOW()
       WHERE id = $8
       RETURNING id, username, email, name, role, employee_id, assigned_computer_code, mfa_enabled, updated_at`,
      [
        email?.trim(), 
        name?.trim(), 
        cleanRole,
        cleanEmployeeId !== undefined ? 'SET' : null,
        cleanEmployeeId || null,
        cleanAssignedComputer !== undefined ? 'SET' : null,
        cleanAssignedComputer || null,
        userId
      ]
    );

    return res.json({
      success: true,
      message: 'User data successfully updated.',
      user: result.rows[0]
    });
  } catch (error) {
    console.error('Update user error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update user.' });
  }
});

// 4. Admin resets user password (minimum 8 characters, or default Itsp@2026)
router.put('/:id/reset-password', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { new_password } = req.body;

    const effectivePassword = new_password && new_password.trim() ? new_password.trim() : 'Itsp@2026';
    if (effectivePassword.length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters long.' });
    }

    const passwordHash = await bcrypt.hash(effectivePassword, 10);

    await pool.query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [passwordHash, userId]
    );

    return res.json({ 
      success: true, 
      message: `User password successfully reset to: ${new_password ? 'custom' : 'Itsp@2026'}.` 
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to reset user password.' });
  }
});

// 5. Admin resets / clears user MFA
router.put('/:id/reset-mfa', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    await pool.query(
      `UPDATE users SET mfa_enabled = false, mfa_secret = NULL, updated_at = NOW() WHERE id = $1`,
      [userId]
    );
    return res.json({ success: true, message: 'User MFA successfully disabled/reset.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to reset user MFA.' });
  }
});

// 6. Delete user (prevent self-deletion)
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (req.user?.id === userId) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own account while logged in.' });
    }

    const check = await pool.query(`SELECT username FROM users WHERE id = $1`, [userId]);
    if (check.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);

    return res.json({ success: true, message: `User '${check.rows[0].username}' successfully deleted.` });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete user.' });
  }
});

export default router;
