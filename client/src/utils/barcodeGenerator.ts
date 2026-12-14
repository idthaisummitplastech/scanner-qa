import QRCode from 'qrcode';
import jsPDF from 'jspdf';

export type BarcodeCategory =
  | 'part'
  | 'area'
  | 'subpart'
  | 'qgate'
  | 'ng_type'
  | 'shift'
  | 'inspection_type'
  | 'method';

export type A4LayoutPreset = 'standard_8' | 'large_3' | 'compact_18';
export type BarcodeCodeMode = 'both' | 'qr' | 'barcode';

export interface BarcodeLabelItem {
  uid: string;
  category: BarcodeCategory;
  categoryLabel: string;
  code: string;
  title: string;
  subtitle?: string;
  plant?: string;
  badgeColor: [number, number, number];
}

export interface A4PresetMeta {
  id: A4LayoutPreset;
  name: string;
  perPage: number;
  cols: number;
  rows: number;
  cardSizeLabel: string;
  recommendation: string;
}

export const A4_LAYOUT_PRESETS: Record<A4LayoutPreset, A4PresetMeta> = {
  standard_8: {
    id: 'standard_8',
    name: 'Kartu Informatif (8 / A4)',
    perPage: 8,
    cols: 2,
    rows: 4,
    cardSizeLabel: '91 × 62 mm',
    recommendation:
      'Paling seimbang — muat QR 2D + Barcode 1D + nama part, model & customer dengan jelas.',
  },
  large_3: {
    id: 'large_3',
    name: 'Kartu Besar Area (3 / A4)',
    perPage: 3,
    cols: 1,
    rows: 3,
    cardSizeLabel: '184 × 78 mm',
    recommendation:
      'Ideal untuk Area Kerja & Location yang ditempel di dinding/meja agar mudah di-scan dari jauh.',
  },
  compact_18: {
    id: 'compact_18',
    name: 'Label Box Padat (18 / A4)',
    perPage: 18,
    cols: 3,
    rows: 6,
    cardSizeLabel: '60 × 41 mm',
    recommendation:
      'Hemat kertas — cocok untuk stiker box part, subpart, atau daftar jenis NG dalam jumlah banyak.',
  },
};

// Official ISO/IEC 15417 Code 128 bar/space width patterns (indices 0..106)
// 0..94 = Code Set B ASCII 32..126, 104 = Start Code B, 106 = Stop (13 modules)
const CODE128_PATTERNS: readonly string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export function sanitizeCode128Text(raw: string): string {
  const cleaned = raw
    .trim()
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  return cleaned || 'EMPTY';
}

export function encodeCode128BModules(rawText: string): { text: string; modules: number[] } {
  const text = sanitizeCode128Text(rawText);
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const modules: number[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    for (let i = 0; i < pattern.length; i++) {
      const bit = i % 2 === 0 ? 1 : 0;
      const width = Number(pattern[i]);
      for (let w = 0; w < width; w++) {
        modules.push(bit);
      }
    }
  }
  return { text, modules };
}

const barcodeCache = new Map<string, string>();
const qrCache = new Map<string, string>();

export function renderCode128DataUrl(
  rawText: string,
  options?: { modulePx?: number; barHeight?: number; padY?: number; quietModules?: number }
): string {
  const modulePx = options?.modulePx ?? 3;
  const barHeight = options?.barHeight ?? 110;
  const padY = options?.padY ?? 14;
  const quietModules = options?.quietModules ?? 12;
  const key = `${rawText}|${modulePx}|${barHeight}|${padY}|${quietModules}`;
  const cached = barcodeCache.get(key);
  if (cached) return cached;

  const { modules } = encodeCode128BModules(rawText);
  const width = (modules.length + quietModules * 2) * modulePx;
  const height = barHeight + padY * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#000000';
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] === 1) {
      ctx.fillRect((quietModules + i) * modulePx, padY, modulePx, barHeight);
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  if (barcodeCache.size > 400) barcodeCache.clear();
  barcodeCache.set(key, dataUrl);
  return dataUrl;
}

