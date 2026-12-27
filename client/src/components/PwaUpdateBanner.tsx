import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

declare global {
    interface Window {
        __qgateUpdateSW?: (reloadPage?: boolean) => Promise<void>;
    }
}

export const PwaUpdateBanner: React.FC = () => {
    const [updateReady, setUpdateReady] = useState(false);
    const [reloading, setReloading] = useState(false);

    useEffect(() => {
        const onAvailable = () => setUpdateReady(true);
        window.addEventListener('qgate:sw-update-available', onAvailable);
        return () => window.removeEventListener('qgate:sw-update-available', onAvailable);
    }, []);

    if (!updateReady) return null;

    const handleReload = async () => {
        setReloading(true);
        try {
            if (typeof window.__qgateUpdateSW === 'function') {
                await window.__qgateUpdateSW(true);
            }
        } catch {
            /* fallback to hard reload */
        }
        window.location.reload();
    };

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 left-1/2 z-50 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-teal-500/40 bg-slate-900/95 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur-md md:bottom-5"
        >
            <div className="min-w-0">
                <div className="font-bold text-teal-300">Versi baru System-QGate tersedia</div>
                <div className="text-[11px] text-slate-300">
                    Muat ulang agar fitur &amp; rumus terbaru langsung aktif.
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
                <button
                    type="button"
                    disabled={reloading}
                    onClick={() => void handleReload()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-50"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} />
                    Muat Ulang
                </button>
                <button
                    type="button"
                    onClick={() => setUpdateReady(false)}
                    aria-label="Tutup pemberitahuan"
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
};
