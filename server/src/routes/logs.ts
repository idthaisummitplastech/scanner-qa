interface LogExportRow {
  id?: number;
  computer_code?: string | null;
  computer_name?: string | null;
  plant?: string | null;
  barcode: string;
  status: string;
  videos_count?: number;
  ip_address?: string | null;
  user_agent?: string | null;
  created_at: string | Date;
  part_name?: string | null;
}
import { Router, Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';

const router = Router();

// Helper to generate timestamp string YYYYMMDD_HHmmss
function getTimestampString(): string {
  const now = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const h = pad(now.getHours());
  const min = pad(now.getMinutes());
  const s = pad(now.getSeconds());
  return `${y}${m}${d}_${h}${min}${s}`;
}

async function hasScanLogPlantColumn(): Promise<boolean> {
  if (typeof (pool as unknown as { connect?: unknown }).connect !== 'function') return false;
  const res = await pool.query(
    `SELECT 1 FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND c.relname = 'scan_logs'
       AND a.attname = 'plant'
       AND NOT a.attisdropped`
  );
  return Boolean(res.rowCount);
}

// Helper to build SQL WHERE clause based on query filters
function buildLogFilter(query: Record<string, unknown>, hasPlantCol: boolean) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIndex = 1;

  // 0. Plant filter (KIIC / GIIC)
  const rawPlant = typeof query.plant === 'string' ? query.plant.trim().toUpperCase() : '';
  if (rawPlant === 'KIIC' || rawPlant === 'GIIC') {
    conditions.push(
      hasPlantCol
        ? `COALESCE(l.plant, f.plant, 'KIIC') = $${paramIndex}`
        : `COALESCE(f.plant, 'KIIC') = $${paramIndex}`
    );
    params.push(rawPlant);
    paramIndex++;
  }

  // 1. Date filters
  if (query.today_only === 'true' || query.today_only === true) {
    conditions.push(`l.created_at >= CURRENT_DATE AND l.created_at < CURRENT_DATE + INTERVAL '1 day'`);
  } else {
    if (query.from_date) {
      conditions.push(`l.created_at >= $${paramIndex}`);
      params.push(`${query.from_date} 00:00:00`);
      paramIndex++;
    }
    if (query.to_date) {
      conditions.push(`l.created_at <= $${paramIndex}`);
      params.push(`${query.to_date} 23:59:59`);
      paramIndex++;
    }
  }

  // 2. Computer filter
  if (query.computer_code && query.computer_code !== 'ALL' && query.computer_code !== '') {
    conditions.push(`l.computer_code = $${paramIndex}`);
    params.push(query.computer_code);
    paramIndex++;
  }

  // 3. Status filter
  if (query.status && query.status !== 'ALL') {
    conditions.push(`l.status = $${paramIndex}`);
    params.push(query.status);
    paramIndex++;
  }

  // 4. Search query
  if (typeof query.search === 'string' && query.search.trim() !== '') {
    conditions.push(`(l.barcode ILIKE $${paramIndex} OR l.computer_name ILIKE $${paramIndex} OR f.part_name ILIKE $${paramIndex})`);
    params.push(`%${query.search.trim()}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

// 1. Get filtered logs for web UI
router.get('/', requireAuth, requirePermission('scan_logs.view_own','scan_logs'), (req, res, next) => {
  if (req.query.export === 'true') return requirePermission('scan_logs.export')(req, res, next);
  return next();
}, async (req: Request, res: Response) => {
  try {
    const effectiveQuery = { ...req.query };

    // Enforce PC line restriction for non-admin users (Item 2)
    if (!req.user!.permissions.includes('scan_logs.view_all')) {
      const assigned = req.user!.assigned_computer_code;
      if (assigned) {
        // Force computer_code to strictly match assigned workstation (operator-supplied computer_code is ignored)
        effectiveQuery.computer_code = assigned;
      } else {
        // Operator without assigned_computer_code sees an empty list
        const page = Math.max(1, parseInt(effectiveQuery.page as string, 10) || 1);
        const limit = Math.min(100, Math.max(10, parseInt(effectiveQuery.limit as string, 10) || 20));
        return res.json({
          success: true,
          data: [],
          logs: [],
          pagination: {
            page,
            limit,
            total_records: 0,
            total_pages: 0,
          },
          stats: {
            total_scans: 0,
            match_scans: 0,
            not_found_scans: 0,
            active_computers_today: 0,
          },
        });
      }
    }

    const hasPlantCol = await hasScanLogPlantColumn();
    const { whereClause, params } = buildLogFilter(effectiveQuery, hasPlantCol);
    const page = Math.max(1, parseInt(effectiveQuery.page as string, 10) || 1);
    const maxLimit = effectiveQuery.export === 'true' ? 10000 : 100;
    const limit = Math.min(maxLimit, Math.max(10, parseInt(effectiveQuery.limit as string, 10) || 20));
    const offset = (page - 1) * limit;

    const countQuery = `
      SELECT COUNT(l.id) AS total_count 
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${whereClause}
    `;
    const countResult = await pool.query(countQuery, params);
    const totalRecords = parseInt(countResult.rows[0].total_count, 10);

    const plantSelect = hasPlantCol ? `COALESCE(l.plant, f.plant, 'KIIC') AS plant,` : `COALESCE(f.plant, 'KIIC') AS plant,`;
    const dataQuery = `
      SELECT 
        l.id,
        l.computer_code,
        l.computer_name,
        ${plantSelect}
        l.barcode,
        l.status,
        l.videos_count,
        l.ip_address,
        l.created_at,
        f.part_name,
        f.id AS folder_id
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${whereClause}
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    const dataResult = await pool.query(dataQuery, params);

    // Summary stats for quick cards (scoped to workstation / plant if filtered)
    const statsConds: string[] = [];
    const statsParams: unknown[] = [];
    if (effectiveQuery.computer_code && effectiveQuery.computer_code !== 'ALL') {
      statsParams.push(effectiveQuery.computer_code);
      statsConds.push(`l.computer_code = $${statsParams.length}`);
    }
    const rawStatsPlant = typeof effectiveQuery.plant === 'string' ? effectiveQuery.plant.trim().toUpperCase() : '';
    if (rawStatsPlant === 'KIIC' || rawStatsPlant === 'GIIC') {
      statsParams.push(rawStatsPlant);
      statsConds.push(
        hasPlantCol
          ? `COALESCE(l.plant, f.plant, 'KIIC') = $${statsParams.length}`
          : `COALESCE(f.plant, 'KIIC') = $${statsParams.length}`
      );
    }
    const statsWhere = statsConds.length ? `WHERE ${statsConds.join(' AND ')}` : '';

    const statsQuery = `
      SELECT 
        COUNT(*) AS total_all,
        COUNT(*) FILTER (WHERE l.created_at >= CURRENT_DATE) AS today_scans,
        COUNT(*) FILTER (WHERE l.status = 'MATCH') AS match_scans,
        COUNT(*) FILTER (WHERE l.status = 'NOT_FOUND') AS not_found_scans
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${statsWhere}
    `;
    const statsResult = await pool.query(statsQuery, statsParams);

    return res.json({
      success: true,
      data: dataResult.rows,
      pagination: {
        page,
        limit,
        total_records: totalRecords,
        total_pages: Math.ceil(totalRecords / limit),
      },
      stats: statsResult.rows[0],
    });
  } catch (error) {
    console.error('Fetch logs error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve scan log data.' });
  }
});

