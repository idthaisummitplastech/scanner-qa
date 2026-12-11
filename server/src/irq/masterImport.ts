import ExcelJS from 'exceljs';
import { createHash } from 'crypto';
import jwt from 'jsonwebtoken';
import { pool } from '../db';
import { JWT_SECRET } from '../config';
import type { AccessUser } from '../access/repository';
import { audit, fail, mutation } from '../access/administration';
import { validateXlsxArchive } from '../access/xlsxArchive';
import { buildDefaultUniqueCode, hasSimplificationSchema, normalizePlantFilter, PlantCode } from './masters';
import { ensureBarcodeFolderForPart } from '../utils/barcodeFolder';

export type MasterImportTarget = 'parts' | 'ng_types';

export const masterTemplateVersion = 'qgate-master-v1';

export const partImportColumns = [
    'NO.',
    'CHECK AREA',
    'PART NUMBER',
    'MATERIAL DESCRIPTION',
    'MODEL',
    'PRODUCT TYPE',
    'CUSTOMER',
    'DELIVERY BY',
    'SUPPLIER NAME',
    'SUPPLIER NICK NAME',
    'UNIQUE CODE',
    'BARCODE ALIASES',
] as const;

export const ngTypeImportColumns = ['NG Type', 'NG Group'] as const;

const hash = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function normalizeTarget(raw: unknown): MasterImportTarget {
    if (raw === 'ng_types') return 'ng_types';
    if (raw === 'parts' || raw === undefined || raw === '') return 'parts';
    fail(400, 'Target impor master tidak valid.');
    return 'parts';
}

export async function masterTemplate(target: MasterImportTarget) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'System-QGate';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('DATABASE');
    if (target === 'parts') {
        sheet.addRow([...partImportColumns]);
        sheet.columns = [
            { width: 8 },
            { width: 14 },
            { width: 22 },
            { width: 34 },
            { width: 22 },
            { width: 18 },
            { width: 16 },
            { width: 18 },
            { width: 24 },
            { width: 20 },
            { width: 48 },
            { width: 26 },
        ];
        sheet.addRow([
            1,
            'AS1',
            '68100B011P',
            'PANEL ASSY, INSTRUMENT RHD',
            'MMKI 5H45 24MY',
            'Finished Goods',
            'MMKI',
            'KIIC',
            'PT. Internal KIIC',
            'KIIC',
            '68100B011P (AS1-KIIC) || PANEL ASSY, INSTRUMENT RHD || MMKI 5H45 24MY',
            '68100B011P',
        ]);
    } else {
        sheet.addRow([...ngTypeImportColumns]);
        sheet.columns = [{ width: 28 }, { width: 24 }];
        sheet.addRow(['Dust', 'Appearance']);
        sheet.addRow(['Scratch', 'Appearance']);
    }

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F766E' },
    };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    const instructions = workbook.addWorksheet('Petunjuk');
    instructions.getColumn(1).width = 110;
    const guideLines =
        target === 'parts'
            ? [
                  'Isi sheet DATABASE mulai baris 2. Maksimal 5.000 baris; hanya file .xlsx maksimal 5 MB.',
                  'Kolom wajib: CHECK AREA (mis. AS1, AS2, INJ, PNT, INC, LGC, DCT) dan PART NUMBER.',
                  'Jika UNIQUE CODE dikosongkan, sistem akan menyusunnya otomatis dari PART NUMBER + CHECK AREA + DESCRIPTION + MODEL.',
                  'Jangan memakai formula Excel (=, +, -, @). Tempel data sebagai nilai teks (Paste Values).',
                  'Kolom BARCODE ALIASES opsional; pisahkan beberapa kode barcode dengan tanda koma (,).',
              ]
            : [
                  'Isi sheet DATABASE mulai baris 2. Maksimal 5.000 baris; hanya file .xlsx maksimal 5 MB.',
                  'Kolom wajib: NG Type. Kolom NG Group opsional (default: Umum).',
                  'Jangan memakai formula Excel (=, +, -, @). Tempel data sebagai teks biasa.',
              ];
    for (const line of guideLines) {
        instructions.addRow([line]);
    }

    const meta = workbook.addWorksheet('_Metadata', { state: 'veryHidden' });
    meta.addRow(['version', masterTemplateVersion]);
    meta.addRow(['target', target]);

    return workbook;
}

