import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { pool, UPLOAD_DIR } from '../db';
import { requireAuth, requireAdmin } from '../middleware/auth';

const router = Router();

// Sanitizer for barcode string to ensure safe directory name (prevent path traversal)
export function sanitizeFolderName(barcode: string): string {
  return barcode.replace(/[^a-zA-Z0-9_\-\.]/g, '_').trim();
}

// Multer storage engine configured dynamically per barcode folder
const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const folderBarcode = req.body.barcode || req.params.barcode;
    if (!folderBarcode) {
      return cb(new Error('Barcode folder belum ditentukan.'), '');
    }
    const safeName = sanitizeFolderName(folderBarcode);
    const targetDir = path.join(UPLOAD_DIR, safeName);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    cb(null, targetDir);
  },
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    const random = Math.round(Math.random() * 1e4);
    const ext = path.extname(file.originalname).toLowerCase();
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_\-]/g, '_');
    cb(null, `${timestamp}_${random}_${baseName}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    // No hard file count limit; max 2GB per individual video chunk
    fileSize: 2 * 1024 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowedMime = [
      'video/mp4',
      'video/webm',
      'video/ogg',
      'video/quicktime',
      'video/x-matroska',
      'video/x-msvideo',
    ];
    const allowedExt = ['.mp4', '.webm', '.ogg', '.mov', '.mkv', '.avi'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedMime.includes(file.mimetype) || allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Tipe file ${file.originalname} tidak didukung. Harap upload file video (.mp4, .webm, .mov, .mkv).`));
    }
  },
});

// 1. Get all barcode folders (with video count and total size)
router.get('/folders', requireAuth, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT 
        f.id,
        f.barcode,
        f.part_name,
        f.description,
        f.created_at,
        f.updated_at,
        COUNT(v.id)::int AS videos_count,
        COALESCE(SUM(v.file_size), 0)::bigint AS total_size_bytes
      FROM barcode_folders f
      LEFT JOIN folder_videos v ON f.id = v.folder_id
      GROUP BY f.id
      ORDER BY f.created_at DESC
    `);
    return res.json({ success: true, folders: result.rows });
  } catch (error) {
    console.error('Fetch folders error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengambil daftar folder barcode.' });
  }
});

// 2. Get single folder with all its videos
router.get('/folders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const folderResult = await pool.query(
      `SELECT id, barcode, part_name, description, created_at, updated_at 
       FROM barcode_folders 
       WHERE id = $1 LIMIT 1`,
      [folderId]
    );

    if (folderResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder barcode tidak ditemukan.' });
    }

    const videosResult = await pool.query(
      `SELECT id, folder_id, barcode, filename, original_name, file_size, mime_type, created_at
       FROM folder_videos 
       WHERE folder_id = $1 
       ORDER BY id ASC`,
      [folderId]
    );

    const videos = videosResult.rows.map(v => ({
      ...v,
      stream_url: `/api/videos/stream/${v.id}`,
    }));

    return res.json({
      success: true,
      folder: folderResult.rows[0],
      videos,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal mengambil data folder.' });
  }
});

// 3. Create new barcode folder (CRUD step 1: Masukkan nama folder barcode)
router.post('/folders', requireAuth, async (req: Request, res: Response) => {
  try {
    const { barcode, part_name, description } = req.body;
    if (!barcode || typeof barcode !== 'string' || barcode.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Nama barcode folder wajib diisi.' });
    }

    const cleanBarcode = barcode.trim();
    // Validate barcode characters (avoid directory injection)
    if (/[\/\\:\*\?"<>\|]/.test(cleanBarcode)) {
      return res.status(400).json({
        success: false,
        message: 'Nama barcode tidak boleh mengandung karakter terlarang (/ \\ : * ? " < > |).'
      });
    }

    // Check duplicate
    const check = await pool.query(`SELECT id FROM barcode_folders WHERE barcode = $1 LIMIT 1`, [cleanBarcode]);
    if (check.rows.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Folder dengan barcode '${cleanBarcode}' sudah ada. Silakan gunakan barcode lain atau tambahkan video ke folder yang sudah ada.`
      });
    }

    const safeDirName = sanitizeFolderName(cleanBarcode);
    const physicalPath = path.join(UPLOAD_DIR, safeDirName);
    if (!fs.existsSync(physicalPath)) {
      fs.mkdirSync(physicalPath, { recursive: true });
    }

    const insertResult = await pool.query(
      `INSERT INTO barcode_folders (barcode, part_name, description, folder_path, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, barcode, part_name, description, created_at`,
      [cleanBarcode, part_name?.trim() || null, description?.trim() || null, physicalPath, req.user?.id || null]
    );

    return res.status(201).json({
      success: true,
      message: `Folder barcode '${cleanBarcode}' berhasil dibuat. Sekarang Anda dapat mengunggah video inspeksi.`,
      folder: insertResult.rows[0]
    });
  } catch (error) {
    console.error('Create folder error:', error);
    return res.status(500).json({ success: false, message: 'Gagal membuat folder barcode baru.' });
  }
});

