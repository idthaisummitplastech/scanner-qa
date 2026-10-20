import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import { getClientIp } from './scan';

const router = Router();

router.use(requireAuth);

// 1. Get all workstations with scan count and client's detected IP
router.get('/', async (req: Request, res: Response) => {
  try {
    const currentClientIp = getClientIp(req);
    const result = await pool.query(`
      SELECT 
        c.computer_code,
        c.name,
        c.location,
        c.ip_address,
        c.is_active,
        c.last_seen_at,
        c.created_at,
        COUNT(l.id)::int AS total_scans,
        COUNT(l.id) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_scans
      FROM computers c
      LEFT JOIN scan_logs l ON c.computer_code = l.computer_code
      GROUP BY c.computer_code
      ORDER BY c.computer_code ASC
    `);
    return res.json({ 
      success: true, 
      current_client_ip: currentClientIp,
      computers: result.rows 
    });
  } catch (error) {
    console.error('Fetch computers error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengambil data stasiun komputer.' });
  }
});

// 2. Add workstation with IP address binding
router.post('/', async (req: Request, res: Response) => {
  try {
    const { computer_code, name, location, ip_address } = req.body;
    if (!computer_code || !name) {
      return res.status(400).json({ success: false, message: 'Kode komputer (Primary Key) dan Nama Stasiun wajib diisi.' });
    }

    const cleanCode = computer_code.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanIp = ip_address ? ip_address.trim() : null;

    // Check duplicate
    const check = await pool.query(`SELECT computer_code FROM computers WHERE computer_code = $1`, [cleanCode]);
    if (check.rows.length > 0) {
      return res.status(400).json({ success: false, message: `Kode komputer '${cleanCode}' sudah terdaftar.` });
    }

    const result = await pool.query(
      `INSERT INTO computers (computer_code, name, location, ip_address, is_active)
       VALUES ($1, $2, $3, $4, true)
       RETURNING computer_code, name, location, ip_address, is_active, created_at`,
      [cleanCode, cleanName, location?.trim() || null, cleanIp]
    );

    return res.status(201).json({
      success: true,
      message: `Stasiun komputer '${cleanCode}' berhasil ditambahkan.`,
      computer: result.rows[0]
    });
  } catch (error) {
    console.error('Create computer error:', error);
    return res.status(500).json({ success: false, message: 'Gagal menambahkan stasiun komputer.' });
  }
});

// 3. Update workstation
router.put('/:code', async (req: Request, res: Response) => {
  try {
    const code = req.params.code.toUpperCase();
    const { name, location, ip_address, is_active } = req.body;

    const cleanIp = ip_address !== undefined ? (ip_address ? ip_address.trim() : null) : undefined;

    const result = await pool.query(
      `UPDATE computers 
       SET 
         name = COALESCE($1, name),
         location = COALESCE($2, location),
         ip_address = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE ip_address END,
         is_active = COALESCE($4, is_active),
         updated_at = NOW()
       WHERE computer_code = $5
       RETURNING computer_code, name, location, ip_address, is_active, updated_at`,
      [
        name?.trim(), 
        location?.trim(), 
        cleanIp, 
        is_active !== undefined ? Boolean(is_active) : undefined, 
        code
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Stasiun komputer tidak ditemukan.' });
    }

    return res.json({
      success: true,
      message: 'Informasi stasiun komputer berhasil diperbarui.',
      computer: result.rows[0]
    });
  } catch (error) {
    console.error('Update computer error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui stasiun komputer.' });
  }
});

// 4. Delete workstation
router.delete('/:code', async (req: Request, res: Response) => {
  try {
    const code = req.params.code.toUpperCase();

    // Check if scans exist
    const countCheck = await pool.query(`SELECT COUNT(*) FROM scan_logs WHERE computer_code = $1`, [code]);
    const scanCount = parseInt(countCheck.rows[0].count, 10);

    if (scanCount > 0) {
      // Soft-deactivate instead or inform user
      await pool.query(`UPDATE computers SET is_active = false WHERE computer_code = $1`, [code]);
      return res.json({
        success: true,
        message: `Stasiun komputer '${code}' memiliki riwayat ${scanCount} scan dan telah dinonaktifkan (arsip).`
      });
    }

    await pool.query(`DELETE FROM computers WHERE computer_code = $1`, [code]);
    return res.json({ success: true, message: `Stasiun komputer '${code}' berhasil dihapus.` });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal menghapus stasiun komputer.' });
  }
});

export default router;