// 2. Export logs to Excel (.xlsx) with multi-sheet per computer name
router.get('/export', requireAuth, requirePermission('scan_logs.export','scan_logs'), async (req: Request, res: Response) => {
  try {
    const effectiveQuery = { ...req.query };

    // Enforce PC line restriction for non-admin users (Item 2)
    if (!req.user!.permissions.includes('scan_logs.view_all')) {
      const assigned = req.user!.assigned_computer_code;
      if (assigned) {
        // Force computer_code to strictly match assigned workstation (operator-supplied computer_code is ignored)
        effectiveQuery.computer_code = assigned;
      } else {
        // Operator without assigned_computer_code exports an empty workbook
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'System-QGate Inspection Gateway';
        workbook.created = new Date();
        const ws = workbook.addWorksheet('Unassigned_Workstation');
        ws.mergeCells('A1:H1');
        const titleCell = ws.getCell('A1');
        titleCell.value = 'SYSTEM-QGATE - QUALITY INSPECTION LOG [NO ASSIGNED WORKSTATION]';
        titleCell.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
        titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(1).height = 32;

        const headers = ['No', 'Scan Timestamp', 'Computer Code (PK)', 'Computer / Station Name', 'Scanned Barcode', 'Part / Component', 'Inspection Status', 'Video Count'];
        const headerRow = ws.getRow(4);
        headers.forEach((h, idx) => {
          const cell = headerRow.getCell(idx + 1);
          cell.value = h;
          cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        });
        headerRow.height = 26;

        const timestamp = getTimestampString();
        const fileName = `log_quality_${timestamp}.xlsx`;
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        await workbook.xlsx.write(res);
        return res.end();
      }
    }

    const hasPlantCol = await hasScanLogPlantColumn();
    const { whereClause, params } = buildLogFilter(effectiveQuery, hasPlantCol);
    const plantLabel =
      typeof effectiveQuery.plant === 'string' && ['KIIC', 'GIIC'].includes(effectiveQuery.plant.trim().toUpperCase())
        ? effectiveQuery.plant.trim().toUpperCase()
        : '';

    // Fetch all logs matching the filter, ordered DESC by created_at
    const exportQuery = `
      SELECT 
        l.id,
        l.computer_code,
        l.computer_name,
        ${hasPlantCol ? `COALESCE(l.plant, f.plant, 'KIIC') AS plant,` : `COALESCE(f.plant, 'KIIC') AS plant,`}
        l.barcode,
        l.status,
        l.videos_count,
        l.ip_address,
        l.user_agent,
        l.created_at,
        f.part_name
      FROM scan_logs l
      LEFT JOIN barcode_folders f ON l.folder_id = f.id
      ${whereClause}
      ORDER BY l.created_at DESC, l.id DESC
    `;

    const result = await pool.query(exportQuery, params);
    const rows = result.rows;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'System-QGate Inspection Gateway';
    workbook.created = new Date();

    const timestamp = getTimestampString();
    const fileName = `log_quality_${plantLabel ? plantLabel.toLowerCase() + '_' : ''}${timestamp}.xlsx`;

    // Helper to format worksheet columns & styling
    const applyTableStyles = (worksheet: ExcelJS.Worksheet, title: string, dataRows: LogExportRow[]) => {
      // Title Block
      worksheet.mergeCells('A1:I1');
      const titleCell = worksheet.getCell('A1');
      titleCell.value = `SYSTEM-QGATE - QUALITY INSPECTION LOG${plantLabel ? ` (${plantLabel})` : ''} [${title}]`;
      titleCell.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F766E' } // Teal 700
      };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      worksheet.getRow(1).height = 32;

      // Subtitle info
      worksheet.mergeCells('A2:I2');
      const infoCell = worksheet.getCell('A2');
      infoCell.value = `Export Time: ${new Date().toLocaleString('en-US')} | Total Records: ${dataRows.length} Scan(s)`;
      infoCell.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF334155' } };
      infoCell.alignment = { horizontal: 'left', vertical: 'middle' };
      worksheet.getRow(2).height = 20;

      // Header row definition
      const headers = [
        'No',
        'Scan Timestamp',
        'Plant',
        'Computer Code (PK)',
        'Computer / Station Name',
        'Scanned Barcode',
        'Part / Component',
        'Inspection Status',
        'Video Count',
      ];

      const headerRow = worksheet.getRow(4);
      headers.forEach((h, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = h;
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1E293B' } // Slate 800
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'medium' },
          right: { style: 'thin' }
        };
      });
      headerRow.height = 26;

      // Populate Data Rows
      dataRows.forEach((row, index) => {
        const rowNumber = index + 5;
        const excelRow = worksheet.getRow(rowNumber);
        const scanDate = new Date(row.created_at);
        const formattedDate = scanDate.toLocaleString('en-US', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });

        const isMatch = row.status === 'MATCH';

        excelRow.getCell(1).value = index + 1;
        excelRow.getCell(2).value = formattedDate;
        excelRow.getCell(3).value = row.plant || 'KIIC';
        excelRow.getCell(4).value = row.computer_code || '-';
        excelRow.getCell(5).value = row.computer_name || '-';
        excelRow.getCell(6).value = row.barcode;
        excelRow.getCell(7).value = row.part_name || '-';
        excelRow.getCell(8).value = isMatch ? 'MATCH' : 'NOT FOUND';
        excelRow.getCell(9).value = row.videos_count || 0;

        // Alternating row styling & status coloring
        const isEven = index % 2 === 0;
        const rowBg = isEven ? 'FFF8FAFC' : 'FFFFFFFF';

        for (let c = 1; c <= 9; c++) {
          const cCell = excelRow.getCell(c);
          cCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: rowBg }
          };
          cCell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
          cCell.font = { name: 'Arial', size: 9 };
          if (c === 1 || c === 2 || c === 3 || c === 4 || c === 8 || c === 9) {
            cCell.alignment = { horizontal: 'center', vertical: 'middle' };
          } else {
            cCell.alignment = { horizontal: 'left', vertical: 'middle' };
          }
        }

        // Highlight status cell
        const statusCell = excelRow.getCell(8);
        if (isMatch) {
          statusCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF065F46' } };
          statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
        } else {
          statusCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF991B1B' } };
          statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        }

        excelRow.height = 22;
      });

      // Set Column Widths
      worksheet.columns = [
        { width: 6 },  // No
        { width: 22 }, // Scan Timestamp
        { width: 10 }, // Plant
        { width: 20 }, // Computer Code
        { width: 30 }, // Computer Name
        { width: 22 }, // Barcode
        { width: 25 }, // Part Name
        { width: 15 }, // Status
        { width: 14 }, // Video Count
      ];
    };

    const isSpecificComputer = req.query.computer_code && req.query.computer_code !== 'ALL';

    if (isSpecificComputer) {
      // Single computer filtered -> 1 sheet named after that computer
      const cleanComputerCode = (req.query.computer_code as string).replace(new RegExp('[\\\\/?*:\\[\\]]', 'g'), '_').trim();
      const sheetName = cleanComputerCode.substring(0, 31) || 'Workstation_Export';
      const ws = workbook.addWorksheet(sheetName);
      applyTableStyles(ws, req.query.computer_code as string, rows);
    } else {
      // All computers -> Create separate sheets per computer name
      const computerGroups = new Map<string, LogExportRow[]>();

      for (const row of rows) {
        const key = (row.computer_name || row.computer_code || 'UNREGISTERED').trim();
        if (!computerGroups.has(key)) {
          computerGroups.set(key, []);
        }
        computerGroups.get(key)!.push(row);
      }

      if (computerGroups.size === 0) {
        // Empty data case: create at least one sheet
        const ws = workbook.addWorksheet('All Workstations');
        applyTableStyles(ws, 'All Workstations', []);
      } else {
        // Also create a Summary Overview sheet first
        const overviewWs = workbook.addWorksheet('Summary_All');
        applyTableStyles(overviewWs, 'ALL WORKSTATIONS (OVERVIEW)', rows);

        // Now create a dedicated sheet for each computer name!
        const existingNames = new Set<string>();
        existingNames.add('Summary_All');

        for (const [computerName, compRows] of computerGroups.entries()) {
          // Excel sheet names cannot exceed 31 chars and cannot contain: \ / ? * : [ ]
          let cleanSheetName = computerName
            .replace(new RegExp('[\\\\/?*:\\[\\]]', 'g'), '_')
            .substring(0, 30);

          let counter = 1;
          while (existingNames.has(cleanSheetName)) {
            cleanSheetName = `${computerName.substring(0, 26)}_${counter++}`;
          }
          existingNames.add(cleanSheetName);

          const ws = workbook.addWorksheet(cleanSheetName);
          applyTableStyles(ws, computerName, compRows);
        }
      }
    }

    // Set Response Headers
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

    // Stream workbook to client
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Export logs error:', error);
    return res.status(500).json({ success: false, message: 'Failed to export log data to Excel.' });
  }
});

export default router;
