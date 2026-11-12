import { inflateRawSync } from 'node:zlib';
import { fail } from './administration';

const maxFileBytes = 5 * 1024 * 1024;
const maxEntryBytes = 8 * 1024 * 1024;
const maxExpandedBytes = 24 * 1024 * 1024;
const invalid = () => fail(400, 'Struktur atau ukuran isi XLSX tidak didukung. Unduh template terbaru (maksimal 5 MB, isi terurai 24 MB).');

/** Bound actual decompression before the workbook parser allocates XML/worksheet objects. */
export function validateXlsxArchive(buffer: Buffer): void {
    if (buffer.length < 22 || buffer.length > maxFileBytes) invalid();
    let end = -1;
    for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset--) {
        if (buffer.readUInt32LE(offset) === 0x06054b50 && offset + 22 + buffer.readUInt16LE(offset + 20) === buffer.length) {
            end = offset;
            break;
        }
    }
    if (end < 0) invalid();
    const count = buffer.readUInt16LE(end + 10);
    const directorySize = buffer.readUInt32LE(end + 12);
    let position = buffer.readUInt32LE(end + 16);
    if (buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6) || count !== buffer.readUInt16LE(end + 8) || count < 1 || count > 256 || position + directorySize !== end) invalid();
    let expanded = 0;
    let xmlNodes = 0;
    const names = new Set<string>();
    for (let index = 0; index < count; index++) {
        if (position + 46 > end || buffer.readUInt32LE(position) !== 0x02014b50) invalid();
        const flags = buffer.readUInt16LE(position + 8), method = buffer.readUInt16LE(position + 10);
        const compressed = buffer.readUInt32LE(position + 20), declared = buffer.readUInt32LE(position + 24);
        const nameLength = buffer.readUInt16LE(position + 28), extraLength = buffer.readUInt16LE(position + 30), commentLength = buffer.readUInt16LE(position + 32);
        const local = buffer.readUInt32LE(position + 42);
        const next = position + 46 + nameLength + extraLength + commentLength;
        if (next > end || declared > maxEntryBytes || compressed === 0xffffffff || local + 30 > buffer.length || flags & 1 || ![0, 8].includes(method)) invalid();
        const name = buffer.subarray(position + 46, position + 46 + nameLength).toString('utf8');
        if (names.has(name) || !name || /(^\/|(^|\/)\.\.(\/|$)|\\)/.test(name)) invalid();
        names.add(name);
        if (buffer.readUInt32LE(local) !== 0x04034b50 || buffer.readUInt16LE(local + 8) !== method) invalid();
        const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        if (dataStart + compressed > buffer.readUInt32LE(end + 16)) invalid();
        const bytes = buffer.subarray(dataStart, dataStart + compressed);
        let decoded: Buffer;
        try {
            if (expanded >= maxExpandedBytes && declared) invalid();
            decoded = method === 0 ? bytes : inflateRawSync(bytes, { maxOutputLength: Math.max(1, Math.min(maxEntryBytes, maxExpandedBytes - expanded)) });
        } catch { invalid(); }
        if (decoded!.length !== declared || (expanded += decoded!.length) > maxExpandedBytes) invalid();
        if (name.endsWith('.xml')) {
            let entryNodes = 0;
            for (const _node of decoded!.toString('utf8').matchAll(/<(?!!|\?|\/)[A-Za-z_]/g)) {
                void _node;
                if (++entryNodes > 200000 || ++xmlNodes > 500000) invalid();
            }
        }
        position = next;
    }
    if (position !== end || !names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) invalid();
}
