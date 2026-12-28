import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { isSystemSuperAdmin } from '../irq/validation';

const router = Router();
router.use(requireAuth, requirePermission('sop.view', 'sop.guide'));
router.use(async (req, res, next) => {
    try {
        const isSuper = await isSystemSuperAdmin(req.user!.role_id, pool);
        if (!isSuper) {
            return res.status(403).json({
                success: false,
                message: 'Halaman dan unduhan SOP hanya tersedia untuk Super Admin.',
            });
        }
        return next();
    } catch {
        return res.status(503).json({ success: false, message: 'Gagal memverifikasi akses Super Admin.' });
    }
});

interface SopDocEntry {
    id: string;
    title: string;
    subtitle: string;
    audience: string;
    category: 'pengguna' | 'operasional' | 'teknis';
    mdRelPath: string;
    pdfRelPath?: string;
    pptxRelPath?: string;
}

const DOCS_ROOT = path.resolve(__dirname, '../../../docs');

const SOP_CATALOG: SopDocEntry[] = [
    {
        id: 'sop-pengguna',
        title: 'SOP Pengguna System-QGate (Web & APK Android)',
        subtitle:
            'Panduan lengkap langkah demi langkah untuk Operator, Leader, Supervisor, Admin QC, GM, dan Super Admin — mencakup Scan QGate/Area, Input Inspeksi & Foto Detail NG, Mode Offline, Trouble Registration, Dashboard Repeat NG, Data Master, dan Cetak Barcode.',
        audience: 'Semua Pengguna (Operator, Leader, Supervisor, Admin QC, GM, Super Admin)',
        category: 'pengguna',
        mdRelPath: 'qa/SOP-Pengguna-System-QGate.md',
        pdfRelPath: 'qa/SOP-Pengguna-System-QGate.pdf',
    },
    {
        id: 'prd-flow-database',
        title: 'PRD, System Flow & Database Architecture (PDF & PowerPoint)',
        subtitle:
            'Presentasi lengkap 14 slide berisi Product Requirements Document (PRD), Arsitektur Sistem, User Flow lintas peran, Q-Gate Chain Analytics, Data Flow & State Machine, serta ERD lengkap 51 tabel PostgreSQL (86 FK, 164 Indexes).',
        audience: 'Manajemen, GM, Supervisor, Admin QC, Tim IT & Super Admin',
        category: 'teknis',
        mdRelPath: 'prd-system-qgate.md',
        pdfRelPath: 'System-QGate-PRD-Flow-Database.pdf',
        pptxRelPath: 'System-QGate-PRD-Flow-Database.pptx',
    },
    {
        id: 'flow-database-spec',
        title: 'Spesifikasi Alur Sistem, State Machine & ERD Database (51 Tabel)',
        subtitle:
            'Dokumentasi teknis mendalam: alur operasional, alur data, 3 state machine, peta 5 domain database, daftar index concurrency, dan kontrak API utama.',
        audience: 'Tim IT, Developer, Admin QC & Super Admin',
        category: 'teknis',
        mdRelPath: 'flow-database-system-qgate.md',
        pdfRelPath: 'System-QGate-PRD-Flow-Database.pdf',
        pptxRelPath: 'System-QGate-PRD-Flow-Database.pptx',
    },
    {
        id: 'sop-operasional-prod',
        title: 'SOP Operasional & Rilis Production System-QGate',
        subtitle:
            'Prosedur operasional server PM2, pemeliharaan folder video, backup database, rilis Production, dan penanganan insiden.',
        audience: 'Admin IT, Supervisor, Super Admin',
        category: 'operasional',
        mdRelPath: 'qa/SOP-Operasional-dan-Rilis-Production-System-QGate.md',
        pdfRelPath: 'qa/SOP-Operasional-dan-Rilis-Production-System-QGate.pdf',
    },
    {
        id: 'sop-qa-uat',
        title: 'SOP QA & Panduan Pengujian (UAT) System-QGate',
        subtitle:
            'Daftar skenario pengujian kualitas sistem, checklist UAT per role, dan verifikasi lintas perangkat Web & Honeywell EDA52.',
        audience: 'Tim QA, Admin QC, Super Admin',
        category: 'operasional',
        mdRelPath: 'qa/SOP-QA-dan-Pengujian-System-QGate.md',
        pdfRelPath: 'qa/SOP-QA-dan-Pengujian-System-QGate.pdf',
    },
];

