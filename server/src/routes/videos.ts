import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import FileType from 'file-type';
import { pool, UPLOAD_DIR } from '../db';
import { requireAdmin } from '../middleware/auth';
import { generateSignedStreamUrl, verifyStreamToken } from '../utils/signedUrl';
import { JWT_SECRET } from '../config';

const router = Router();

// Windows reserved device names blacklist (case-insensitive)
const WINDOWS_RESERVED_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

const ALLOWED_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/x-matroska',
  'video/x-msvideo',
];
const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
];
const ALLOWED_VIDEO_EXTS = ['.mp4', '.webm', '.ogg', '.mov', '.mkv', '.avi'];
const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];

// Sanitizer for barcode string to ensure safe directory name (prevent path traversal)
export function sanitizeFolderName(barcode: string): string {
  return barcode
    .replace(/\.\.+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .trim();
}

// Multer storage engine configured dynamically per barcode folder
const storage = multer.diskStorage({
  destination: (req: Request & { folder_path?: string }, _file, cb) => {
    if (req.folder_path) {
      if (!fs.existsSync(req.folder_path)) {
        fs.mkdirSync(req.folder_path, { recursive: true });
      }
      return cb(null, req.folder_path);
    }
    const folderBarcode = req.body.barcode || req.params.barcode;
    if (!folderBarcode) {
      return cb(new Error('Folder barcode has not been specified.'), '');
    }
    const plant = req.body.plant === 'GIIC' ? 'GIIC' : 'KIIC';
    const safeName = sanitizeFolderName(folderBarcode);
    const targetDir = path.join(UPLOAD_DIR, plant, safeName);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    cb(null, targetDir);
  },
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    const random = Math.round(Math.random() * 1e4);
    const ext = path.extname(file.originalname).toLowerCase();
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    cb(null, `${timestamp}_${random}_${baseName}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    // No hard file count limit; max 2GB per individual file
    fileSize: 2 * 1024 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isVideo = ALLOWED_VIDEO_MIMES.includes(file.mimetype) && ALLOWED_VIDEO_EXTS.includes(ext);
    const isImage = ALLOWED_IMAGE_MIMES.includes(file.mimetype) && ALLOWED_IMAGE_EXTS.includes(ext);

    if (isVideo || isImage) {
      cb(null, true);
    } else {
      cb(new Error(`File type "${file.originalname}" is not supported. Please upload valid video (.mp4, .webm, .mov, .mkv) or image (.jpg, .png, .webp, .gif) files.`));
    }
  },
});


// 1. Get all barcode folders (with video count and total size, optionally filtered by plant)
router.get('/folders', requireAdmin, async (req: Request, res: Response) => {
  try {
    const plantFilter = req.query.plant as string | undefined;
    let query = `
      SELECT 
        f.id,
        f.barcode,
        f.plant,
        f.part_name,
        f.description,
        f.folder_path,
        f.created_at,
        f.updated_at,
        COUNT(v.id)::int AS videos_count,
        COALESCE(SUM(v.file_size), 0)::bigint AS total_size_bytes
      FROM barcode_folders f
      LEFT JOIN folder_videos v ON f.id = v.folder_id
    `;
    const params: unknown[] = [];
    if (plantFilter && (plantFilter === 'KIIC' || plantFilter === 'GIIC')) {
      query += ` WHERE f.plant = $1`;
      params.push(plantFilter);
    }
    query += ` GROUP BY f.id ORDER BY f.created_at DESC`;
    const result = await pool.query(query, params);
    return res.json({ success: true, folders: result.rows });
  } catch (error) {
    console.error('Fetch folders error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve barcode folders list.' });
  }
});

// 2. Get single folder with all its videos/images
router.get('/folders/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const folderResult = await pool.query(
      `SELECT id, barcode, plant, part_name, description, folder_path, created_at, updated_at 
       FROM barcode_folders 
       WHERE id = $1 LIMIT 1`,
      [folderId]
    );

    if (folderResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Barcode folder not found.' });
    }

    const videosResult = await pool.query(
      `SELECT id, folder_id, barcode, filename, original_name, file_size, mime_type, media_type, display_duration_seconds, sort_order, created_at
       FROM folder_videos 
       WHERE folder_id = $1 
       ORDER BY sort_order ASC, id ASC`,
      [folderId]
    );

    const videos = videosResult.rows.map(v => ({
      ...v,
      stream_url: generateSignedStreamUrl(v.id),
    }));

    return res.json({
      success: true,
      folder: folderResult.rows[0],
      videos,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve folder data.' });
  }
});

// 3. Create new barcode folder (CRUD step 1: Masukkan nama folder barcode)
router.post('/folders', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { barcode, part_name, description, plant } = req.body;
    if (!barcode || typeof barcode !== 'string' || barcode.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Folder barcode name is required.' });
    }

    const cleanPlant = plant === 'GIIC' ? 'GIIC' : 'KIIC';
    const cleanBarcode = barcode.trim();
    if (cleanBarcode.length > 100) {
      return res.status(400).json({ success: false, message: 'Barcode exceeds maximum allowed length of 100 characters.' });
    }
    if (part_name && typeof part_name === 'string' && part_name.trim().length > 150) {
      return res.status(400).json({ success: false, message: 'Part name exceeds maximum allowed length of 150 characters.' });
    }
    // Validate barcode characters (avoid directory injection)
    if (
      new RegExp('[/\\\\:*?"<>|]').test(cleanBarcode) ||
      /\.\./.test(cleanBarcode) ||
      cleanBarcode.startsWith('.') ||
      cleanBarcode.endsWith('.')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Barcode cannot contain prohibited characters (/ \\ : * ? " < > |), "..", or start/end with a dot.'
      });
    }

    // Validate Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
    if (WINDOWS_RESERVED_NAMES.test(cleanBarcode)) {
      return res.status(400).json({
        success: false,
        message: 'Barcode cannot use Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9).'
      });
    }

    // Check duplicate per plant
    const check = await pool.query(
      `SELECT id FROM barcode_folders WHERE plant = $1 AND barcode = $2 LIMIT 1`,
      [cleanPlant, cleanBarcode]
    );
    if (check.rows.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Barcode folder '${cleanBarcode}' already exists for Plant ${cleanPlant}.`
      });
    }

    const safeDirName = sanitizeFolderName(cleanBarcode);
    const physicalPath = path.join(UPLOAD_DIR, cleanPlant, safeDirName);
    if (!fs.existsSync(physicalPath)) {
      fs.mkdirSync(physicalPath, { recursive: true });
    }

    const insertResult = await pool.query(
      `INSERT INTO barcode_folders (barcode, plant, part_name, description, folder_path, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, barcode, plant, part_name, description, folder_path, created_at`,
      [cleanBarcode, cleanPlant, part_name?.trim() || null, description?.trim() || null, physicalPath, req.user?.id || null]
    );

    return res.status(201).json({
      success: true,
      message: `Barcode folder '${cleanBarcode}' (${cleanPlant}) successfully created. You can now upload inspection videos or photos.`,
      folder: insertResult.rows[0]
    });
  } catch (error) {
    console.error('Create folder error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create new barcode folder.' });
  }
});

