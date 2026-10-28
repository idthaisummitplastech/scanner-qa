const fs = require('fs');
const path = require('path');

/**
 * Scan Uploads Script (Read-Only)
 * Recursively scans upload directory and lists all files whose extension is NOT a valid video/image.
 *
 * Usage:
 *   node server/scripts/scan_uploads.js [optional_path]
 */

const ALLOWED_EXTENSIONS = new Set([
  // Videos
  '.mp4',
  '.webm',
  '.ogg',
  '.mov',
  '.mkv',
  '.avi',
  // Images
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
]);

function walkDir(dir, baseDir, results = []) {
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(fullPath, baseDir, results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      const stats = fs.statSync(fullPath);
      results.push({
        path: fullPath,
        relativePath: path.relative(baseDir, fullPath).replace(/\\/g, '/'),
        sizeBytes: stats.size,
        extension: ext,
        isMedia: ALLOWED_EXTENSIONS.has(ext),
      });
    }
  }
  return results;
}

function scanUploads(targetDir) {
  const uploadPath = targetDir
    ? path.resolve(targetDir)
    : path.resolve(__dirname, '../uploads');

  console.log(`=======================================================`);
  console.log(` SYSTEM-QGATE: READ-ONLY UPLOAD DIRECTORY SCANNER`);
  console.log(` Target Directory: ${uploadPath}`);
  console.log(`=======================================================\n`);

  if (!fs.existsSync(uploadPath)) {
    console.log(`[!] Upload directory does not exist: ${uploadPath}`);
    return { totalFiles: 0, mediaFiles: 0, nonMediaFiles: [] };
  }

  const allFiles = walkDir(uploadPath, uploadPath);
  const nonMedia = allFiles.filter((f) => !f.isMedia);
  const mediaCount = allFiles.length - nonMedia.length;

  console.log(`[+] Total Files Scanned : ${allFiles.length}`);
  console.log(`[+] Valid Media Files   : ${mediaCount}`);
  console.log(`[!] Non-Media / Unknown : ${nonMedia.length}\n`);

  if (nonMedia.length > 0) {
    console.log(`-------------------------------------------------------`);
    console.log(`NON-MEDIA / SUSPICIOUS FILES FOUND:`);
    console.log(`-------------------------------------------------------`);
    nonMedia.forEach((f, idx) => {
      console.log(
        `${(idx + 1).toString().padStart(3)}. ${f.relativePath} | Ext: '${f.extension}' | Size: ${f.sizeBytes} bytes`
      );
    });
    console.log(`-------------------------------------------------------`);
  } else {
    console.log(`[OK] All files in the upload directory have valid media extensions.`);
  }

  return {
    totalFiles: allFiles.length,
    mediaFiles: mediaCount,
    nonMediaFiles: nonMedia,
  };
}

if (require.main === module) {
  const customDir = process.argv[2];
  scanUploads(customDir);
}

module.exports = { scanUploads, ALLOWED_EXTENSIONS };
