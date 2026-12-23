import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { stationLimiter } from '../middleware/rateLimit';

const router = Router();
const SAFE_APK_NAME_RE = /^[a-zA-Z0-9._-]+\.apk$/;

export interface ApkReleaseInfo {
  filename: string;
  versionName: string;
  versionCode: number;
  sizeBytes: number;
  sha256: string;
  releasedAt: string;
  notes: string;
  downloadPath: string;
}

interface ReleaseSidecar {
  filename?: unknown;
  versionName?: unknown;
  versionCode?: unknown;
  notes?: unknown;
}

const DEFAULT_SERVER_APK_DIR = path.resolve(__dirname, '../../apk-releases');

export function getApkReleaseDir(): string {
  const configured = process.env.APK_RELEASE_DIR?.trim();
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }
  return DEFAULT_SERVER_APK_DIR;
}

function parseVersionFromFilename(filename: string): string {
  const match = filename.match(/v?(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?)/);
  return match ? match[1] : '1.0.0';
}

const apkSha256Cache = new Map<string, { mtimeMs: number; size: number; sha256: string }>();

function computeFileSha256(filePath: string, stat?: fs.Stats): string {
  const st = stat || fs.statSync(filePath);
  const cached = apkSha256Cache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.sha256;
  }
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  const digest = hash.digest('hex');
  if (apkSha256Cache.size > 32) apkSha256Cache.clear();
  apkSha256Cache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, sha256: digest });
  return digest;
}

export function resolveSafeApkPath(releaseDir: string, requestedName?: string): {
  filePath: string;
  filename: string;
} | null {
  if (!fs.existsSync(releaseDir)) {
    return null;
  }

  let realDir: string;
  try {
    realDir = fs.realpathSync(releaseDir);
  } catch {
    return null;
  }

  let targetName = requestedName?.trim();

  if (targetName) {
    if (!SAFE_APK_NAME_RE.test(targetName) || path.basename(targetName) !== targetName) {
      return null;
    }
  } else {
    const info = findLatestApkRelease(releaseDir);
    if (!info) return null;
    targetName = info.filename;
  }

  const candidate = path.resolve(realDir, targetName);
  if (!candidate.startsWith(realDir + path.sep)) {
    return null;
  }

  try {
    const realFile = fs.realpathSync(candidate);
    if (!realFile.startsWith(realDir + path.sep)) {
      return null;
    }
    const stat = fs.statSync(realFile);
    if (!stat.isFile()) {
      return null;
    }
    return { filePath: realFile, filename: targetName };
  } catch {
    return null;
  }
}

export function findLatestApkRelease(releaseDir: string = getApkReleaseDir()): ApkReleaseInfo | null {
  if (!fs.existsSync(releaseDir)) {
    return null;
  }

  let sidecar: ReleaseSidecar = {};
  const sidecarPath = path.join(releaseDir, 'release.json');
  if (fs.existsSync(sidecarPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        sidecar = parsed as ReleaseSidecar;
      }
    } catch {
      sidecar = {};
    }
  }

  let selectedFile: { name: string; fullPath: string; stat: fs.Stats } | null = null;

  if (
    typeof sidecar.filename === 'string' &&
    SAFE_APK_NAME_RE.test(sidecar.filename.trim())
  ) {
    const safeName = sidecar.filename.trim();
    const resolved = resolveSafeApkPath(releaseDir, safeName);
    if (resolved) {
      selectedFile = {
        name: resolved.filename,
        fullPath: resolved.filePath,
        stat: fs.statSync(resolved.filePath),
      };
    }
  }

  if (!selectedFile) {
    const entries = fs.readdirSync(releaseDir, { withFileTypes: true });
    const apks = entries
      .filter((entry) => entry.isFile() && SAFE_APK_NAME_RE.test(entry.name))
      .map((entry) => {
        const resolved = resolveSafeApkPath(releaseDir, entry.name);
        if (!resolved) return null;
        return {
          name: resolved.filename,
          fullPath: resolved.filePath,
          stat: fs.statSync(resolved.filePath),
        };
      })
      .filter((item): item is { name: string; fullPath: string; stat: fs.Stats } => item !== null)
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

    selectedFile = apks[0] || null;
  }

  if (!selectedFile) {
    return null;
  }

  const versionName =
    typeof sidecar.versionName === 'string' && sidecar.versionName.trim()
      ? sidecar.versionName.trim()
      : parseVersionFromFilename(selectedFile.name);
  const versionCode =
    typeof sidecar.versionCode === 'number' && Number.isInteger(sidecar.versionCode) && sidecar.versionCode > 0
      ? sidecar.versionCode
      : 1;
  const notes =
    typeof sidecar.notes === 'string' && sidecar.notes.trim()
      ? sidecar.notes.trim()
      : 'Rilis aplikasi Android System-QGate (instalasi langsung tanpa Play Store).';

  return {
    filename: selectedFile.name,
    versionName,
    versionCode,
    sizeBytes: selectedFile.stat.size,
    sha256: computeFileSha256(selectedFile.fullPath, selectedFile.stat),
    releasedAt: selectedFile.stat.mtime.toISOString(),
    notes,
    downloadPath: '/api/app-release/apk',
  };
}

