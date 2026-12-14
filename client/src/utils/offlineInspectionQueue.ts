import { apiRequest } from './api';
import { isConnectivityFailure, toFriendlyErrorMessage } from './friendlyError';

export interface OfflineQueuedPhoto {
    lineIndex: number;
    defectIndex?: number;
    name: string;
    type: string;
    blob: Blob;
}

export interface OfflineInspectionItem {
    id: string; // matches operation_id UUID for strict server idempotency
    userId: number;
    queuedAt: string; // exact ISO timestamp when user clicked Save
    workingDateLabel: string;
    shiftLabel: string;
    areaLabel: string;
    qgateLabel: string;
    partSummary: string;
    totalOk: number;
    totalNg: number;
    payload: Record<string, unknown>;
    linePhotos: OfflineQueuedPhoto[];
    defectPhotos: OfflineQueuedPhoto[];
    status: 'pending' | 'syncing' | 'failed';
    attempts: number;
    lastError?: string;
}

const DB_NAME = 'qgate_offline_outbox_v1';
const STORE_NAME = 'inspections';
const DB_VERSION = 1;

const listeners = new Set<() => void>();
function notifyListeners() {
    listeners.forEach((fn) => {
        try {
            fn();
        } catch {
            /* ignore listener error */
        }
    });
}

export function subscribeOfflineOutbox(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function openOutboxDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('Penyimpanan offline IndexedDB tidak tersedia di browser ini.'));
            return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('userId', 'userId', { unique: false });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan offline.'));
    });
}

export async function enqueueOfflineInspection(item: OfflineInspectionItem): Promise<void> {
    const db = await openOutboxDb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan antrean offline.'));
    });
    db.close();
    notifyListeners();
}

export async function listOfflineInspections(userId?: number): Promise<OfflineInspectionItem[]> {
    try {
        const db = await openOutboxDb();
        const items = await new Promise<OfflineInspectionItem[]>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => resolve((req.result as OfflineInspectionItem[]) || []);
            req.onerror = () => reject(req.error);
        });
        db.close();
        return items
            .filter((it) => (userId === undefined ? true : it.userId === userId))
            .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    } catch {
        return [];
    }
}

export async function removeOfflineInspection(id: string): Promise<void> {
    const db = await openOutboxDb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    db.close();
    notifyListeners();
}

async function updateOfflineItem(item: OfflineInspectionItem): Promise<void> {
    const db = await openOutboxDb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    db.close();
    notifyListeners();
}

let syncInFlight = false;

export async function syncOfflineInspections(userId: number): Promise<{
    syncedCount: number;
    remainingCount: number;
    receipts: string[];
}> {
    if (syncInFlight) {
        const cur = await listOfflineInspections(userId);
        return { syncedCount: 0, remainingCount: cur.length, receipts: [] };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cur = await listOfflineInspections(userId);
        return { syncedCount: 0, remainingCount: cur.length, receipts: [] };
    }

    syncInFlight = true;
    const receipts: string[] = [];
    let syncedCount = 0;

    try {
        const items = await listOfflineInspections(userId);
        for (const item of items) {
            await updateOfflineItem({ ...item, status: 'syncing', attempts: item.attempts + 1, lastError: undefined });
            try {
                const payloadWithTimestamp = {
                    ...item.payload,
                    operation_id: item.id,
                    auto_schedule: true,
                    client_submitted_at: item.queuedAt,
                };

                const hasPhotos = item.linePhotos.length > 0 || item.defectPhotos.length > 0;
                let body: BodyInit;
                if (hasPhotos) {
                    const fd = new FormData();
                    fd.append('payload', JSON.stringify(payloadWithTimestamp));
                    for (const lp of item.linePhotos) {
                        fd.append(`line_photos_${lp.lineIndex}`, lp.blob, lp.name || 'photo.jpg');
                    }
                    for (const dp of item.defectPhotos) {
                        fd.append(
                            `defect_photos_${dp.lineIndex}_${dp.defectIndex ?? 0}`,
                            dp.blob,
                            dp.name || 'ng_photo.jpg'
                        );
                    }
                    body = fd;
                } else {
                    body = JSON.stringify(payloadWithTimestamp);
                }

                const res = await apiRequest<{
                    success: boolean;
                    batch?: { receipt_code?: string };
                }>('/inspections', {
                    method: 'POST',
                    body,
                });
                await removeOfflineInspection(item.id);
                syncedCount += 1;
                if (res.batch?.receipt_code) receipts.push(res.batch.receipt_code);
            } catch (err) {
                if (isConnectivityFailure(err)) {
                    // Server still down or connection lost again: put back to pending and stop loop
                    await updateOfflineItem({
                        ...item,
                        status: 'pending',
                        lastError: 'Menunggu koneksi internet / server kembali aktif.',
                    });
                    break;
                }
                // Validation or permission failure: keep in outbox marked failed so user can inspect/remove
                await updateOfflineItem({
                    ...item,
                    status: 'failed',
                    lastError: toFriendlyErrorMessage(err),
                });
            }
        }
        const remaining = await listOfflineInspections(userId);
        return { syncedCount, remainingCount: remaining.length, receipts };
    } finally {
        syncInFlight = false;
    }
}
