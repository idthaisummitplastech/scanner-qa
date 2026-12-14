import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Barcode, Camera, CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';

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
    const hasNativeHoneywell =
        typeof window !== 'undefined' &&
        Boolean(
            (window as unknown as { QGateHoneywell?: { isAvailable?: () => boolean } })
                .QGateHoneywell?.isAvailable?.()
        );
    const [useCameraOnHoneywell, setUseCameraOnHoneywell] = useState(false);
    const [starting, setStarting] = useState(false);
    const [cameraError, setCameraError] = useState('');

    useEffect(() => {
        if (isOpen) {
            setUseCameraOnHoneywell(false);
        }
    }, [isOpen]);

    const shouldRunPhoneCamera = isOpen && (!hasNativeHoneywell || useCameraOnHoneywell);

    useEffect(() => {
        const forceReleaseModalTracks = () => {
            try {
                const root = document.getElementById(containerId);
                if (!root) return;
                root.querySelectorAll('video').forEach((video) => {
                    const stream = video.srcObject as MediaStream | null;
                    if (stream) {
                        stream.getTracks().forEach((track) => {
                            try {
                                track.stop();
                            } catch {
                                /* ignore */
                            }
                        });
                        video.srcObject = null;
                    }
                });
            } catch {
                /* ignore */
            }
        };

        if (!shouldRunPhoneCamera) {
            setStarting(false);
            setCameraError('');
            forceReleaseModalTracks();
            return;
        }
        let active = true;
        setStarting(true);
        setCameraError('');

        const start = async () => {
            try {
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
                    experimentalFeatures: {
                        useBarCodeDetectorIfSupported: true,
                    },
                    verbose: false,
                });
                scannerRef.current = qr;

                const scanConfig = {
                    fps: 12,
                    qrbox: { width: 250, height: 170 },
                };

                const onDecode = (decodedText: string) => {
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
                };

                // Prefer facingMode: 'environment' first (avoids picking Honeywell's non-video 2D imager device by ID)
                try {
                    await qr.start({ facingMode: 'environment' }, scanConfig, onDecode, () => {});
                } catch {
                    if (!active) return;
                    const cameras = await Html5Qrcode.getCameras();
                    if (!active) return;
                    if (!cameras || cameras.length === 0) {
                        setCameraError(
                            'Kamera tidak terdeteksi atau izin kamera belum diberikan. Buka Pengaturan Android -> Aplikasi -> System-QGate -> Izin Kamera, atau langsung tembak laser Honeywell EDA52.'
                        );
                        setStarting(false);
                        return;
                    }
                    const backCam =
                        cameras.find((c) => /back|rear|environment/i.test(c.label)) ||
                        cameras[cameras.length - 1];
                    await qr.start(backCam.id, scanConfig, onDecode, () => {});
                }
                if (!active) {
                    try {
                        await qr.stop();
                    } catch {
                        /* ignore */
                    }
                    try {
                        qr.clear();
                    } catch {
                        /* ignore */
                    }
                    forceReleaseModalTracks();
                    return;
                }
                setStarting(false);
            } catch (err) {
                forceReleaseModalTracks();
                if (!active) return;
                setCameraError(
                    err instanceof Error
                        ? `Gagal membuka kamera: ${err.message}. Pastikan izin kamera aktif di Pengaturan Android atau gunakan tombol laser Honeywell EDA52.`
                        : 'Gagal membuka kamera perangkat. Pastikan izin kamera aktif atau gunakan tombol laser Honeywell.'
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
                        forceReleaseModalTracks();
                    });
            } else {
                forceReleaseModalTracks();
            }
        };
    }, [shouldRunPhoneCamera, containerId, continuous]);

    // Also accept Honeywell EDA52 native hardware 2D laser scan while modal is open
    useEffect(() => {
        if (!isOpen) return;
        const onHardwareScan = (ev: Event) => {
            const clean = (ev as CustomEvent<{ code?: string }>).detail?.code?.trim() || '';
            if (!clean) return;
            ev.preventDefault();
            const now = Date.now();
            if (lastScanRef.current.code === clean && now - lastScanRef.current.at < 1000) {
                return;
            }
            lastScanRef.current = { code: clean, at: now };
            void Promise.resolve(onScanRef.current(clean)).then(() => {
                if (!continuous) {
                    onCloseRef.current();
                }
            });
        };
        window.addEventListener('qgate:hardware-scan', onHardwareScan);
        return () => window.removeEventListener('qgate:hardware-scan', onHardwareScan);
    }, [isOpen, continuous]);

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
                    {hasNativeHoneywell && !useCameraOnHoneywell ? (
                        <div className="rounded-xl border border-teal-500/40 bg-slate-900/95 p-5 text-center space-y-3">
                            <div className="w-12 h-12 mx-auto rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-400 animate-pulse">
                                <Barcode className="w-6 h-6" />
                            </div>
                            <div className="space-y-1">
                                <p className="text-xs font-bold text-white">
                                    Mode Laser Honeywell EDA52 Aktif
                                </p>
                                <p className="text-[11px] text-slate-300 leading-relaxed">
                                    Kamera HP dinonaktifkan agar sensor laser bawaan bebas digunakan tanpa bentrok hardware. Tekan tombol scan fisik di samping unit atau tombol di bawah.
                                </p>
                            </div>
                            <div className="flex flex-col gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        (window as unknown as { QGateHoneywell?: { triggerScan?: () => void } })
                                            .QGateHoneywell?.triggerScan?.();
                                    }}
                                    className="neu-btn-primary w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
                                >
                                    <Barcode className="w-4 h-4" />
                                    Tembak Laser Honeywell 2D
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setUseCameraOnHoneywell(true)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 px-3 py-2 text-[11px] font-semibold text-slate-200 transition"
                                >
                                    <Camera className="w-3.5 h-3.5" />
                                    Beralih ke Kamera HP (Nonaktifkan Laser)
                                </button>
                            </div>
                        </div>
                    ) : cameraError ? (
                        <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{cameraError}</span>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="relative rounded-xl overflow-hidden bg-black min-h-[250px] flex items-center justify-center">
                                {starting && (
                                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                                        <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
                                        <span>Menyalakan kamera...</span>
                                    </div>
                                )}
                                <div id={containerId} className="w-full" />
                            </div>
                            {hasNativeHoneywell && useCameraOnHoneywell && (
                                <button
                                    type="button"
                                    onClick={() => setUseCameraOnHoneywell(false)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-950/50 hover:bg-teal-950 px-3 py-2 text-[11px] font-semibold text-teal-200 transition"
                                >
                                    <Barcode className="w-3.5 h-3.5" />
                                    Matikan Kamera &amp; Kembali ke Laser Honeywell
                                </button>
                            )}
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
