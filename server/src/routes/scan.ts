interface BarcodeFolderRow {
  id: number;
  barcode: string;
  plant: string;
  part_name?: string;
  description?: string;
  created_at: Date | string;
}
import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { scanLimiter, stationLimiter } from '../middleware/rateLimit';
import { getClientIp, normalizeIp } from '../utils/ip';
import { generateSignedStreamUrl } from '../utils/signedUrl';

export { getClientIp, normalizeIp };

const router = Router();

async function getScanPlantColumns(): Promise<{ compPlant: boolean; logPlant: boolean }> {
  if (typeof (pool as unknown as { connect?: unknown }).connect !== 'function') {
    return { compPlant: false, logPlant: false };
  }
  const res = await pool.query(
    `SELECT c.relname AS tbl
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND c.relname IN ('computers', 'scan_logs')
       AND a.attname = 'plant'
       AND NOT a.attisdropped`
  );
  const set = new Set(res.rows.map((r: { tbl: string }) => r.tbl));
  return { compPlant: set.has('computers'), logPlant: set.has('scan_logs') };
}

// 0. Auto-detect station based on client IP
router.get('/detect-station', stationLimiter, async (req: Request, res: Response) => {
  try {
    const clientIp = getClientIp(req);
    const originHeader = String(req.headers.origin || '').toLowerCase();
    const qgateClientHeader = String(req.headers['x-qgate-client'] || '').toLowerCase();
    const isExternalOrMobile =
      Boolean(req.headers['cf-ray']) ||
      Boolean(req.headers['cf-connecting-ip']) ||
      qgateClientHeader === 'capacitor-android' ||
      originHeader === 'capacitor://localhost';

    // Look for active computer assigned with this IP
    // Only allow localhost/127.0.0.1 lock for direct desktop access (never for external proxy or mobile Capacitor clients)
    const result = await pool.query(
      `SELECT computer_code, name, location, ip_address, is_active, last_seen_at
       FROM computers 
       WHERE is_active = true 
         AND (
           ip_address = $1 
           OR ($1 = '127.0.0.1' AND $2::boolean = false AND (ip_address = 'localhost' OR ip_address = '127.0.0.1'))
         )
       LIMIT 1`,
      [clientIp, isExternalOrMobile]
    );

    if (result.rows.length > 0) {
      const comp = result.rows[0];
      // Update last seen
      await pool.query(
        `UPDATE computers SET last_seen_at = NOW() WHERE computer_code = $1`,
        [comp.computer_code]
      );

      return res.json({
        success: true,
        is_locked: true,
        client_ip: clientIp,
        computer: comp,
        message: `Station automatically locked to '${comp.computer_code}' based on IP address (${clientIp}).`
      });
    }

    // If IP is not registered in computers table, do not lock
    return res.json({
      success: true,
      is_locked: false,
      client_ip: clientIp,
      computer: null,
      message: `IP address (${clientIp}) not registered. Workstation can be selected manually.`
    });
  } catch (error) {
    console.error('Detect station error:', error);
    return res.status(500).json({ success: false, message: 'Failed to detect station based on IP.' });
  }
});

