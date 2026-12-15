import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const require = createRequire(path.join(REPO_ROOT, 'client', 'package.json'));

const { jsPDF } = require('jspdf');
const autoTableMod = require('jspdf-autotable');
const autoTable = autoTableMod.default || autoTableMod;

const mdPath = path.join(REPO_ROOT, 'docs', 'qa', 'SOP-Pengguna-System-QGate.md');
const pdfPath = path.join(REPO_ROOT, 'docs', 'qa', 'SOP-Pengguna-System-QGate.pdf');

const rawMd = fs.readFileSync(mdPath, 'utf8');
const lines = rawMd.split(/\r?\n/);

function cleanInline(text) {
    return text
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/≥/g, '>=')
        .replace(/≤/g, '<=')
        .replace(/→/g, '->')
        .replace(/–|—/g, '-')
        .trim();
}

const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
const pageW = doc.internal.pageSize.getWidth();
const pageH = doc.internal.pageSize.getHeight();
const marginX = 16;
const contentW = pageW - marginX * 2;
let y = 16;

const versionMatch = rawMd.match(/\*\*Versi Dokumen:\*\*\s*([^\n\r]+)/i);
const docVersionLabel = versionMatch ? cleanInline(versionMatch[1]) : '2.0';

// Brand Header Banner
doc.setFillColor(15, 118, 110);
doc.roundedRect(marginX, 12, contentW, 24, 3, 3, 'F');
doc.setTextColor(255, 255, 255);
doc.setFont('helvetica', 'bold');
doc.setFontSize(15);
doc.text('SOP PENGGUNA SYSTEM-QGATE', marginX + 6, 22);
doc.setFont('helvetica', 'normal');
doc.setFontSize(9);
doc.text('Panduan Resmi Web, PWA & Aplikasi Android APK (Honeywell EDA52) · KIIC / GIIC / Customer', marginX + 6, 29);
doc.setFontSize(8);
doc.text(`Versi ${docVersionLabel} · Diperbarui ${new Date().toISOString().slice(0, 10)}`, marginX + 6, 33.5);
y = 43;

function ensureSpace(neededMm) {
    if (y + neededMm > pageH - 18) {
        doc.addPage();
        y = 18;
    }
}

