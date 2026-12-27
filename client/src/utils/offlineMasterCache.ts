const CACHE_PREFIX = 'qgate_irq_options_cache_v1_';

export interface CachedMasterEnvelope<T> {
    savedAt: string;
    data: T;
}

export function saveCachedIrqOptions<T>(userId: number | undefined, data: T): void {
    if (!userId) return;
    try {
        const payload: CachedMasterEnvelope<T> = {
            savedAt: new Date().toISOString(),
            data,
        };
        localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(payload));
    } catch {
        // Ignore storage quota errors
    }
}

export function loadCachedIrqOptions<T>(userId: number | undefined): CachedMasterEnvelope<T> | null {
    if (!userId) return null;
    try {
        const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as CachedMasterEnvelope<T>;
        if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
        return parsed;
    } catch {
        return null;
    }
}