// 1. Public scan barcode (no login needed)
router.post('/', scanLimiter, async (req: Request, res: Response) => {
  try {
    const { barcode, computer_code, computer_name } = req.body;
    if (!barcode || typeof barcode !== 'string' || barcode.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Barcode code cannot be empty.' });
    }

    const cleanBarcode = barcode.trim();
    if (cleanBarcode.length > 100) {
      return res.status(400).json({ success: false, message: 'Barcode exceeds maximum allowed length of 100 characters.' });
    }

    const cleanCompCode = (computer_code || 'DEFAULT-PC').toString().trim().toUpperCase();
    if (cleanCompCode.length > 50) {
      return res.status(400).json({ success: false, message: 'Workstation code exceeds maximum allowed length of 50 characters.' });
    }

    const cleanCompName = (computer_name || cleanCompCode).toString().trim();
    if (cleanCompName.length > 100) {
      return res.status(400).json({ success: false, message: 'Workstation name exceeds maximum allowed length of 100 characters.' });
    }
    const clientIp = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const clientPlantRaw = (req.body.plant || '').toString().trim().toUpperCase();
    const clientPlant: 'KIIC' | 'GIIC' | null =
      clientPlantRaw === 'KIIC' || clientPlantRaw === 'GIIC' ? clientPlantRaw : null;
    const { compPlant, logPlant } = await getScanPlantColumns();

    // Ensure computer exists or register it automatically if new (preserving GPS plant)
    let resolvedCompPlant: 'KIIC' | 'GIIC' = clientPlant || 'KIIC';
    if (compPlant) {
      const compRes = await pool.query(
        `INSERT INTO computers (computer_code, name, plant, ip_address, is_active, last_seen_at)
         VALUES ($1, $2, $3, $4, true, NOW())
         ON CONFLICT (computer_code) 
         DO UPDATE SET 
           last_seen_at = NOW(),
           name = CASE WHEN computers.name = computers.computer_code THEN EXCLUDED.name ELSE computers.name END
         RETURNING plant`,
        [cleanCompCode, cleanCompName, clientPlant || 'KIIC', clientIp]
      );
      const dbPlant = (compRes.rows[0]?.plant || '').toString().toUpperCase();
      if (dbPlant === 'KIIC' || dbPlant === 'GIIC') {
        resolvedCompPlant = clientPlant || dbPlant;
      }
    } else {
      await pool.query(
        `INSERT INTO computers (computer_code, name, ip_address, is_active, last_seen_at)
         VALUES ($1, $2, $3, true, NOW())
         ON CONFLICT (computer_code) 
         DO UPDATE SET 
           last_seen_at = NOW(),
           name = CASE WHEN computers.name = computers.computer_code THEN EXCLUDED.name ELSE computers.name END`,
        [cleanCompCode, cleanCompName, clientIp]
      );
    }

    // Look up barcode folder (priority to client GPS / workstation plant)
    let folderQuery = `SELECT id, barcode, plant, part_name, description, created_at FROM barcode_folders WHERE lower(barcode) = lower($1)`;
    const folderParams: unknown[] = [cleanBarcode];
    if (resolvedCompPlant === 'KIIC' || resolvedCompPlant === 'GIIC') {
      folderQuery += ` ORDER BY (plant = $2) DESC, id ASC LIMIT 1`;
      folderParams.push(resolvedCompPlant);
    } else {
      folderQuery += ` LIMIT 1`;
    }
    const folderResult = await pool.query(folderQuery, folderParams);

    let status = 'NOT_FOUND';
    let folderData: BarcodeFolderRow | null = null;
    let videos: Array<Record<string, unknown>> = [];
    let folderId: number | null = null;

    if (folderResult.rows.length > 0) {
      status = 'MATCH';
      const matchedFolder = folderResult.rows[0] as BarcodeFolderRow;
      folderData = matchedFolder;
      folderId = matchedFolder.id;

      // Get all media (videos & photos) for this folder
      const videoResult = await pool.query(
        `SELECT id, barcode, filename, original_name, file_size, mime_type, media_type, display_duration_seconds, sort_order, created_at 
         FROM folder_videos 
         WHERE folder_id = $1 
         ORDER BY sort_order ASC, id ASC`,
        [folderId]
      );
      videos = videoResult.rows.map(v => ({
        ...v,
        stream_url: generateSignedStreamUrl(v.id),
      }));
    }

    // Record into scan_logs table with plant attribution
    const logPlantVal: 'KIIC' | 'GIIC' =
      folderData?.plant === 'GIIC' || folderData?.plant === 'KIIC'
        ? (folderData.plant as 'KIIC' | 'GIIC')
        : resolvedCompPlant;

    const logInsert = logPlant
      ? await pool.query(
          `INSERT INTO scan_logs (computer_code, computer_name, plant, barcode, folder_id, status, videos_count, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, created_at`,
          [cleanCompCode, cleanCompName, logPlantVal, cleanBarcode, folderId, status, videos.length, clientIp, userAgent]
        )
      : await pool.query(
          `INSERT INTO scan_logs (computer_code, computer_name, barcode, folder_id, status, videos_count, ip_address, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, created_at`,
          [cleanCompCode, cleanCompName, cleanBarcode, folderId, status, videos.length, clientIp, userAgent]
        );

    const logRecord = logInsert.rows[0];

    return res.json({
      success: true,
      status,
      barcode: cleanBarcode,
      computer: {
        code: cleanCompCode,
        name: cleanCompName
      },
      folder: folderData,
      videos,
      videos_count: videos.length,
      log_id: logRecord.id,
      timestamp: logRecord.created_at,
      message: status === 'MATCH' 
        ? `Barcode '${cleanBarcode}' verified! Loaded ${videos.length} inspection video(s).`
        : `Barcode '${cleanBarcode}' is not registered in the video folders database.`
    });
  } catch (error) {
    console.error('Scan processing error:', error);
    return res.status(500).json({ success: false, message: 'Failed to process barcode scan.' });
  }
});

