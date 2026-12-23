import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { getClientIp, normalizeIp } from './scan';

const router = Router();

router.use(requireAuth, requirePermission('workstations.manage', 'workstations'));

async function hasComputersPlantCol(): Promise<boolean> {
  if (typeof (pool as unknown as { connect?: unknown }).connect !== 'function') return false;
  const res = await pool.query(
    `SELECT 1 FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND c.relname = 'computers'
       AND a.attname = 'plant'
       AND NOT a.attisdropped`
  );
  return Boolean(res.rowCount);
}

function normalizeStationPlant(raw: unknown): 'KIIC' | 'GIIC' | null {
  if (typeof raw !== 'string') return null;
  const up = raw.trim().toUpperCase();
  if (up === 'KIIC' || up === 'GIIC') return up;
  return null;
}

// 1. Get all workstations with scan count and client's detected IP (optional plant filter)
router.get('/', async (req: Request, res: Response) => {
  try {
    const currentClientIp = getClientIp(req);
    const hasPlant = await hasComputersPlantCol();
    const plantFilter = normalizeStationPlant(req.query.plant);
    const params: unknown[] = [];
    const whereClause =
      hasPlant && plantFilter ? (params.push(plantFilter), `WHERE c.plant = $${params.length}`) : '';

    const result = await pool.query(
      `SELECT 
        c.computer_code,
        c.name,
        c.location,
        ${hasPlant ? 'c.plant,' : "'KIIC'::text AS plant,"}
        c.ip_address,
        c.is_active,
        c.last_seen_at,
        c.created_at,
        COUNT(l.id)::int AS total_scans,
        COUNT(l.id) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_scans
      FROM computers c
      LEFT JOIN scan_logs l ON c.computer_code = l.computer_code
      ${whereClause}
      GROUP BY c.computer_code
      ORDER BY c.computer_code ASC`,
      params
    );
    return res.json({
      success: true,
      current_client_ip: currentClientIp,
      computers: result.rows,
    });
  } catch (error) {
    console.error('Fetch computers error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve workstation data.' });
  }
});

