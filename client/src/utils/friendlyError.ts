import { ApiError } from './api';

/**
 * Translates raw network / HTTP / technical exceptions into warm, clear, non-IT Indonesian
 * messages so factory operators, leaders, and QC staff immediately know what happened and what to do.
 */
export function toFriendlyErrorMessage(err: unknown, fallback = 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.'): string {
    if (err instanceof ApiError) {
        const msg = (err.message || '').trim();
        if (err.status === 401) {
            return 'Sesi login Anda sudah habis. Silakan masuk kembali untuk melanjutkan.';
        }
        if (err.status === 403) {
            return msg || 'Akun Anda tidak memiliki izin untuk tindakan ini. Hubungi Supervisor atau Admin QC jika perlu akses.';
        }
        if (err.status === 404) {
            return msg || 'Data yang dicari tidak ditemukan atau sudah dihapus.';
        }
        if (err.status === 409) {
            return msg || 'Data tidak dapat diproses karena sudah ada atau masih digunakan di catatan lain.';
        }
        if (err.status === 413) {
            return 'Ukuran file terlalu besar. Pastikan setiap foto maksimal 1 MB.';
        }
        if (err.status === 429) {
            return 'Permintaan terlalu cepat. Mohon tunggu beberapa detik lalu coba lagi.';
        }
        if (err.status >= 500) {
            return 'Server sedang sibuk atau mengalami gangguan sementara. Silakan tunggu sebentar lalu coba kembali.';
        }
        return sanitizeTechnicalPhrases(msg) || fallback;
    }

    const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
    if (!raw) return fallback;
    if (/failed to fetch|networkerror|network request failed|load failed|err_network|timeout|abort|econnrefused/i.test(raw)) {
        return 'Tidak dapat terhubung ke server. Periksa sambungan Wi-Fi / internet Anda lalu coba kembali.';
    }
    return sanitizeTechnicalPhrases(raw) || fallback;
}

export function isConnectivityFailure(err: unknown): boolean {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    if (err instanceof ApiError) {
        return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
    }
    const raw = err instanceof Error ? err.message : String(err || '');
    return /failed to fetch|networkerror|network request failed|load failed|timeout|abort|econnrefused|offline/i.test(raw);
}

function sanitizeTechnicalPhrases(msg: string): string {
    if (!msg) return '';
    if (/sqlstate|foreign key constraint|violates|syntax error|unexpected token|json/i.test(msg)) {
        return 'Terjadi kendala saat menyimpan data. Periksa kelengkapan isian Anda lalu coba ulang.';
    }
    return msg;
}