// 4. Update barcode folder details (or rename folder / change plant)
router.put('/folders/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const { barcode, part_name, description, plant } = req.body;

    const existing = await pool.query(`SELECT id, barcode, plant, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder not found.' });
    }

    const oldFolder = existing.rows[0];
    const newBarcode = barcode && barcode.trim() ? barcode.trim() : oldFolder.barcode;
    const newPlant = plant === 'GIIC' ? 'GIIC' : (plant === 'KIIC' ? 'KIIC' : oldFolder.plant);

    if (newBarcode.length > 100) {
      return res.status(400).json({ success: false, message: 'Barcode exceeds maximum allowed length of 100 characters.' });
    }
    if (part_name && typeof part_name === 'string' && part_name.trim().length > 150) {
      return res.status(400).json({ success: false, message: 'Part name exceeds maximum allowed length of 150 characters.' });
    }

    if (
      new RegExp('[/\\\\:*?"<>|]').test(newBarcode) ||
      /\.\./.test(newBarcode) ||
      newBarcode.startsWith('.') ||
      newBarcode.endsWith('.')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Barcode cannot contain prohibited characters (/ \\ : * ? " < > |), "..", or start/end with a dot.'
      });
    }

    // Validate Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
    if (WINDOWS_RESERVED_NAMES.test(newBarcode)) {
      return res.status(400).json({
        success: false,
        message: 'Barcode cannot use Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9).'
      });
    }

    // Check collision if barcode or plant changed
    if (newBarcode !== oldFolder.barcode || newPlant !== oldFolder.plant) {
      const checkCollision = await pool.query(
        `SELECT id FROM barcode_folders WHERE plant = $1 AND barcode = $2 AND id != $3 LIMIT 1`,
        [newPlant, newBarcode, folderId]
      );
      if (checkCollision.rows.length > 0) {
        return res.status(400).json({ success: false, message: `Barcode '${newBarcode}' is already in use at Plant ${newPlant}.` });
      }
    }

    const newSafeName = sanitizeFolderName(newBarcode);
    const newFolderPath = path.join(UPLOAD_DIR, newPlant, newSafeName);

    // Rename/move physical folder on disk if path changed
    if (fs.existsSync(oldFolder.folder_path) && oldFolder.folder_path !== newFolderPath) {
      try {
        const parentDir = path.dirname(newFolderPath);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
        fs.renameSync(oldFolder.folder_path, newFolderPath);
      } catch (renameErr) {
        console.warn('Physical rename/move warning:', renameErr);
      }
    }

    // Update folder_videos barcode column if barcode changed
    if (newBarcode !== oldFolder.barcode) {
      await pool.query(`UPDATE folder_videos SET barcode = $1 WHERE folder_id = $2`, [newBarcode, folderId]);
    }

    const updateResult = await pool.query(
      `UPDATE barcode_folders 
       SET barcode = $1, 
           plant = $2,
           part_name = $3, 
           description = $4, 
           folder_path = $5,
           updated_at = NOW()
       WHERE id = $6
       RETURNING id, barcode, plant, part_name, description, folder_path, updated_at`,
      [newBarcode, newPlant, part_name?.trim() || null, description?.trim() || null, newFolderPath, folderId]
    );

    return res.json({
      success: true,
      message: 'Barcode folder information successfully updated.',
      folder: updateResult.rows[0]
    });
  } catch (error) {
    console.error('Update folder error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update barcode folder.' });
  }
});

// 5. Delete barcode folder (and its physical videos) - ADMIN ONLY
router.delete('/folders/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const existing = await pool.query(`SELECT id, barcode, plant, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder not found.' });
    }

    const folder = existing.rows[0];

    // Delete physically from disk
    if (folder.folder_path && fs.existsSync(folder.folder_path)) {
      const cleanPlant = folder.plant === 'GIIC' ? 'GIIC' : 'KIIC';
      const resolvedFolderPath = path.resolve(folder.folder_path);
      const resolvedPlantDir = path.resolve(UPLOAD_DIR, cleanPlant);

      // Validate that folder_path is strictly inside the plant upload directory
      if (!resolvedFolderPath.startsWith(resolvedPlantDir + path.sep)) {
        console.error(`Security violation: attempted to delete path outside plant upload directory: ${resolvedFolderPath}`);
        return res.status(400).json({
          success: false,
          message: 'Invalid folder path: path is outside allowed directory boundary.'
        });
      }

      try {
        fs.rmSync(resolvedFolderPath, { recursive: true, force: true });
      } catch (rmErr) {
        console.error('Failed to remove physical folder:', rmErr);
      }
    }

    // Delete from DB (CASCADE deletes folder_videos)
    await pool.query(`DELETE FROM barcode_folders WHERE id = $1`, [folderId]);

    return res.json({
      success: true,
      message: `Folder '${folder.barcode}' and all associated media files successfully deleted.`
    });
  } catch (error) {
    console.error('Delete folder error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete barcode folder.' });
  }
});

