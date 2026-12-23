import { createHash, randomUUID } from 'crypto';
import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import { pool as defaultPool } from '../db';
import type { AccessUser } from '../access/repository';
import { audit, fail as adminFail } from '../access/administration';
import { setLocalStatementTimeout } from '../utils/dbResilience';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}
import { validateXlsxArchive } from '../access/xlsxArchive';
import { cleanText, parseStrictPositiveInt, validateUuid } from './validation';
import { hasSimplificationSchema, normalizePlantFilter, PlantCode } from './masters';

const HIST_ARCHIVE_LIMITS = {
    maxFileBytes: 25 * 1024 * 1024,
    maxEntryBytes: 64 * 1024 * 1024,
    maxExpandedBytes: 120 * 1024 * 1024,
    maxEntryNodes: 2_500_000,
    maxTotalNodes: 3_500_000,
};

export type HistoricalSourceFormat = 'record_irq' | 'responses_wide';

export type AnomalyCode =
    | 'REPAIR_GT_NG'
    | 'DATE_OUT_OF_RANGE'
    | 'UNKNOWN_PART'
    | 'MISSING_METHOD'
    | 'NG_DEFECT_MISMATCH'
    | 'UNKNOWN_NG_TYPE';

interface StagedDefect {
    ng_type_id: number | null;
    ng_type_name_snapshot: string;
    ng_qty: number;
    repair_ok_qty: number;
    specified_ng_part: string;
    historical_anomaly_flag: boolean;
}

interface StagedLine {
    line_order: number;
    method_id: number | null;
    method_name_snapshot: string;
    part_variant_id: number | null;
    part_number: string;
    part_name: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    remarks: string;
    historical_anomaly_flag: boolean;
    anomaly_reasons: AnomalyCode[];
    source_row_number: number;
    defects: StagedDefect[];
}

interface StagedBatch {
    plant?: PlantCode;
    working_date: string;
    shift_id: number;
    shift_name_snapshot: string;
    inspector_name_snapshot: string;
    inspection_type_id: number;
    inspection_type_name_snapshot: string;
    working_area_id: number;
    working_area_name_snapshot: string;
    notes: string;
    source_sheet: string;
    source_row_number: number;
    source_row_fingerprint: string;
    has_anomaly: boolean;
    lines: StagedLine[];
}

export interface PreviewSampleRow {
    row: number;
    status: 'ready' | 'anomaly' | 'duplicate' | 'invalid';
    working_date: string;
    working_area: string;
    inspector_name: string;
    part_numbers: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    reasons: string[];
}

function getJakartaDatePlusDays(daysOffset: number): string {
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
    if (!m) return today;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + daysOffset))
        .toISOString()
        .slice(0, 10);
}

function unwrapCellValue(val: unknown): unknown {
    if (val === null || val === undefined) return '';
    if (val instanceof Date) return val;
    if (typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        if ('result' in obj) {
            return obj.result;
        }
        if (Array.isArray(obj.richText)) {
            return (obj.richText as { text?: string }[]).map((r) => r.text || '').join('');
        }
        if (typeof obj.text === 'string') return obj.text;
    }
    return val;
}

function readCellStr(row: ExcelJS.Row, colIndex: number): string {
    if (colIndex <= 0) return '';
    const cell = row.getCell(colIndex);
    const raw = unwrapCellValue(cell.value);
    if (raw === null || raw === undefined) return '';
    if (raw instanceof Date) {
        if (Number.isNaN(raw.getTime())) return '';
        return raw.toISOString().slice(0, 10);
    }
    return String(raw).replace(/[\r\n\t]+/g, ' ').trim();
}

function readCellNonNegInt(row: ExcelJS.Row, colIndex: number): { valid: boolean; value: number | null } {
    if (colIndex <= 0) return { valid: true, value: null };
    const cell = row.getCell(colIndex);
    const raw = unwrapCellValue(cell.value);
    if (raw === null || raw === undefined || raw === '') return { valid: true, value: null };
    if (typeof raw === 'number') {
        if (Number.isFinite(raw) && raw >= 0 && Math.abs(raw - Math.round(raw)) < 1e-6 && raw <= 50_000_000) {
            return { valid: true, value: Math.round(raw) };
        }
        return { valid: false, value: null };
    }
    const text = String(raw).trim().replace(/,/g, '');
    if (text === '') return { valid: true, value: null };
    if (!/^\d+$/.test(text)) return { valid: false, value: null };
    const n = Number(text);
    return Number.isSafeInteger(n) && n >= 0 && n <= 50_000_000
        ? { valid: true, value: n }
        : { valid: false, value: null };
}

function parseExcelDate(row: ExcelJS.Row, colIndex: number): string | null {
    if (colIndex <= 0) return null;
    const raw = unwrapCellValue(row.getCell(colIndex).value);
    if (raw === null || raw === undefined || raw === '') return null;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
        return `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, '0')}-${String(
            raw.getUTCDate()
        ).padStart(2, '0')}`;
    }
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
        // Excel serial date (epoch 1899-12-30)
        const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400_000;
        const dt = new Date(utcMs);
        if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
    const text = String(raw).trim();
    if (!text) return null;
    // Strip time component if present (e.g. "2026-01-05 08:30:00" or "26/10/2026 07:30")
    const datePart = text.split(/[T\s]+/)[0];
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(datePart);
    if (iso) {
        const y = Number(iso[1]);
        const m = Number(iso[2]);
        const d = Number(iso[3]);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
            return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
    }
    const slash = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(datePart);
    if (slash) {
        const a = Number(slash[1]);
        const b = Number(slash[2]);
        const y = Number(slash[3]);
        let day = a;
        let month = b;
        if (b > 12 && a <= 12) {
            month = a;
            day = b;
        }
        const dt = new Date(Date.UTC(y, month - 1, day));
        if (dt.getUTCFullYear() === y && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
            return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }
    return null;
}

function getHeaderList(sheet: ExcelJS.Worksheet, headerRowNum = 1): string[] {
    const row = sheet.getRow(headerRowNum);
    const maxCol = Math.max(sheet.columnCount, row.cellCount);
    const headers: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
        headers.push(readCellStr(row, c));
    }
    return headers;
}

function detectFormatFromHeaders(headers: string[]): HistoricalSourceFormat | null {
    const norm = headers.map((h) => h.trim().toLowerCase());
    const hasWorkingDate = norm.some((h) => h === 'working date' || h === 'tanggal kerja');
    const hasArea = norm.some((h) => h === 'working area' || h === 'area kerja');
    if (!hasWorkingDate || !hasArea) return null;

    const pnCount = norm.filter((h) => /^part number(\s*\d+)?$/.test(h)).length;
    const methodCount = norm.filter((h) => /^method checking(\s*\d+)?$/.test(h)).length;
    if (pnCount >= 2 || methodCount >= 2 || norm.some((h) => /^part number\s+2$/.test(h))) {
        return 'responses_wide';
    }
    if (norm.some((h) => h === 'total ok') && norm.some((h) => h === 'total ng')) {
        return 'record_irq';
    }
    return null;
}

