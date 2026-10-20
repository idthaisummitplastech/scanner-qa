import { Router, Request, Response } from 'express';
import { pool } from '../db';

const router = Router();

// Helper to extract clean client IP
export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof forwarded === 'string') {
    ip = forwarded.split(',')[0].trim();
  } else {
    ip = req.socket.remoteAddress || '127.0.0.1';
  }

  // Normalize IPv6 mapped IPv4 and localhost
  if (ip.startsWith('::ffff:')) {
    ip = ip.replace('::ffff:', '');
  }
  if (ip === '::1') {
    ip = '127.0.0.1';
  }
  return ip;
}

// 0. Auto-detect station based on client IP
router.get('/detect-station', async (req: Request, res: Response) => {
  try {
    const clientIp = getClientIp(req);

    // Look for active computer assigned with this IP
    // Also check for 127.0.0.1 / localhost equivalence
    const result = await pool.query(
      `SELECT computer_code, name, location, ip_address, is_active, last_seen_at
       FROM computers 
       WHERE is_active = true 
         AND (
           ip_address = $1 
           OR ($1 = '127.0.0.1' AND (ip_address = 'localhost' OR ip_address = '127.0.0.1'))
         )
       LIMIT 1`,
      [clientIp]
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
        message: `Stasiun otomatis dikunci ke '${comp.computer_code}' berdasarkan alamat IP (${clientIp}).`
      });
    }

    // If IP is not registered in computers table, do not lock
    return res.json({
      success: true,
      is_locked: false,
      client_ip: clientIp,
      computer: null,
      message: `Alamat IP (${clientIp}) belum terdaftar. Stasiun komputer dapat dipilih secara bebas.`
    });
  } catch (error) {
    console.error('Detect station error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mendeteksi stasiun berdasarkan IP.' });
  }
});

// 1. Public scan barcode (no login needed)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { barcode, computer_code, computer_name } = req.body;
    if (!barcode || typeof barcode !== 'string' || barcode.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Kode barcode tidak boleh kosong.' });
    }

    const cleanBarcode = barcode.trim();
    const cleanCompCode = (computer_code || 'DEFAULT-PC').toString().trim().toUpperCase();
    const cleanCompName = (computer_name || cleanCompCode).toString().trim();
    const clientIp = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';

    // Ensure computer exists or register it automatically if new
    await pool.query(
      `INSERT INTO computers (computer_code, name, ip_address, is_active, last_seen_at)
       VALUES ($1, $2, $3, true, NOW())
       ON CONFLICT (computer_code) 
       DO UPDATE SET 
         last_seen_at = NOW(),
         ip_address = EXCLUDED.ip_address,
         name = CASE WHEN computers.name = computers.computer_code THEN EXCLUDED.name ELSE computers.name END`,
      [cleanCompCode, cleanCompName, clientIp]
    );

    // Look up barcode folder
    const folderResult = await pool.query(
      `SELECT id, barcode, part_name, description, created_at 
       FROM barcode_folders 
       WHERE barcode = $1 LIMIT 1`,
      [cleanBarcode]
    );

    let status = 'NOT_FOUND';
    let folderData: any = null;
    let videos: any[] = [];
    let folderId: number | null = null;

    if (folderResult.rows.length > 0) {
      status = 'MATCH';
      folderData = folderResult.rows[0];
      folderId = folderData.id;

      // Get all videos for this folder
      const videoResult = await pool.query(
        `SELECT id, barcode, filename, original_name, file_size, mime_type, created_at 
         FROM folder_videos 
         WHERE folder_id = $1 
         ORDER BY id ASC`,
        [folderId]
      );
      videos = videoResult.rows.map(v => ({
        ...v,
        stream_url: `/api/videos/stream/${v.id}`,
      }));
    }

    // Record into scan_logs table
    const logInsert = await pool.query(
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
        ? `Barcode '${cleanBarcode}' ditemukan! Memuat ${videos.length} video inspeksi.`
        : `Barcode '${cleanBarcode}' tidak terdaftar dalam database folder video.`
    });
  } catch (error) {
    console.error('Scan processing error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memproses pemindaian barcode.' });
  }
});

// 2. Get list of active computers (for workstation selector on scanner UI)
router.get('/computers', async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT computer_code, name, location, is_active, last_seen_at 
       FROM computers 
       WHERE is_active = true 
       ORDER BY computer_code ASC`
    );
    return res.json({ success: true, computers: result.rows });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal mengambil daftar stasiun komputer.' });
  }
});

// 3. Register or sync current computer info from scanner
router.post('/register-computer', async (req: Request, res: Response) => {
  try {
    const { computer_code, name, location } = req.body;
    if (!computer_code) {
      return res.status(400).json({ success: false, message: 'Kode komputer (Primary Key) wajib diisi.' });
    }

    const cleanCode = computer_code.trim().toUpperCase();
    const cleanName = (name || cleanCode).trim();
    const clientIp = getClientIp(req);

    await pool.query(
      `INSERT INTO computers (computer_code, name, location, ip_address, is_active, last_seen_at)
       VALUES ($1, $2, $3, $4, true, NOW())
       ON CONFLICT (computer_code)
       DO UPDATE SET
         name = EXCLUDED.name,
         location = COALESCE(EXCLUDED.location, computers.location),
         ip_address = EXCLUDED.ip_address,
         last_seen_at = NOW(),
         is_active = true`,
      [cleanCode, cleanName, location || null, clientIp]
    );

    return res.json({
      success: true,
      message: `Stasiun ${cleanCode} (${cleanName}) berhasil didaftarkan.`,
      computer: { code: cleanCode, name: cleanName }
    });
  } catch (error) {
    console.error('Register computer error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mendaftarkan stasiun komputer.' });
  }
});

export default router;