export function isSafeOriginForQr(candidateOrigin: string, req: Request): boolean {
  try {
    const parsed = new URL(candidateOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    const requestHost = req.get('host');
    if (requestHost && parsed.host === requestHost) {
      return true;
    }
    const envOrigins = (process.env.CORS_ORIGIN || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    return envOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

router.get('/latest', stationLimiter, (_req: Request, res: Response) => {
  try {
    const release = findLatestApkRelease();
    return res.json({
      success: true,
      available: Boolean(release),
      release,
    });
  } catch (error) {
    console.error('APK latest metadata error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memeriksa metadata rilis APK.',
    });
  }
});

router.get('/apk', stationLimiter, (req: Request, res: Response) => {
  try {
    const requestedFile = typeof req.query.file === 'string' ? req.query.file : undefined;
    if (requestedFile !== undefined && (!SAFE_APK_NAME_RE.test(requestedFile) || path.basename(requestedFile) !== requestedFile)) {
      return res.status(400).json({
        success: false,
        message: 'Nama file APK tidak valid.',
      });
    }

    const resolved = resolveSafeApkPath(getApkReleaseDir(), requestedFile);
    if (!resolved) {
      return res.status(404).json({
        success: false,
        message: 'File APK rilis belum tersedia di server.',
      });
    }

    const stat = fs.statSync(resolved.filePath);
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${resolved.filename}"`);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const stream = fs.createReadStream(resolved.filePath);
    stream.on('error', (err) => {
      console.error('APK download stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'Gagal membaca file APK.' });
      } else {
        res.destroy();
      }
    });
    return stream.pipe(res);
  } catch (error) {
    console.error('APK download error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengunduh file APK.',
    });
  }
});

router.get('/qr', stationLimiter, async (req: Request, res: Response) => {
  try {
    const rawOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
    const fallbackHost = req.get('host') || 'localhost:3010';
    const fallbackOrigin = `${req.protocol === 'https' ? 'https' : 'http'}://${fallbackHost}`;
    const targetOrigin = rawOrigin || fallbackOrigin;

    if (!isSafeOriginForQr(targetOrigin, req)) {
      return res.status(400).json({
        success: false,
        message: 'Origin untuk QR download tidak diizinkan.',
      });
    }

    const release = findLatestApkRelease();
    const versionSuffix = release ? `?v=${release.versionCode}&h=${release.sha256.slice(0, 8)}` : '';
    const downloadUrl = `${targetOrigin.replace(/\/+$/, '')}/api/app-release/apk${versionSuffix}`;
    const svg = await QRCode.toString(downloadUrl, {
      type: 'svg',
      margin: 1,
      width: 256,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(svg);
  } catch (error) {
    console.error('APK QR generation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal membuat QR Code unduhan APK.',
    });
  }
});

export default router;
