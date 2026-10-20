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
      SELECT id, username, email, name, role, mfa_enabled, created_at, updated_at
      FROM users
      ORDER BY id ASC
    `);
    return res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('List users error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengambil daftar pengguna.' });
  }
});

// 2. Create new user (Admin only)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { username, email, name, password, role } = req.body;

    if (!username || !email || !name || !password) {
      return res.status(400).json({ success: false, message: 'Username, email, nama, dan password wajib diisi.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanRole = role === 'admin' ? 'admin' : 'operator';

    // Check duplicate
    const check = await pool.query(
      `SELECT id FROM users WHERE username = $1 OR email = $2 LIMIT 1`,
      [cleanUsername, cleanEmail]
    );

    if (check.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Username atau email sudah digunakan.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const insertResult = await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, mfa_enabled)
       VALUES ($1, $2, $3, $4, $5, false)
       RETURNING id, username, email, name, role, mfa_enabled, created_at`,
      [cleanUsername, cleanEmail, name.trim(), passwordHash, cleanRole]
    );

    return res.status(201).json({
      success: true,
      message: `Pengguna '${cleanUsername}' berhasil ditambahkan.`,
      user: insertResult.rows[0]
    });
  } catch (error) {
    console.error('Create user error:', error);
    return res.status(500).json({ success: false, message: 'Gagal membuat pengguna baru.' });
  }
});

// 3. Update user details & role
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { email, name, role } = req.body;

    const existing = await pool.query(`SELECT id, username FROM users WHERE id = $1`, [userId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    const cleanRole = role === 'admin' ? 'admin' : 'operator';

    const result = await pool.query(
      `UPDATE users 
       SET email = COALESCE($1, email), name = COALESCE($2, name), role = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, username, email, name, role, mfa_enabled, updated_at`,
      [email?.trim(), name?.trim(), cleanRole, userId]
    );

    return res.json({
      success: true,
      message: 'Data pengguna berhasil diperbarui.',
      user: result.rows[0]
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal memperbarui pengguna.' });
  }
});

// 4. Admin resets user password
router.put('/:id/reset-password', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { new_password } = req.body;

    if (!new_password || new_password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password baru minimal 6 karakter.' });
    }

    const passwordHash = await bcrypt.hash(new_password, 10);

    await pool.query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [passwordHash, userId]
    );

    return res.json({ success: true, message: 'Password pengguna berhasil direset.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal mereset password pengguna.' });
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
    return res.json({ success: true, message: 'MFA pengguna berhasil dinonaktifkan/direset.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal mereset MFA pengguna.' });
  }
});

// 6. Delete user (prevent self-deletion)
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (req.user?.id === userId) {
      return res.status(400).json({ success: false, message: 'Anda tidak dapat menghapus akun Anda sendiri saat sedang aktif.' });
    }

    const check = await pool.query(`SELECT username FROM users WHERE id = $1`, [userId]);
    if (check.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);

    return res.json({ success: true, message: `Pengguna '${check.rows[0].username}' berhasil dihapus.` });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal menghapus pengguna.' });
  }
});

export default router;