function chooseWorksheetAndFormat(
    workbook: ExcelJS.Workbook,
    requestedSheet?: string,
    requestedFormat?: string
): { sheet: ExcelJS.Worksheet; format: HistoricalSourceFormat } {
    if (requestedSheet) {
        const explicit = workbook.getWorksheet(requestedSheet);
        if (!explicit) fail(400, `Sheet "${requestedSheet}" tidak ditemukan di file Excel.`);
        const detected = detectFormatFromHeaders(getHeaderList(explicit, 1));
        const fmt =
            requestedFormat === 'record_irq' || requestedFormat === 'responses_wide'
                ? requestedFormat
                : detected;
        if (!fmt) {
            fail(400, `Format header sheet "${requestedSheet}" tidak dikenali sebagai riwayat IRQ.`);
        }
        return { sheet: explicit, format: fmt };
    }

    const priorityNames = [
        '01. Internal and Supplier',
        '01. Seperate Problem',
        'Form Responses 1',
        'Form Responses 2',
        'Form Responses 3',
        'Form Responses 4',
        'INPUT NG',
        'INPUT',
    ];
    for (const name of priorityNames) {
        const ws = workbook.getWorksheet(name);
        if (!ws) continue;
        const detected = detectFormatFromHeaders(getHeaderList(ws, 1));
        if (detected) {
            const fmt =
                requestedFormat === 'record_irq' || requestedFormat === 'responses_wide'
                    ? requestedFormat
                    : detected;
            return { sheet: ws, format: fmt };
        }
    }

    for (const ws of workbook.worksheets) {
        const detected = detectFormatFromHeaders(getHeaderList(ws, 1));
        if (detected) {
            const fmt =
                requestedFormat === 'record_irq' || requestedFormat === 'responses_wide'
                    ? requestedFormat
                    : detected;
            return { sheet: ws, format: fmt };
        }
    }

    return fail(
        400,
        'Tidak ditemukan sheet riwayat inspeksi yang valid (butuh minimal kolom Working Date, Working Area, Part Number, Total OK, Total NG).'
    );
}

interface MasterLookup {
    areas: Map<string, { id: number; name: string; source_check_areas: string[] }>;
    shifts: Map<string, { id: number; name: string }>;
    types: Map<string, { id: number; name: string }>;
    methods: Map<string, { id: number; name: string }>;
    ngTypes: Map<string, { id: number; name: string }>;
    partsByPn: Map<
        string,
        {
            id: number;
            part_number: string;
            check_area_code: string;
            material_description: string;
            model: string;
            product_type: string;
            manufactured_by: string;
            customer: string;
            area_ids: number[];
        }[]
    >;
    existingFingerprints: Set<string>;
    existingAliasMap: Map<string, number | null>;
}

async function loadMasterLookups(
    db: Pick<PoolClient, 'query'>,
    targetPlant?: PlantCode
): Promise<MasterLookup> {
    const hasExt = await hasSimplificationSchema(db);
    const areaRes = await db.query(
        `SELECT id, code, name, source_check_areas${hasExt ? ', site_plant' : ''}
         FROM inspection_working_areas
         ORDER BY ${hasExt && targetPlant ? `(site_plant = $1) ASC,` : ''} id DESC`,
        hasExt && targetPlant ? [targetPlant] : []
    );
    const areas = new Map<string, { id: number; name: string; source_check_areas: string[] }>();
    for (const a of areaRes.rows) {
        const obj = {
            id: a.id as number,
            name: a.name as string,
            source_check_areas: (a.source_check_areas || []) as string[],
        };
        areas.set((a.name as string).trim().toLowerCase(), obj);
        areas.set((a.code as string).trim().toLowerCase(), obj);
    }

    const shiftRes = await db.query('SELECT id, code, name FROM inspection_shifts');
    const shifts = new Map<string, { id: number; name: string }>();
    for (const s of shiftRes.rows) {
        const obj = { id: s.id as number, name: s.name as string };
        shifts.set((s.name as string).trim().toLowerCase(), obj);
        shifts.set((s.code as string).trim().toLowerCase(), obj);
    }

    const typeRes = await db.query('SELECT id, code, name FROM inspection_types');
    const types = new Map<string, { id: number; name: string }>();
    for (const t of typeRes.rows) {
        const obj = { id: t.id as number, name: t.name as string };
        types.set((t.name as string).trim().toLowerCase(), obj);
        types.set((t.code as string).trim().toLowerCase(), obj);
    }

    const methodRes = await db.query('SELECT id, code, name FROM inspection_methods');
    const methods = new Map<string, { id: number; name: string }>();
    for (const m of methodRes.rows) {
        const obj = { id: m.id as number, name: m.name as string };
        methods.set((m.name as string).trim().toLowerCase(), obj);
        methods.set((m.code as string).trim().toLowerCase(), obj);
    }

    const ngRes = await db.query('SELECT id, code, name FROM ng_types');
    const ngTypes = new Map<string, { id: number; name: string }>();
    for (const n of ngRes.rows) {
        const obj = { id: n.id as number, name: n.name as string };
        ngTypes.set((n.name as string).trim().toLowerCase(), obj);
        ngTypes.set((n.code as string).trim().toLowerCase(), obj);
    }

    const partAreasRes = await db.query('SELECT part_variant_id, working_area_id FROM part_variant_areas');
    const areaIdsByPart = new Map<number, number[]>();
    for (const pa of partAreasRes.rows) {
        const arr = areaIdsByPart.get(pa.part_variant_id) || [];
        arr.push(pa.working_area_id);
        areaIdsByPart.set(pa.part_variant_id, arr);
    }

    const partsRes = await db.query(
        `SELECT id, part_number, check_area_code, material_description, model, product_type, manufactured_by, customer
         FROM part_variants
         ORDER BY ${hasExt && targetPlant ? '(plant = $1) DESC,' : ''} is_active DESC, sort_order ASC, id ASC`,
        hasExt && targetPlant ? [targetPlant] : []
    );
    const partsByPn = new Map<string, MasterLookup['partsByPn'] extends Map<string, infer V> ? V : never>();
    for (const p of partsRes.rows) {
        const key = (p.part_number as string).trim().toLowerCase();
        const arr = partsByPn.get(key) || [];
        arr.push({
            id: p.id,
            part_number: p.part_number,
            check_area_code: p.check_area_code,
            material_description: p.material_description,
            model: p.model,
            product_type: p.product_type,
            manufactured_by: p.manufactured_by,
            customer: p.customer,
            area_ids: areaIdsByPart.get(p.id) || [],
        });
        partsByPn.set(key, arr);
    }

    const fpRes = await db.query(
        "SELECT source_row_fingerprint FROM inspection_batches WHERE source_type = 'excel_import' AND status = 'active' AND source_row_fingerprint IS NOT NULL"
    );
    const existingFingerprints = new Set<string>(
        fpRes.rows.map((r: { source_row_fingerprint: string }) => r.source_row_fingerprint)
    );

    const aliasRes = await db.query('SELECT historical_name, mapped_user_id FROM inspector_aliases');
    const existingAliasMap = new Map<string, number | null>();
    for (const a of aliasRes.rows) {
        existingAliasMap.set((a.historical_name as string).trim().toLowerCase(), a.mapped_user_id);
    }

    return {
        areas,
        shifts,
        types,
        methods,
        ngTypes,
        partsByPn,
        existingFingerprints,
        existingAliasMap,
    };
}

