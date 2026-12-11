export const MAX_INSPECTION_PHOTO_BYTES = 1_048_576; // 1 MB per photo
export const MAX_INSPECTION_PHOTOS_PER_LINE = 3;

const ALLOWED_OUTPUT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function loadImageElement(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error(`File "${file.name}" tidak dapat dibaca sebagai gambar.`));
        };
        img.src = url;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (!blob) reject(new Error('Gagal mengompresi foto.'));
                else resolve(blob);
            },
            'image/jpeg',
            quality
        );
    });
}

/**
 * Validates and compresses large Android / Honeywell EDA52 camera images so
 * every uploaded inspection photo strictly stays <= 1 MB.
 */
export async function prepareInspectionPhoto(file: File): Promise<File> {
    const extLower = (file.name.split('.').pop() || '').toLowerCase();
    const isImageMime = file.type.startsWith('image/');
    const isImageExt = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'bmp'].includes(extLower);
    if (!isImageMime && !isImageExt) {
        throw new Error(`"${file.name}" bukan file gambar yang didukung.`);
    }

    if (file.size > 0 && file.size <= MAX_INSPECTION_PHOTO_BYTES && ALLOWED_OUTPUT_MIMES.has(file.type)) {
        return file;
    }

    const img = await loadImageElement(file);
    const maxDimensions = [1600, 1280, 960, 720];
    const qualities = [0.85, 0.72, 0.58, 0.42];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        if (file.size <= MAX_INSPECTION_PHOTO_BYTES) return file;
        throw new Error(`Foto "${file.name}" melebihi 1 MB dan browser tidak mendukung kompresi.`);
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'photo';
    for (const maxDim of maxDimensions) {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        for (const q of qualities) {
            const blob = await canvasToBlob(canvas, q);
            if (blob.size <= MAX_INSPECTION_PHOTO_BYTES) {
                return new File([blob], `${baseName}.jpg`, {
                    type: 'image/jpeg',
                    lastModified: Date.now(),
                });
            }
        }
    }

    throw new Error(`Foto "${file.name}" masih lebih dari 1 MB setelah kompresi.`);
}

export function formatPhotoSizeKb(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(0)} KB`;
}
