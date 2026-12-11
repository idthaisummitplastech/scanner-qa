import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';

interface QrBarcodeScannerModalProps {
    isOpen: boolean;
    title?: string;
    subtitle?: string;
    continuous?: boolean;
    statusMessage?: { type: 'ok' | 'err'; text: string } | null;
    onScan: (decodedText: string) => void | Promise<void>;
    onClose: () => void;
}

export const QrBarcodeScannerModal: React.FC<QrBarcodeScannerModalProps> = ({
    isOpen,
    title = 'Scan QR / Barcode',
    subtitle = 'Arahkan kamera ke label QR Code atau Barcode 1D.',
    continuous = true,
    statusMessage,
    onScan,
    onClose,
}) => {
    const rawId = useId();
    const containerId = `master-qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const scannerRef = useRef<Html5Qrcode | null>(null);
    const onScanRef = useRef(onScan);
    onScanRef.current = onScan;
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
    const [starting, setStarting] = useState(false);
    const [cameraError, setCameraError] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        let active = true;
        setStarting(true);
        setCameraError('');

        const start = async () => {
            try {
                const cameras = await Html5Qrcode.getCameras();
                if (!active) return;
                if (!cameras || cameras.length === 0) {
                    setCameraError(
                        'Kamera tidak terdeteksi pada perangkat ini. Anda tetap bisa scan langsung memakai Honeywell / USB scanner di kolom pencarian.'
                    );
                    setStarting(false);
                    return;
                }
                const backCam =
                    cameras.find((c) => /back|rear|environment/i.test(c.label)) ||
                    cameras[cameras.length - 1];

                const qr = new Html5Qrcode(containerId, {
                    formatsToSupport: [
                        Html5QrcodeSupportedFormats.QR_CODE,
                        Html5QrcodeSupportedFormats.CODE_128,
                        Html5QrcodeSupportedFormats.CODE_39,
                        Html5QrcodeSupportedFormats.CODE_93,
                        Html5QrcodeSupportedFormats.EAN_13,
                        Html5QrcodeSupportedFormats.EAN_8,
                        Html5QrcodeSupportedFormats.DATA_MATRIX,
                        Html5QrcodeSupportedFormats.ITF,
                    ],
                    verbose: false,
                });
                scannerRef.current = qr;

                await qr.start(
                    backCam.id,
                    {
                        fps: 10,
                        qrbox: { width: 240, height: 180 },
                    },
                    (decodedText) => {
                        const clean = decodedText.trim();
                        if (!clean) return;
                        const now = Date.now();
                        if (
                            lastScanRef.current.code === clean &&
                            now - lastScanRef.current.at < 1500
                        ) {
                            return;
                        }
                        lastScanRef.current = { code: clean, at: now };
                        void Promise.resolve(onScanRef.current(clean)).then(() => {
                            if (!continuous && active) {
                                onCloseRef.current();
                            }
                        });
                    },
                    () => {
                        // Ignore per-frame decode misses
                    }
                );
                if (active) setStarting(false);
            } catch (err) {
                if (!active) return;
                setCameraError(
                    err instanceof Error
                        ? `Gagal membuka kamera: ${err.message}. Pastikan izin kamera aktif atau gunakan scanner Honeywell / USB.`
                        : 'Gagal membuka kamera perangkat.'
                );
                setStarting(false);
            }
        };

        const timer = window.setTimeout(() => {
            void start();
        }, 60);

        return () => {
            active = false;
            window.clearTimeout(timer);
            const instance = scannerRef.current;
            scannerRef.current = null;
            if (instance) {
                instance
                    .stop()
                    .catch(() => undefined)
                    .finally(() => {
                        try {
                            instance.clear();
                        } catch {
                            /* ignore */
                        }
                    });
            }
        };
    }, [isOpen, containerId, continuous]);

    if (!isOpen) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs p-4 flex items-center justify-center"
            onClick={onClose}
        >
            <div
                className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <Camera className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {title}
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {subtitle}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Tutup kamera scanner"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-4 space-y-3">
                    {cameraError ? (
                        <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{cameraError}</span>
                        </div>
                    ) : (
                        <div className="relative rounded-xl overflow-hidden bg-black min-h-[250px] flex items-center justify-center">
                            {starting && (
                                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                                    <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
                                    <span>Menyalakan kamera...</span>
                                </div>
                            )}
                            <div id={containerId} className="w-full" />
                        </div>
                    )}

                    {statusMessage && (
                        <div
                            className={`rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2 border ${
                                statusMessage.type === 'ok'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500/40 text-rose-700 dark:text-rose-300'
                            }`}
                        >
                            {statusMessage.type === 'ok' ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                            ) : (
                                <AlertCircle className="w-4 h-4 shrink-0" />
                            )}
                            <span>{statusMessage.text}</span>
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {continuous
                                ? 'Mode scan beruntun aktif — pindai beberapa label lalu klik Selesai.'
                                : 'Kamera menutup otomatis setelah kode terbaca.'}
                        </span>
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold shrink-0"
                        >
                            Selesai
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
