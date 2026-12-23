import { validatePasswordComplexity } from '../utils/password';
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import { getAccessUser } from '../access/repository';
import { invalidateAccessUserCache } from '../access/cache';
import { loginLimiter, mfaLimiter, recordFailedLoginAttempt, clearFailedLoginAttempt } from '../middleware/rateLimit';
import { getClientIp } from '../utils/ip';
import { JWT_SECRET } from '../config';

const router = Router();

// Configure TOTP tolerance (window: 1 gives +/- 30 seconds leeway for standard RFC 6238 time drift)


// 1. Login step 1: Check password
router.post('/login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }

    const result = await pool.query(
      `SELECT id, username, email, name, password_hash, role, employee_id, plant, assigned_computer_code, mfa_enabled, mfa_secret, must_change_password 
       FROM users 
       WHERE username = $1 OR email = $1 OR employee_id = $1 LIMIT 1`,
      [username.trim()]
    );

    if (result.rows.length === 0) {
      recordFailedLoginAttempt(username, getClientIp(req));
      return res.status(401).json({ success: false, message: 'Invalid username, employee ID, or password.' });
    }

    const user = result.rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      recordFailedLoginAttempt(username, getClientIp(req));
      return res.status(401).json({ success: false, message: 'Invalid username, employee ID, or password.' });
    }
    const access = await getAccessUser(user.id);
    if (!access) {
      recordFailedLoginAttempt(username, getClientIp(req));
      return res.status(401).json({success:false,message:'Invalid username, employee ID, or password.'});
    }

    // Clear any failed attempts upon correct password
    clearFailedLoginAttempt(user.username);
    if (user.employee_id) clearFailedLoginAttempt(user.employee_id);
    if (user.email) clearFailedLoginAttempt(user.email);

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
        message: 'Enter the 6-digit code from your Google Authenticator app.'
      });
    }

    // If MFA not enabled, issue regular token
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        employee_id: user.employee_id,
        plant: user.plant,
        assigned_computer_code: user.assigned_computer_code,
        must_change_password: !!user.must_change_password
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.json({
      success: true,
      mfa_required: false,
      token,
      landing_route: access.landing_route,
      user: {
        ...access,
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        employee_id: user.employee_id,
        plant: user.plant,
        assigned_computer_code: user.assigned_computer_code,
        mfa_enabled: user.mfa_enabled,
        must_change_password: !!user.must_change_password
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Server error occurred during login.' });
  }
});