function resolveDocFile(relPath: string): string | null {
    const abs = path.resolve(DOCS_ROOT, relPath);
    if (!abs.startsWith(DOCS_ROOT + path.sep)) return null;
    return fs.existsSync(abs) ? abs : null;
}

router.get('/list', (_req: Request, res: Response) => {
    const items = SOP_CATALOG.map((doc) => {
        const mdAbs = resolveDocFile(doc.mdRelPath);
        const pdfAbs = doc.pdfRelPath ? resolveDocFile(doc.pdfRelPath) : null;
        const pptxAbs = doc.pptxRelPath ? resolveDocFile(doc.pptxRelPath) : null;
        const mdStat = mdAbs ? fs.statSync(mdAbs) : null;
        const pdfStat = pdfAbs ? fs.statSync(pdfAbs) : null;
        const pptxStat = pptxAbs ? fs.statSync(pptxAbs) : null;
        return {
            id: doc.id,
            title: doc.title,
            subtitle: doc.subtitle,
            audience: doc.audience,
            category: doc.category,
            has_markdown: Boolean(mdAbs),
            has_pdf: Boolean(pdfAbs),
            has_pptx: Boolean(pptxAbs),
            md_size_bytes: mdStat?.size ?? 0,
            pdf_size_bytes: pdfStat?.size ?? 0,
            pptx_size_bytes: pptxStat?.size ?? 0,
            updated_at: (pptxStat?.mtime || pdfStat?.mtime || mdStat?.mtime || new Date()).toISOString(),
        };
    }).filter((item) => item.has_markdown || item.has_pdf || item.has_pptx);

    return res.json({ success: true, items });
});

router.get('/content/:docId', async (req: Request, res: Response) => {
    const doc = SOP_CATALOG.find((d) => d.id === req.params.docId);
    if (!doc) {
        return res.status(404).json({ success: false, message: 'Dokumen SOP tidak ditemukan.' });
    }
    const mdAbs = resolveDocFile(doc.mdRelPath);
    if (!mdAbs) {
        return res.status(404).json({ success: false, message: 'File isi SOP belum tersedia di server.' });
    }
    try {
        const [content, stat] = await Promise.all([
            fs.promises.readFile(mdAbs, 'utf8'),
            fs.promises.stat(mdAbs),
        ]);
        return res.json({
            success: true,
            id: doc.id,
            title: doc.title,
            updated_at: stat.mtime.toISOString(),
            content,
        });
    } catch (error) {
        console.error('SOP content read error:', error);
        return res.status(500).json({ success: false, message: 'Gagal membaca isi dokumen SOP.' });
    }
});

router.get('/asset/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '').trim();
    if (!/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
        return res.status(400).json({ success: false, message: 'Nama file gambar SOP tidak valid.' });
    }
    const abs = resolveDocFile(`qa/images/${filename}`);
    if (!abs) {
        return res.status(404).json({ success: false, message: 'Gambar panduan SOP tidak ditemukan.' });
    }
    const ext = path.extname(filename).toLowerCase();
    const mime =
        ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.sendFile(abs);
});

router.get('/download/:docId', (req: Request, res: Response) => {
    const doc = SOP_CATALOG.find((d) => d.id === req.params.docId);
    if (!doc) {
        return res.status(404).json({ success: false, message: 'Dokumen SOP tidak ditemukan.' });
    }
    const fmt = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'pdf';
    const rel =
        fmt === 'md'
            ? doc.mdRelPath
            : fmt === 'pptx'
              ? doc.pptxRelPath || ''
              : doc.pdfRelPath || doc.mdRelPath;
    if (!rel) {
        return res.status(404).json({ success: false, message: `File format ${fmt.toUpperCase()} tidak tersedia untuk dokumen ini.` });
    }
    const abs = resolveDocFile(rel);
    if (!abs) {
        return res.status(404).json({ success: false, message: `File SOP format ${fmt.toUpperCase()} belum tersedia.` });
    }
    const filename = path.basename(abs);
    const mime = filename.endsWith('.pdf')
        ? 'application/pdf'
        : filename.endsWith('.pptx')
          ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          : 'text/markdown; charset=utf-8';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(abs);
});

export default router;
