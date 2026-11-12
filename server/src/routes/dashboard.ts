import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requirePermission('dashboard.view','dashboard'));

router.get('/stats', async (_req: Request, res: Response) => {
  try {
    // 1. Overall counts
    const scanStats = await pool.query(`
      SELECT 
        COUNT(*)::int AS total_scans,
        COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::int AS today_scans,
        COUNT(*) FILTER (WHERE status = 'MATCH')::int AS match_scans,
        COUNT(*) FILTER (WHERE status = 'NOT_FOUND')::int AS not_found_scans,
        COUNT(*) FILTER (WHERE status = 'MATCH' AND created_at >= CURRENT_DATE)::int AS today_match_scans
      FROM scan_logs
    `);

    // 2. Folders and videos
    const folderStats = await pool.query(`
      SELECT 
        COUNT(*)::int AS total_folders
      FROM barcode_folders
    `);

    const videoStats = await pool.query(`
      SELECT 
        COUNT(*)::int AS total_videos,
        COALESCE(SUM(file_size), 0)::bigint AS total_bytes
      FROM folder_videos
    `);

    // 3. Workstations count
    const compStats = await pool.query(`
      SELECT 
        COUNT(*)::int AS total_computers,
        COUNT(*) FILTER (WHERE is_active = true)::int AS active_computers
      FROM computers
    `);

    // 4. Breakdown by computer
    const computerBreakdown = await pool.query(`
      SELECT 
        COALESCE(l.computer_name, l.computer_code, 'Unknown') AS computer_name,
        l.computer_code,
        COUNT(l.id)::int AS scan_count,
        COUNT(l.id) FILTER (WHERE l.status = 'MATCH')::int AS match_count,
        COUNT(l.id) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_count
      FROM scan_logs l
      GROUP BY l.computer_name, l.computer_code
      ORDER BY scan_count DESC
      LIMIT 10
    `);

    // 5. Recent 10 scans
    const recentScans = await pool.query(`
      SELECT 
        l.id,
        l.computer_code,
        l.computer_name,
        l.barcode,
        l.status,
        l.videos_count,
        l.created_at,
        f.part_name
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ORDER BY l.created_at DESC
      LIMIT 10
    `);

    // Calculate match rate percentage
    const total = scanStats.rows[0].total_scans;
    const match = scanStats.rows[0].match_scans;
    const matchRate = total > 0 ? ((match / total) * 100).toFixed(1) : '100.0';

    return res.json({
      success: true,
      data: {
        scans: {
          ...scanStats.rows[0],
          match_rate: matchRate,
        },
        inventory: {
          total_folders: folderStats.rows[0].total_folders,
          total_videos: videoStats.rows[0].total_videos,
          total_storage_bytes: videoStats.rows[0].total_bytes,
        },
        stations: compStats.rows[0],
        computer_breakdown: computerBreakdown.rows,
        recent_scans: recentScans.rows,
      }
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load dashboard statistics.' });
  }
});

export default router;