// 2. Get list of active computers (for workstation selector on scanner UI)
router.get('/computers', async (req: Request, res: Response) => {
  try {
    const { compPlant } = await getScanPlantColumns();
    const plantRaw = typeof req.query.plant === 'string' ? req.query.plant.trim().toUpperCase() : '';
    const plantFilter = plantRaw === 'KIIC' || plantRaw === 'GIIC' ? plantRaw : '';
    const params: unknown[] = [];
    const plantClause = compPlant && plantFilter ? (params.push(plantFilter), ` AND plant = $${params.length}`) : '';
    const result = await pool.query(
      `SELECT computer_code, name, location, ${compPlant ? 'plant,' : "'KIIC'::text AS plant,"} is_active, last_seen_at 
       FROM computers 
       WHERE is_active = true${plantClause}
       ORDER BY computer_code ASC`,
      params
    );
    return res.json({ success: true, computers: result.rows });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve computer stations.' });
  }
});

// 3. Register or sync current computer info from scanner
router.post('/register-computer', stationLimiter, async (req: Request, res: Response) => {
  try {
    const { computer_code, name, location, plant } = req.body;
    if (!computer_code) {
      return res.status(400).json({ success: false, message: 'Workstation code (Primary Key) is required.' });
    }

    const cleanCode = computer_code.trim().toUpperCase();
    if (cleanCode.length > 50) {
      return res.status(400).json({ success: false, message: 'Workstation code exceeds maximum allowed length of 50 characters.' });
    }

    const cleanName = (name || cleanCode).trim();
    if (cleanName.length > 100) {
      return res.status(400).json({ success: false, message: 'Workstation name exceeds maximum allowed length of 100 characters.' });
    }

    const clientIp = getClientIp(req);
    const cleanLocation = location ? location.trim() : null;
    if (cleanLocation && cleanLocation.length > 100) {
      return res.status(400).json({ success: false, message: 'Workstation location exceeds maximum allowed length of 100 characters.' });
    }

    const cleanPlant =
      typeof plant === 'string' && (plant.trim().toUpperCase() === 'GIIC' || plant.trim().toUpperCase() === 'KIIC')
        ? plant.trim().toUpperCase()
        : 'KIIC';
    const { compPlant } = await getScanPlantColumns();

    if (compPlant) {
      await pool.query(
        `INSERT INTO computers (computer_code, name, location, plant, ip_address, is_active, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, true, NOW())
         ON CONFLICT (computer_code)
         DO UPDATE SET
           name = CASE 
             WHEN computers.name IS NULL OR computers.name = '' OR computers.name = computers.computer_code 
             THEN EXCLUDED.name 
             ELSE computers.name 
           END,
           location = CASE 
             WHEN computers.location IS NULL OR computers.location = '' 
             THEN EXCLUDED.location 
             ELSE computers.location 
           END,
           ip_address = COALESCE(computers.ip_address, EXCLUDED.ip_address),
           last_seen_at = NOW(),
           is_active = true`,
        [cleanCode, cleanName, cleanLocation, cleanPlant, clientIp]
      );
    } else {
      await pool.query(
        `INSERT INTO computers (computer_code, name, location, ip_address, is_active, last_seen_at)
         VALUES ($1, $2, $3, $4, true, NOW())
         ON CONFLICT (computer_code)
         DO UPDATE SET
           name = CASE 
             WHEN computers.name IS NULL OR computers.name = '' OR computers.name = computers.computer_code 
             THEN EXCLUDED.name 
             ELSE computers.name 
           END,
           location = CASE 
             WHEN computers.location IS NULL OR computers.location = '' 
             THEN EXCLUDED.location 
             ELSE computers.location 
           END,
           ip_address = COALESCE(computers.ip_address, EXCLUDED.ip_address),
           last_seen_at = NOW(),
           is_active = true`,
        [cleanCode, cleanName, cleanLocation, clientIp]
      );
    }

    return res.json({
      success: true,
      message: `Station ${cleanCode} (${cleanName}) registered successfully.`,
      computer: { code: cleanCode, name: cleanName, plant: cleanPlant }
    });
  } catch (error) {
    console.error('Register computer error:', error);
    return res.status(500).json({ success: false, message: 'Failed to register workstation.' });
  }
});

export default router;
