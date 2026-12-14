export type PlantCode = 'KIIC' | 'GIIC';
export type PlacementPlant = 'KIIC' | 'GIIC' | 'CUSTOMER';

export type PlantDetectSource = 'manual' | 'gps' | 'account' | 'customer';

export interface PlantDetectionResult {
    plant: PlantCode;
    source: PlantDetectSource;
    message: string;
    accuracyMeters?: number;
    distanceKiicKm?: number;
    distanceGiicKm?: number;
}

export interface PlacementDetectionResult {
    plant: PlacementPlant;
    source: PlantDetectSource;
    message: string;
}

const STORAGE_PLANT_KEY = 'qgate_active_plant';

// Kawasan Industri KIIC (Karawang) vs Kawasan Industri GIIC Deltamas (Cikarang)
const KIIC_COORDS = { lat: -6.3575, lon: 107.2797 };
const GIIC_COORDS = { lat: -6.3745, lon: 107.1775 };

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function normalizePlantCode(value: unknown, fallback: PlantCode = 'KIIC'): PlantCode {
    if (typeof value === 'string') {
        const up = value.trim().toUpperCase();
        if (up === 'GIIC' || up === 'KIIC') return up;
    }
    return fallback;
}

export function getSavedManualPlant(): PlantCode | null {
    try {
        const raw = localStorage.getItem(STORAGE_PLANT_KEY);
        return raw === 'KIIC' || raw === 'GIIC' ? raw : null;
    } catch {
        return null;
    }
}

export function saveManualPlant(plant: PlantCode | null) {
    try {
        if (plant) localStorage.setItem(STORAGE_PLANT_KEY, plant);
        else localStorage.removeItem(STORAGE_PLANT_KEY);
    } catch {
        /* ignore unavailable storage */
    }
}

export async function detectAutoPlantFromGps(
    accountPlant?: string | null
): Promise<PlantDetectionResult> {
    const fallbackPlant = normalizePlantCode(accountPlant, 'KIIC');

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
        return {
            plant: fallbackPlant,
            source: 'account',
            message: `GPS browser tidak tersedia; otomatis memakai plant akun (${fallbackPlant}).`,
        };
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
        return {
            plant: fallbackPlant,
            source: 'account',
            message: `GPS memerlukan HTTPS; otomatis memakai plant akun (${fallbackPlant}).`,
        };
    }

    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const { latitude, longitude } = pos.coords;
                const dKiic = haversineKm(latitude, longitude, KIIC_COORDS.lat, KIIC_COORDS.lon);
                const dGiic = haversineKm(latitude, longitude, GIIC_COORDS.lat, GIIC_COORDS.lon);
                if (Math.min(dKiic, dGiic) > 35) {
                    resolve({
                        plant: fallbackPlant,
                        source: 'account',
                        message: `Lokasi GPS di luar area KIIC/GIIC; memakai plant akun (${fallbackPlant}).`,
                    });
                    return;
                }
                const detected: PlantCode = dGiic < dKiic ? 'GIIC' : 'KIIC';
                const areaLabel = detected === 'KIIC' ? 'Karawang (KIIC)' : 'Cikarang (GIIC)';
                const accuracyMeters =
                    typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
                        ? Math.round(pos.coords.accuracy)
                        : undefined;
                resolve({
                    plant: detected,
                    source: 'gps',
                    message: `Terdeteksi otomatis via GPS di ${areaLabel}.`,
                    accuracyMeters,
                    distanceKiicKm: Number(dKiic.toFixed(2)),
                    distanceGiicKm: Number(dGiic.toFixed(2)),
                });
            },
            () => {
                resolve({
                    plant: fallbackPlant,
                    source: 'account',
                    message: `Akses GPS ditolak/timeout; memakai plant akun (${fallbackPlant}).`,
                });
            },
            { enableHighAccuracy: true, timeout: 6000, maximumAge: 60 * 1000 }
        );
    });
}

export async function detectPlantFromGpsOrAccount(
    accountPlant?: string | null,
    allowManualOverride = true
): Promise<PlantDetectionResult> {
    if (allowManualOverride) {
        const saved = getSavedManualPlant();
        if (saved) {
            return {
                plant: saved,
                source: 'manual',
                message: `Plant dipilih manual (${saved}).`,
            };
        }
    }
    return detectAutoPlantFromGps(accountPlant);
}