// 6. Upload videos/images to a barcode folder
router.post('/folders/:id/upload', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const folderResult = await pool.query(`SELECT id, barcode, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (folderResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Target barcode folder not found.' });
    }

    const folder = folderResult.rows[0];
    req.params.barcode = folder.barcode;
    (req as Request & { folder_path?: string }).folder_path = folder.folder_path;

    // Use multer upload middleware - field name 'media' for unified upload
    const uploadMiddleware = upload.array('media');

    uploadMiddleware(req, res, async (err: unknown) => {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({ success: false, message: `Upload error: ${err.message}` });
      } else if (err) {
        const msg = err instanceof Error ? err.message : 'Upload error';
        return res.status(400).json({ success: false, message: msg });
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No media files uploaded.' });
      }

      try {
        // Validate magic bytes with file-type for all saved files
        const validatedFiles: { file: Express.Multer.File; mime: string }[] = [];
        for (const file of files) {
          let detected: FileType.FileTypeResult | undefined;
          try {
            detected = await FileType.fromFile(file.path);
          } catch (ftErr) {
            console.error('Magic byte validation error:', ftErr);
          }

          const isAllowedVideo = detected && ALLOWED_VIDEO_MIMES.includes(detected.mime);
          const isAllowedImage = detected && (ALLOWED_IMAGE_MIMES.includes(detected.mime) || detected.mime.startsWith('image/'));

          if (!detected || (!isAllowedVideo && !isAllowedImage)) {
            // Remove all uploaded files in this batch to prevent orphaned malicious files
            for (const f of files) {
              if (fs.existsSync(f.path)) {
                try { fs.unlinkSync(f.path); } catch { /* ignore unlink error */ }
              }
            }
            return res.status(400).json({
              success: false,
              message: `File content for "${file.originalname}" is invalid or does not match an allowed video/image format.`
            });
          }
          validatedFiles.push({ file, mime: detected.mime });
        }

        // Parse display durations from body: durations is a JSON array or individual fields
        // Client sends display_duration_<filename> for each photo
        let durationsMap: Record<string, number> = {};
        try {
          if (req.body.durations) {
            durationsMap = JSON.parse(req.body.durations);
          }
        } catch {
          // ignore parse errors
        }

        const savedMedia = [];

        const maxOrderRes = await pool.query(
          `SELECT COALESCE(MAX(sort_order), -1) as max_order FROM folder_videos WHERE folder_id = $1`,
          [folder.id]
        );
        let nextSortOrder = parseInt(maxOrderRes.rows[0].max_order, 10) + 1;

        for (const item of validatedFiles) {
          const { file, mime } = item;
          const mediaType = mime.startsWith('image/') ? 'image' : 'video';
          // For images, get custom duration or fallback to default 10s
          const displayDuration = mediaType === 'image'
            ? (Number(durationsMap[file.originalname]) || 10)
            : null;

          const insertRes = await pool.query(
            `INSERT INTO folder_videos (folder_id, barcode, filename, original_name, file_size, mime_type, media_type, display_duration_seconds, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id, folder_id, barcode, filename, original_name, file_size, mime_type, media_type, display_duration_seconds, sort_order, created_at`,
            [folder.id, folder.barcode, file.filename, file.originalname, file.size, mime, mediaType, displayDuration, nextSortOrder++]
          );
          savedMedia.push({
            ...insertRes.rows[0],
            stream_url: generateSignedStreamUrl(insertRes.rows[0].id)
          });
        }

        const videoCount = savedMedia.filter(m => m.media_type === 'video').length;
        const imageCount = savedMedia.filter(m => m.media_type === 'image').length;
        const parts = [];
        if (videoCount > 0) parts.push(`${videoCount} video(s)`);
        if (imageCount > 0) parts.push(`${imageCount} photo(s)`);

        return res.json({
          success: true,
          message: `Successfully uploaded ${parts.join(' and ')} to folder '${folder.barcode}'.`,
          videos: savedMedia
        });
      } catch (innerErr) {
        console.error('Upload processing error:', innerErr);
        return res.status(500).json({ success: false, message: 'Failed to process uploaded files.' });
      }
    });
  } catch (error) {
    console.error('Upload media error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload media to folder.' });
  }
});

// 7. Update display duration for a photo - ADMIN ONLY
router.patch('/videos/:id/duration', requireAdmin, async (req: Request, res: Response) => {
  try {
    const videoId = parseInt(req.params.id, 10);
    const { display_duration_seconds } = req.body;
    const duration = parseInt(display_duration_seconds, 10);
    if (isNaN(duration) || duration < 1) {
      return res.status(400).json({ success: false, message: 'Invalid duration. Must be a positive integer (seconds).' });
    }

    const result = await pool.query(
      `UPDATE folder_videos SET display_duration_seconds = $1 WHERE id = $2 AND media_type = 'image'
       RETURNING id, display_duration_seconds`,
      [duration, videoId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Photo not found or item is not a photo.' });
    }

    return res.json({ success: true, message: `Photo display duration updated to ${duration} seconds.`, item: result.rows[0] });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update display duration.' });
  }
});

// 8. Delete individual video/photo - ADMIN ONLY
router.delete('/videos/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const videoId = parseInt(req.params.id, 10);
    const videoResult = await pool.query(
      `SELECT v.id, v.filename, f.folder_path 
       FROM folder_videos v
       JOIN barcode_folders f ON v.folder_id = f.id
       WHERE v.id = $1`,
      [videoId]
    );

    if (videoResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Media file not found.' });
    }

    const video = videoResult.rows[0];
    const filePath = path.join(video.folder_path, video.filename);

    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.warn('Physical media removal warning:', err);
      }
    }

    await pool.query(`DELETE FROM folder_videos WHERE id = $1`, [videoId]);

    return res.json({ success: true, message: 'Media file successfully deleted.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete media file.' });
  }
});

// 9. Reorder media items in a folder - ADMIN ONLY
router.put('/folders/:id/reorder', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const { order } = req.body; // Array of media IDs in new order

    if (!Array.isArray(order) || order.length === 0) {
      return res.status(400).json({ success: false, message: 'Order array is required.' });
    }

    // Verify folder exists
    const folderCheck = await pool.query(`SELECT id FROM barcode_folders WHERE id = $1`, [folderId]);
    if (folderCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder not found.' });
    }

    // Update sort_order for each item
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < order.length; i++) {
        await client.query(
          `UPDATE folder_videos SET sort_order = $1 WHERE id = $2 AND folder_id = $3`,
          [i, order[i], folderId]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return res.json({ success: true, message: 'Media order updated successfully.' });
  } catch (error) {
    console.error('Reorder error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update media order.' });
  }
});

// 9. Renew stream token before expiry
router.get('/stream/:id/renew', async (req: Request, res: Response) => {
  try {
    const videoId = parseInt(req.params.id, 10);
    if (isNaN(videoId)) {
      return res.status(400).json({ success: false, message: 'Invalid video ID.' });
    }

    const token = req.query.token as string;
    const expires = req.query.expires as string;
    // Allow up to 300s grace period for continuous looping playback renewal
    const isTokenValid = verifyStreamToken(videoId, token, expires, 300);

    let isAdminValid = false;
    const authHeader = req.headers.authorization;
    const authToken = (authHeader && authHeader.startsWith('Bearer '))
      ? authHeader.split(' ')[1]
      : (req.query.auth_token as string);

    if (authToken) {
      try {
        const decoded = jwt.verify(authToken, JWT_SECRET) as { role?: string };
        if (decoded && decoded.role === 'admin') {
          isAdminValid = true;
        }
      } catch { /* invalid auth token */ }
    }

    if (!isTokenValid && !isAdminValid) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: cannot renew invalid or deeply expired stream token.'
      });
    }

    const origIatStr = req.query.orig_iat as string;
    const now = Math.floor(Date.now() / 1000);
    const origIat = origIatStr ? parseInt(origIatStr, 10) : (parseInt(expires, 10) - 3600);

    if (now - origIat > 24 * 3600) {
      return res.status(403).json({
        success: false,
        message: 'Maximum streaming session lifetime exceeded (24 hours). Please re-scan barcode to start a fresh session.'
      });
    }

    const newUrl = generateSignedStreamUrl(videoId, 3600, origIat);
    return res.json({ success: true, stream_url: newUrl });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to renew stream token.' });
  }
});

// 10. Stream video with HTTP 206 Range requests (Instant preview without download)
router.get('/stream/:id', async (req: Request, res: Response) => {
  try {
    const videoId = parseInt(req.params.id, 10);
    if (isNaN(videoId)) {
      return res.status(400).json({ success: false, message: 'Invalid video ID.' });
    }

    // Verify HMAC-signed token or Admin JWT
    const token = req.query.token as string;
    const expires = req.query.expires as string;
    const isTokenValid = verifyStreamToken(videoId, token, expires);

    let isAdminValid = false;
    const authHeader = req.headers.authorization;
    const authToken = (authHeader && authHeader.startsWith('Bearer '))
      ? authHeader.split(' ')[1]
      : (req.query.auth_token as string);

    if (authToken) {
      try {
        const decoded = jwt.verify(authToken, JWT_SECRET) as { role?: string };
        if (decoded && decoded.role === 'admin') {
          isAdminValid = true;
        }
      } catch { /* invalid auth token */ }
    }

    if (!isTokenValid && !isAdminValid) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: streaming requires a valid signed token or administrator session.'
      });
    }
    const result = await pool.query(
      `SELECT v.filename, v.mime_type, v.file_size, v.media_type, f.folder_path
       FROM folder_videos v
       JOIN barcode_folders f ON v.folder_id = f.id
       WHERE v.id = $1`,
      [videoId]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Media file not found in database');
    }

    const { filename, mime_type, folder_path, media_type } = result.rows[0];
    const filePath = path.join(folder_path, filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).send('Physical media file missing on server');
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;

    // For images: serve directly without range requests
    if (media_type === 'image') {
      res.setHeader('Content-Type', mime_type || 'image/jpeg');
      res.setHeader('Content-Length', fileSize);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return fs.createReadStream(filePath).pipe(res);
    }

    // For videos: serve with HTTP 206 Range requests
    const range = req.headers.range;

    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        return res.end();
      }

      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;

      if (isNaN(start) || isNaN(end) || start >= fileSize || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        return res.end();
      }

      const chunkSize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      file.on('error', (streamErr) => {
        console.error('File stream error:', streamErr);
        if (!res.headersSent) {
          res.status(500).send('Streaming error');
        } else {
          res.destroy();
        }
      });

      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime_type || 'video/mp4',
      };

      res.writeHead(206, head);
      file.pipe(res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': mime_type || 'video/mp4',
        'Accept-Ranges': 'bytes',
      };
      res.writeHead(200, head);
      const file = fs.createReadStream(filePath);
      file.on('error', (streamErr) => {
        console.error('File stream error:', streamErr);
        if (!res.headersSent) {
          res.status(500).send('Streaming error');
        } else {
          res.destroy();
        }
      });
      file.pipe(res);
    }
  } catch (error) {
    console.error('Media stream error:', error);
    return res.status(500).send('Internal server streaming error');
  }
});

export default router;
