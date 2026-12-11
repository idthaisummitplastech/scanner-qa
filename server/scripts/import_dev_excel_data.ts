import ExcelJS from 'exceljs';
import path from 'path';
import { Pool } from 'pg';
import { ensureBarcodeFolderForPart } from '../src/utils/barcodeFolder';
import { buildDefaultUniqueCode } from '../src/irq/masters';

function cellText(cell: ExcelJS.Cell): string {
    const val = cell.value;
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') {
        if ('result' in val && val.result !== undefined && val.result !== null) {
            return String(val.result).trim();
        }
        if ('richText' in val && Array.isArray(val.richText)) {
            return val.richText.map((r) => r.text || '').join('').trim();
        }
        if ('text' in val && val.text !== undefined) {
            return String(val.text).trim();
        }
    }
    return String(val).trim();
}

function makeNgCode(name: string): string {
    const cleaned = name
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50);
    return cleaned || 'NG_OTHER';
}

async function main() {
    const excelDir = process.argv[2];
    if (!excelDir) {
        throw new Error('Usage: tsx server/scripts/import_dev_excel_data.ts <EXCEL_DIR>');
    }
    const partsFile = path.join(excelDir, 'Copy of 02. Convert Pre-paration.xlsx');
    const recordFile = path.join(excelDir, 'Copy of 03. Record IRQ KIIC 2026 Temporary.xlsx');
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
        throw new Error('Set DATABASE_URL environment variable explicitly.');
    }

    const pool = new Pool({ connectionString: dbUrl });
    const db = await pool.connect();

    try {
        console.log('Reading workbooks from:', excelDir);
        const wbParts = new ExcelJS.Workbook();
        await wbParts.xlsx.readFile(partsFile);
        const partsSheet = wbParts.getWorksheet('DATABASE');
        if (!partsSheet) throw new Error('Sheet DATABASE tidak ditemukan pada Convert Pre-paration.xlsx');

        const wbRec = new ExcelJS.Workbook();
        await wbRec.xlsx.readFile(recordFile);
        const ngSheet = wbRec.getWorksheet('DATABASE');
        const sepSheet = wbRec.getWorksheet('01. Seperate Problem');

        await db.query('BEGIN');

        const adminRow = (
            await db.query("SELECT id FROM users WHERE username = 'admin' ORDER BY id ASC LIMIT 1")
        ).rows[0];
        const actorId: number | null = adminRow?.id ?? null;

        // 1. Ensure GIIC baseline working areas exist alongside KIIC & Customer areas
        const giicAreasSeed = [
            ['GIIC_INC', 'GIIC Incoming Floor', 'internal', 'GIIC', 'GIIC', ['INC'], 'mapped', 11],
            ['GIIC_AS1', 'GIIC Assembly 1st Floor', 'internal', 'GIIC', 'GIIC', ['AS1'], 'mapped', 12],
            ['GIIC_AS2', 'GIIC Assy and Bulb 2nd Floor', 'internal', 'GIIC', 'GIIC', ['AS2'], 'mapped', 13],
            ['GIIC_PNT', 'GIIC Painting and Buffing Floor', 'internal', 'GIIC', 'GIIC', ['PNT'], 'mapped', 14],
            ['GIIC_INJ', 'GIIC Injection Floor', 'internal', 'GIIC', 'GIIC', ['INJ'], 'mapped', 15],
            ['GIIC_LGC', 'GIIC Laser Scoring Floor', 'internal', 'GIIC', 'GIIC', ['LGC'], 'mapped', 16],
        ] as const;

        let giicAreasInserted = 0;
        for (const [code, name, areaType, plant, sitePlant, checkAreas, scopeMode, sortOrder] of giicAreasSeed) {
            const exists = await db.query(
                'SELECT id FROM inspection_working_areas WHERE lower(code) = lower($1) OR lower(name) = lower($2) LIMIT 1',
                [code, name]
            );
            if (!exists.rowCount) {
                await db.query(
                    `INSERT INTO inspection_working_areas
                        (code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode, is_active, sort_order)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8)`,
                    [code, name, areaType, plant, sitePlant, [...checkAreas], scopeMode, sortOrder]
                );
                giicAreasInserted++;
            }
        }

        // Load KIIC & Customer area mapping by check_area_code
        const areasRes = await db.query(
            `SELECT id, code, name, area_type, site_plant, source_check_areas
             FROM inspection_working_areas
             WHERE is_active`
        );
        const areaByCheckCode = new Map<string, number[]>();
        let mmkiCustomerAreaId: number | null = null;
        for (const a of areasRes.rows as Array<{
            id: number;
            code: string;
            name: string;
            area_type: string;
            site_plant: string;
            source_check_areas: string[];
        }>) {
            if (a.code.toUpperCase() === 'CUS_MMKI' || a.name.toUpperCase().includes('MMKI')) {
                mmkiCustomerAreaId = a.id;
            }
            if (a.site_plant === 'GIIC') continue; // KIIC excel parts map to KIIC & Customer (e.g. DCT -> PT. Senopati)
            for (const code of a.source_check_areas || []) {
                const key = code.trim().toUpperCase();
                const list = areaByCheckCode.get(key) || [];
                list.push(a.id);
                areaByCheckCode.set(key, list);
            }
        }

        // 2. Import all Part Master rows from Convert Pre-paration -> DATABASE
        const headerRow = partsSheet.getRow(1);
        const hMap = new Map<string, number>();
        headerRow.eachCell((cell, idx) => {
            const key = cellText(cell).toUpperCase();
            if (key) hMap.set(key, idx);
        });

        const col = (name: string) => hMap.get(name) || 0;
        let partsInserted = 0;
        let partsUpdated = 0;
        let areaLinksCreated = 0;
        const distinctPartNumbers = new Map<string, { partName: string; desc: string }>();

        for (let r = 2; r <= partsSheet.rowCount; r++) {
            const row = partsSheet.getRow(r);
            const checkArea = cellText(row.getCell(col('CHECK AREA'))).toUpperCase().slice(0, 50);
            const partNumber = cellText(row.getCell(col('PART NUMBER'))).slice(0, 120);
            if (!checkArea || !partNumber) continue;

            const desc = cellText(row.getCell(col('MATERIAL DESCRIPTION'))).slice(0, 300);
            const model = cellText(row.getCell(col('MODEL'))).slice(0, 200);
            const productType = cellText(row.getCell(col('PRODUCT TYPE'))).slice(0, 100);
            const customer = cellText(row.getCell(col('CUSTOMER'))).slice(0, 150);
            const deliveryBy = cellText(row.getCell(col('DELIVERY BY'))).slice(0, 150);
            const supplierName = cellText(row.getCell(col('SUPPLIER NAME'))).slice(0, 200);
            const supplierNick = cellText(row.getCell(col('SUPPLIER NICK NAME'))).slice(0, 100);
            const rawUc = cellText(row.getCell(col('UNIQUE CODE'))).slice(0, 500);
            const uniqueCode = rawUc || buildDefaultUniqueCode(partNumber, checkArea, desc, model);

            const existing = await db.query(
                'SELECT id FROM part_variants WHERE lower(unique_code) = lower($1) LIMIT 1',
                [uniqueCode]
            );

            let variantId: number;
            if (existing.rowCount) {
                variantId = existing.rows[0].id as number;
                await db.query(
                    `UPDATE part_variants
                     SET part_number=$1, check_area_code=$2, plant='KIIC',
                         material_description=$3, model=$4, product_type=$5,
                         customer=$6, delivery_by=$7, supplier_name=$8, supplier_nick_name=$9,
                         is_active=true, updated_at=now()
                     WHERE id=$10`,
                    [
                        partNumber,
                        checkArea,
                        desc,
                        model,
                        productType,
                        customer,
                        deliveryBy,
                        supplierName,
                        supplierNick,
                        variantId,
                    ]
                );
                partsUpdated++;
            } else {
                const ins = await db.query(
                    `INSERT INTO part_variants (
                        part_number, check_area_code, plant, material_description, model,
                        product_type, customer, delivery_by, supplier_name, supplier_nick_name,
                        unique_code, is_active
                     ) VALUES ($1,$2,'KIIC',$3,$4,$5,$6,$7,$8,$9,$10,true)
                     RETURNING id`,
                    [
                        partNumber,
                        checkArea,
                        desc,
                        model,
                        productType,
                        customer,
                        deliveryBy,
                        supplierName,
                        supplierNick,
                        uniqueCode,
                    ]
                );
                variantId = ins.rows[0].id as number;
                partsInserted++;
            }

            // Link working areas matching check_area_code + Customer MMKI area when customer matches MMKI
            const areaIds = [...(areaByCheckCode.get(checkArea) || [])];
            if (mmkiCustomerAreaId && customer.toUpperCase().includes('MMKI') && !areaIds.includes(mmkiCustomerAreaId)) {
                areaIds.push(mmkiCustomerAreaId);
            }
            for (const areaId of areaIds) {
                const linkRes = await db.query(
                    `INSERT INTO part_variant_areas (part_variant_id, working_area_id)
                     VALUES ($1, $2)
                     ON CONFLICT DO NOTHING`,
                    [variantId, areaId]
                );
                if (linkRes.rowCount) areaLinksCreated++;
            }

            if (!distinctPartNumbers.has(partNumber.toLowerCase())) {
                distinctPartNumbers.set(partNumber.toLowerCase(), {
                    partName: desc || partNumber,
                    desc: [model, customer].filter(Boolean).join(' · '),
                });
            }
        }

        // 3. Ensure barcode_folders (non-destructive, case-insensitive, preserves existing prod/dev videos)
        let foldersCreated = 0;
        let foldersReused = 0;
        let foldersSkipped = 0;
        for (const [pnLower, meta] of distinctPartNumbers.entries()) {
            // Find canonical casing from DB
            const pnRow = await db.query(
                'SELECT part_number FROM part_variants WHERE lower(part_number) = $1 ORDER BY id ASC LIMIT 1',
                [pnLower]
            );
            const canonicalPn = (pnRow.rows[0]?.part_number as string) || pnLower;
            const res = await ensureBarcodeFolderForPart(db, {
                partNumber: canonicalPn,
                plant: 'KIIC',
                partName: meta.partName,
                description: meta.desc,
                actorId,
            });
            if (res.created) foldersCreated++;
            else if (res.skipped) foldersSkipped++;
            else foldersReused++;
        }

        // 4. Import NG Types from Record IRQ -> DATABASE (merging Saging -> Sagging)
        let ngInserted = 0;
        if (ngSheet) {
            for (let r = 2; r <= ngSheet.rowCount; r++) {
                const row = ngSheet.getRow(r);
                let name = cellText(row.getCell(1)).slice(0, 150);
                if (!name) continue;
                if (name.toLowerCase() === 'saging') name = 'Sagging';
                const group = cellText(row.getCell(2)).slice(0, 100) || 'Umum';
                const code = makeNgCode(name);

                const exists = await db.query(
                    'SELECT id FROM ng_types WHERE lower(name) = lower($1) OR upper(code) = upper($2) LIMIT 1',
                    [name, code]
                );
                if (!exists.rowCount) {
                    await db.query(
                        `INSERT INTO ng_types (code, name, ng_group, plant, is_active, sort_order)
                         VALUES ($1, $2, $3, 'ALL', true, 100)`,
                        [code, name, group]
                    );
                    ngInserted++;
                }
            }
        }

        // 5. Build Part -> NG Type groupings from 01. Seperate Problem
        let partNgMapped = 0;
        if (sepSheet) {
            const sepMap = new Map<string, number>();
            sepSheet.getRow(1).eachCell((cell, idx) => {
                const cleanKey = cellText(cell).replace(/\s+/g, ' ').trim().toUpperCase();
                if (cleanKey) sepMap.set(cleanKey, idx);
            });
            const pnCol = sepMap.get('PART NUMBER') || 0;
            const ngCol = sepMap.get('NG TYPE') || 0;

            if (pnCol && ngCol) {
                const ngLookup = new Map<string, number>();
                const ngRows = await db.query('SELECT id, name FROM ng_types WHERE is_active');
                for (const nr of ngRows.rows as Array<{ id: number; name: string }>) {
                    ngLookup.set(nr.name.trim().toLowerCase(), nr.id);
                }

                const partLookup = new Map<string, number[]>();
                const partRows = await db.query('SELECT id, part_number FROM part_variants WHERE is_active');
                for (const pr of partRows.rows as Array<{ id: number; part_number: string }>) {
                    const key = pr.part_number.trim().toLowerCase();
                    const list = partLookup.get(key) || [];
                    list.push(pr.id);
                    partLookup.set(key, list);
                }

                const seenPairs = new Set<string>();
                for (let r = 2; r <= sepSheet.rowCount; r++) {
                    const row = sepSheet.getRow(r);
                    const pn = cellText(row.getCell(pnCol)).toLowerCase();
                    let ngName = cellText(row.getCell(ngCol)).toLowerCase();
                    if (!pn || !ngName) continue;
                    if (ngName === 'saging') ngName = 'sagging';

                    const ngId = ngLookup.get(ngName);
                    const partIds = partLookup.get(pn);
                    if (!ngId || !partIds?.length) continue;

                    for (const pvId of partIds) {
                        const pairKey = `${pvId}:${ngId}`;
                        if (seenPairs.has(pairKey)) continue;
                        seenPairs.add(pairKey);
                        const ins = await db.query(
                            `INSERT INTO part_ng_types (part_variant_id, ng_type_id)
                             VALUES ($1, $2)
                             ON CONFLICT DO NOTHING`,
                            [pvId, ngId]
                        );
                        if (ins.rowCount) partNgMapped++;
                    }
                }
            }
        }

        await db.query('COMMIT');

        const finalCounts = (
            await db.query(`
                SELECT
                    (SELECT count(*)::int FROM part_variants) AS total_part_variants,
                    (SELECT count(DISTINCT lower(part_number))::int FROM part_variants) AS distinct_part_numbers,
                    (SELECT count(*)::int FROM part_variant_areas) AS total_area_links,
                    (SELECT count(*)::int FROM barcode_folders) AS total_video_folders,
                    (SELECT count(*)::int FROM ng_types) AS total_ng_types,
                    (SELECT count(*)::int FROM part_ng_types) AS total_part_ng_mappings,
                    (SELECT count(*)::int FROM inspection_working_areas) AS total_working_areas
            `)
        ).rows[0];

        console.log(
            JSON.stringify(
                {
                    success: true,
                    imported: {
                        giicAreasInserted,
                        partsInserted,
                        partsUpdated,
                        areaLinksCreated,
                        foldersCreated,
                        foldersReused,
                        foldersSkipped,
                        ngInserted,
                        partNgMapped,
                    },
                    database_totals: finalCounts,
                },
                null,
                2
            )
        );
    } catch (err) {
        await db.query('ROLLBACK').catch(() => undefined);
        throw err;
    } finally {
        db.release();
        await pool.end();
    }
}

main().catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
});