export async function renderQrDataUrl(rawText: string, widthPx = 280): Promise<string> {
  const clean = rawText.trim() || 'EMPTY';
  const key = `${clean}|${widthPx}`;
  const cached = qrCache.get(key);
  if (cached) return cached;

  const url = await QRCode.toDataURL(clean, {
    width: widthPx,
    margin: 3,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  if (qrCache.size > 400) qrCache.clear();
  qrCache.set(key, url);
  return url;
}

function truncateText(text: string, maxChars: number): string {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export async function generateBarcodeSheetPdf(
  items: BarcodeLabelItem[],
  options: {
    preset: A4LayoutPreset;
    codeMode: BarcodeCodeMode;
    showCutGuides: boolean;
    sheetTitle?: string;
    plantLabel?: string;
  }
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  const meta = A4_LAYOUT_PRESETS[options.preset];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const marginX = 11;
  const headerTop = 9;
  const gridTop = 23;
  const footerY = pageH - 7;
  const usableW = pageW - marginX * 2;
  const usableH = footerY - 5 - gridTop;

  const gapX = options.preset === 'compact_18' ? 3.5 : 5;
  const gapY = options.preset === 'compact_18' ? 3.5 : 5;
  const cardW = (usableW - gapX * (meta.cols - 1)) / meta.cols;
  const cardH = (usableH - gapY * (meta.rows - 1)) / meta.rows;

  const totalPages = Math.max(1, Math.ceil(items.length / meta.perPage));

  // Pre-render all needed QR & Barcode images in parallel batches
  const qrUrls = new Map<string, string>();
  const bcUrls = new Map<string, string>();
  const uniqueCodes = [...new Set(items.map((i) => i.code))];

  await Promise.all(
    uniqueCodes.map(async (code) => {
      if (options.codeMode === 'both' || options.codeMode === 'qr') {
        qrUrls.set(code, await renderQrDataUrl(code, 300));
      }
      if (options.codeMode === 'both' || options.codeMode === 'barcode') {
        bcUrls.set(code, renderCode128DataUrl(code, { modulePx: 3, barHeight: 110, padY: 12 }));
      }
    })
  );

  const drawPageChrome = (pageNum: number) => {
    doc.setFillColor(15, 118, 110);
    doc.roundedRect(marginX, headerTop, usableW, 10.5, 1.8, 1.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const title = options.sheetTitle || 'SYSTEM-QGATE  |  LEMBAR BARCODE & QR CODE DATA MASTER';
    doc.text(title, marginX + 4, headerTop + 6.7);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const rightInfo = `${options.plantLabel ? `${options.plantLabel}  •  ` : ''}${meta.name}  •  Hal ${pageNum}/${totalPages}`;
    doc.text(rightInfo, marginX + usableW - 4, headerTop + 6.7, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 3.5, marginX + usableW, footerY - 3.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      'Tips cetak: pilih Scale 100% / Actual Size (jangan perkecil) agar garis Barcode 1D tajam di scanner Honeywell EDA52 2D.',
      marginX,
      footerY
    );
    doc.text(`Total: ${items.length} label`, marginX + usableW, footerY, { align: 'right' });
  };

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage();
    drawPageChrome(p + 1);

    const slice = items.slice(p * meta.perPage, (p + 1) * meta.perPage);
    for (let idx = 0; idx < slice.length; idx++) {
      const item = slice[idx];
      const col = idx % meta.cols;
      const row = Math.floor(idx / meta.cols);
      const x = marginX + col * (cardW + gapX);
      const y = gridTop + row * (cardH + gapY);

      // Card border / cut guide
      doc.setDrawColor(options.showCutGuides ? 148 : 203, options.showCutGuides ? 163 : 213, options.showCutGuides ? 184 : 225);
      doc.setLineWidth(0.3);
      if (options.showCutGuides) doc.setLineDashPattern([1.8, 1.4], 0);
      doc.roundedRect(x, y, cardW, cardH, 2.2, 2.2, 'S');
      doc.setLineDashPattern([], 0);

      const qrUrl = qrUrls.get(item.code) || '';
      const bcUrl = bcUrls.get(item.code) || '';

      if (options.preset === 'large_3') {
        // Large 1x3 Wall / Workstation Card (188 x ~83 mm)
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x + 0.4, y + 0.4, cardW - 0.8, 18.5, 2, 2, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(x, y + 19, x + cardW, y + 19);

        doc.setFillColor(...item.badgeColor);
        doc.roundedRect(x + 3.5, y + 3, 46, 5.2, 1.1, 1.1, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.text(truncateText(item.categoryLabel, 24), x + 5.5, y + 6.6);

        if (item.plant) {
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(203, 213, 225);
          doc.roundedRect(x + cardW - 26, y + 3, 22.5, 5.2, 1.1, 1.1, 'FD');
          doc.setTextColor(15, 23, 42);
          doc.setFont('courier', 'bold');
          doc.setFontSize(7.5);
          doc.text(item.plant, x + cardW - 14.75, y + 6.6, { align: 'center' });
        }

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(truncateText(item.title, 62), x + 3.5, y + 13.2);

        if (item.subtitle) {
          doc.setTextColor(71, 85, 105);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.8);
          doc.text(truncateText(item.subtitle, 85), x + 3.5, y + 17.3);
        }

        const bodyY = y + 21;
        const bodyH = cardH - 22.5;
        if (options.codeMode === 'both') {
          const qrSz = Math.min(44, bodyH - 11);
          const qrX = x + 9;
          const qrY = bodyY + 1.5;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSz, qrSz);
          doc.setFont('courier', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 22), qrX + qrSz / 2, qrY + qrSz + 4.5, { align: 'center' });

          const divX = x + qrSz + 18;
          doc.setDrawColor(226, 232, 240);
          doc.line(divX, bodyY + 1, divX, y + cardH - 3);

          const rightW = x + cardW - divX - 8;
          const bcW = Math.min(110, rightW);
          const bcH = Math.min(32, bodyH - 16);
          const bcX = divX + 4 + (rightW - bcW) / 2;
          const bcY = bodyY + 6;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', bcX, bcY, bcW, bcH);
          doc.setFont('courier', 'bold');
          doc.setFontSize(11.5);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 32), divX + 4 + rightW / 2, bcY + bcH + 6, { align: 'center' });
        } else if (options.codeMode === 'qr') {
          const qrSz = Math.min(48, bodyH - 10);
          const qrX = x + (cardW - qrSz) / 2;
          const qrY = bodyY + 1;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSz, qrSz);
          doc.setFont('courier', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 36), x + cardW / 2, qrY + qrSz + 5.5, { align: 'center' });
        } else {
          const bcW = Math.min(148, cardW - 16);
          const bcH = Math.min(36, bodyH - 14);
          const bcX = x + (cardW - bcW) / 2;
          const bcY = bodyY + 5;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', bcX, bcY, bcW, bcH);
          doc.setFont('courier', 'bold');
          doc.setFontSize(12);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 38), x + cardW / 2, bcY + bcH + 6.5, { align: 'center' });
        }
      } else if (options.preset === 'standard_8') {
        // Recommended Informative 2x4 Card (~91.5 x 62 mm)
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x + 0.35, y + 0.35, cardW - 0.7, 16.5, 1.8, 1.8, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(x, y + 17, x + cardW, y + 17);

        doc.setFillColor(...item.badgeColor);
        doc.roundedRect(x + 2.8, y + 2.4, 30, 4.4, 0.9, 0.9, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.text(truncateText(item.categoryLabel, 16), x + 4.3, y + 5.4);

        if (item.plant) {
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(203, 213, 225);
          doc.roundedRect(x + cardW - 21, y + 2.4, 18.2, 4.4, 0.9, 0.9, 'FD');
          doc.setTextColor(15, 23, 42);
          doc.setFont('courier', 'bold');
          doc.setFontSize(6.5);
          doc.text(item.plant, x + cardW - 11.9, y + 5.4, { align: 'center' });
        }

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(truncateText(item.title, 42), x + 2.8, y + 11.2);

        if (item.subtitle) {
          doc.setTextColor(71, 85, 105);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.6);
          doc.text(truncateText(item.subtitle, 52), x + 2.8, y + 15.1);
        }

        const bodyY = y + 18.5;
        const bodyH = cardH - 20;

        if (options.codeMode === 'both') {
          const qrSz = Math.min(31, bodyH - 7.5);
          const qrX = x + 3;
          const qrY = bodyY + 2;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSz, qrSz);

          const divX = qrX + qrSz + 2.5;
          doc.setDrawColor(226, 232, 240);
          doc.line(divX, bodyY + 1.5, divX, y + cardH - 2.5);

          const rightW = x + cardW - divX - 4.5;
          const bcW = Math.min(52, rightW);
          const bcH = Math.min(22, bodyH - 14);
          const bcX = divX + 2.2 + (rightW - bcW) / 2;
          const bcY = bodyY + 5.5;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', bcX, bcY, bcW, bcH);

          doc.setFont('courier', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 22), divX + 2.2 + rightW / 2, bcY + bcH + 5, {
            align: 'center',
          });

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(5.8);
          doc.setTextColor(100, 116, 139);
          doc.text('QR 2D', qrX + qrSz / 2, qrY + qrSz + 3.5, { align: 'center' });
          doc.text('CODE 128', divX + 2.2 + rightW / 2, bodyY + 4.2, { align: 'center' });
        } else if (options.codeMode === 'qr') {
          const qrSz = Math.min(34, bodyH - 7.5);
          const qrX = x + (cardW - qrSz) / 2;
          const qrY = bodyY + 1;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSz, qrSz);
          doc.setFont('courier', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 28), x + cardW / 2, qrY + qrSz + 4.8, { align: 'center' });
        } else {
          const bcW = Math.min(82, cardW - 8);
          const bcH = Math.min(25, bodyH - 11);
          const bcX = x + (cardW - bcW) / 2;
          const bcY = bodyY + 4;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', bcX, bcY, bcW, bcH);
          doc.setFont('courier', 'bold');
          doc.setFontSize(9.8);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 30), x + cardW / 2, bcY + bcH + 5.5, { align: 'center' });
        }
      } else {
        // Compact 3x6 Box Sticker (~60 x 41 mm)
        doc.setFillColor(...item.badgeColor);
        doc.roundedRect(x + 0.35, y + 0.35, cardW - 0.7, 5.2, 1.5, 1.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.8);
        doc.text(truncateText(item.categoryLabel, 18), x + 2.2, y + 3.9);
        if (item.plant) {
          doc.setFont('courier', 'bold');
          doc.text(item.plant, x + cardW - 2.2, y + 3.9, { align: 'right' });
        }

        if (options.codeMode === 'qr') {
          const qrSz = 25;
          const qrX = x + 2;
          const qrY = y + 8;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSz, qrSz);

          const textX = qrX + qrSz + 2.2;
          const textW = x + cardW - textX - 2;
          doc.setTextColor(15, 23, 42);
          doc.setFont('courier', 'bold');
          doc.setFontSize(7.6);
          doc.text(truncateText(item.code, 15), textX, y + 13.5);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          const titleLines = doc.splitTextToSize(truncateText(item.title, 44), textW);
          doc.text(titleLines.slice(0, 3), textX, y + 18.2);
          if (item.subtitle) {
            doc.setTextColor(71, 85, 105);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.6);
            doc.text(truncateText(item.subtitle, 22), textX, y + cardH - 3);
          }
        } else if (options.codeMode === 'barcode') {
          doc.setTextColor(15, 23, 42);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.text(truncateText(item.title, 32), x + cardW / 2, y + 9.5, { align: 'center' });

          const bcW = cardW - 5;
          const bcH = 18;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', x + 2.5, y + 11.2, bcW, bcH);

          doc.setFont('courier', 'bold');
          doc.setFontSize(8.2);
          doc.text(truncateText(item.code, 22), x + cardW / 2, y + 33.2, { align: 'center' });
          if (item.subtitle) {
            doc.setTextColor(71, 85, 105);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.6);
            doc.text(truncateText(item.subtitle, 34), x + cardW / 2, y + 37.6, { align: 'center' });
          }
        } else {
          // Compact both: top QR + text, bottom full-width Code 128
          const qrSz = 17.5;
          if (qrUrl) doc.addImage(qrUrl, 'PNG', x + 2, y + 6.5, qrSz, qrSz);

          const textX = x + 2 + qrSz + 2;
          const textW = x + cardW - textX - 2;
          doc.setTextColor(15, 23, 42);
          doc.setFont('courier', 'bold');
          doc.setFontSize(7.2);
          doc.text(truncateText(item.code, 16), textX, y + 11);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.2);
          const titleLines = doc.splitTextToSize(truncateText(item.title, 34), textW);
          doc.text(titleLines.slice(0, 2), textX, y + 15);
          if (item.subtitle) {
            doc.setTextColor(71, 85, 105);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.4);
            doc.text(truncateText(item.subtitle, 22), textX, y + 22.8);
          }

          const bcW = cardW - 5;
          const bcH = 12;
          if (bcUrl) doc.addImage(bcUrl, 'PNG', x + 2.5, y + 24.8, bcW, bcH);
          doc.setFont('courier', 'bold');
          doc.setFontSize(6.2);
          doc.setTextColor(15, 23, 42);
          doc.text(truncateText(item.code, 24), x + cardW / 2, y + 39.4, { align: 'center' });
        }
      }
    }
  }

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const plantSlug = options.plantLabel ? `_${options.plantLabel.toLowerCase()}` : '';
  const filename = `barcode_master${plantSlug}_${options.preset}_${stamp}.pdf`;
  return {
    blob: doc.output('blob'),
    filename,
    pageCount: totalPages,
  };
}
