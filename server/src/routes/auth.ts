import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { pool } from '../db';
import { requireAuth, AuthUser } from '../middleware/auth';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'system-qgate-enterprise-super-secret-key-2026-secure';

// Configure TOTP tolerance (window: 4 gives +/- 2 minutes leeway for device time drift)
authenticator.options = {
  window: 4,
  step: 30,
};

// 1. Login step 1: Check password
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username dan password wajib diisi.' });
    }

    const result = await pool.query(
      `SELECT id, username, email, name, password_hash, role, mfa_enabled, mfa_secret 
       FROM users 
       WHERE username = $1 OR email = $1 LIMIT 1`,
      [username.trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Username atau password salah.' });
    }

    const user = result.rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ success: false, message: 'Username atau password salah.' });
    }

    // If MFA is enabled, require MFA step
    if (user.mfa_enabled && user.mfa_secret) {
      const tempToken = jwt.sign(
        { id: user.id, stage: 'mfa_pending' },
        JWT_SECRET,
        { expiresIn: '10m' }
      );

      return res.json({
        success: true,
        mfa_required: true,
        temp_token: tempToken,
        message: 'Masukkan 6 digit kode dari aplikasi Google Authenticator Anda.'
      });
    }

    // If MFA not enabled, issue regular token
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role
      },
      JWT_SECRET,
      { expiresIn: '12h' }
    );

    return res.json({
      success: true,
      mfa_required: false,
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        mfa_enabled: user.mfa_enabled
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server saat login.' });
  }
});

// 2. Login step 2: Verify MFA code
router.post('/verify-mfa', async (req: Request, res: Response) => {
  try {
    const { temp_token, code } = req.body;
    if (!temp_token || !code) {
      return res.status(400).json({ success: false, message: 'Token sementara dan kode OTP 6-digit wajib disertakan.' });
    }

    let decoded: any;
    try {
      decoded = jwt.verify(temp_token, JWT_SECRET);
      if (decoded.stage !== 'mfa_pending') {
        return res.status(401).json({ success: false, message: 'Token autentikasi tidak valid.' });
      }
    } catch {
      return res.status(401).json({ success: false, message: 'Sesi MFA telah kedaluwarsa. Silakan masukkan username dan password ulang.' });
    }

    const result = await pool.query(
      `SELECT id, username, email, name, role, mfa_enabled, mfa_secret FROM users WHERE id = $1 LIMIT 1`,
      [decoded.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    const user = result.rows[0];
    if (!user.mfa_secret) {
      return res.status(400).json({ success: false, message: 'MFA belum dikonfigurasi untuk pengguna ini.' });
    }

    const cleanedCode = code.toString().replace(/\s+/g, '');
    const isValid = authenticator.check(cleanedCode, user.mfa_secret);

    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Kode OTP 6-digit tidak tepat atau telah kedaluwarsa.' });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role
      },
      JWT_SECRET,
      { expiresIn: '12h' }
    );

    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        mfa_enabled: user.mfa_enabled
      }
    });
  } catch (error) {
    console.error('Verify MFA error:', error);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server saat verifikasi MFA.' });
  }
});

// 3. Setup MFA (Authenticated user requests QR Code)
router.get('/mfa-setup', requireAuth, async (req: Request, res: Response) => {
  try {
    const userResult = await pool.query(`SELECT username, email FROM users WHERE id = $1`, [req.user!.id]);
    const user = userResult.rows[0];

    const secret = authenticator.generateSecret();
    const serviceName = 'System-QGate';
    const otpauth = authenticator.keyuri(user.username, serviceName, secret);
    const qrCodeUrl = await QRCode.toDataURL(otpauth);

    return res.json({
      success: true,
      secret,
      qr_code: qrCodeUrl,
      otpauth_url: otpauth
    });
  } catch (error) {
    console.error('MFA setup error:', error);
    return res.status(500).json({ success: false, message: 'Gagal membuat konfigurasi MFA.' });
  }
});

// 4. Confirm & Enable MFA
router.post('/mfa-enable', requireAuth, async (req: Request, res: Response) => {
  try {
    const { secret, code } = req.body;
    if (!secret || !code) {
      return res.status(400).json({ success: false, message: 'Secret dan kode OTP 6 digit wajib disertakan.' });
    }

    const isValid = authenticator.check(code.toString().trim(), secret);
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Kode OTP yang dimasukkan tidak valid. Pastikan scan QR code berhasil.' });
    }

    await pool.query(
      `UPDATE users SET mfa_enabled = true, mfa_secret = $1, updated_at = NOW() WHERE id = $2`,
      [secret, req.user!.id]
    );

    return res.json({ success: true, message: 'MFA Google Authenticator berhasil diaktifkan untuk akun Anda.' });
  } catch (error) {
    console.error('MFA enable error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengaktifkan MFA.' });
  }
});

// 5. Disable MFA (Current user or Admin)
router.post('/mfa-disable', requireAuth, async (req: Request, res: Response) => {
  try {
    await pool.query(
      `UPDATE users SET mfa_enabled = false, mfa_secret = NULL, updated_at = NOW() WHERE id = $1`,
      [req.user!.id]
    );
    return res.json({ success: true, message: 'MFA dinonaktifkan untuk akun ini.' });
  } catch (error) {
    console.error('MFA disable error:', error);
    return res.status(500).json({ success: false, message: 'Gagal menonaktifkan MFA.' });
  }
});

// 6. Get Current User Info
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, name, role, mfa_enabled, created_at FROM users WHERE id = $1`,
      [req.user!.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }
    return res.json({ success: true, user: result.rows[0] });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal mengambil informasi profil pengguna.' });
  }
});

export default router;