// 2. Add workstation with IP address binding and plant attribution
router.post('/', async (req: Request, res: Response) => {
  try {
    const { computer_code, name, location, ip_address, plant } = req.body;
    if (!computer_code || !name) {
      return res.status(400).json({
        success: false,
        message: 'Workstation code (Primary Key) and Station Name are required.',
      });
    }

    const cleanCode = computer_code.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanPlant = normalizeStationPlant(plant) || 'KIIC';

    if (cleanCode.length > 50) {
      return res.status(400).json({
        success: false,
        message: 'Workstation code exceeds maximum allowed length of 50 characters.',
      });
    }
    if (cleanName.length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Workstation name exceeds maximum allowed length of 100 characters.',
      });
    }
    if (location && typeof location === 'string' && location.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Workstation location exceeds maximum allowed length of 100 characters.',
      });
    }
    const cleanIp = ip_address ? ip_address.trim() : null;

    // Check duplicate
    const check = await pool.query(`SELECT computer_code FROM computers WHERE computer_code = $1`, [cleanCode]);
    if (check.rows.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Workstation code '${cleanCode}' is already registered.`,
      });
    }

    const hasPlant = await hasComputersPlantCol();
    const result = hasPlant
      ? await pool.query(
          `INSERT INTO computers (computer_code, name, location, plant, ip_address, is_active)
           VALUES ($1, $2, $3, $4, $5, true)
           RETURNING computer_code, name, location, plant, ip_address, is_active, created_at`,
          [cleanCode, cleanName, location?.trim() || null, cleanPlant, cleanIp]
        )
      : await pool.query(
          `INSERT INTO computers (computer_code, name, location, ip_address, is_active)
           VALUES ($1, $2, $3, $4, true)
           RETURNING computer_code, name, location, 'KIIC'::text AS plant, ip_address, is_active, created_at`,
          [cleanCode, cleanName, location?.trim() || null, cleanIp]
        );

    return res.status(201).json({
      success: true,
      message: `Workstation '${cleanCode}' successfully added.`,
      computer: result.rows[0],
    });
  } catch (error) {
    console.error('Create computer error:', error);
    return res.status(500).json({ success: false, message: 'Failed to add workstation.' });
  }
});

// 3. Update workstation
router.put('/:code', async (req: Request, res: Response) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const { name, location, ip_address, is_active, plant } = req.body;

    if (name && typeof name === 'string' && name.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Workstation name exceeds maximum allowed length of 100 characters.',
      });
    }
    if (location && typeof location === 'string' && location.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Workstation location exceeds maximum allowed length of 100 characters.',
      });
    }

    const isIpProvided = ip_address !== undefined;
    const cleanIp = isIpProvided
      ? typeof ip_address === 'string' && ip_address.trim().length > 0
        ? normalizeIp(ip_address.trim())
        : null
      : null;
    const cleanPlant = plant !== undefined ? normalizeStationPlant(plant) : null;
    const hasPlant = await hasComputersPlantCol();

    const result = hasPlant
      ? await pool.query(
          `UPDATE computers 
           SET 
             name = COALESCE($1, name),
             location = COALESCE($2, location),
             ip_address = CASE WHEN $3::boolean THEN $4 ELSE ip_address END,
             is_active = COALESCE($5, is_active),
             plant = COALESCE($6, plant),
             updated_at = NOW()
           WHERE computer_code = $7
           RETURNING computer_code, name, location, plant, ip_address, is_active, updated_at`,
          [
            name !== undefined ? name?.trim() || null : null,
            location !== undefined ? location?.trim() || null : null,
            isIpProvided,
            cleanIp,
            is_active !== undefined ? Boolean(is_active) : null,
            cleanPlant,
            code,
          ]
        )
      : await pool.query(
          `UPDATE computers 
           SET 
             name = COALESCE($1, name),
             location = COALESCE($2, location),
             ip_address = CASE WHEN $3::boolean THEN $4 ELSE ip_address END,
             is_active = COALESCE($5, is_active),
             updated_at = NOW()
           WHERE computer_code = $6
           RETURNING computer_code, name, location, 'KIIC'::text AS plant, ip_address, is_active, updated_at`,
          [
            name !== undefined ? name?.trim() || null : null,
            location !== undefined ? location?.trim() || null : null,
            isIpProvided,
            cleanIp,
            is_active !== undefined ? Boolean(is_active) : null,
            code,
          ]
        );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Workstation not found.' });
    }

    return res.json({
      success: true,
      message: 'Workstation information successfully updated.',
      computer: result.rows[0],
    });
  } catch (error) {
    console.error('Update computer error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update workstation.' });
  }
});

// 4. Delete workstation
router.delete('/:code', async (req: Request, res: Response) => {
  try {
    const code = String(req.params.code).toUpperCase();

    // 1. Unbind operator users assigned to this computer
    await pool.query(`UPDATE users SET assigned_computer_code = NULL WHERE assigned_computer_code = $1`, [code]);

    // 2. Detach scan logs so history remains preserved for auditing
    await pool.query(`UPDATE scan_logs SET computer_code = NULL WHERE computer_code = $1`, [code]);

    // 3. Delete workstation record permanently
    const delResult = await pool.query(`DELETE FROM computers WHERE computer_code = $1`, [code]);

    if ((delResult.rowCount ?? 0) === 0) {
      return res.status(404).json({ success: false, message: `Workstation '${code}' not found.` });
    }

    return res.json({ success: true, message: `Workstation '${code}' successfully deleted.` });
  } catch (error: unknown) {
    console.error('Delete computer error:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete workstation.';
    return res.status(500).json({ success: false, message });
  }
});

export default router;