// 4. Update barcode folder details (or rename folder)
router.put('/folders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const { barcode, part_name, description } = req.body;

    const existing = await pool.query(`SELECT id, barcode, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder tidak ditemukan.' });
    }

    const oldFolder = existing.rows[0];
    let newBarcode = oldFolder.barcode;
    let newFolderPath = oldFolder.folder_path;

    if (barcode && barcode.trim() !== oldFolder.barcode) {
      newBarcode = barcode.trim();
      if (/[\/\\:\*\?"<>\|]/.test(newBarcode)) {
        return res.status(400).json({ success: false, message: 'Nama barcode mengandung karakter terlarang.' });
      }

      // Check collision
      const checkCollision = await pool.query(
        `SELECT id FROM barcode_folders WHERE barcode = $1 AND id != $2 LIMIT 1`,
        [newBarcode, folderId]
      );
      if (checkCollision.rows.length > 0) {
        return res.status(400).json({ success: false, message: `Barcode '${newBarcode}' sudah digunakan di folder lain.` });
      }

      const newSafeName = sanitizeFolderName(newBarcode);
      newFolderPath = path.join(UPLOAD_DIR, newSafeName);

      // Rename physical folder on disk if it exists
      if (fs.existsSync(oldFolder.folder_path) && oldFolder.folder_path !== newFolderPath) {
        try {
          fs.renameSync(oldFolder.folder_path, newFolderPath);
        } catch (renameErr) {
          console.warn('Physical rename warning:', renameErr);
        }
      }

      // Update folder_videos barcode column
      await pool.query(`UPDATE folder_videos SET barcode = $1 WHERE folder_id = $2`, [newBarcode, folderId]);
    }

    const updateResult = await pool.query(
      `UPDATE barcode_folders 
       SET barcode = $1, part_name = $2, description = $3, folder_path = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING id, barcode, part_name, description, updated_at`,
      [newBarcode, part_name?.trim() || null, description?.trim() || null, newFolderPath, folderId]
    );

    return res.json({
      success: true,
      message: 'Informasi folder barcode berhasil diperbarui.',
      folder: updateResult.rows[0]
    });
  } catch (error) {
    console.error('Update folder error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui folder barcode.' });
  }
});

// 5. Delete barcode folder (and its physical videos) - ADMIN ONLY
router.delete('/folders/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const existing = await pool.query(`SELECT id, barcode, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder tidak ditemukan.' });
    }

    const folder = existing.rows[0];

    // Delete physically from disk
    if (fs.existsSync(folder.folder_path)) {
      try {
        fs.rmSync(folder.folder_path, { recursive: true, force: true });
      } catch (rmErr) {
        console.error('Failed to remove physical folder:', rmErr);
      }
    }

    // Delete from DB (CASCADE deletes folder_videos)
    await pool.query(`DELETE FROM barcode_folders WHERE id = $1`, [folderId]);

    return res.json({
      success: true,
      message: `Folder '${folder.barcode}' dan seluruh videonya berhasil dihapus.`
    });
  } catch (error) {
    console.error('Delete folder error:', error);
    return res.status(500).json({ success: false, message: 'Gagal menghapus folder barcode.' });
  }
});

// 6. Upload videos to a barcode folder (no limit on number of files)
router.post('/folders/:id/upload', requireAuth, async (req: Request, res: Response) => {
  try {
    const folderId = parseInt(req.params.id, 10);
    const folderResult = await pool.query(`SELECT id, barcode, folder_path FROM barcode_folders WHERE id = $1`, [folderId]);
    if (folderResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Folder barcode tujuan tidak ditemukan.' });
    }

    const folder = folderResult.rows[0];
    req.params.barcode = folder.barcode;

    // Use multer upload middleware
    const uploadMiddleware = upload.array('videos');

    uploadMiddleware(req, res, async (err: any) => {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({ success: false, message: `Upload error: ${err.message}` });
      } else if (err) {
        return res.status(400).json({ success: false, message: err.message });
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'Tidak ada file video yang diunggah.' });
      }

      const savedVideos = [];

      for (const file of files) {
        const insertRes = await pool.query(
          `INSERT INTO folder_videos (folder_id, barcode, filename, original_name, file_size, mime_type)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, folder_id, barcode, filename, original_name, file_size, mime_type, created_at`,
          [folder.id, folder.barcode, file.filename, file.originalname, file.size, file.mimetype]
        );
        savedVideos.push({
          ...insertRes.rows[0],
          stream_url: `/api/videos/stream/${insertRes.rows[0].id}`
        });
      }

      return res.json({
        success: true,
        message: `Berhasil mengunggah ${savedVideos.length} video ke folder '${folder.barcode}'.`,
        videos: savedVideos
      });
    });
  } catch (error) {
    console.error('Upload videos error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengunggah video ke folder.' });
  }
});

// 7. Delete individual video - ADMIN ONLY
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
      return res.status(404).json({ success: false, message: 'Video tidak ditemukan.' });
    }

    const video = videoResult.rows[0];
    const filePath = path.join(video.folder_path, video.filename);

    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.warn('Physical video removal warning:', err);
      }
    }

    await pool.query(`DELETE FROM folder_videos WHERE id = $1`, [videoId]);

    return res.json({ success: true, message: 'Video berhasil dihapus.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Gagal menghapus video.' });
  }
});

// 8. Stream video with HTTP 206 Range requests (Instant preview without download)
router.get('/stream/:id', async (req: Request, res: Response) => {
  try {
    const videoId = parseInt(req.params.id, 10);
    const result = await pool.query(
      `SELECT v.filename, v.mime_type, v.file_size, f.folder_path
       FROM folder_videos v
       JOIN barcode_folders f ON v.folder_id = f.id
       WHERE v.id = $1`,
      [videoId]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Video not found in database');
    }

    const { filename, mime_type, folder_path } = result.rows[0];
    const videoPath = path.join(folder_path, filename);

    if (!fs.existsSync(videoPath)) {
      return res.status(404).send('Physical video file missing on server');
    }

    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;

      const file = fs.createReadStream(videoPath, { start, end });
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
      fs.createReadStream(videoPath).pipe(res);
    }
  } catch (error) {
    console.error('Video stream error:', error);
    return res.status(500).send('Internal server streaming error');
  }
});

export default router;