function findMatchingPart(
    lookup: MasterLookup,
    partNumber: string,
    area: { id: number; source_check_areas: string[] }
) {
    const candidates = lookup.partsByPn.get(partNumber.trim().toLowerCase());
    if (!candidates || candidates.length === 0) return null;
    const areaCodes = new Set(area.source_check_areas.map((c) => c.toUpperCase()));
    const byArea = candidates.find(
        (c) => c.area_ids.includes(area.id) || areaCodes.has(c.check_area_code.toUpperCase())
    );
    return byArea || candidates[0];
}

export async function previewHistoryImport(
    buffer: Buffer,
    fileName: string,
    actor: AccessUser,
    options: { sheet_name?: string; source_format?: string; operation_id?: string; plant?: string } = {},
    pool: Pool = defaultPool
) {
    const targetPlant: PlantCode =
        normalizePlantFilter(options.plant) || (actor.plant === 'GIIC' ? 'GIIC' : 'KIIC');
    validateXlsxArchive(buffer, HIST_ARCHIVE_LIMITS);
    const fileSha256 = createHash('sha256').update(buffer).digest('hex');

    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
        fail(400, 'File Excel tidak dapat dibaca sebagai arsip .xlsx yang valid.');
    }

    const { sheet, format } = chooseWorksheetAndFormat(
        workbook,
        options.sheet_name,
        options.source_format
    );
    const headers = getHeaderList(sheet, 1);
    const normHeaders = headers.map((h) => h.trim().toLowerCase());

    const findCol = (...names: string[]) => {
        for (const n of names) {
            const idx = normHeaders.indexOf(n.toLowerCase());
            if (idx >= 0) return idx + 1;
        }
        return 0;
    };

    const timestampCol = findCol('timestamp');
    const workingDateCol = findCol('working date', 'tanggal kerja');
    const shiftCol = findCol('working shift', 'shift');
    const inspectorCol = findCol('inspector name', 'nama inspector', 'inspector');
    const typeCol = findCol('inspection type', 'jenis inspeksi');
    const areaCol = findCol('working area', 'area kerja');

    if (!workingDateCol || !shiftCol || !inspectorCol || !typeCol || !areaCol) {
        fail(
            400,
            'Header wajib (Working Date, Working Shift, Inspector Name, Inspection Type, Working Area) tidak lengkap.'
        );
    }

    const maxReasonableDate = getJakartaDatePlusDays(7);
    const minReasonableDate = '2020-01-01';

    const db = await pool.connect();
    try {
        const hasExt = await hasSimplificationSchema(db);
        const lookup = await loadMasterLookups(db, targetPlant);
        const dupFileCheck = await db.query(
            "SELECT id, committed_at FROM irq_import_jobs WHERE file_sha256 = $1 AND status = 'committed' ORDER BY committed_at DESC LIMIT 1",
            [fileSha256]
        );

        const stagedBatches: StagedBatch[] = [];
        const samples: PreviewSampleRow[] = [];
        const seenFileFingerprints = new Set<string>();
        const unmappedInspectorsMap = new Map<string, number>();

        const anomalyCounts: Record<AnomalyCode, number> = {
            REPAIR_GT_NG: 0,
            DATE_OUT_OF_RANGE: 0,
            UNKNOWN_PART: 0,
            MISSING_METHOD: 0,
            NG_DEFECT_MISMATCH: 0,
            UNKNOWN_NG_TYPE: 0,
        };

        let totalRowsRead = 0;
        let validCleanBatches = 0;
        let anomalyBatches = 0;
        let duplicateBatches = 0;
        let invalidBatches = 0;

        let sourcePartLines = 0;
        let sourceTotalOk = 0;
        let sourceTotalNg = 0;
        let sourceTotalRepair = 0;

        let cleanOk = 0;
        let cleanNg = 0;
        let cleanRepair = 0;
        let anomalyOk = 0;
        let anomalyNg = 0;
        let anomalyRepair = 0;

        // Precompute column groups depending on format
        interface LineSlotCols {
            methodCol: number;
            partCol: number;
            partNameCol: number;
            modelCol: number;
            productTypeCol: number;
            mfgCol: number;
            custCol: number;
            okCol: number;
            ngCol: number;
            repairCol: number;
            remarksCol: number;
        }
        interface DefectBlockCols {
            specCol: number;
            ngTypeCol: number;
            qtyCol: number;
            repairCol: number;
        }

        const lineSlots: LineSlotCols[] = [];
        const defectBlocks: DefectBlockCols[] = [];

        if (format === 'record_irq') {
            const remarksCol = findCol('remarks', 'keterangan');
            lineSlots.push({
                methodCol: findCol('method checking', 'cara pemeriksaan'),
                partCol: findCol('part number'),
                partNameCol: findCol('part name', 'material description'),
                modelCol: findCol('model'),
                productTypeCol: findCol('status part', 'product type'),
                mfgCol: findCol('manufactured by'),
                custCol: findCol('customer'),
                okCol: findCol('total ok'),
                ngCol: findCol('total ng'),
                repairCol: findCol('total ok instant repair', 'instant repair'),
                remarksCol,
            });
            const scanStart = remarksCol > 0 ? remarksCol + 1 : 1;
            for (let c = scanStart; c <= normHeaders.length; c++) {
                const h = normHeaders[c - 1];
                if (h === 'ng type') {
                    const prev = c > 1 ? normHeaders[c - 2] : '';
                    const specCol = prev === 'specified ng parts' ? c - 1 : 0;
                    let qtyCol = 0;
                    let repCol = 0;
                    for (let k = c + 1; k <= Math.min(normHeaders.length, c + 3); k++) {
                        const kh = normHeaders[k - 1];
                        if (!qtyCol && (kh === 'qty' || kh === 'ng qty')) qtyCol = k;
                        else if (!repCol && (kh === 'ok instant repair' || kh === 'total ok instant repair')) repCol = k;
                    }
                    defectBlocks.push({ specCol, ngTypeCol: c, qtyCol, repairCol: repCol });
                }
            }
        } else {
            // responses_wide: scan left-to-right for each Method Checking* / Part Number* group
            for (let c = 1; c <= normHeaders.length; c++) {
                const h = normHeaders[c - 1];
                if (/^method checking(\s+\d+)?$/.test(h)) {
                    const slot: LineSlotCols = {
                        methodCol: c,
                        partCol: 0,
                        partNameCol: 0,
                        modelCol: 0,
                        productTypeCol: 0,
                        mfgCol: 0,
                        custCol: 0,
                        okCol: 0,
                        ngCol: 0,
                        repairCol: 0,
                        remarksCol: 0,
                    };
                    for (let k = c + 1; k <= Math.min(normHeaders.length, c + 8); k++) {
                        const kh = normHeaders[k - 1];
                        if (/^method checking(\s+\d+)?$/.test(kh)) break;
                        if (!slot.partCol && /^part number(\s+\d+)?$/.test(kh)) slot.partCol = k;
                        else if (!slot.okCol && /^total ok(\s+\d+)?$/.test(kh)) slot.okCol = k;
                        else if (!slot.ngCol && /^total ng(\s+\d+)?$/.test(kh)) slot.ngCol = k;
                        else if (!slot.repairCol && /^total ok instant repair(\s+\d+)?$/.test(kh)) slot.repairCol = k;
                        else if (!slot.remarksCol && /^remarks(\s+\d+)?$/.test(kh)) slot.remarksCol = k;
                    }
                    if (slot.partCol && slot.okCol && slot.ngCol) {
                        lineSlots.push(slot);
                    }
                }
            }
        }

        if (!lineSlots.length) {
            fail(400, 'Tidak ditemukan kolom part & kuantitas (Part Number, Total OK, Total NG) pada sheet ini.');
        }

        for (let rIdx = 2; rIdx <= sheet.rowCount; rIdx++) {
            const row = sheet.getRow(rIdx);
            if (!row.values || !row.hasValues) continue;

            const tsVal = readCellStr(row, timestampCol);
            const workingDate = parseExcelDate(row, workingDateCol);
            const rawShift = readCellStr(row, shiftCol);
            const rawInspector = readCellStr(row, inspectorCol).slice(0, 150);
            const rawType = readCellStr(row, typeCol);
            const rawArea = readCellStr(row, areaCol);

            // Check if completely empty trailing row
            if (!workingDate && !rawShift && !rawInspector && !rawType && !rawArea) {
                const anyPart = lineSlots.some((s) => Boolean(readCellStr(row, s.partCol)));
                if (!anyPart) continue;
            }

            totalRowsRead++;
            const rowErrors: string[] = [];

            if (!workingDate) rowErrors.push('Working Date kosong atau format tanggal tidak dikenali.');
            const shiftRow = rawShift ? lookup.shifts.get(rawShift.toLowerCase()) : undefined;
            if (!shiftRow) rowErrors.push(`Shift "${rawShift || '-'}" tidak cocok dengan master.`);
            const typeRow = rawType ? lookup.types.get(rawType.toLowerCase()) : undefined;
            if (!typeRow) rowErrors.push(`Inspection Type "${rawType || '-'}" tidak cocok dengan master.`);
            const areaRow = rawArea ? lookup.areas.get(rawArea.toLowerCase()) : undefined;
            if (!areaRow) rowErrors.push(`Working Area "${rawArea || '-'}" tidak cocok dengan master.`);

            const inspectorName = rawInspector || 'Tidak tercatat';
            const parsedLines: StagedLine[] = [];
            let rowOkSum = 0;
            let rowNgSum = 0;
            let rowRepSum = 0;
            const partNums: string[] = [];
            const batchAnomalies = new Set<AnomalyCode>();

            if (workingDate && (workingDate < minReasonableDate || workingDate > maxReasonableDate)) {
                batchAnomalies.add('DATE_OUT_OF_RANGE');
            }

            for (let sIdx = 0; sIdx < lineSlots.length; sIdx++) {
                const slot = lineSlots[sIdx];
                const rawPn = readCellStr(row, slot.partCol).slice(0, 120);
                const rawMethod = readCellStr(row, slot.methodCol).slice(0, 100);
                const okParsed = readCellNonNegInt(row, slot.okCol);
                const ngParsed = readCellNonNegInt(row, slot.ngCol);
                const repParsed = readCellNonNegInt(row, slot.repairCol);

                if (
                    !rawPn &&
                    okParsed.value === null &&
                    ngParsed.value === null &&
                    repParsed.value === null
                ) {
                    continue;
                }

                if (!okParsed.valid || !ngParsed.valid || !repParsed.valid) {
                    rowErrors.push(
                        `Slot part #${sIdx + 1}: Total OK / NG / Instant Repair berisi angka tidak valid.`
                    );
                    continue;
                }

                const totalOk = okParsed.value ?? 0;
                const totalNg = ngParsed.value ?? 0;
                const totalRepair = repParsed.value ?? 0;

                sourcePartLines++;
                sourceTotalOk += totalOk;
                sourceTotalNg += totalNg;
                sourceTotalRepair += totalRepair;
                rowOkSum += totalOk;
                rowNgSum += totalNg;
                rowRepSum += totalRepair;

                if (!rawPn) {
                    rowErrors.push(`Slot part #${sIdx + 1}: Part Number kosong padahal Qty > 0.`);
                    continue;
                }
                partNums.push(rawPn);

                const lineAnomalies = new Set<AnomalyCode>(
                    batchAnomalies.has('DATE_OUT_OF_RANGE') ? ['DATE_OUT_OF_RANGE'] : []
                );
                const methodRow = rawMethod ? lookup.methods.get(rawMethod.toLowerCase()) : undefined;
                if (!methodRow) {
                    lineAnomalies.add('MISSING_METHOD');
                    batchAnomalies.add('MISSING_METHOD');
                }

                const matchedPart = areaRow ? findMatchingPart(lookup, rawPn, areaRow) : null;
                if (!matchedPart) {
                    lineAnomalies.add('UNKNOWN_PART');
                    batchAnomalies.add('UNKNOWN_PART');
                }

                if (totalRepair > totalNg) {
                    lineAnomalies.add('REPAIR_GT_NG');
                    batchAnomalies.add('REPAIR_GT_NG');
                }

                const defects: StagedDefect[] = [];
                if (format === 'record_irq' && defectBlocks.length > 0) {
                    let sumDefNg = 0;
                    const mergedDefects = new Map<string, StagedDefect>();
                    for (const dbCols of defectBlocks) {
                        const rawNgName = readCellStr(row, dbCols.ngTypeCol).slice(0, 150);
                        const qtyP = readCellNonNegInt(row, dbCols.qtyCol);
                        const repP = readCellNonNegInt(row, dbCols.repairCol);
                        const specPart = readCellStr(row, dbCols.specCol).slice(0, 200);
                        if (!rawNgName && qtyP.value === null) continue;
                        if (!qtyP.valid || !repP.valid || (qtyP.value ?? 0) <= 0) {
                            lineAnomalies.add('NG_DEFECT_MISMATCH');
                            batchAnomalies.add('NG_DEFECT_MISMATCH');
                            continue;
                        }
                        const ngQty = qtyP.value || 0;
                        const repOk = repP.value || 0;
                        sumDefNg += ngQty;
                        const ngRow = rawNgName ? lookup.ngTypes.get(rawNgName.toLowerCase()) : undefined;
                        if (!ngRow) {
                            lineAnomalies.add('UNKNOWN_NG_TYPE');
                            batchAnomalies.add('UNKNOWN_NG_TYPE');
                        }
                        const defAnomaly = !ngRow || repOk > ngQty;
                        if (repOk > ngQty) {
                            lineAnomalies.add('REPAIR_GT_NG');
                            batchAnomalies.add('REPAIR_GT_NG');
                        }
                        const mapKey = ngRow ? `id:${ngRow.id}` : `txt:${rawNgName.toLowerCase()}`;
                        const existingDef = mergedDefects.get(mapKey);
                        if (existingDef) {
                            existingDef.ng_qty += ngQty;
                            existingDef.repair_ok_qty += repOk;
                            if (specPart) {
                                existingDef.specified_ng_part = existingDef.specified_ng_part
                                    ? `${existingDef.specified_ng_part}, ${specPart}`
                                    : specPart;
                            }
                            existingDef.historical_anomaly_flag =
                                existingDef.historical_anomaly_flag || defAnomaly;
                        } else {
                            mergedDefects.set(mapKey, {
                                ng_type_id: ngRow ? ngRow.id : null,
                                ng_type_name_snapshot: ngRow ? ngRow.name : rawNgName || 'Unknown NG',
                                ng_qty: ngQty,
                                repair_ok_qty: repOk,
                                specified_ng_part: specPart,
                                historical_anomaly_flag: defAnomaly,
                            });
                        }
                    }
                    defects.push(...mergedDefects.values());
                    if (totalNg > 0 && defects.length > 0 && sumDefNg !== totalNg) {
                        lineAnomalies.add('NG_DEFECT_MISMATCH');
                        batchAnomalies.add('NG_DEFECT_MISMATCH');
                    }
                }

                const anomalyList = [...lineAnomalies];
                const isAnomaly = anomalyList.length > 0;
                parsedLines.push({
                    line_order: parsedLines.length + 1,
                    method_id: methodRow ? methodRow.id : null,
                    method_name_snapshot: methodRow ? methodRow.name : rawMethod || 'Tidak tercatat',
                    part_variant_id: matchedPart ? matchedPart.id : null,
                    part_number: matchedPart ? matchedPart.part_number : rawPn,
                    part_name:
                        readCellStr(row, slot.partNameCol).slice(0, 300) ||
                        matchedPart?.material_description ||
                        '',
                    model: readCellStr(row, slot.modelCol).slice(0, 200) || matchedPart?.model || '',
                    product_type:
                        readCellStr(row, slot.productTypeCol).slice(0, 100) ||
                        matchedPart?.product_type ||
                        '',
                    manufactured_by:
                        readCellStr(row, slot.mfgCol).slice(0, 150) ||
                        matchedPart?.manufactured_by ||
                        '',
                    customer:
                        readCellStr(row, slot.custCol).slice(0, 150) || matchedPart?.customer || '',
                    total_ok: totalOk,
                    total_ng: totalNg,
                    total_instant_repair: totalRepair,
                    remarks: readCellStr(row, slot.remarksCol).slice(0, 500),
                    historical_anomaly_flag: isAnomaly,
                    anomaly_reasons: anomalyList,
                    source_row_number: rIdx,
                    defects,
                });
            }

            if (parsedLines.length === 0 && rowErrors.length === 0) {
                rowErrors.push('Baris tidak memiliki rincian part yang terbaca.');
            }

            if (rowErrors.length > 0 || !workingDate || !shiftRow || !typeRow || !areaRow) {
                invalidBatches++;
                if (samples.length < 200) {
                    samples.push({
                        row: rIdx,
                        status: 'invalid',
                        working_date: workingDate || '-',
                        working_area: rawArea || '-',
                        inspector_name: inspectorName,
                        part_numbers: partNums.join(', '),
                        total_ok: rowOkSum,
                        total_ng: rowNgSum,
                        total_instant_repair: rowRepSum,
                        reasons: rowErrors,
                    });
                }
                continue;
            }

            const sig = createHash('sha256')
                .update(
                    JSON.stringify({
                        sheet: sheet.name.trim().toLowerCase(),
                        row: rIdx,
                        ts: tsVal,
                        date: workingDate,
                        shift: shiftRow.id,
                        type: typeRow.id,
                        area: areaRow.id,
                        inspector: inspectorName.toLowerCase(),
                        lines: parsedLines.map((l) => [l.part_number, l.total_ok, l.total_ng, l.total_instant_repair]),
                    })
                )
                .digest('hex');

            if (lookup.existingFingerprints.has(sig) || seenFileFingerprints.has(sig)) {
                duplicateBatches++;
                if (samples.length < 200) {
                    samples.push({
                        row: rIdx,
                        status: 'duplicate',
                        working_date: workingDate,
                        working_area: areaRow.name,
                        inspector_name: inspectorName,
                        part_numbers: partNums.join(', '),
                        total_ok: rowOkSum,
                        total_ng: rowNgSum,
                        total_instant_repair: rowRepSum,
                        reasons: ['Baris identik sudah pernah diimpor sebelumnya.'],
                    });
                }
                continue;
            }
            seenFileFingerprints.add(sig);

            if (!lookup.existingAliasMap.has(inspectorName.toLowerCase())) {
                unmappedInspectorsMap.set(
                    inspectorName,
                    (unmappedInspectorsMap.get(inspectorName) || 0) + 1
                );
            } else if (lookup.existingAliasMap.get(inspectorName.toLowerCase()) === null) {
                unmappedInspectorsMap.set(
                    inspectorName,
                    (unmappedInspectorsMap.get(inspectorName) || 0) + 1
                );
            }

            for (const code of batchAnomalies) {
                anomalyCounts[code]++;
            }

            const hasAnomaly = batchAnomalies.size > 0;
            if (hasAnomaly) {
                anomalyBatches++;
                anomalyOk += rowOkSum;
                anomalyNg += rowNgSum;
                anomalyRepair += rowRepSum;
                if (samples.length < 200) {
                    samples.push({
                        row: rIdx,
                        status: 'anomaly',
                        working_date: workingDate,
                        working_area: areaRow.name,
                        inspector_name: inspectorName,
                        part_numbers: partNums.join(', '),
                        total_ok: rowOkSum,
                        total_ng: rowNgSum,
                        total_instant_repair: rowRepSum,
                        reasons: [...batchAnomalies],
                    });
                }
            } else {
                validCleanBatches++;
                cleanOk += rowOkSum;
                cleanNg += rowNgSum;
                cleanRepair += rowRepSum;
                if (samples.length < 50) {
                    samples.push({
                        row: rIdx,
                        status: 'ready',
                        working_date: workingDate,
                        working_area: areaRow.name,
                        inspector_name: inspectorName,
                        part_numbers: partNums.join(', '),
                        total_ok: rowOkSum,
                        total_ng: rowNgSum,
                        total_instant_repair: rowRepSum,
                        reasons: [],
                    });
                }
            }

            stagedBatches.push({
                plant: targetPlant,
                working_date: workingDate,
                shift_id: shiftRow.id,
                shift_name_snapshot: shiftRow.name,
                inspector_name_snapshot: inspectorName,
                inspection_type_id: typeRow.id,
                inspection_type_name_snapshot: typeRow.name,
                working_area_id: areaRow.id,
                working_area_name_snapshot: areaRow.name,
                notes: format === 'record_irq' ? parsedLines[0]?.remarks || '' : '',
                source_sheet: sheet.name,
                source_row_number: rIdx,
                source_row_fingerprint: sig,
                has_anomaly: hasAnomaly,
                lines: parsedLines,
            });
        }

        if (totalRowsRead === 0) {
            fail(400, 'Tidak ada baris data yang dapat dibaca pada file Excel.');
        }

        const warnings: string[] = [];
        if (dupFileCheck.rowCount) {
            warnings.push(
                'File Excel dengan isi yang sama persis sudah pernah di-commit sebelumnya. Baris identik otomatis ditandai duplikat.'
            );
        }

        const summaryTotals = {
            source: {
                rows_read: totalRowsRead,
                part_lines: sourcePartLines,
                total_ok: sourceTotalOk,
                total_ng: sourceTotalNg,
                total_instant_repair: sourceTotalRepair,
            },
            ready_clean: {
                batches: validCleanBatches,
                total_ok: cleanOk,
                total_ng: cleanNg,
                total_instant_repair: cleanRepair,
            },
            ready_with_anomalies: {
                batches: anomalyBatches,
                total_ok: anomalyOk,
                total_ng: anomalyNg,
                total_instant_repair: anomalyRepair,
            },
            reconciliation_with_anomalies: {
                total_ok: cleanOk + anomalyOk,
                total_ng: cleanNg + anomalyNg,
                total_instant_repair: cleanRepair + anomalyRepair,
                ok_diff_vs_source: sourceTotalOk - (cleanOk + anomalyOk),
                ng_diff_vs_source: sourceTotalNg - (cleanNg + anomalyNg),
            },
            anomaly_breakdown: anomalyCounts,
            unmapped_inspectors: Array.from(unmappedInspectorsMap.entries()).map(([name, count]) => ({
                name,
                count,
            })),
        };

        const opUuid = options.operation_id
            ? validateUuid(options.operation_id, 'operation_id')
            : randomUUID();

        await db.query('BEGIN');
        const jobRes = hasExt
            ? await db.query(
                  `INSERT INTO irq_import_jobs (
                      operation_id, actor_user_id, plant, file_name, file_sha256, source_format, source_sheet,
                      status, total_rows, valid_rows, anomaly_rows, skipped_rows, invalid_rows, duplicate_rows,
                      summary_totals, anomaly_preview
                   ) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, 'preview', $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb)
                   RETURNING id, operation_id::text AS operation_id, plant, status, file_name, file_sha256,
                             source_format, source_sheet, total_rows, valid_rows, anomaly_rows,
                             skipped_rows, invalid_rows, duplicate_rows, summary_totals, anomaly_preview, created_at`,
                  [
                      opUuid,
                      actor.id,
                      targetPlant,
                      cleanText(fileName, 200) || 'upload.xlsx',
                      fileSha256,
                      format,
                      sheet.name,
                      totalRowsRead,
                      validCleanBatches + anomalyBatches,
                      anomalyBatches,
                      duplicateBatches + invalidBatches,
                      invalidBatches,
                      duplicateBatches,
                      JSON.stringify(summaryTotals),
                      JSON.stringify(samples),
                  ]
              )
            : await db.query(
                  `INSERT INTO irq_import_jobs (
                      operation_id, actor_user_id, file_name, file_sha256, source_format, source_sheet,
                      status, total_rows, valid_rows, anomaly_rows, skipped_rows, invalid_rows, duplicate_rows,
                      summary_totals, anomaly_preview
                   ) VALUES ($1::uuid, $2, $3, $4, $5, $6, 'preview', $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb)
                   RETURNING id, operation_id::text AS operation_id, status, file_name, file_sha256,
                             source_format, source_sheet, total_rows, valid_rows, anomaly_rows,
                             skipped_rows, invalid_rows, duplicate_rows, summary_totals, anomaly_preview, created_at`,
                  [
                      opUuid,
                      actor.id,
                      cleanText(fileName, 200) || 'upload.xlsx',
                      fileSha256,
                      format,
                      sheet.name,
                      totalRowsRead,
                      validCleanBatches + anomalyBatches,
                      anomalyBatches,
                      duplicateBatches + invalidBatches,
                      invalidBatches,
                      duplicateBatches,
                      JSON.stringify(summaryTotals),
                      JSON.stringify(samples),
                  ]
              );
        const job = jobRes.rows[0];

        const chunkSize = 500;
        for (let i = 0; i < stagedBatches.length; i += chunkSize) {
            const slice = stagedBatches.slice(i, i + chunkSize);
            await db.query(
                'INSERT INTO irq_import_staging (job_id, chunk_index, rows_json) VALUES ($1, $2, $3::jsonb)',
                [job.id, Math.floor(i / chunkSize), JSON.stringify(slice)]
            );
        }

        await db.query('COMMIT');
        return {
            job,
            warnings,
            available_sheets: workbook.worksheets.map((w) => w.name),
        };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        throw error;
    } finally {
        db.release();
    }
}

