import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { deflateRawSync } from 'node:zlib';
import { validateXlsxArchive } from '../access/xlsxArchive';

function oversizedArchive() {
    const name = Buffer.from('xl/workbook.xml');
    const content = deflateRawSync(Buffer.alloc(9 * 1024 * 1024, 65));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(1, 24); // Dishonest expansion metadata must not bypass the real zlib limit.
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + content.length, 16);
    return Buffer.concat([local, name, content, central, name, end]);
}

function denseXmlArchive() {
    const payload = Buffer.from('<c/>'.repeat(200001));
    const entries = [{ name: 'xl/workbook.xml', data: payload }, { name: '[Content_Types].xml', data: Buffer.from('<Types/>') }];
    const localParts: Buffer[] = [], directoryParts: Buffer[] = [];
    let offset = 0;
    for (const entry of entries) {
        const name = Buffer.from(entry.name), data = deflateRawSync(entry.data);
        const local = Buffer.alloc(30), central = Buffer.alloc(46);
        local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
        central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(entry.data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
        localParts.push(local, name, data); directoryParts.push(central, name); offset += local.length + name.length + data.length;
    }
    const directory = Buffer.concat(directoryParts), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...localParts, directory, end]);
}

describe('Bounded XLSX archive validation', () => {
    it('accepts the existing ExcelJS workbook format before parsing', async () => {
        const book = new ExcelJS.Workbook(); book.addWorksheet('Users').addRow(['Username', 'Role']);
        const bytes = Buffer.from(await book.xlsx.writeBuffer());
        expect(() => validateXlsxArchive(bytes)).not.toThrow();
    });
    it('rejects compressed expansion bombs even when declared size is false', () => {
        const bytes = oversizedArchive(); expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
        expect(() => validateXlsxArchive(bytes)).toThrow(/Struktur atau ukuran/);
    });
    it('bounds dense XML object counts even within the expanded byte budget', () => {
        expect(() => validateXlsxArchive(denseXmlArchive())).toThrow(/Struktur atau ukuran/);
    });
    it('rejects malformed, oversized and unbounded-directory files before XML parsing', () => {
        expect(() => validateXlsxArchive(Buffer.from('not an XLSX'))).toThrow();
        expect(() => validateXlsxArchive(Buffer.alloc(5 * 1024 * 1024 + 1))).toThrow();
        const bytes = oversizedArchive(); bytes.writeUInt16LE(257, bytes.length - 22 + 10);
        expect(() => validateXlsxArchive(bytes)).toThrow();
    });
});