export interface MasterPreviewRow {
    row: number;
    action: 'create' | 'update' | 'invalid';
    input: Record<string, string>;
    errors: string[];
    warnings: string[];
}

function readSafeCell(row: ExcelJS.Row, colIndex: number, header: string, errors: string[]): string {
    if (colIndex <= 0) return '';
    const cell = row.getCell(colIndex);
    const val = cell.value;
    if (val !== null && val !== undefined && typeof val === 'object' && !(val instanceof Date)) {
        errors.push(`${header}: formula, hyperlink, atau objek tidak didukung.`);
    }
    const text = (cell.text || '').trim();
    if (/^[=+\-@]/.test(text)) {
        errors.push(`${header}: awalan karakter berbahaya tidak diizinkan.`);
    }
    return text;
}

export async function previewMasterImport(
    target: MasterImportTarget,
    buffer: Buffer,
    actor: AccessUser,
    plantRaw?: unknown
) {
    const requestedPlant = normalizePlantFilter(plantRaw);
    const plant: PlantCode = requestedPlant || (actor.plant === 'GIIC' ? 'GIIC' : 'KIIC');
    const hasExt = await hasSimplificationSchema(pool);
    validateXlsxArchive(buffer);
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
        fail(400, 'File Excel tidak dapat dibaca. Gunakan template .xlsx terbaru.');
    }

    const sheet =
        workbook.getWorksheet('DATABASE') ||
        workbook.getWorksheet(target === 'parts' ? 'Parts' : 'NG Types') ||
        workbook.worksheets[0];
    if (!sheet) fail(400, 'Sheet DATABASE tidak ditemukan di file Excel.');
    if (sheet.rowCount > 5001 || sheet.columnCount > 30) {
        fail(400, 'Maksimal 5.000 baris dan 30 kolom.');
    }

    const headers: string[] = [];
    sheet.getRow(1).eachCell((cell, idx) => {
        headers[idx - 1] = (cell.text || '').trim();
    });
    const upperHeaderMap = new Map(headers.map((h, i) => [h.toUpperCase(), i + 1]));

    const warnings: string[] = [];
    const rows: MasterPreviewRow[] = [];

    if (target === 'parts') {
        const areaCol = upperHeaderMap.get('CHECK AREA') || 0;
        const pnCol = upperHeaderMap.get('PART NUMBER') || 0;
        if (!areaCol || !pnCol) {
            fail(400, 'Header wajib CHECK AREA dan PART NUMBER tidak ditemukan di sheet DATABASE.');
        }

        const descCol = upperHeaderMap.get('MATERIAL DESCRIPTION') || 0;
        const modelCol = upperHeaderMap.get('MODEL') || 0;
        const typeCol = upperHeaderMap.get('PRODUCT TYPE') || 0;
        const custCol = upperHeaderMap.get('CUSTOMER') || 0;
        const delivCol = upperHeaderMap.get('DELIVERY BY') || 0;
        const supNameCol = upperHeaderMap.get('SUPPLIER NAME') || 0;
        const supNickCol = upperHeaderMap.get('SUPPLIER NICK NAME') || 0;
        const ucCol = upperHeaderMap.get('UNIQUE CODE') || 0;
        const aliasCol = upperHeaderMap.get('BARCODE ALIASES') || 0;

        for (let rIdx = 2; rIdx <= sheet.rowCount; rIdx++) {
            const row = sheet.getRow(rIdx);
            if (!row.values || !row.hasValues) continue;
            const errors: string[] = [];
            const rowWarn: string[] = [];

            const checkArea = readSafeCell(row, areaCol, 'CHECK AREA', errors).toUpperCase().slice(0, 50);
            const partNumber = readSafeCell(row, pnCol, 'PART NUMBER', errors).slice(0, 120);
            const description = readSafeCell(row, descCol, 'MATERIAL DESCRIPTION', errors).slice(0, 300);
            const model = readSafeCell(row, modelCol, 'MODEL', errors).slice(0, 200);
            const productType = readSafeCell(row, typeCol, 'PRODUCT TYPE', errors).slice(0, 100);
            const customer = readSafeCell(row, custCol, 'CUSTOMER', errors).slice(0, 150);
            const deliveryBy = readSafeCell(row, delivCol, 'DELIVERY BY', errors).slice(0, 150);
            const supplierName = readSafeCell(row, supNameCol, 'SUPPLIER NAME', errors).slice(0, 200);
            const supplierNick = readSafeCell(row, supNickCol, 'SUPPLIER NICK NAME', errors).slice(0, 100);
            const rawUc = readSafeCell(row, ucCol, 'UNIQUE CODE', errors).slice(0, 500);
            const rawAliases = readSafeCell(row, aliasCol, 'BARCODE ALIASES', errors).slice(0, 500);

            if (
                !checkArea &&
                !partNumber &&
                !description &&
                !model &&
                !rawUc &&
                !errors.length
            ) {
                continue;
            }

            if (!checkArea) errors.push('CHECK AREA wajib diisi.');
            if (!partNumber) errors.push('PART NUMBER wajib diisi.');

            const uniqueCode =
                rawUc || (partNumber && checkArea ? buildDefaultUniqueCode(partNumber, checkArea, description, model) : '');

            const plantCol = upperHeaderMap.get('PLANT') || 0;
            const rowPlant = normalizePlantFilter(readSafeCell(row, plantCol, 'PLANT', errors)) || plant;

            const input = {
                check_area_code: checkArea,
                part_number: partNumber,
                material_description: description,
                model,
                product_type: productType,
                customer,
                delivery_by: deliveryBy,
                supplier_name: supplierName,
                supplier_nick_name: supplierNick,
                unique_code: uniqueCode,
                barcode_aliases: rawAliases,
                plant: rowPlant,
            };
            rows.push({ row: rIdx, action: 'create', input, errors, warnings: rowWarn });
        }

        if (!rows.length) fail(400, 'Tidak ada baris data part dalam file Excel.');

        // Check duplicate unique_code and duplicate (check_area, part_number) pairs within file
        const ucCounts = new Map<string, number>();
        const areaPnCounts = new Map<string, number>();
        for (const r of rows) {
            const uc = r.input.unique_code.toLowerCase();
            if (uc) ucCounts.set(uc, (ucCounts.get(uc) || 0) + 1);
            const ap = `${r.input.check_area_code.toLowerCase()}||${r.input.part_number.toLowerCase()}`;
            if (r.input.check_area_code && r.input.part_number) {
                areaPnCounts.set(ap, (areaPnCounts.get(ap) || 0) + 1);
            }
        }
        let dupAreaPnCount = 0;
        for (const r of rows) {
            const uc = r.input.unique_code.toLowerCase();
            if (uc && (ucCounts.get(uc) || 0) > 1) {
                r.errors.push('UNIQUE CODE duplikat di dalam file.');
            }
            const ap = `${r.input.check_area_code.toLowerCase()}||${r.input.part_number.toLowerCase()}`;
            if ((areaPnCounts.get(ap) || 0) > 1 && !r.errors.length) {
                r.warnings.push('Kombinasi Check Area + Part Number muncul lebih dari sekali (dibedakan via Unique Code).');
                dupAreaPnCount++;
            }
        }
        if (dupAreaPnCount > 0) {
            warnings.push(
                `${dupAreaPnCount} baris memiliki kombinasi Check Area + Part Number kembar yang dibedakan melalui Unique Code.`
            );
        }

        const db = await pool.connect();
        try {
            await db.query('BEGIN READ ONLY');
            const existing = await db.query('SELECT lower(unique_code) AS uc FROM part_variants');
            const existingSet = new Set(existing.rows.map((r: { uc: string }) => r.uc));
            for (const r of rows) {
                if (r.errors.length) {
                    r.action = 'invalid';
                } else if (existingSet.has(r.input.unique_code.toLowerCase())) {
                    r.action = 'update';
                } else {
                    r.action = 'create';
                }
            }
            await db.query('ROLLBACK');
        } catch (err) {
            await db.query('ROLLBACK');
            throw err;
        } finally {
            db.release();
        }
    } else {
        const ngCol = upperHeaderMap.get('NG TYPE') || upperHeaderMap.get('NAME') || 0;
        if (!ngCol) {
            fail(400, 'Header wajib NG Type tidak ditemukan di sheet DATABASE.');
        }
        const groupCol = upperHeaderMap.get('NG GROUP') || upperHeaderMap.get('GROUP') || 0;

        for (let rIdx = 2; rIdx <= sheet.rowCount; rIdx++) {
            const row = sheet.getRow(rIdx);
            if (!row.values || !row.hasValues) continue;
            const errors: string[] = [];
            const name = readSafeCell(row, ngCol, 'NG Type', errors).slice(0, 150);
            const group = readSafeCell(row, groupCol, 'NG Group', errors).slice(0, 100) || 'Umum';
            const plantCol = upperHeaderMap.get('PLANT') || 0;
            const rawRowPlant = readSafeCell(row, plantCol, 'PLANT', errors).toUpperCase();
            const ngPlant =
                rawRowPlant === 'KIIC' || rawRowPlant === 'GIIC' || rawRowPlant === 'ALL'
                    ? rawRowPlant
                    : requestedPlant || 'ALL';
            if (!name && !errors.length) continue;
            if (!name) errors.push('NG Type wajib diisi.');
            const code = name
                .toUpperCase()
                .replace(/[^A-Z0-9]+/g, '_')
                .replace(/^_+|_+$/g, '')
                .slice(0, 80);
            if (name && !code) errors.push('NG Type harus memiliki huruf atau angka.');
            rows.push({
                row: rIdx,
                action: 'create',
                input: { name, ng_group: group, code, plant: ngPlant },
                errors,
                warnings: [],
            });
        }

        if (!rows.length) fail(400, 'Tidak ada baris jenis NG dalam file Excel.');

        const nameCounts = new Map<string, number>();
        for (const r of rows) {
            const k = r.input.name.toLowerCase();
            if (k) nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
        }
        for (const r of rows) {
            const k = r.input.name.toLowerCase();
            if (k && (nameCounts.get(k) || 0) > 1) {
                r.errors.push('Nama jenis NG duplikat di dalam file.');
            }
        }

        const db = await pool.connect();
        try {
            await db.query('BEGIN READ ONLY');
            const existing = await db.query('SELECT lower(name) AS n FROM ng_types');
            const existingSet = new Set(existing.rows.map((r: { n: string }) => r.n));
            for (const r of rows) {
                if (r.errors.length) {
                    r.action = 'invalid';
                } else if (existingSet.has(r.input.name.toLowerCase())) {
                    r.action = 'update';
                } else {
                    r.action = 'create';
                }
            }
            await db.query('ROLLBACK');
        } catch (err) {
            await db.query('ROLLBACK');
            throw err;
        } finally {
            db.release();
        }
    }

    const token = jwt.sign(
        {
            stage: 'master-import-preview',
            target,
            plant,
            has_requested_plant: Boolean(requestedPlant),
            actor: actor.id,
            rows: rows.map((r) => ({
                row: r.row,
                input: r.input,
                valid: !r.errors.length,
            })),
        },
        JWT_SECRET,
        { expiresIn: '30m' }
    );

    const summary = {
        total: rows.length,
        create: rows.filter((r) => !r.errors.length && r.action === 'create').length,
        update: rows.filter((r) => !r.errors.length && r.action === 'update').length,
        invalid: rows.filter((r) => r.errors.length > 0).length,
    };

    return { target, plant: hasExt ? plant : requestedPlant || 'KIIC', rows, summary, warnings, preview_token: token };
}