export async function commitHistoryImport(
    actor: AccessUser,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        fail(400, 'Payload konfirmasi import tidak valid.');
    }
    const body = rawBody as Record<string, unknown>;
    const jobId = parseStrictPositiveInt(body.job_id);
    if (!jobId) fail(400, 'job_id wajib valid.');
    const commitOpId = validateUuid(body.operation_id, 'operation_id');
    const includeAnomalies = body.include_anomalies !== false;

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        await setLocalStatementTimeout(db, 120000);

        // Idempotent replay check on actor + commit_operation_id
        const opReplay = await db.query(
            'SELECT * FROM irq_import_jobs WHERE actor_user_id = $1 AND commit_operation_id = $2::uuid',
            [actor.id, commitOpId]
        );
        if (opReplay.rowCount) {
            const prevJob = opReplay.rows[0];
            if (prevJob.id !== jobId || Boolean(prevJob.include_anomalies) !== includeAnomalies) {
                fail(409, 'operation_id sudah digunakan untuk job atau opsi import yang berbeda.');
            }
            await db.query('ROLLBACK');
            return { idempotent_replay: true, job: prevJob };
        }

        const jobRes = await db.query('SELECT * FROM irq_import_jobs WHERE id = $1 FOR UPDATE', [jobId]);
        if (!jobRes.rowCount) fail(404, 'Job preview import tidak ditemukan.');
        const job = jobRes.rows[0];

        if (job.actor_user_id !== actor.id) {
            fail(403, 'Job preview ini milik akun lain.');
        }
        if (job.status === 'committed') {
            fail(409, 'Job import ini sudah pernah diselesaikan sebelumnya.');
        }
        if (job.status !== 'preview') {
            fail(409, 'Job import ini sudah tidak aktif.');
        }

        const hasExt = await hasSimplificationSchema(db);
        const jobPlant: PlantCode = normalizePlantFilter(job.plant) || 'KIIC';

        const aliasRes = await db.query(
            'SELECT lower(btrim(historical_name)) AS key, mapped_user_id FROM inspector_aliases'
        );
        const aliasUserMap = new Map<string, number | null>(
            aliasRes.rows.map((r: { key: string; mapped_user_id: number | null }) => [
                r.key,
                r.mapped_user_id,
            ])
        );

        const chunksRes = await db.query(
            'SELECT chunk_index, rows_json FROM irq_import_staging WHERE job_id = $1 ORDER BY chunk_index ASC',
            [jobId]
        );

        let importedBatches = 0;
        let importedLines = 0;
        let skippedDuplicates = job.duplicate_rows as number;
        let skippedAnomalyLines = 0;
        const inspectorCounts = new Map<string, number>();

        for (const chunk of chunksRes.rows) {
            const batches = chunk.rows_json as StagedBatch[];
            for (const b of batches) {
                const candidateLines = includeAnomalies
                    ? b.lines
                    : b.lines.filter((l) => !l.historical_anomaly_flag);
                if (!includeAnomalies) {
                    skippedAnomalyLines += b.lines.length - candidateLines.length;
                }
                if (!candidateLines.length) continue;

                const mappedUserId = aliasUserMap.get(b.inspector_name_snapshot.trim().toLowerCase()) ?? null;
                const datePrefix = b.working_date.replace(/-/g, '');
                const h = createHash('sha256')
                    .update(`${jobId}:${b.source_row_fingerprint}`)
                    .digest('hex');
                const cleanOpUuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
                const batchPlant = normalizePlantFilter(b.plant) || jobPlant;

                const insBatch = hasExt
                    ? await db.query(
                          `INSERT INTO inspection_batches (
                              receipt_code, operation_id, request_hash, actor_user_id,
                              plant, working_date, shift_id, shift_name_snapshot,
                              inspector_user_id, inspector_name_snapshot,
                              inspection_type_id, inspection_type_name_snapshot,
                              working_area_id, working_area_name_snapshot,
                              source_type, notes, status,
                              import_job_id, source_sheet, source_row_number, source_row_fingerprint
                           ) VALUES (
                              'IMP-' || $1 || '-' || lpad(nextval('inspection_receipt_seq')::text, 4, '0'),
                              $2::uuid, $3, $4,
                              $5, $6::date, $7, $8,
                              $9, $10,
                              $11, $12,
                              $13, $14,
                              'excel_import', $15, 'active',
                              $16, $17, $18, $19
                           )
                           ON CONFLICT (source_row_fingerprint)
                           WHERE source_type = 'excel_import' AND status = 'active' AND source_row_fingerprint IS NOT NULL
                           DO NOTHING
                           RETURNING id`,
                          [
                              datePrefix,
                              cleanOpUuid,
                              b.source_row_fingerprint,
                              actor.id,
                              batchPlant,
                              b.working_date,
                              b.shift_id,
                              b.shift_name_snapshot,
                              mappedUserId,
                              b.inspector_name_snapshot,
                              b.inspection_type_id,
                              b.inspection_type_name_snapshot,
                              b.working_area_id,
                              b.working_area_name_snapshot,
                              b.notes,
                              jobId,
                              b.source_sheet,
                              b.source_row_number,
                              b.source_row_fingerprint,
                          ]
                      )
                    : await db.query(
                          `INSERT INTO inspection_batches (
                              receipt_code, operation_id, request_hash, actor_user_id,
                              working_date, shift_id, shift_name_snapshot,
                              inspector_user_id, inspector_name_snapshot,
                              inspection_type_id, inspection_type_name_snapshot,
                              working_area_id, working_area_name_snapshot,
                              source_type, notes, status,
                              import_job_id, source_sheet, source_row_number, source_row_fingerprint
                           ) VALUES (
                              'IMP-' || $1 || '-' || lpad(nextval('inspection_receipt_seq')::text, 4, '0'),
                              $2::uuid, $3, $4,
                              $5::date, $6, $7,
                              $8, $9,
                              $10, $11,
                              $12, $13,
                              'excel_import', $14, 'active',
                              $15, $16, $17, $18
                           )
                           ON CONFLICT (source_row_fingerprint)
                           WHERE source_type = 'excel_import' AND status = 'active' AND source_row_fingerprint IS NOT NULL
                           DO NOTHING
                           RETURNING id`,
                          [
                              datePrefix,
                              cleanOpUuid,
                              b.source_row_fingerprint,
                              actor.id,
                              b.working_date,
                              b.shift_id,
                              b.shift_name_snapshot,
                              mappedUserId,
                              b.inspector_name_snapshot,
                              b.inspection_type_id,
                              b.inspection_type_name_snapshot,
                              b.working_area_id,
                              b.working_area_name_snapshot,
                              b.notes,
                              jobId,
                              b.source_sheet,
                              b.source_row_number,
                              b.source_row_fingerprint,
                          ]
                      );

                if (!insBatch.rowCount) {
                    skippedDuplicates++;
                    continue;
                }

                const batchId = insBatch.rows[0].id as number;
                importedBatches++;
                inspectorCounts.set(
                    b.inspector_name_snapshot,
                    (inspectorCounts.get(b.inspector_name_snapshot) || 0) + 1
                );

                for (let lIdx = 0; lIdx < candidateLines.length; lIdx++) {
                    const l = candidateLines[lIdx];
                    const insLine = await db.query(
                        `INSERT INTO inspection_lines (
                            batch_id, line_order, method_id, method_name_snapshot,
                            part_variant_id, part_number, part_name, model,
                            product_type, manufactured_by, customer,
                            total_ok, total_ng, total_instant_repair, remarks,
                            historical_anomaly_flag, anomaly_reasons, source_row_number
                         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::text[],$18)
                         RETURNING id`,
                        [
                            batchId,
                            lIdx + 1,
                            l.method_id,
                            l.method_name_snapshot,
                            l.part_variant_id,
                            l.part_number,
                            l.part_name,
                            l.model,
                            l.product_type,
                            l.manufactured_by,
                            l.customer,
                            l.total_ok,
                            l.total_ng,
                            l.total_instant_repair,
                            l.remarks,
                            l.historical_anomaly_flag,
                            l.anomaly_reasons,
                            l.source_row_number,
                        ]
                    );
                    const lineId = insLine.rows[0].id as number;
                    importedLines++;

                    for (const def of l.defects) {
                        await db.query(
                            `INSERT INTO inspection_line_defects (
                                line_id, ng_type_id, ng_type_name_snapshot,
                                ng_qty, repair_ok_qty, specified_ng_part, historical_anomaly_flag
                             ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                            [
                                lineId,
                                def.ng_type_id,
                                def.ng_type_name_snapshot,
                                def.ng_qty,
                                def.repair_ok_qty,
                                def.specified_ng_part,
                                def.historical_anomaly_flag,
                            ]
                        );
                    }
                }
            }
        }

        // Upsert inspector_aliases for newly imported historical inspector strings
        for (const [name, cnt] of inspectorCounts.entries()) {
            await db.query(
                `INSERT INTO inspector_aliases (historical_name, sample_count)
                 VALUES ($1, $2)
                 ON CONFLICT (lower(btrim(historical_name)))
                 DO UPDATE SET sample_count = inspector_aliases.sample_count + EXCLUDED.sample_count,
                               updated_at = now()`,
                [name, cnt]
            );
        }

        await db.query('DELETE FROM irq_import_staging WHERE job_id = $1', [jobId]);

        const updRes = await db.query(
            `UPDATE irq_import_jobs
             SET status = 'committed',
                 commit_operation_id = $1::uuid,
                 include_anomalies = $2,
                 imported_batches = $3,
                 imported_lines = $4,
                 skipped_rows = $5,
                 duplicate_rows = $6,
                 committed_at = now()
             WHERE id = $7
             RETURNING *`,
            [
                commitOpId,
                includeAnomalies,
                importedBatches,
                importedLines,
                skippedDuplicates + (job.invalid_rows as number) + skippedAnomalyLines,
                skippedDuplicates,
                jobId,
            ]
        );
        const finalJob = updRes.rows[0];

        await audit(
            db,
            actor.id,
            'irq.import.commit',
            'irq_import_job',
            jobId,
            null,
            {
                plant: jobPlant,
                file_name: finalJob.file_name,
                source_format: finalJob.source_format,
                imported_batches: importedBatches,
                imported_lines: importedLines,
                skipped_rows: finalJob.skipped_rows,
                include_anomalies: includeAnomalies,
            },
            jobPlant
        );

        await db.query('COMMIT');
        return { idempotent_replay: false, job: finalJob };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        throw error;
    } finally {
        db.release();
    }
}

export async function listImportJobs(query: Record<string, unknown>, pool: Pool = defaultPool) {
    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;
    const hasExt = await hasSimplificationSchema(pool);
    const plantFilter = normalizePlantFilter(query.plant);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (plantFilter && hasExt) {
        params.push(plantFilter);
        conditions.push(`j.plant = $${params.length}`);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM irq_import_jobs j ${whereSql}`, params);
    const total = countRes.rows[0].total as number;
    const listParams = [...params, limit, offset];
    const rowsRes = await pool.query(
        `SELECT j.id, ${hasExt ? 'j.plant,' : "'KIIC'::text AS plant,"}
                j.file_name, j.source_format, j.source_sheet, j.status,
                j.total_rows, j.valid_rows, j.anomaly_rows, j.skipped_rows, j.invalid_rows, j.duplicate_rows,
                j.imported_batches, j.imported_lines, j.include_anomalies, j.summary_totals,
                j.committed_at, j.created_at, u.name AS actor_name, u.username AS actor_username
         FROM irq_import_jobs j
         LEFT JOIN users u ON u.id = j.actor_user_id
         ${whereSql}
         ORDER BY j.created_at DESC, j.id DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
    );
    return {
        items: rowsRes.rows,
        pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
    };
}

export async function listInspectorAliases(query: Record<string, unknown>, pool: Pool = defaultPool) {
    // Sync any newly created/imported batch inspector labels safely
    await pool.query(
        `INSERT INTO inspector_aliases (historical_name, sample_count)
         SELECT btrim(inspector_name_snapshot), COUNT(*)::int
         FROM inspection_batches
         WHERE status = 'active' AND length(btrim(inspector_name_snapshot)) > 0
         GROUP BY btrim(inspector_name_snapshot)
         ON CONFLICT (lower(btrim(historical_name))) DO NOTHING`
    );

    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;
    const q = cleanText(query.q, 100);
    const filter = typeof query.filter === 'string' ? query.filter : 'all';

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (q) {
        params.push(`%${q}%`);
        conditions.push(
            `(ia.historical_name ILIKE $${params.length} OR COALESCE(ia.merged_into_label, '') ILIKE $${params.length} OR COALESCE(u.name, '') ILIKE $${params.length})`
        );
    }
    if (filter === 'unmapped') {
        conditions.push("ia.mapped_user_id IS NULL AND (ia.merged_into_label IS NULL OR btrim(ia.merged_into_label) = '')");
    } else if (filter === 'mapped') {
        conditions.push("(ia.mapped_user_id IS NOT NULL OR (ia.merged_into_label IS NOT NULL AND btrim(ia.merged_into_label) <> ''))");
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM inspector_aliases ia
         LEFT JOIN users u ON u.id = ia.mapped_user_id
         ${whereSql}`,
        params
    );
    const total = countRes.rows[0].total as number;

    const listParams = [...params, limit, offset];
    const itemsRes = await pool.query(
        `SELECT ia.id, ia.historical_name, ia.mapped_user_id, ia.merged_into_label,
                ia.sample_count, ia.notes, ia.updated_at,
                u.name AS mapped_user_name, u.username AS mapped_user_username, u.employee_id AS mapped_employee_id,
                (SELECT COUNT(*)::int FROM inspection_batches b WHERE b.status = 'active' AND lower(btrim(b.inspector_name_snapshot)) = lower(btrim(ia.historical_name))) AS active_batch_count
         FROM inspector_aliases ia
         LEFT JOIN users u ON u.id = ia.mapped_user_id
         ${whereSql}
         ORDER BY ia.sample_count DESC, lower(ia.historical_name) ASC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
    );

    const usersRes = await pool.query(
        `SELECT u.id, u.username, u.name, u.employee_id, r.name AS role_name
         FROM users u
         LEFT JOIN roles r ON r.id = u.role_id
         WHERE u.is_active = true
         ORDER BY lower(u.name) ASC, u.id ASC`
    );

    return {
        items: itemsRes.rows,
        users: usersRes.rows,
        pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
    };
}

export async function updateInspectorAlias(
    actor: AccessUser,
    rawId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const id = parseStrictPositiveInt(rawId);
    if (!id) fail(400, 'ID alias inspector tidak valid.');
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        fail(400, 'Payload pemetaan inspector tidak valid.');
    }
    const body = rawBody as Record<string, unknown>;
    const mappedUserId =
        body.mapped_user_id === null || body.mapped_user_id === undefined || body.mapped_user_id === ''
            ? null
            : parseStrictPositiveInt(body.mapped_user_id);
    if (body.mapped_user_id !== null && body.mapped_user_id !== undefined && body.mapped_user_id !== '' && !mappedUserId) {
        fail(400, 'mapped_user_id tidak valid.');
    }
    const mergedIntoLabel = cleanText(body.merged_into_label, 150) || null;
    const notes = cleanText(body.notes, 300);

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const existingRes = await db.query('SELECT * FROM inspector_aliases WHERE id = $1 FOR UPDATE', [id]);
        if (!existingRes.rowCount) fail(404, 'Alias inspector tidak ditemukan.');
        const before = existingRes.rows[0];

        if (mappedUserId) {
            const uRes = await db.query('SELECT id, is_active FROM users WHERE id = $1', [mappedUserId]);
            if (!uRes.rowCount || !uRes.rows[0].is_active) {
                fail(400, 'Akun user yang dipilih tidak ditemukan atau tidak aktif.');
            }
        }

        const updRes = await db.query(
            `UPDATE inspector_aliases
             SET mapped_user_id = $1,
                 merged_into_label = $2,
                 notes = $3,
                 updated_by = $4,
                 updated_at = now()
             WHERE id = $5
             RETURNING *`,
            [mappedUserId, mergedIntoLabel, notes, actor.id, id]
        );
        const after = updRes.rows[0];
        await audit(db, actor.id, 'inspector_alias.update', 'inspector_alias', id, before, after);
        await db.query('COMMIT');
        return after;
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        throw error;
    } finally {
        db.release();
    }
}
