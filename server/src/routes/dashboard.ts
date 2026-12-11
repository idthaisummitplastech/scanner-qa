import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requirePermission('dashboard.view', 'dashboard'));

async function getDashboardPlantCols(): Promise<{ logPlant: boolean; compPlant: boolean }> {
  if (typeof (pool as unknown as { connect?: unknown }).connect !== 'function') {
    return { logPlant: false, compPlant: false };
  }
  const res = await pool.query(
    `SELECT c.relname AS tbl
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND c.relname IN ('scan_logs', 'computers')
       AND a.attname = 'plant'
       AND NOT a.attisdropped`
  );
  const set = new Set(res.rows.map((r: { tbl: string }) => r.tbl));
  return { logPlant: set.has('scan_logs'), compPlant: set.has('computers') };
}

router.get('/stats', async (req: Request, res: Response) => {
  try {
    const rawPlant = typeof req.query.plant === 'string' ? req.query.plant.trim().toUpperCase() : '';
    const plantFilter: 'KIIC' | 'GIIC' | null =
      rawPlant === 'KIIC' || rawPlant === 'GIIC' ? rawPlant : null;
    const { logPlant, compPlant } = await getDashboardPlantCols();

    const scanPlantExpr = logPlant
      ? `COALESCE(l.plant, f.plant, 'KIIC')`
      : `COALESCE(f.plant, 'KIIC')`;
    const scanParams: unknown[] = [];
    const scanWhere = plantFilter
      ? (scanParams.push(plantFilter), `WHERE ${scanPlantExpr} = $1`)
      : '';

    // 1. Overall scan stats (optionally filtered by plant)
    const scanStats = await pool.query(
      `SELECT 
        COUNT(*)::int AS total_scans,
        COUNT(*) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_scans,
        COUNT(*) FILTER (WHERE l.status = 'MATCH')::int AS match_scans,
        COUNT(*) FILTER (WHERE l.status = 'NOT_FOUND')::int AS not_found_scans,
        COUNT(*) FILTER (WHERE l.status = 'MATCH' AND l.created_at >= CURRENT_DATE)::int AS today_match_scans
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${scanWhere}`,
      scanParams
    );

    // 2. Folders and videos
    const folderParams: unknown[] = [];
    const folderWhere = plantFilter
      ? (folderParams.push(plantFilter), `WHERE COALESCE(plant, 'KIIC') = $1`)
      : '';
    const folderStats = await pool.query(
      `SELECT COUNT(*)::int AS total_folders FROM barcode_folders ${folderWhere}`,
      folderParams
    );

    const videoStats = await pool.query(
      `SELECT 
        COUNT(v.id)::int AS total_videos,
        COALESCE(SUM(v.file_size), 0)::bigint AS total_bytes
      FROM folder_videos v
      JOIN barcode_folders f ON v.folder_id = f.id
      ${plantFilter ? `WHERE COALESCE(f.plant, 'KIIC') = $1` : ''}`,
      plantFilter ? [plantFilter] : []
    );

    // 3. Workstations count
    const compParams: unknown[] = [];
    const compWhere =
      compPlant && plantFilter
        ? (compParams.push(plantFilter), `WHERE COALESCE(plant, 'KIIC') = $1`)
        : '';
    const compStats = await pool.query(
      `SELECT 
        COUNT(*)::int AS total_computers,
        COUNT(*) FILTER (WHERE is_active = true)::int AS active_computers
      FROM computers
      ${compWhere}`,
      compParams
    );

    // 4. Breakdown by computer
    const computerBreakdown = await pool.query(
      `SELECT 
        COALESCE(l.computer_name, l.computer_code, 'Unknown') AS computer_name,
        l.computer_code,
        ${scanPlantExpr} AS plant,
        COUNT(l.id)::int AS scan_count,
        COUNT(l.id) FILTER (WHERE l.status = 'MATCH')::int AS match_count,
        COUNT(l.id) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_count
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${scanWhere}
      GROUP BY l.computer_name, l.computer_code, ${scanPlantExpr}
      ORDER BY scan_count DESC
      LIMIT 10`,
      scanParams
    );

    // 5. Recent 10 scans
    const recentScans = await pool.query(
      `SELECT 
        l.id,
        l.computer_code,
        l.computer_name,
        ${scanPlantExpr} AS plant,
        l.barcode,
        l.status,
        l.videos_count,
        l.created_at,
        f.part_name
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${scanWhere}
      ORDER BY l.created_at DESC
      LIMIT 10`,
      scanParams
    );

    // 6. Side-by-side KIIC vs GIIC summary for Super Admin / Admin / Supervisor overview
    const [scansByPlant, foldersByPlant, stationsByPlant] = await Promise.all([
      pool.query(
        `SELECT ${scanPlantExpr} AS plant,
                COUNT(*)::int AS total_scans,
                COUNT(*) FILTER (WHERE l.created_at >= CURRENT_DATE)::int AS today_scans,
                COUNT(*) FILTER (WHERE l.status = 'MATCH')::int AS match_scans
         FROM scan_logs l
         LEFT JOIN barcode_folders f ON l.folder_id = f.id
         GROUP BY 1`
      ),
      pool.query(
        `SELECT COALESCE(f.plant, 'KIIC') AS plant,
                COUNT(DISTINCT f.id)::int AS total_folders,
                COUNT(v.id)::int AS total_videos
         FROM barcode_folders f
         LEFT JOIN folder_videos v ON v.folder_id = f.id
         GROUP BY 1`
      ),
      compPlant
        ? pool.query(
            `SELECT COALESCE(plant, 'KIIC') AS plant,
                    COUNT(*)::int AS total_computers,
                    COUNT(*) FILTER (WHERE is_active = true)::int AS active_computers
             FROM computers
             GROUP BY 1`
          )
        : pool.query(
            `SELECT 'KIIC'::text AS plant,
                    COUNT(*)::int AS total_computers,
                    COUNT(*) FILTER (WHERE is_active = true)::int AS active_computers
             FROM computers`
          ),
    ]);

    const makeEmptyPlantSummary = () => ({
      total_scans: 0,
      today_scans: 0,
      match_scans: 0,
      total_folders: 0,
      total_videos: 0,
      total_computers: 0,
      active_computers: 0,
    });
    const plantSummary: Record<'KIIC' | 'GIIC', ReturnType<typeof makeEmptyPlantSummary>> = {
      KIIC: makeEmptyPlantSummary(),
      GIIC: makeEmptyPlantSummary(),
    };
    for (const r of scansByPlant.rows as Array<{ plant: string; total_scans: number; today_scans: number; match_scans: number }>) {
      const k = r.plant === 'GIIC' ? 'GIIC' : 'KIIC';
      plantSummary[k].total_scans += r.total_scans;
      plantSummary[k].today_scans += r.today_scans;
      plantSummary[k].match_scans += r.match_scans;
    }
    for (const r of foldersByPlant.rows as Array<{ plant: string; total_folders: number; total_videos: number }>) {
      const k = r.plant === 'GIIC' ? 'GIIC' : 'KIIC';
      plantSummary[k].total_folders += r.total_folders;
      plantSummary[k].total_videos += r.total_videos;
    }
    for (const r of stationsByPlant.rows as Array<{ plant: string; total_computers: number; active_computers: number }>) {
      const k = r.plant === 'GIIC' ? 'GIIC' : 'KIIC';
      plantSummary[k].total_computers += r.total_computers;
      plantSummary[k].active_computers += r.active_computers;
    }

    const total = scanStats.rows[0].total_scans;
    const match = scanStats.rows[0].match_scans;
    const matchRate = total > 0 ? ((match / total) * 100).toFixed(1) : '100.0';

    return res.json({
      success: true,
      data: {
        plant: plantFilter || 'ALL',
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
        plant_summary: plantSummary,
      },
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load dashboard statistics.' });
  }
});

export default router;