export async function commitMasterImport(actorId: number, body: Record<string, unknown>) {
    if (
        typeof body.operation_id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.operation_id)
    ) {
        fail(400, 'operation_id UUID v4 wajib.');
    }
    if (
        !Array.isArray(body.selected_rows) ||
        !body.selected_rows.length ||
        body.selected_rows.length > 5000 ||
        body.selected_rows.some((r) => !Number.isSafeInteger(r))
    ) {
        fail(400, 'Pilih baris siap yang akan diimpor.');
    }

    const selected = [...new Set(body.selected_rows as number[])].sort((a, b) => a - b);
    let payload: jwt.JwtPayload;
    try {
        const decoded = jwt.verify(String(body.preview_token), JWT_SECRET, { ignoreExpiration: true });
        if (
            typeof decoded === 'string' ||
            decoded.stage !== 'master-import-preview' ||
            decoded.actor !== actorId
        ) {
            throw new Error();
        }
        payload = decoded;
    } catch {
        fail(400, 'Pratinjau kedaluwarsa/tidak valid. Unggah ulang file.');
    }

    const target = normalizeTarget(payload!.target);
    const rows = payload!.rows as {
        row: number;
        input: Record<string, string>;
        valid: boolean;
    }[];
    const chosen = selected.map((rowNum) => rows.find((r) => r.row === rowNum));
    if (chosen.some((r) => !r || !r.valid)) {
        fail(400, 'Hanya baris siap dari pratinjau dapat dipilih.');
    }

    const digest = hash({ target, chosen });
    const operationId = body.operation_id as string;
    const existingOp = (
        await pool.query('SELECT operation_id FROM master_import_operations WHERE operation_id=$1', [
            operationId,
        ])
    ).rowCount;
    if (!existingOp && (!payload!.exp || payload!.exp <= Date.now() / 1000)) {
        fail(400, 'Pratinjau kedaluwarsa. Unggah ulang file.');
    }

    return mutation(actorId, 'master.manage', 'master', async (db) => {
        const receipt = (
            await db.query('SELECT * FROM master_import_operations WHERE operation_id=$1', [operationId])
        ).rows[0];
        if (receipt) {
            if (receipt.actor_user_id !== actorId || receipt.request_hash !== digest) {
                fail(409, 'Identitas operasi sudah dipakai untuk permintaan berbeda.');
            }
            return {
                replayed: true,
                operation_id: operationId,
                target,
                inserted: receipt.inserted_count,
                updated: receipt.updated_count,
                message: 'Operasi impor master ini sudah pernah diselesaikan.',
            };
        }

        const hasExt = await hasSimplificationSchema(db);
        const batchPlant: PlantCode =
            normalizePlantFilter(body.plant) ||
            normalizePlantFilter(payload!.plant) ||
            'KIIC';
        let insertedCount = 0;
        let updatedCount = 0;

        if (target === 'parts') {
            const areaRows = (
                await db.query(
                    `SELECT id, source_check_areas${hasExt ? ', site_plant' : ''} FROM inspection_working_areas`
                )
            ).rows as { id: number; source_check_areas: string[]; site_plant?: PlantCode }[];
            const areaMap = new Map<string, { id: number; site_plant?: PlantCode }[]>();
            for (const a of areaRows) {
                for (const code of a.source_check_areas || []) {
                    const key = code.toUpperCase();
                    const list = areaMap.get(key) || [];
                    list.push({ id: a.id, site_plant: a.site_plant });
                    areaMap.set(key, list);
                }
            }

            for (const item of chosen) {
                const inp = item!.input;
                const rowPlant: PlantCode = normalizePlantFilter(inp.plant) || batchPlant;
                const existing = await db.query(
                    'SELECT id FROM part_variants WHERE lower(unique_code)=lower($1) LIMIT 1',
                    [inp.unique_code]
                );
                let partId: number;
                if (existing.rowCount) {
                    partId = existing.rows[0].id;
                    await db.query(
                        `UPDATE part_variants
                         SET part_number=$1, check_area_code=$2, material_description=$3, model=$4,
                             product_type=$5, customer=$6, delivery_by=$7, supplier_name=$8,
                             supplier_nick_name=$9, manufactured_by=$10, is_active=true, updated_at=now()${
                                 hasExt ? ', plant=$12' : ''
                             }
                         WHERE id=$11`,
                        hasExt
                            ? [
                                  inp.part_number,
                                  inp.check_area_code,
                                  inp.material_description,
                                  inp.model,
                                  inp.product_type,
                                  inp.customer,
                                  inp.delivery_by,
                                  inp.supplier_name,
                                  inp.supplier_nick_name,
                                  inp.delivery_by || inp.supplier_nick_name || inp.supplier_name,
                                  partId,
                                  rowPlant,
                              ]
                            : [
                                  inp.part_number,
                                  inp.check_area_code,
                                  inp.material_description,
                                  inp.model,
                                  inp.product_type,
                                  inp.customer,
                                  inp.delivery_by,
                                  inp.supplier_name,
                                  inp.supplier_nick_name,
                                  inp.delivery_by || inp.supplier_nick_name || inp.supplier_name,
                                  partId,
                              ]
                    );
                    updatedCount++;
                } else {
                    const ins = await db.query(
                        hasExt
                            ? `INSERT INTO part_variants(
                                 part_number, check_area_code, material_description, model, product_type,
                                 customer, delivery_by, supplier_name, supplier_nick_name, manufactured_by, unique_code, plant
                               ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`
                            : `INSERT INTO part_variants(
                                 part_number, check_area_code, material_description, model, product_type,
                                 customer, delivery_by, supplier_name, supplier_nick_name, manufactured_by, unique_code
                               ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
                        hasExt
                            ? [
                                  inp.part_number,
                                  inp.check_area_code,
                                  inp.material_description,
                                  inp.model,
                                  inp.product_type,
                                  inp.customer,
                                  inp.delivery_by,
                                  inp.supplier_name,
                                  inp.supplier_nick_name,
                                  inp.delivery_by || inp.supplier_nick_name || inp.supplier_name,
                                  inp.unique_code,
                                  rowPlant,
                              ]
                            : [
                                  inp.part_number,
                                  inp.check_area_code,
                                  inp.material_description,
                                  inp.model,
                                  inp.product_type,
                                  inp.customer,
                                  inp.delivery_by,
                                  inp.supplier_name,
                                  inp.supplier_nick_name,
                                  inp.delivery_by || inp.supplier_nick_name || inp.supplier_name,
                                  inp.unique_code,
                              ]
                    );
                    partId = ins.rows[0].id;
                    insertedCount++;
                }

                await ensureBarcodeFolderForPart(db, {
                    partNumber: inp.part_number,
                    plant: rowPlant,
                    actorId,
                    partName: inp.material_description || inp.model || inp.part_number,
                    description: inp.material_description || null,
                });

                const candidates = areaMap.get(inp.check_area_code.toUpperCase()) || [];
                const plantFiltered = hasExt
                    ? candidates.filter((a) => !a.site_plant || a.site_plant === rowPlant)
                    : candidates;
                const linkedAreas = (plantFiltered.length ? plantFiltered : candidates).map((a) => a.id);
                for (const areaId of linkedAreas) {
                    await db.query(
                        'INSERT INTO part_variant_areas(part_variant_id, working_area_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
                        [partId, areaId]
                    );
                }

                if (inp.barcode_aliases) {
                    const aliases = inp.barcode_aliases
                        .split(/[;,]/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                    for (const alias of aliases) {
                        const has = await db.query(
                            'SELECT 1 FROM part_barcode_aliases WHERE part_variant_id=$1 AND lower(barcode_value)=lower($2) LIMIT 1',
                            [partId, alias]
                        );
                        if (!has.rowCount) {
                            await db.query(
                                'INSERT INTO part_barcode_aliases(part_variant_id, barcode_value) VALUES($1,$2)',
                                [partId, alias.slice(0, 200)]
                            );
                        }
                    }
                }
            }
        } else {
            for (const item of chosen) {
                const inp = item!.input;
                const ngPlant =
                    inp.plant === 'KIIC' || inp.plant === 'GIIC' || inp.plant === 'ALL'
                        ? inp.plant
                        : 'ALL';
                const existing = await db.query(
                    hasExt
                        ? 'SELECT id, plant FROM ng_types WHERE lower(name)=lower($1) LIMIT 1'
                        : 'SELECT id FROM ng_types WHERE lower(name)=lower($1) LIMIT 1',
                    [inp.name]
                );
                if (existing.rowCount) {
                    if (hasExt) {
                        const curPlant = existing.rows[0].plant || 'ALL';
                        const mergedPlant =
                            curPlant === ngPlant || curPlant === 'ALL'
                                ? curPlant
                                : ngPlant === 'ALL'
                                    ? 'ALL'
                                    : 'ALL';
                        await db.query(
                            'UPDATE ng_types SET ng_group=$1, plant=$2, is_active=true, updated_at=now() WHERE id=$3',
                            [inp.ng_group || 'Umum', mergedPlant, existing.rows[0].id]
                        );
                    } else {
                        await db.query(
                            'UPDATE ng_types SET ng_group=$1, is_active=true, updated_at=now() WHERE id=$2',
                            [inp.ng_group || 'Umum', existing.rows[0].id]
                        );
                    }
                    updatedCount++;
                } else {
                    if (hasExt) {
                        await db.query(
                            'INSERT INTO ng_types(code, name, ng_group, plant) VALUES($1,$2,$3,$4)',
                            [inp.code, inp.name, inp.ng_group || 'Umum', ngPlant]
                        );
                    } else {
                        await db.query(
                            'INSERT INTO ng_types(code, name, ng_group) VALUES($1,$2,$3)',
                            [inp.code, inp.name, inp.ng_group || 'Umum']
                        );
                    }
                    insertedCount++;
                }
            }
        }

        await db.query(
            'INSERT INTO master_import_operations(operation_id, actor_user_id, import_target, request_hash, inserted_count, updated_count) VALUES($1,$2,$3,$4,$5,$6)',
            [operationId, actorId, target, digest, insertedCount, updatedCount]
        );
        const filename =
            typeof body.filename === 'string'
                ? body.filename.replace(/[\r\n]/g, '').slice(0, 255)
                : `${target}.xlsx`;
        await audit(
            db,
            actorId,
            'master.import',
            'master_import',
            operationId,
            null,
            {
                target,
                plant: batchPlant,
                filename,
                inserted: insertedCount,
                updated: updatedCount,
                skipped: rows.length - chosen.length,
            },
            batchPlant
        );

        return {
            replayed: false,
            operation_id: operationId,
            target,
            plant: batchPlant,
            inserted: insertedCount,
            updated: updatedCount,
            message: `Impor master selesai: ${insertedCount} baru, ${updatedCount} diperbarui.`,
        };
    });
}
