import fs from 'fs';
import path from 'path';
import type { PoolClient } from 'pg';
import { UPLOAD_DIR } from '../db';

export const WINDOWS_RESERVED_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

export function sanitizeFolderName(barcode: string): string {
    return barcode
        .replace(/\.\.+/g, '_')
        .replace(/^\.+|\.+$/g, '')
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .trim();
}

export function validateFolderBarcode(
    raw: string
): { valid: true; clean: string } | { valid: false; message: string } {
    const clean = raw.trim();
    if (!clean) {
        return { valid: false, message: 'Folder barcode name is required.' };
    }
    if (clean.length > 100) {
        return {
            valid: false,
            message: 'Barcode exceeds maximum allowed length of 100 characters.',
        };
    }
    if (
        new RegExp('[/\\\\:*?"<>|]').test(clean) ||
        /\.\./.test(clean) ||
        clean.startsWith('.') ||
        clean.endsWith('.')
    ) {
        return {
            valid: false,
            message:
                'Barcode cannot contain prohibited characters (/ \\ : * ? " < > |), "..", or start/end with a dot.',
        };
    }
    if (WINDOWS_RESERVED_NAMES.test(clean)) {
        return {
            valid: false,
            message:
                'Barcode cannot use Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9).',
        };
    }
    return { valid: true, clean };
}

export interface EnsureBarcodeFolderResult {
    created: boolean;
    skipped?: boolean;
    folderId?: number;
    reason?: string;
}

/**
 * Ensure a barcode_folders row and physical upload directory exist for a Part Master entry
 * so SOP inspection videos can be uploaded right away under /videos.
 */
export async function ensureBarcodeFolderForPart(
    db: Pick<PoolClient, 'query'>,
    opts: {
        partNumber: string;
        plant?: string | null;
        partName?: string | null;
        description?: string | null;
        actorId?: number | null;
    }
): Promise<EnsureBarcodeFolderResult> {
    const check = validateFolderBarcode(opts.partNumber || '');
    if (!check.valid) {
        return { created: false, skipped: true, reason: check.message };
    }

    const cleanPlant = opts.plant === 'GIIC' ? 'GIIC' : 'KIIC';
    const cleanBarcode = check.clean;
    const safeDirName = sanitizeFolderName(cleanBarcode);
    if (!safeDirName) {
        return { created: false, skipped: true, reason: 'Nama folder tidak valid.' };
    }

    const physicalPath = path.join(UPLOAD_DIR, cleanPlant, safeDirName);
    const resolvedPlantDir = path.resolve(UPLOAD_DIR, cleanPlant);
    const resolvedFolderPath = path.resolve(physicalPath);
    if (!resolvedFolderPath.startsWith(resolvedPlantDir + path.sep)) {
        return { created: false, skipped: true, reason: 'Path folder di luar batas direktori plant.' };
    }

    const tableCheck = await db.query(
        "SELECT to_regclass(current_schema() || '.barcode_folders') AS tbl"
    );
    if (!tableCheck.rows[0]?.tbl) {
        return { created: false, skipped: true, reason: 'Tabel barcode_folders belum tersedia.' };
    }

    // Case-insensitive match prevents duplicate DB rows on Windows when prod already has
    // a folder with different casing (e.g. 68100b011p vs 68100B011P).
    const existing = await db.query(
        'SELECT id, part_name, description, folder_path FROM barcode_folders WHERE plant = $1 AND lower(barcode) = lower($2) LIMIT 1',
        [cleanPlant, cleanBarcode]
    );

    const partNameClean = opts.partName ? opts.partName.trim().slice(0, 150) : null;
    const descClean = opts.description ? opts.description.trim() : null;

    if (existing.rowCount) {
        const row = existing.rows[0] as {
            id: number;
            part_name: string | null;
            description: string | null;
            folder_path: string | null;
        };
        // Preserve existing folder_path (including legacy prod paths) without creating a duplicate empty dir.
        const existingDir = row.folder_path ? path.resolve(row.folder_path) : resolvedFolderPath;
        if (!fs.existsSync(existingDir)) {
            fs.mkdirSync(existingDir, { recursive: true });
        }
        if ((!row.part_name && partNameClean) || (!row.description && descClean)) {
            await db.query(
                `UPDATE barcode_folders
                 SET part_name = COALESCE(NULLIF(part_name, ''), $1),
                     description = COALESCE(NULLIF(description, ''), $2),
                     updated_at = NOW()
                 WHERE id = $3`,
                [partNameClean, descClean, row.id]
            );
        }
        return { created: false, folderId: row.id };
    }

    if (!fs.existsSync(resolvedFolderPath)) {
        fs.mkdirSync(resolvedFolderPath, { recursive: true });
    }

    const ins = await db.query(
        `INSERT INTO barcode_folders (barcode, plant, part_name, description, folder_path, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (plant, barcode) DO NOTHING
         RETURNING id`,
        [cleanBarcode, cleanPlant, partNameClean, descClean, resolvedFolderPath, opts.actorId || null]
    );
    return { created: Boolean(ins.rowCount), folderId: ins.rows[0]?.id };
}