// 2. Login step 2: Verify MFA code
router.post('/verify-mfa', mfaLimiter, async (req: Request, res: Response) => {
  try {
    const { temp_token, code } = req.body;
    if (!temp_token || !code) {
      return res.status(400).json({ success: false, message: 'Temporary token and 6-digit OTP code are required.' });
    }

    let decoded: { id: number; stage?: string };
    try {
      decoded = jwt.verify(temp_token, JWT_SECRET) as { id: number; stage?: string };
      if (decoded.stage !== 'mfa_pending') {
        return res.status(401).json({ success: false, message: 'Invalid authentication token.' });
      }
    } catch {
      return res.status(401).json({ success: false, message: 'MFA session has expired. Please sign in again.' });
    }

    const result = await pool.query(
      `SELECT id, username, email, name, role, employee_id, plant, assigned_computer_code, mfa_enabled, mfa_secret, must_change_password FROM users WHERE id = $1 LIMIT 1`,
      [decoded.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = result.rows[0];
    const access = await getAccessUser(user.id);
    if (!access) return res.status(401).json({success:false,message:'Akun atau role tidak aktif. Hubungi administrator.'});
    if (!user.mfa_enabled || !user.mfa_secret) {
      return res.status(400).json({ success: false, message: 'MFA is not configured for this user.' });
    }

    const cleanedCode = code.toString().replace(/\s+/g, '');
    const isValid = verifySync({ token: cleanedCode, secret: user.mfa_secret, epochTolerance: 30 }).valid;

    if (!isValid) {
      recordFailedLoginAttempt(user.username, getClientIp(req));
      return res.status(400).json({ success: false, message: 'Invalid or expired 6-digit OTP code.' });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        employee_id: user.employee_id,
        plant: user.plant,
        assigned_computer_code: user.assigned_computer_code,
        must_change_password: !!user.must_change_password
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.json({
      success: true,
      token,
      landing_route: access.landing_route,
      user: {
        ...access,
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: user.role,
        employee_id: user.employee_id,
        plant: user.plant,
        assigned_computer_code: user.assigned_computer_code,
        mfa_enabled: user.mfa_enabled,
        must_change_password: !!user.must_change_password
      }
    });
  } catch (error) {
    console.error('Verify MFA error:', error);
    return res.status(500).json({ success: false, message: 'Server error occurred during MFA verification.' });
  }
});

// 3. Setup MFA (Authenticated user requests QR Code)
router.get('/mfa-setup', requireAuth, async (req: Request, res: Response) => {
  try {
    const userResult = await pool.query(`SELECT username, email FROM users WHERE id = $1`, [req.user!.id]);
    const user = userResult.rows[0];

    const secret = generateSecret();
    const serviceName = 'System-QGate';
    const otpauth = generateURI({ issuer: serviceName, label: user.username, secret });
    const qrCodeUrl = await QRCode.toDataURL(otpauth);

    return res.json({
      success: true,
      secret,
      qr_code: qrCodeUrl,
      otpauth_url: otpauth
    });
  } catch (error) {
    console.error('MFA setup error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create MFA configuration.' });
  }
});

// 4. Confirm & Enable MFA
router.post('/mfa-enable', requireAuth, async (req: Request, res: Response) => {
  try {
    const { secret, code } = req.body;
    if (!secret || !code) {
      return res.status(400).json({ success: false, message: 'Secret and 6-digit OTP code are required.' });
    }

    const isValid = verifySync({ token: code.toString().trim(), secret: secret, epochTolerance: 30 }).valid;
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Invalid OTP code. Please ensure QR code was scanned properly.' });
    }

    await pool.query(
      `UPDATE users SET mfa_enabled = true, mfa_secret = $1, updated_at = NOW() WHERE id = $2`,
      [secret, req.user!.id]
    );
    invalidateAccessUserCache(req.user!.id);

    return res.json({ success: true, message: 'Google Authenticator MFA successfully enabled for your account.' });
  } catch (error) {
    console.error('MFA enable error:', error);
    return res.status(500).json({ success: false, message: 'Failed to enable MFA.' });
  }
});

// 5. Disable MFA (Current user or Admin)
router.post('/mfa-disable', requireAuth, async (req: Request, res: Response) => {
  try {
    await pool.query(
      `UPDATE users SET mfa_enabled = false, mfa_secret = NULL, updated_at = NOW() WHERE id = $1`,
      [req.user!.id]
    );
    invalidateAccessUserCache(req.user!.id);
    return res.json({ success: true, message: 'MFA disabled for this account.' });
  } catch (error) {
    console.error('MFA disable error:', error);
    return res.status(500).json({ success: false, message: 'Failed to disable MFA.' });
  }
});

// 6. Get Current User Info
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, name, role, employee_id, plant, assigned_computer_code, mfa_enabled, must_change_password, created_at FROM users WHERE id = $1`,
      [req.user!.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    return res.json({ success: true, user: { ...result.rows[0], ...req.user }, landing_route: req.user!.landing_route });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve user profile information.' });
  }
});

// 7. Change Password (Available to any logged-in user, min 8 chars)
router.put('/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const { current_password, new_password } = req.body;
    if (!current_password || !new_password) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
    }

    const complexity = validatePasswordComplexity(new_password);
    if (!complexity.valid) {
      return res.status(400).json({ success: false, message: complexity.message });
    }

    const userResult = await pool.query(
      `SELECT id, password_hash FROM users WHERE id = $1 LIMIT 1`,
      [req.user!.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = userResult.rows[0];
    const isMatch = await bcrypt.compare(current_password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    const isSame = await bcrypt.compare(new_password, user.password_hash);
    if (isSame) {
      return res.status(400).json({ success: false, message: 'New password cannot be the same as the current password. Please choose a different password.' });
    }

    const newHash = await bcrypt.hash(new_password, 10);
    await pool.query(
      `UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2`,
      [newHash, req.user!.id]
    );
    invalidateAccessUserCache(req.user!.id);

    return res.json({ success: true, must_change_password: false, message: 'Password has been successfully updated.' });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update password.' });
  }
});

// 8. Logout
router.post('/logout', requireAuth, (_req: Request, res: Response) => {
  return res.json({ success: true, message: 'Successfully signed out.' });
});

export default router;
