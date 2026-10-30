interface UserImportRow {
  name: string;
  employee_id: string | null;
  username: string;
  role: 'operator' | 'admin';
  plant: 'KIIC' | 'GIIC';
  email: string | null;
  assigned_computer_code: string | null;
  password: string;
  rowNumber: number;
}
import { validatePasswordComplexity } from '../utils/password';
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import multer from 'multer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pool } from '../db';
import { requireAdmin } from '../middleware/auth';
import { getDefaultUserPassword } from '../config';
import { resetLockout, resetAllAuthLockouts, getActiveLockouts } from '../middleware/rateLimit';

const router = Router();
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const tempDir = path.join(os.tmpdir(), 'system_qgate_bulk_uploads');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }
      cb(null, tempDir);
    },
    filename: (_req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `import-${uniqueSuffix}-${path.basename(file.originalname)}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 } // 15MB limit
});

// All user management routes require ADMIN role
router.use(requireAdmin);

// 1. Download Excel Template for Bulk User Import
router.get('/template', async (_req: Request, res: Response) => {
  try {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'System-QGate';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Template User');

    sheet.columns = [
      { header: 'Full Name *', key: 'name', width: 26 },
      { header: 'Employee ID * (Operator)', key: 'employee_id', width: 24 },
      { header: 'Username (Admin / Khusus)', key: 'username', width: 24 },
      { header: 'Role * (operator / admin)', key: 'role', width: 24 },
      { header: 'Plant * (KIIC / GIIC)', key: 'plant', width: 20 },
      { header: 'Email (Opsional)', key: 'email', width: 26 },
      { header: 'Assigned PC Line (Opsional)', key: 'assigned_computer_code', width: 26 },
      { header: 'Password * (Wajib: Min 8 char, kombinasi Besar, Kecil, Angka, Simbol)', key: 'password', width: 45 }
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0D9488' }
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.height = 28;

    // Contoh baris
    sheet.addRow({
      name: 'Budi Santoso',
      employee_id: '1530.01.01',
      username: '',
      role: 'operator',
      plant: 'KIIC',
      email: 'budi@thaisummit.co.id',
      assigned_computer_code: 'PC-LINE-01',
      password: 'Budi@2026!'
    });

    sheet.addRow({
      name: 'Agus Pratama',
      employee_id: '1530.01.02',
      username: '',
      role: 'operator',
      plant: 'GIIC',
      email: '',
      assigned_computer_code: '', // Kosong = bebas di semua PC
      password: 'Agus#2026$'
    });

    sheet.addRow({
      name: 'Supervisor QA',
      employee_id: '',
      username: 'admin_spv',
      role: 'admin',
      plant: 'KIIC',
      email: 'spv@thaisummit.co.id',
      assigned_computer_code: '',
      password: 'AdminPassword123!'
    });

    // Sheet 2: Daftar Workstation & Petunjuk
    const compResult = await pool.query(
      `SELECT computer_code, name, location FROM computers ORDER BY computer_code ASC`
    );
    const infoSheet = workbook.addWorksheet('Daftar Workstation & Petunjuk');
    infoSheet.columns = [
      { header: 'Computer Code', key: 'computer_code', width: 22 },
      { header: 'Station Name', key: 'name', width: 32 },
      { header: 'Location / Line', key: 'location', width: 26 }
    ];

    const infoHeader = infoSheet.getRow(1);
    infoHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    infoHeader.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' }
    };
    infoHeader.height = 24;

    if (compResult.rows.length === 0) {
      infoSheet.addRow({
        computer_code: '(Belum ada komputer terdaftar)',
        name: 'Dapat dikosongkan di template',
        location: '-'
      });
    } else {
      compResult.rows.forEach(r => {
        infoSheet.addRow({
          computer_code: r.computer_code,
          name: r.name,
          location: r.location || '-'
        });
      });
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=Template_Bulk_User_QGate.xlsx'
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Template export error:', error);
    res.status(500).json({ success: false, message: 'Gagal membuat template Excel.' });
  }
});

// 2. Bulk Import Users via Excel
router.post('/bulk-import', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file || (!req.file.path && !req.file.buffer)) {
      return res.status(400).json({ success: false, message: 'File Excel (.xlsx) wajib diunggah.' });
    }

    const workbook = new ExcelJS.Workbook();
    if (req.file.path) {
      await workbook.xlsx.readFile(req.file.path);
    } else if (req.file.buffer) {
      await workbook.xlsx.load(req.file.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    }

    const sheet = workbook.getWorksheet(1);
    if (!sheet) {
      return res.status(400).json({ success: false, message: 'Sheet data tidak ditemukan di file Excel.' });
    }

    // Ambil daftar komputer valid untuk mencegah foreign key error
    // Limit maximum rows: 2,000 data rows (plus 1 header row = 2,001 rows total)
    const MAX_DATA_ROWS = 2000;
    const totalRows = Math.max(sheet.rowCount || 0, sheet.actualRowCount || 0);
    if (totalRows > MAX_DATA_ROWS + 1) {
      return res.status(400).json({
        success: false,
        message: `Jumlah baris data Excel (${totalRows - 1} baris) melebihi batas maksimum 2.000 baris.`
      });
    }

    const computersRes = await pool.query(`SELECT computer_code FROM computers`);
    const validComputers = new Set(computersRes.rows.map(r => r.computer_code.toUpperCase()));

    const rowsToInsert: UserImportRow[] = [];
    const errors: string[] = [];

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // Skip baris header

      const name = row.getCell(1).text?.trim();
      const rawEmployeeId = row.getCell(2).text?.trim();
      const rawUsername = row.getCell(3).text?.trim();
      const rawRole = row.getCell(4).text?.trim().toLowerCase();
      const rawPlant = row.getCell(5).text?.trim().toUpperCase();
      const rawEmail = row.getCell(6).text?.trim().toLowerCase();
      const rawComp = row.getCell(7).text?.trim().toUpperCase();
      const rawPassword = row.getCell(8).text?.trim();

      if (!name) return; // Baris kosong di-skip

      const role = rawRole === 'admin' ? 'admin' : 'operator';
      const plant = rawPlant === 'GIIC' ? 'GIIC' : 'KIIC';
      const employee_id = rawEmployeeId || null;
      const username = (rawUsername || employee_id || name.toLowerCase().replace(/[^a-zA-Z0-9]/g, '')).toLowerCase();
      if (!rawPassword) {
        errors.push(`Baris ${rowNumber} (${name}): Password wajib diisi.`);
        return;
      }
      const complexity = validatePasswordComplexity(rawPassword);
      if (!complexity.valid) {
        errors.push(`Baris ${rowNumber} (${name}): Password tidak memenuhi syarat (${complexity.message}).`);
        return;
      }
      const password = rawPassword;
      const email = rawEmail || null;

      let assigned_computer_code: string | null = null;
      if (rawComp && rawComp !== '-' && rawComp !== 'ALL') {
        if (validComputers.has(rawComp)) {
          assigned_computer_code = rawComp;
        } else {
          errors.push(`Baris ${rowNumber} (${name}): Kode PC '${rawComp}' belum ada di master komputer, diatur ke Kosong (Bebas PC).`);
        }
      }

      if (role === 'operator' && !employee_id) {
        errors.push(`Baris ${rowNumber} (${name}): Employee ID wajib diisi untuk akun Operator.`);
        return;
      }

      rowsToInsert.push({
        name,
        employee_id,
        username,
        role,
        plant,
        email,
        assigned_computer_code,
        password,
        rowNumber
      });
    });

    if (rowsToInsert.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Tidak ada baris data user yang valid untuk diimport.',
        errors
      });
    }

    let insertedCount = 0;
    let skippedCount = 0;

    for (const item of rowsToInsert) {
      // Cek apakah username atau employee_id sudah ada
      const check = await pool.query(
        `SELECT id, username FROM users 
         WHERE username = $1 
            OR (employee_id IS NOT NULL AND employee_id = $2)
         LIMIT 1`,
        [item.username, item.employee_id]
      );

      if (check.rows.length > 0) {
        skippedCount++;
        errors.push(`Baris ${item.rowNumber}: User '${item.username}' (${item.name}) sudah ada di sistem (dilewati).`);
        continue;
      }

      const passwordHash = await bcrypt.hash(item.password, 10);
      await pool.query(
        `INSERT INTO users (username, email, name, password_hash, role, employee_id, assigned_computer_code, plant, mfa_enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)`,
        [item.username, item.email, item.name, passwordHash, item.role, item.employee_id, item.assigned_computer_code, item.plant]
      );
      insertedCount++;
    }

    return res.json({
      success: true,
      message: `Berhasil mengimpor ${insertedCount} user. ${skippedCount > 0 ? `(${skippedCount} user dilewati/duplikat)` : ''}`,
      inserted: insertedCount,
      skipped: skippedCount,
      errors
    });
  } catch (error: unknown) {
    console.error('Bulk import error:', error);
    const message = error instanceof Error ? error.message : 'Gagal memproses file Excel.';
    return res.status(500).json({ success: false, message });
  } finally {
    if (req.file?.path) {
      try {
        if (fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
      } catch {
        // best-effort cleanup
      }
    }
  }
});

// 3. List all users
router.get('/', async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT id, username, email, name, role, employee_id, plant, assigned_computer_code, mfa_enabled, created_at, updated_at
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
    const { username, email, name, password, role, employee_id, assigned_computer_code, plant } = req.body;

    const cleanRole = role === 'admin' ? 'admin' : 'operator';
    const cleanPlant = plant === 'GIIC' ? 'GIIC' : 'KIIC';
    const cleanEmployeeId = employee_id ? employee_id.trim() : null;
    const cleanUsername = (username ? username.trim() : (cleanEmployeeId || '')).toLowerCase();
    const cleanEmail = email && email.trim() ? email.trim().toLowerCase() : null;
    const cleanName = name ? name.trim() : '';
    const cleanAssignedComputer = assigned_computer_code ? assigned_computer_code.trim().toUpperCase() : null;

    if (!cleanUsername || !cleanName) {
      return res.status(400).json({ success: false, message: 'Name and Username / Employee ID are required.' });
    }

    if (cleanRole === 'operator' && !cleanEmployeeId) {
      return res.status(400).json({ success: false, message: 'Employee ID is required for operator accounts (e.g. 1530.09.26).' });
    }

    if (cleanUsername.length > 50) {
      return res.status(400).json({ success: false, message: 'Username exceeds maximum allowed length of 50 characters.' });
    }
    if (cleanName.length > 100) {
      return res.status(400).json({ success: false, message: 'Name exceeds maximum allowed length of 100 characters.' });
    }
    if (cleanEmployeeId && cleanEmployeeId.length > 50) {
      return res.status(400).json({ success: false, message: 'Employee ID exceeds maximum allowed length of 50 characters.' });
    }
    if (cleanEmail && cleanEmail.length > 100) {
      return res.status(400).json({ success: false, message: 'Email exceeds maximum allowed length of 100 characters.' });
    }
    if (cleanAssignedComputer && cleanAssignedComputer.length > 50) {
      return res.status(400).json({ success: false, message: 'Assigned computer code exceeds maximum allowed length of 50 characters.' });
    }

    // If no password provided, use system default password from env and require change on first login
    const hasCustomPassword = Boolean(password && password.trim());
    const effectivePassword = hasCustomPassword ? password.trim() : getDefaultUserPassword();
    const mustChangePassword = !hasCustomPassword;
    if (hasCustomPassword) {
      const complexity1 = validatePasswordComplexity(effectivePassword);
      if (!complexity1.valid) {
        return res.status(400).json({ success: false, message: complexity1.message });
      }
    }

    // Check duplicate username, email, or employee_id
    const check = await pool.query(
      `SELECT id FROM users 
       WHERE username = $1 
          OR (email = $2 AND $2 IS NOT NULL AND $2 != '') 
          OR (employee_id IS NOT NULL AND employee_id = $3) 
       LIMIT 1`,
      [cleanUsername, cleanEmail, cleanEmployeeId]
    );

    if (check.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Username, email, or Employee ID is already registered.' });
    }

    const passwordHash = await bcrypt.hash(effectivePassword, 10);

    const insertResult = await pool.query(
      `INSERT INTO users (username, email, name, password_hash, role, employee_id, assigned_computer_code, plant, mfa_enabled, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9)
       RETURNING id, username, email, name, role, employee_id, assigned_computer_code, plant, mfa_enabled, must_change_password, created_at`,
      [cleanUsername, cleanEmail, cleanName, passwordHash, cleanRole, cleanEmployeeId, cleanAssignedComputer, cleanPlant, mustChangePassword]
    );

    const message = hasCustomPassword
      ? `User '${cleanUsername}' (${cleanPlant}) successfully created.`
      : `User '${cleanUsername}' (${cleanPlant}) successfully created with system default password (password change will be required on first login).`;

    return res.status(201).json({
      success: true,
      message,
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
    const { username, email, name, role, employee_id, assigned_computer_code, plant } = req.body;

    const existing = await pool.query(`SELECT id, username FROM users WHERE id = $1`, [userId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const cleanRole = role === 'admin' ? 'admin' : 'operator';
    const cleanPlant = plant === 'GIIC' ? 'GIIC' : (plant === 'KIIC' ? 'KIIC' : undefined);
    const cleanEmployeeId = employee_id !== undefined ? (employee_id ? employee_id.trim() : null) : undefined;
    const cleanAssignedComputer = assigned_computer_code !== undefined ? (assigned_computer_code ? assigned_computer_code.trim().toUpperCase() : null) : undefined;
    const cleanUsername = username ? username.trim().toLowerCase().replace(/\s+/g, '') : undefined;
    const isEmailProvided = email !== undefined;
    const cleanEmail = isEmailProvided ? (email && email.trim() ? email.trim().toLowerCase() : null) : undefined;

    if (cleanUsername && cleanUsername.length > 50) {
      return res.status(400).json({ success: false, message: 'Username exceeds maximum allowed length of 50 characters.' });
    }
    if (name && typeof name === 'string' && name.trim().length > 100) {
      return res.status(400).json({ success: false, message: 'Name exceeds maximum allowed length of 100 characters.' });
    }
    if (cleanEmployeeId && cleanEmployeeId.length > 50) {
      return res.status(400).json({ success: false, message: 'Employee ID exceeds maximum allowed length of 50 characters.' });
    }
    if (cleanEmail && cleanEmail.length > 100) {
      return res.status(400).json({ success: false, message: 'Email exceeds maximum allowed length of 100 characters.' });
    }
    if (assigned_computer_code && typeof assigned_computer_code === 'string' && assigned_computer_code.trim().length > 50) {
      return res.status(400).json({ success: false, message: 'Assigned computer code exceeds maximum allowed length of 50 characters.' });
    }

    // Check duplicate username if being updated
    if (cleanUsername) {
      const dupUser = await pool.query(
        `SELECT id FROM users WHERE username = $1 AND id != $2 LIMIT 1`,
        [cleanUsername, userId]
      );
      if (dupUser.rows.length > 0) {
        return res.status(400).json({ success: false, message: `Username '${cleanUsername}' is already taken.` });
      }
    }

    // Check duplicate email if being updated
    if (cleanEmail) {
      const dupEmail = await pool.query(
        `SELECT id FROM users WHERE email = $1 AND id != $2 LIMIT 1`,
        [cleanEmail, userId]
      );
      if (dupEmail.rows.length > 0) {
        return res.status(400).json({ success: false, message: `Email '${cleanEmail}' is already registered.` });
      }
    }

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
       SET username = COALESCE($1, username),
           email = CASE WHEN $2::boolean THEN $3 ELSE email END,
           name = COALESCE($4, name), 
           role = $5,
           employee_id = CASE WHEN $6::text IS NOT NULL THEN $7 ELSE employee_id END,
           assigned_computer_code = CASE WHEN $8::text IS NOT NULL THEN $9 ELSE assigned_computer_code END,
           plant = COALESCE($10, plant),
           updated_at = NOW()
       WHERE id = $11
       RETURNING id, username, email, name, role, employee_id, assigned_computer_code, plant, mfa_enabled, updated_at`,
      [
        cleanUsername,
        isEmailProvided,
        cleanEmail || null,
        name?.trim(),
        cleanRole,
        cleanEmployeeId !== undefined ? 'SET' : null,
        cleanEmployeeId || null,
        cleanAssignedComputer !== undefined ? 'SET' : null,
        cleanAssignedComputer || null,
        cleanPlant,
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

// 4. Admin resets user password
router.put('/:id/reset-password', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { new_password } = req.body;

    const hasCustomPassword = Boolean(new_password && new_password.trim());
    const effectivePassword = hasCustomPassword ? new_password.trim() : getDefaultUserPassword();
    const mustChangePassword = !hasCustomPassword;

    if (hasCustomPassword) {
      const complexity2 = validatePasswordComplexity(effectivePassword);
      if (!complexity2.valid) {
        return res.status(400).json({ success: false, message: complexity2.message });
      }
    }

    const passwordHash = await bcrypt.hash(effectivePassword, 10);

    const updateResult = await pool.query(
      `UPDATE users SET password_hash = $1, must_change_password = $2, updated_at = NOW() WHERE id = $3 RETURNING id`,
      [passwordHash, mustChangePassword, userId]
    );

    if (updateResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const message = hasCustomPassword
      ? 'User password successfully reset to custom password.'
      : 'User password successfully reset to system default password (password change will be required on next login).';

    return res.json({
      success: true,
      message
    });
  } catch {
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
  } catch {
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
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete user.' });
  }
});

// 7. Get active lockout status
router.get('/lockout-status', async (_req: Request, res: Response) => {
  try {
    const activeLockouts = await getActiveLockouts();
    return res.json({
      success: true,
      lockouts: activeLockouts,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve lockout status.' });
  }
});

// 8. Admin resets login lockout / rate limit for a user
router.post('/:id/reset-lockout', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (isNaN(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    const check = await pool.query(
      `SELECT u.id, u.username, u.email, u.employee_id, u.assigned_computer_code, c.ip_address
       FROM users u
       LEFT JOIN computers c ON u.assigned_computer_code = c.computer_code
       WHERE u.id = $1`,
      [userId]
    );

    if (check.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const targetUser = check.rows[0];
    const identifiers = [targetUser.username, targetUser.email, targetUser.employee_id].filter(Boolean);
    const stationIp = targetUser.ip_address || req.body?.ip_address;

    const result = await resetLockout({
      ip: stationIp,
      identifiers,
    });

    return res.json({
      success: true,
      message: `Login lockout for user '${targetUser.username}' has been successfully reset. The user can log in immediately.`,
      reset_ips: result.resetIps,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to reset user login lockout.' });
  }
});

// 9. Admin resets all active login lockouts & rate limits
router.post('/reset-all-lockouts', async (_req: Request, res: Response) => {
  try {
    await resetAllAuthLockouts();
    return res.json({
      success: true,
      message: 'All login rate limits and lockouts have been successfully reset. All users can log in immediately.',
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to reset all login lockouts.' });
  }
});

export default router;