let i = 0;
while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    // Skip top H1 (already in banner) and horizontal rules
    if (!trimmed || trimmed === '---' || trimmed.startsWith('# SOP Pengguna')) {
        y += trimmed === '---' ? 2 : 1.5;
        i++;
        continue;
    }

    // Markdown Table block
    if (trimmed.startsWith('|')) {
        const tableLines = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
            tableLines.push(lines[i].trim());
            i++;
        }
        const parsedRows = tableLines
            .filter((ln) => !/^\|[\s:|-]+\|$/.test(ln))
            .map((ln) =>
                ln
                    .slice(1, ln.endsWith('|') ? -1 : undefined)
                    .split('|')
                    .map((cell) => cleanInline(cell))
            );
        if (parsedRows.length > 0) {
            ensureSpace(22);
            const [headRow, ...bodyRows] = parsedRows;
            autoTable(doc, {
                startY: y,
                margin: { left: marginX, right: marginX },
                head: [headRow],
                body: bodyRows,
                theme: 'grid',
                styles: {
                    font: 'helvetica',
                    fontSize: 8,
                    cellPadding: 2.2,
                    textColor: [30, 41, 59],
                    lineColor: [203, 213, 225],
                    lineWidth: 0.2,
                },
                headStyles: {
                    fillColor: [15, 23, 42],
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                },
                alternateRowStyles: {
                    fillColor: [248, 250, 252],
                },
            });
            y = (doc.lastAutoTable?.finalY || y) + 5;
        }
        continue;
    }

    // H2
    if (trimmed.startsWith('## ')) {
        ensureSpace(14);
        y += 2;
        doc.setFillColor(240, 253, 250);
        doc.setDrawColor(20, 184, 166);
        doc.roundedRect(marginX, y - 4.5, contentW, 8, 1.5, 1.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(15, 118, 110);
        doc.text(cleanInline(trimmed.slice(3)), marginX + 3, y + 1);
        y += 7;
        i++;
        continue;
    }

    // H3
    if (trimmed.startsWith('### ')) {
        ensureSpace(10);
        y += 1.5;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        doc.text(cleanInline(trimmed.slice(4)), marginX, y);
        y += 5;
        i++;
        continue;
    }

    // Blockquote Callout
    if (trimmed.startsWith('> ')) {
        const text = cleanInline(trimmed.slice(2));
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        const wrapped = doc.splitTextToSize(text, contentW - 8);
        const boxH = wrapped.length * 4.2 + 4;
        ensureSpace(boxH + 3);
        doc.setFillColor(241, 245, 249);
        doc.rect(marginX, y - 3.2, contentW, boxH, 'F');
        doc.setFillColor(15, 118, 110);
        doc.rect(marginX, y - 3.2, 1.8, boxH, 'F');
        doc.setTextColor(30, 41, 59);
        doc.text(wrapped, marginX + 5, y + 0.8);
        y += boxH + 2;
        i++;
        continue;
    }

    // Markdown Image: ![caption](images/filename.png)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
        const caption = cleanInline(imgMatch[1]);
        const relImg = imgMatch[2].trim();
        const docsQaDir = path.dirname(mdPath);
        const imgAbs = path.resolve(docsQaDir, relImg);
        if (imgAbs.startsWith(docsQaDir + path.sep) && fs.existsSync(imgAbs)) {
            const imgBuf = fs.readFileSync(imgAbs);
            const isPng = imgBuf.length > 24 && imgBuf[0] === 0x89 && imgBuf[1] === 0x50;
            const pxW = isPng ? imgBuf.readUInt32BE(16) : 1440;
            const pxH = isPng ? imgBuf.readUInt32BE(20) : 980;
            const maxImgW = contentW;
            const maxImgH = 124;
            let drawW = maxImgW;
            let drawH = (drawW * pxH) / Math.max(1, pxW);
            if (drawH > maxImgH) {
                drawH = maxImgH;
                drawW = (drawH * pxW) / Math.max(1, pxH);
            }
            const xOffset = marginX + (contentW - drawW) / 2;
            const captionH = caption ? 5.5 : 0;
            ensureSpace(drawH + captionH + 8);
            doc.setDrawColor(203, 213, 225);
            doc.setFillColor(248, 250, 252);
            doc.roundedRect(xOffset - 0.6, y - 0.6, drawW + 1.2, drawH + 1.2, 1.2, 1.2, 'FD');
            doc.addImage(
                imgBuf.toString('base64'),
                isPng ? 'PNG' : 'JPEG',
                xOffset,
                y,
                drawW,
                drawH,
                undefined,
                'FAST'
            );
            y += drawH + 4;
            if (caption) {
                doc.setFont('helvetica', 'italic');
                doc.setFontSize(8);
                doc.setTextColor(71, 85, 105);
                doc.text(`Gambar: ${caption}`, marginX + contentW / 2, y, { align: 'center' });
                y += 5;
            } else {
                y += 1.5;
            }
        }
        i++;
        continue;
    }

    // Bullet / Numbered / Paragraph
    const isBullet = /^[-*]\s+/.test(trimmed);
    const isSubBullet = /^\s+[-*]\s+/.test(raw);
    const isNumbered = /^\d+\.\s+/.test(trimmed);
    const text = cleanInline(isBullet ? `• ${trimmed.replace(/^[-*]\s+/, '')}` : trimmed);
    const indent = isSubBullet ? 7 : isBullet || isNumbered ? 3 : 0;

    doc.setFont('helvetica', isNumbered ? 'bold' : 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    const wrapped = doc.splitTextToSize(text, contentW - indent);
    ensureSpace(wrapped.length * 4.3 + 2);
    doc.text(wrapped, marginX + indent, y);
    y += wrapped.length * 4.3 + 1.2;
    i++;
}

// Add page numbers footer
const pageCount = doc.getNumberOfPages();
for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('System-QGate · Dokumen SOP Pengguna Resmi (Non-IT)', marginX, pageH - 7.5);
    doc.text(`Halaman ${p} dari ${pageCount}`, pageW - marginX, pageH - 7.5, { align: 'right' });
}

const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
fs.writeFileSync(pdfPath, pdfBuffer);
console.log(`Generated ${pdfPath} (${pdfBuffer.length} bytes, ${pageCount} pages)`);
