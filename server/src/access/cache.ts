export interface CachedAccessUserEntry<T> {
    value: T | null;
    expiresAt: number;
}

const ACCESS_USER_CACHE_TTL_MS = 5000;
const ACCESS_USER_CACHE_MAX = 500;
const accessUserCache = new Map<number, CachedAccessUserEntry<unknown>>();

export function getCachedAccessUser<T>(userId: number): { hit: true; value: T | null } | { hit: false } {
    const cached = accessUserCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
        return { hit: true, value: cached.value as T | null };
    }
    return { hit: false };
}

export function setCachedAccessUser<T>(userId: number, value: T | null, ttlMs = ACCESS_USER_CACHE_TTL_MS): void {
    if (accessUserCache.size >= ACCESS_USER_CACHE_MAX) {
        const now = Date.now();
        for (const [k, v] of accessUserCache.entries()) {
            if (v.expiresAt <= now) accessUserCache.delete(k);
        }
        if (accessUserCache.size >= ACCESS_USER_CACHE_MAX) {
            accessUserCache.clear();
        }
    }
    accessUserCache.set(userId, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateAccessUserCache(userId?: number): void {
    if (typeof userId === 'number') {
        accessUserCache.delete(userId);
    } else {
        accessUserCache.clear();
    }
}
