import React, { useState, useEffect, useRef } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { useStation } from '../context/StationContext';
import { useAuth } from '../context/AuthContext';
import { detectAutoPlantFromGps, PlantCode } from '../utils/plantLocation';
import { apiRequest, formatBytes } from '../utils/api';
import { FolderVideo, BarcodeFolder } from '../types';

interface LocalScanItem {
  status: 'MATCH' | 'NOT_FOUND';
  barcode: string;
  folder?: BarcodeFolder | null;
  videos: FolderVideo[];
  message: string;
  timestamp: string;
}
import { VideoModal } from '../components/VideoModal';
import { FullscreenLoopPlayer } from '../components/FullscreenLoopPlayer';
import { Skeleton } from '../components/Skeleton';
import confetti from 'canvas-confetti';
import { 
  Camera, 
  CameraOff, 
  Barcode, 
  Keyboard, 
  CheckCircle2, 
  AlertTriangle, 
  Play, 
  RefreshCw, 
  Monitor, 
  Clock, 
  History,
  FileVideo,
  Volume2,
  HelpCircle,
  Lock,
  QrCode
} from 'lucide-react';

export const PublicScanner: React.FC = () => {
  const { user } = useAuth();
  const { computerCode, computerName, clientIp, isLockedByIp, setIsModalOpen: openStationModal } = useStation();
  const [detectedPlant, setDetectedPlant] = useState<PlantCode>('KIIC');
  const detectedPlantRef = useRef<PlantCode>('KIIC');
  detectedPlantRef.current = detectedPlant;

  useEffect(() => {
    let alive = true;
    void detectAutoPlantFromGps(user?.plant).then((res) => {
      if (alive) setDetectedPlant(res.plant);
    });
    return () => {
      alive = false;
    };
  }, [user?.plant]);

  const hasNativeHoneywell =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { QGateHoneywell?: { isAvailable?: () => boolean } })
        .QGateHoneywell?.isAvailable?.()
    );
  const isHoneywellPdt =
    hasNativeHoneywell ||
    (typeof navigator !== 'undefined' && /EDA5|Honeywell/i.test(navigator.userAgent || ''));

  // Scan modes: 'camera' | 'gun' | 'manual' (default to 'gun' on Honeywell EDA52 APK & PWA so Camera 0 never blocks 2D laser)
  const [scanMode, setScanMode] = useState<'camera' | 'gun' | 'manual'>(() =>
    isHoneywellPdt ? 'gun' : 'camera'
  );
  const scanModeRef = useRef(scanMode);
  scanModeRef.current = scanMode;
  const gunWedgeInputRef = useRef<HTMLInputElement | null>(null);
  const [gunWedgeBuffer, setGunWedgeBuffer] = useState('');
  const gunWedgeDebounceRef = useRef<number | null>(null);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [manualInput, setManualInput] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Scan results
  const [lastScanResult, setLastScanResult] = useState<LocalScanItem | null>(null);

  // Video preview modal state
  const [previewVideo, setPreviewVideo] = useState<FolderVideo | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isFullscreenLoopOpen, setIsFullscreenLoopOpen] = useState<boolean>(false);

  // Refs to prevent scan re-triggering while video is playing for the same barcode
  const isFullscreenLoopOpenRef = useRef<boolean>(false);
  isFullscreenLoopOpenRef.current = isFullscreenLoopOpen;
  const currentPlayingBarcodeRef = useRef<string>('');

  // Recent scans local feed
  const [recentLocalScans, setRecentLocalScans] = useState<LocalScanItem[]>([]);

  // Sound beep on scan
  const playBeep = (isSuccess: boolean) => {
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.type = isSuccess ? 'sine' : 'sawtooth';
      osc.frequency.setValueAtTime(isSuccess ? 880 : 320, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      osc.start();
      osc.stop(audioCtx.currentTime + (isSuccess ? 0.15 : 0.35));
    } catch {
      // Audio not permitted or not supported
    }
  };

  // Perform scan API call
  const handleProcessBarcode = async (barcodeString: string) => {
    const clean = barcodeString.trim();
    if (!clean) return;

    setIsLoading(true);
    try {
      const isCustomerUser = user?.plant === 'CUSTOMER';
      const res = await apiRequest<{
        success: boolean;
        status: 'MATCH' | 'NOT_FOUND';
        barcode: string;
        folder: BarcodeFolder | null;
        videos: FolderVideo[];
        message: string;
        timestamp: string;
      }>('/scan', {
        method: 'POST',
        body: JSON.stringify({
          barcode: clean,
          computer_code: computerCode,
          computer_name: computerName,
          ...(isCustomerUser ? {} : { plant: detectedPlantRef.current }),
        }),
      });

      const isMatch = res.status === 'MATCH';
      playBeep(isMatch);

      if (isMatch) {
        confetti({
          particleCount: 35,
          spread: 60,
          origin: { y: 0.7 },
          colors: ['#14b8a6', '#10b981', '#38bdf8'],
        });
      }

      const scanItem = {
        status: res.status,
        barcode: res.barcode,
        folder: res.folder,
        videos: res.videos || [],
        message: res.message,
        timestamp: res.timestamp || new Date().toISOString(),
      };

      setLastScanResult(scanItem);
      setRecentLocalScans((prev) => [scanItem, ...prev.slice(0, 9)]);

      // Auto-play videos 1 by 1 in fullscreen looping mode if match has videos!
      if (isMatch && res.videos && res.videos.length > 0) {
        currentPlayingBarcodeRef.current = res.barcode;
        setIsFullscreenLoopOpen(true);
      }
    } catch (err: unknown) {
      playBeep(false);
      setLastScanResult({
        status: 'NOT_FOUND',
        barcode: clean,
        videos: [],
        message: (err instanceof Error ? err.message : String(err)) || 'Failed to process barcode scan.',
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Camera states
  const [targetFormat, setTargetFormat] = useState<'auto' | '1d' | '2d'>('auto');
  const [availableCameras, setAvailableCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');

  // 1. Camera scanner using html5-qrcode
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraGenRef = useRef<number>(0);
  const isScanningRef = useRef<boolean>(false);

  const forceReleaseQrVideoTracks = () => {
    try {
      const root = document.getElementById('qr-reader');
      if (!root) return;
      const videos = root.querySelectorAll('video');
      videos.forEach((video) => {
        const stream = video.srcObject as MediaStream | null;
        if (stream) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore
            }
          });
          video.srcObject = null;
        }
      });
    } catch {
      // ignore DOM cleanup failure
    }
  };

  // Enumerate cameras ONLY when user enters Camera mode (prevents Honeywell CameraHAL lock when using 2D laser)
  useEffect(() => {
    if (scanMode !== 'camera' || availableCameras.length > 0) return;
    let active = true;
    Html5Qrcode.getCameras()
      .then((devices) => {
        if (!active) return;
        if (devices && devices.length > 0) {
          setAvailableCameras(devices);
          if (!selectedCameraId) {
            const rear =
              devices.find((d) => /back|rear|environment/i.test(d.label)) ||
              devices[devices.length - 1];
            setSelectedCameraId(rear.id);
          }
        }
      })
      .catch((err) => console.warn('Could not enumerate cameras:', err));
    return () => {
      active = false;
    };
  }, [scanMode, availableCameras.length, selectedCameraId]);

  // Native Android Honeywell EDA52 hardware scanner bridge
  const handleProcessBarcodeRef = useRef(handleProcessBarcode);
  handleProcessBarcodeRef.current = handleProcessBarcode;
  useEffect(() => {
    const onNativeScan = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code?.trim() || '';
      if (!code || isScanningRef.current) return;
      ev.preventDefault();
      if (isFullscreenLoopOpenRef.current && currentPlayingBarcodeRef.current === code) {
        return;
      }
      isScanningRef.current = true;
      void handleProcessBarcodeRef.current(code);
      window.setTimeout(() => {
        isScanningRef.current = false;
      }, 1500);
    };
    window.addEventListener('qgate:hardware-scan', onNativeScan);
    return () => window.removeEventListener('qgate:hardware-scan', onNativeScan);
  }, []);

  const stopCamera = async () => {
    cameraGenRef.current += 1;
    const current = scannerRef.current;
    scannerRef.current = null;
    if (current) {
      try {
        await current.stop();
      } catch {
        // ignore if mid-start
      }
      try {
        current.clear();
      } catch {
        // ignore
      }
    }
    forceReleaseQrVideoTracks();
    setIsCameraActive(false);
  };

  const startCamera = async (cameraIdOverride?: string, formatOverride?: 'auto' | '1d' | '2d') => {
    const myGen = ++cameraGenRef.current;
    try {
      const prev = scannerRef.current;
      scannerRef.current = null;
      if (prev) {
        try {
          await prev.stop();
          prev.clear();
        } catch {
          // ignore
        }
      }
      forceReleaseQrVideoTracks();
      if (myGen !== cameraGenRef.current || scanModeRef.current !== 'camera') return;

      const html5QrCode = new Html5Qrcode('qr-reader');
      scannerRef.current = html5QrCode;

      const activeFormat = formatOverride || targetFormat;

      // Full formats list including standard 1D linear codes
      const formatsToSupport = [
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.DATA_MATRIX,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.CODE_93,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODABAR,
        Html5QrcodeSupportedFormats.ITF,
      ];

      // Dynamic viewfinder box tailored for 1D bar codes or 2D QR codes
      const getQrBox = () => {
        if (activeFormat === '1d') {
          // Wide horizontal box specifically optimized for linear 1D barcodes
          return { width: 330, height: 130 };
        } else if (activeFormat === '2d') {
          // Square box for QR Code / DataMatrix
          return { width: 230, height: 230 };
        }
        // Auto / combined
        return { width: 320, height: 190 };
      };

      const config = {
        fps: 20,
        qrbox: getQrBox(),
        aspectRatio: 1.333333,
        formatsToSupport,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true, // Uses native Google Chrome/Edge hardware BarcodeDetector engine!
        },
        videoConstraints: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      };

      const activeCamId = cameraIdOverride !== undefined ? cameraIdOverride : selectedCameraId;
      const cameraSource = activeCamId
        ? { deviceId: { exact: activeCamId } }
        : { facingMode: 'environment' };

      const onDecoded = (decodedText: string) => {
        if (decodedText && !isScanningRef.current) {
          const cleanCode = decodedText.trim();
          // If currently playing fullscreen video for this exact barcode, do NOT interrupt playback
          if (isFullscreenLoopOpenRef.current && currentPlayingBarcodeRef.current === cleanCode) {
            return;
          }

          isScanningRef.current = true;
          handleProcessBarcode(cleanCode);
          setTimeout(() => {
            isScanningRef.current = false;
          }, 2000);
        }
      };

      try {
        await html5QrCode.start(cameraSource, config, onDecoded, () => {});
      } catch {
        if (myGen !== cameraGenRef.current || scanModeRef.current !== 'camera') {
          forceReleaseQrVideoTracks();
          return;
        }
        // Fallback cleanly to rear environment camera if specific deviceId failed (e.g. Honeywell EDA52)
        await html5QrCode.start({ facingMode: 'environment' }, config, onDecoded, () => {});
      }

      // If caller navigated away or switched back to Honeywell Laser while camera.start() was connecting, release immediately!
      if (myGen !== cameraGenRef.current || scanModeRef.current !== 'camera') {
        try {
          await html5QrCode.stop();
        } catch {
          // ignore
        }
        try {
          html5QrCode.clear();
        } catch {
          // ignore
        }
        forceReleaseQrVideoTracks();
        if (scannerRef.current === html5QrCode) {
          scannerRef.current = null;
        }
        setIsCameraActive(false);
        return;
      }

      setIsCameraActive(true);
    } catch (err) {
      forceReleaseQrVideoTracks();
      console.warn('Failed to start camera:', err);
      setIsCameraActive(false);
    }
  };

  useEffect(() => {
    if (scanMode === 'camera') {
      void startCamera();
    } else {
      void stopCamera();
    }

    return () => {
      void stopCamera();
    };
  }, [scanMode, selectedCameraId, targetFormat]);

  // Restart camera when exiting native fullscreen (fixes black screen after closing FullscreenLoopPlayer)
  useEffect(() => {
    const handleFullscreenExit = async () => {
      // Only act when EXITING fullscreen (not entering)
      if (!document.fullscreenElement && scanMode === 'camera' && !isFullscreenLoopOpen) {
        // Wait for browser to finalize layout after fullscreen exit
        await new Promise(resolve => setTimeout(resolve, 500));
        try {
          await startCamera();
        } catch (err) {
          console.warn('Camera restart after fullscreen exit failed:', err);
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenExit);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenExit);
  }, [scanMode, selectedCameraId, targetFormat, isFullscreenLoopOpen]);

  // 2. Hardware Barcode Gun listener (Interprets rapid keystrokes + Enter key)
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in an input field
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      const currentTime = Date.now();
      const diff = currentTime - lastKeyTime;
      lastKeyTime = currentTime;

      // Barcode scanners type very rapidly (typically < 50ms between keys)
      if (e.key === 'Enter') {
        if (buffer.length >= 2) {
          const cleanBuffer = buffer.trim();
          // If currently playing video for this barcode, do not restart
          if (isFullscreenLoopOpenRef.current && currentPlayingBarcodeRef.current === cleanBuffer) {
            buffer = '';
            return;
          }
          handleProcessBarcode(cleanBuffer);
          buffer = '';
        }
      } else if (e.key.length === 1) {
        if (diff > 200) {
          buffer = ''; // reset buffer if human typing slowly
        }
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [computerCode, computerName]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualInput.trim()) {
      handleProcessBarcode(manualInput.trim());
      setManualInput('');
    }
  };


  return (
    <div className="min-h-[calc(100vh-3.5rem)] px-3.5 sm:px-6 py-4 sm:py-6 max-w-7xl mx-auto space-y-5 w-full">
      {/* Top Station Banner */}
      <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-teal-500/10 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center text-teal-600 dark:text-teal-400 shrink-0">
            <Monitor className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] uppercase font-semibold tracking-wider flex items-center gap-1.5 ${
                isLockedByIp ? 'text-amber-600 dark:text-amber-400' : 'text-teal-600 dark:text-teal-400'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isLockedByIp ? 'bg-amber-500' : 'bg-teal-500'}`} />
                {isLockedByIp ? `Terkunci IP (${clientIp || '127.0.0.1'})` : 'Stasiun Quality Gate Aktif'}
              </span>
              {user?.plant === 'CUSTOMER' && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  Customer · Lintas Plant
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{computerName}</h2>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-teal-700 dark:text-teal-300 font-semibold border border-slate-200 dark:border-slate-700">
                {computerCode}
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={() => openStationModal(true)}
          className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition flex items-center justify-center gap-1.5 shrink-0"
        >
          {isLockedByIp ? (
            <>
              <Lock className="w-3.5 h-3.5 text-amber-500" />
              <span>Info Kunci Station</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Ganti Workstation</span>
            </>
          )}
        </button>
      </div>

      {/* Main Grid: Scanner Left & Result Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Scanner Interface (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
            {/* Mode Tabs */}
            <div className="grid grid-cols-3 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setScanMode('camera')}
                className={`py-2 px-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  scanMode === 'camera'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Kamera</span>
              </button>
              <button
                onClick={() => setScanMode('gun')}
                className={`py-2 px-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  scanMode === 'gun'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Barcode className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Scanner</span>
              </button>
              <button
                onClick={() => setScanMode('manual')}
                className={`py-2 px-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  scanMode === 'manual'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Manual</span>
              </button>
            </div>

            {/* Mode Content: Camera Scan */}
            {scanMode === 'camera' && (
              <div className="space-y-3">
                {/* Target Barcode Type Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-1.5 bg-slate-900/90 rounded-xl border border-slate-800 text-xs">
                  <span className="text-slate-400 font-medium pl-1 text-[11px]">Barcode Type:</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setTargetFormat('auto')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                        targetFormat === 'auto'
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetFormat('1d')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition ${
                        targetFormat === '1d'
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <Barcode className="w-3.5 h-3.5" />
                      <span>Linear (1D)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetFormat('2d')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition ${
                        targetFormat === '2d'
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>2D (QR)</span>
                    </button>
                  </div>
                </div>

                {/* Camera Viewport */}
                <div className="relative rounded-2xl overflow-hidden bg-black border-2 border-slate-700 aspect-[4/3] w-full shadow-inner">
                  <div id="qr-reader" className="w-full h-full"></div>

                  {/* Laser overlay animation */}
                  {isCameraActive && (
                    <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-4">
                      <div className="w-full border-b-2 border-teal-400 shadow-[0_0_15px_#2dd4bf] animate-laser"></div>
                      <div className="flex justify-between text-teal-300 text-[11px] font-mono font-semibold bg-slate-900/80 px-2.5 py-1 rounded-lg border border-teal-500/30 backdrop-blur-sm self-center">
                        {targetFormat === '1d' 
                          ? 'Focus: 1D Linear Barcode' 
                          : targetFormat === '2d' 
                            ? 'Focus: 2D QR Code' 
                            : 'Supports 1D & 2D Barcodes'}
                      </div>
                    </div>
                  )}

                  {!isCameraActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <CameraOff className="w-10 h-10 text-slate-500 mx-auto" />
                      <p className="text-xs text-slate-400">
                        Camera is inactive or access permission was denied.
                      </p>
                      <button
                        onClick={() => startCamera()}
                        className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-xl transition shadow-lg shadow-teal-900/40"
                      >
                        Enable Camera
                      </button>
                    </div>
                  )}
                </div>

                {/* Camera device selection if multiple available */}
                {availableCameras.length > 1 && (
                  <div className="flex items-center justify-between gap-2 px-1 text-xs">
                    <span className="text-slate-400">Select Camera Device:</span>
                    <select
                      value={selectedCameraId}
                      onChange={(e) => setSelectedCameraId(e.target.value)}
                      className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1 outline-none focus:border-teal-500 max-w-[200px] truncate"
                    >
                      {availableCameras.map((cam, idx) => (
                        <option key={cam.id} value={cam.id}>
                          {cam.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 1D Barcode Guidance Tip */}
                <div className="p-3 bg-teal-950/40 border border-teal-800/40 rounded-xl flex items-start gap-2.5 text-[11px] text-teal-300/90 leading-relaxed">
                  <HelpCircle className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-teal-200 block mb-0.5">💡 Tips for Scanning Linear Barcodes with Laptop Webcams:</span>
                    Laptop webcams often have <span className="text-white font-medium">fixed focus</span> lenses. Keep the barcode approx. <span className="text-white font-bold">±15 - 25 cm</span> away from the lens for sharp lines and position it <span className="text-white font-medium">horizontally straight</span>.
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 px-1 pt-1">
                  <span className="flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-teal-400" /> Audio beep on successful scan
                  </span>
                  {isCameraActive && (
                    <button
                      onClick={stopCamera}
                      className="text-slate-400 hover:text-rose-400 transition"
                    >
                      Turn Off Camera
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Mode Content: Barcode Gun / Native Honeywell 2D Laser */}
            {scanMode === 'gun' && (
              <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/90 border border-slate-700/80 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-teal-500/15 border border-teal-500/30 text-teal-400 flex items-center justify-center mx-auto animate-pulse">
                  <Barcode className="w-8 h-8" />
                </div>
                <div>
                  <h4 className="font-bold text-white text-sm">
                    {isHoneywellPdt ? 'Laser 2D Honeywell EDA52 Siap' : 'Scanner Barcode / Laser Siap'}
                  </h4>
                  <p className="text-xs text-slate-300 mt-1.5 max-w-xs mx-auto leading-relaxed">
                    {hasNativeHoneywell
                      ? 'Kamera HP dimatikan otomatis agar sensor laser Honeywell bebas digunakan tanpa bentrok hardware. Tekan tombol scan fisik di samping unit atau tombol di bawah.'
                      : 'Kamera HP dimatikan agar laser Honeywell bebas konflik hardware. Fokuskan kotak di bawah lalu tekan pelatuk laser (pastikan Settings > Honeywell Settings > Scanning > Internal Scanner > Default profile > Data Processing Settings > Wedge aktif jika memakai Chrome/PWA).'}
                  </p>
                </div>

                {hasNativeHoneywell && (
                  <button
                    type="button"
                    onClick={() => {
                      (window as unknown as { QGateHoneywell?: { triggerScan?: () => void } })
                        .QGateHoneywell?.triggerScan?.();
                    }}
                    className="neu-btn-primary w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold text-white"
                  >
                    <Barcode className="w-4 h-4" />
                    Tembak Laser Honeywell 2D
                  </button>
                )}

                <input
                  ref={gunWedgeInputRef}
                  type="text"
                  inputMode="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={gunWedgeBuffer}
                  onChange={(e) => {
                    const val = e.target.value;
                    setGunWedgeBuffer(val);
                    if (gunWedgeDebounceRef.current !== null) {
                      window.clearTimeout(gunWedgeDebounceRef.current);
                    }
                    const cleaned = val.replace(/[\r\n\t]+/g, '').trim();
                    if (val.includes('\n') || val.includes('\r')) {
                      setGunWedgeBuffer('');
                      if (cleaned.length >= 2) void handleProcessBarcode(cleaned);
                      return;
                    }
                    if (cleaned.length >= 2) {
                      gunWedgeDebounceRef.current = window.setTimeout(() => {
                        gunWedgeDebounceRef.current = null;
                        setGunWedgeBuffer('');
                        void handleProcessBarcode(cleaned);
                      }, 180);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      if (gunWedgeDebounceRef.current !== null) {
                        window.clearTimeout(gunWedgeDebounceRef.current);
                        gunWedgeDebounceRef.current = null;
                      }
                      const code = gunWedgeBuffer.trim();
                      setGunWedgeBuffer('');
                      if (code.length >= 2) void handleProcessBarcode(code);
                    }
                  }}
                  placeholder="Klik di sini jika memakai PWA + Keyboard Wedge..."
                  aria-label="Penerima Scanner Wedge Honeywell"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-center text-[11px] font-mono text-teal-300 placeholder:text-slate-400 focus:border-teal-400 focus:outline-none"
                />
              </div>
            )}

            {/* Mode Content: Manual Input */}
            {scanMode === 'manual' && (
              <form onSubmit={handleManualSubmit} className="space-y-3">
                <label className="block text-xs font-semibold text-slate-300">
                  Enter Barcode Code / Part Number:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="e.g. PART-9942-X"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    className="flex-1 px-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                  />
                  <button
                    type="submit"
                    disabled={isLoading || !manualInput.trim()}
                    className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <span>Search</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Tips Info Card */}
          <div className="p-4 rounded-2xl bg-[#0f172a]/60 border border-slate-800 flex items-start gap-3">
            <HelpCircle className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-400 leading-relaxed">
              Every scan is automatically recorded into the quality gate audit logs. SOP inspection videos can be streamed directly without downloading files to the workstation.
            </div>
          </div>
        </div>

        {/* Right Column: Scan Result & Inspection Videos (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {isLoading && (
            <div
              role="status"
              aria-busy="true"
              className="p-6 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-5 shadow-xl"
            >
              <span className="sr-only">Mencari folder video SOP...</span>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1">
                  <Skeleton className="w-11 h-11 rounded-xl shrink-0" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-44 rounded-lg" />
                    <Skeleton className="h-3 w-64 max-w-full rounded" />
                  </div>
                </div>
                <Skeleton className="h-6 w-20 rounded-full shrink-0" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
              </div>
            </div>
          )}

          {!isLoading && lastScanResult && (
            <div
              className={`p-6 rounded-2xl border transition-all duration-300 shadow-2xl space-y-5 ${
                lastScanResult.status === 'MATCH'
                  ? 'bg-gradient-to-b from-[#0c2423] to-[#0f172a] border-emerald-500/40'
                  : 'bg-gradient-to-b from-[#241115] to-[#0f172a] border-rose-500/40'
              }`}
            >
              {/* Result Status Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold shrink-0 ${
                      lastScanResult.status === 'MATCH'
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {lastScanResult.status === 'MATCH' ? (
                      <CheckCircle2 className="w-6 h-6" />
                    ) : (
                      <AlertTriangle className="w-6 h-6" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full tracking-wider ${
                          lastScanResult.status === 'MATCH'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {lastScanResult.status === 'MATCH' ? 'MATCH / FOUND' : 'NOT FOUND'}
                      </span>
                      <span className="text-xs text-slate-400 flex items-center gap-1 font-mono">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(lastScanResult.timestamp).toLocaleTimeString('en-US')}
                      </span>
                    </div>
                    <h3 className="font-mono text-xl sm:text-2xl font-black text-white mt-1">
                      {lastScanResult.barcode}
                    </h3>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block uppercase font-bold">Scan Station</span>
                  <span className="text-xs font-mono font-semibold text-teal-400">
                    {computerCode}
                  </span>
                </div>
              </div>

              {/* Match Details & Instructions */}
              {lastScanResult.status === 'MATCH' && (
                <div className="space-y-4">
                  {lastScanResult.folder?.part_name && (
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">
                        Component / Part Name:
                      </span>
                      <p className="text-sm font-bold text-teal-300 mt-0.5">
                        {lastScanResult.folder.part_name}
                      </p>
                      {lastScanResult.folder.description && (
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                          {lastScanResult.folder.description}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Inspection Videos Section */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <FileVideo className="w-4 h-4 text-teal-400" />
                        SOP Inspection Video List ({lastScanResult.videos.length})
                      </h4>
                      {lastScanResult.videos.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIsFullscreenLoopOpen(true)}
                          className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-teal-950"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play Fullscreen (Looping)</span>
                        </button>
                      )}
                    </div>

                    {lastScanResult.videos.length === 0 ? (
                      <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
                        This barcode folder does not have inspection videos uploaded yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {lastScanResult.videos.map((vid, idx) => (
                          <div
                            key={vid.id}
                            className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-teal-500/50 transition flex flex-col justify-between gap-3 group"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="w-5 h-5 rounded-md bg-teal-500/20 text-teal-400 text-xs font-bold flex items-center justify-center shrink-0">
                                  {idx + 1}
                                </span>
                                <h5 className="text-xs font-bold text-white truncate group-hover:text-teal-300 transition">
                                  {vid.original_name}
                                </h5>
                              </div>
                              <p className="text-[11px] text-slate-400 mt-1 pl-7">
                                Size: {formatBytes(vid.file_size)}
                              </p>
                            </div>

                            <button
                              onClick={() => setIsFullscreenLoopOpen(true)}
                              className="w-full py-2 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-teal-950"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Play Fullscreen (Looping)</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Not Found Details */}
              {lastScanResult.status === 'NOT_FOUND' && (
                <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 space-y-2">
                  <p className="text-xs text-rose-200 leading-relaxed">
                    Barcode code <strong>{lastScanResult.barcode}</strong> was not found in the system folders.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    This incident has been recorded in the inspection logs for station{' '}
                    <strong className="text-white">{computerName}</strong>. If this product is valid, please contact a Quality Admin to register the barcode and upload SOP inspection videos.
                  </p>
                </div>
              )}
            </div>
          )}

          {!isLoading && !lastScanResult && (
            <div className="p-12 rounded-2xl bg-[#0f172a] border border-slate-800 flex flex-col items-center justify-center text-center space-y-4 shadow-xl">
              <div className="w-16 h-16 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-teal-400 flex items-center justify-center">
                <Barcode className="w-8 h-8" />
              </div>
              <div className="max-w-sm">
                <h3 className="text-base font-bold text-white">Waiting for Barcode Scan</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Scan a 2D QR Code or 1D barcode using camera or Barcode Gun. Verification result and inspection video will appear here automatically.
                </p>
              </div>
            </div>
          )}

          {/* Recent Scans in this session */}
          {recentLocalScans.length > 0 && (
            <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <History className="w-4 h-4 text-teal-400" />
                Recent Scans History at This Station
              </h4>

              <div className="space-y-2">
                {recentLocalScans.map((item, index) => (
                  <div
                    key={index}
                    className="p-3 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          item.status === 'MATCH' ? 'bg-emerald-400' : 'bg-rose-400'
                        }`}
                      ></span>
                      <div>
                        <span className="font-mono font-bold text-white">{item.barcode}</span>
                        {item.folder?.part_name && (
                          <span className="text-slate-400 ml-2">&bull; {item.folder.part_name}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-400">
                        {new Date(item.timestamp).toLocaleTimeString('en-US')}
                      </span>
                      <span
                        className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                          item.status === 'MATCH'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-rose-950 text-rose-300 border border-rose-800'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Instant Video Player Modal */}
      <VideoModal
        video={previewVideo}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setPreviewVideo(null);
        }}
      />

      {/* Fullscreen sequential video loop player: 1 by 1 fullscreen, infinite loop */}
      {isFullscreenLoopOpen && lastScanResult && lastScanResult.videos && lastScanResult.videos.length > 0 && (
        <FullscreenLoopPlayer
          isOpen={isFullscreenLoopOpen}
          videos={lastScanResult.videos}
          barcode={lastScanResult.barcode}
          partName={lastScanResult.folder?.part_name}
          onClose={() => {
            setIsFullscreenLoopOpen(false);
            currentPlayingBarcodeRef.current = '';
          }}
        />
      )}
    </div>
  );
};
