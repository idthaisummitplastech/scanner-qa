import React, { useRef, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { FolderVideo } from '../types';
import { 
  X, 
  RefreshCw, 
  Volume2, 
  VolumeX, 
  SkipForward, 
  RotateCcw, 
  AlertTriangle,
  Maximize,
  Minimize,
  Expand,
  StretchHorizontal,
  Shrink,
  Play,
  Pause,
  Pin,
  PinOff
} from 'lucide-react';

interface FullscreenLoopPlayerProps {
  isOpen: boolean;
  videos: FolderVideo[];
  barcode: string;
  partName?: string;
  onClose: () => void;
}

type FitMode = 'cover' | 'fill' | 'contain';

export const FullscreenLoopPlayer: React.FC<FullscreenLoopPlayerProps> = ({
  isOpen,
  videos,
  barcode,
  partName,
  onClose,
}) => {
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [hasAutoplayFailedWithSound, setHasAutoplayFailedWithSound] = useState<boolean>(false);
  const [videoLoadError, setVideoLoadError] = useState<string | null>(null);
  
  // Fit mode state: 'cover' (full edge-to-edge without black bars), 'fill' (stretched), 'contain' (original ratio)
  const [fitMode, setFitMode] = useState<FitMode>(() => {
    const saved = localStorage.getItem('qgate_video_fit_mode');
    return (saved === 'fill' || saved === 'contain' || saved === 'cover') ? saved : 'cover';
  });

  // Native browser fullscreen state
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(Boolean(document.fullscreenElement));

  // Auto-hide controls state
  const [isControlsVisible, setIsControlsVisible] = useState<boolean>(true);
  const [isPinned, setIsPinned] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsTimeoutRef = useRef<any>(null);
  const toastTimeoutRef = useRef<any>(null);

  // Show a temporary HUD toast on mode switch
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2000);
  }, []);

  // Handle native browser fullscreen change
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Request native fullscreen automatically when opening
  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(0);
      setVideoLoadError(null);
      setIsPlaying(true);

      // Attempt native browser fullscreen
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {
          // Browser may block automatic fullscreen without direct gesture; user can click button
        });
      }
    }
  }, [isOpen, barcode]);

  // Handle auto-playing current video whenever index or isOpen changes
  useEffect(() => {
    if (!isOpen || !videos || videos.length === 0) return;

    setVideoLoadError(null);
    const video = videoRef.current;
    if (!video) return;

    video.currentTime = 0;

    const attemptPlay = async () => {
      try {
        video.muted = isMuted;
        await video.play();
        setIsPlaying(true);
      } catch (err: any) {
        console.warn('Autoplay with sound restricted by browser, fallback to muted autoplay:', err);
        setHasAutoplayFailedWithSound(true);
        setIsMuted(true);
        video.muted = true;
        try {
          await video.play();
          setIsPlaying(true);
        } catch (mutedErr) {
          console.error('Muted autoplay also failed:', mutedErr);
          setIsPlaying(false);
        }
      }
    };

    attemptPlay();
  }, [isOpen, currentIndex, videos, barcode]);

  // Auto-hide controls after 2.5 seconds of inactivity
  const handleUserActivity = useCallback(() => {
    setIsControlsVisible(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);

    if (!isPinned) {
      controlsTimeoutRef.current = setTimeout(() => {
        setIsControlsVisible(false);
      }, 2800);
    }
  }, [isPinned]);

  // Toggle native browser fullscreen
  const toggleNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        showToast('Mode: Layar Penuh Maksimal (F11)');
      } else {
        await document.exitFullscreen();
        showToast('Keluar dari Layar Penuh');
      }
    } catch (err) {
      console.warn('Fullscreen request failed:', err);
    }
  };

  // Change fit mode
  const changeFitMode = (mode: FitMode) => {
    setFitMode(mode);
    localStorage.setItem('qgate_video_fit_mode', mode);
    if (mode === 'cover') {
      showToast('Mode Layar: Penuh (Cover) - Tanpa Sisi Hitam');
    } else if (mode === 'fill') {
      showToast('Mode Layar: Regang Penuh (Stretch 100%)');
    } else {
      showToast('Mode Layar: Asli Proporsional (Fit)');
    }
  };

  // Cycle through fit modes
  const cycleFitMode = () => {
    const modes: FitMode[] = ['cover', 'fill', 'contain'];
    const nextIndex = (modes.indexOf(fitMode) + 1) % modes.length;
    changeFitMode(modes[nextIndex]);
  };

  // Toggle mute
  const toggleMute = () => {
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    if (videoRef.current) {
      videoRef.current.muted = newMuted;
    }
    if (hasAutoplayFailedWithSound) {
      setHasAutoplayFailedWithSound(false);
    }
    showToast(newMuted ? 'Suara Dinonaktifkan' : 'Suara Aktif');
  };

  // Toggle play/pause
  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().then(() => setIsPlaying(true)).catch(() => {});
      showToast('Video Diputar');
    } else {
      video.pause();
      setIsPlaying(false);
      showToast('Video Dijeda');
    }
  };

  // Restart current video
  const restartCurrentVideo = () => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      showToast('Video Diputar Ulang dari Awal');
    }
  };

  // Clean close: exit fullscreen if active, then onClose
  const handleClose = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        handleClose();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleNativeFullscreen();
      } else if (e.key.toLowerCase() === 's' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        cycleFitMode();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        restartCurrentVideo();
      } else if (e.key === 'ArrowRight' && videos.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev + 1) % videos.length);
      } else if (e.key === 'ArrowLeft' && videos.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev - 1 + videos.length) % videos.length);
      }

      handleUserActivity();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, fitMode, isMuted, isPlaying, isPinned, videos.length, handleUserActivity]);

  if (!isOpen || !videos || videos.length === 0) return null;

  const currentVideo = videos[currentIndex] || videos[0];

  // Looping handler
  const handleVideoEnded = () => {
    if (videos.length > 1) {
      setCurrentIndex((prev) => (prev + 1) % videos.length);
    } else {
      const video = videoRef.current;
      if (video) {
        video.currentTime = 0;
        video.play().catch((err) => {
          console.warn('Loop restart rejected, trying muted:', err);
          video.muted = true;
          setIsMuted(true);
          video.play().catch((e) => console.error('Loop restart failed:', e));
        });
      }
    }
  };

  const handleVideoError = () => {
    console.error(`Error loading video stream: ${currentVideo?.original_name}`);
    if (videos.length > 1) {
      setVideoLoadError(`Gagal memutar video: "${currentVideo.original_name}". Beralih ke video berikutnya...`);
      setTimeout(() => {
        setCurrentIndex((prev) => (prev + 1) % videos.length);
        setVideoLoadError(null);
      }, 2000);
    } else {
      setVideoLoadError(`File video "${currentVideo.original_name}" gagal dimuat dari server.`);
    }
  };

  const videoUrl = currentVideo ? `/api/videos/stream/${currentVideo.id}` : '';

  // Fit class mapping
  const fitClass = fitMode === 'cover' 
    ? 'object-cover' 
    : fitMode === 'fill' 
    ? 'object-fill' 
    : 'object-contain';

  // Render via React Portal directly into document.body to ensure zero stacking context leaks
  return createPortal(
    <div 
      className="fixed inset-0 z-[99999] w-screen h-screen bg-black overflow-hidden select-none m-0 p-0 top-0 left-0 right-0 bottom-0 flex flex-col justify-between"
      onMouseMove={handleUserActivity}
      onClick={handleUserActivity}
      onTouchStart={handleUserActivity}
    >
      {/* Top Overlay Bar: SOP Details, Sizing Controls, Fullscreen, Mute & Close */}
      <div 
        className={`absolute top-0 inset-x-0 z-50 flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-gradient-to-b from-black/95 via-black/80 to-transparent transition-all duration-300 pointer-events-auto ${
          isControlsVisible 
            ? 'opacity-100 translate-y-0' 
            : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        {/* Left: Barcode & Part Name */}
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 bg-teal-500/20 text-teal-300 border border-teal-500/50 rounded-xl font-mono font-bold text-sm tracking-wider shadow-lg shadow-teal-500/10">
            {barcode}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-white font-extrabold text-base sm:text-lg tracking-wide drop-shadow-md">
                {partName || 'Video SOP Pemeriksaan Kualitas'}
              </h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 font-semibold border border-teal-500/30 flex items-center gap-1.5 shadow-sm">
                <RefreshCw className="w-3 h-3 animate-spin text-teal-400" /> 
                Looping Aktif
              </span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-300">
              <span className="font-bold text-teal-400">
                Video {currentIndex + 1} dari {videos.length}:
              </span>
              <span className="truncate max-w-sm sm:max-w-md text-slate-200">
                {currentVideo.original_name}
              </span>
            </div>
          </div>
        </div>

        {/* Center: Video playlist pills (if multiple videos) */}
        {videos.length > 1 && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-black/70 border border-slate-700/80 rounded-full backdrop-blur-md shadow-lg">
            {videos.map((v, idx) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={`h-2.5 rounded-full transition-all duration-300 cursor-pointer ${
                  idx === currentIndex
                    ? 'w-8 bg-teal-400 shadow-[0_0_10px_#2dd4bf]'
                    : 'w-2.5 bg-slate-600/80 hover:bg-slate-400'
                }`}
                title={`Pindah ke Video ${idx + 1}: ${v.original_name}`}
              />
            ))}
            <button
              type="button"
              onClick={() => setCurrentIndex((prev) => (prev + 1) % videos.length)}
              className="p-1 text-slate-400 hover:text-white rounded-full transition ml-1"
              title="Lanjut ke Video Berikutnya (Panah Kanan)"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Right: Sizing Switcher, Native Fullscreen, Sound, Controls Pin & Close */}
        <div className="flex items-center gap-2">
          {/* Fit Mode Switcher: Cover (Penuh) / Fill (Regang) / Contain (Asli) */}
          <div className="flex items-center bg-black/80 border border-slate-700/80 rounded-xl p-1 gap-1 backdrop-blur-md shadow-lg">
            <button
              type="button"
              onClick={() => changeFitMode('cover')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'cover'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Penuh Layar (Cover) - Mengisi layar penuh tanpa bilah hitam di sisi [Shortcut: S]"
            >
              <Expand className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Penuh (Cover)</span>
            </button>

            <button
              type="button"
              onClick={() => changeFitMode('fill')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'fill'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Regang Penuh (Stretch) - Menyesuaikan lebar & tinggi 100% [Shortcut: S]"
            >
              <StretchHorizontal className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Regang (Stretch)</span>
            </button>

            <button
              type="button"
              onClick={() => changeFitMode('contain')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'contain'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Ukuran Asli (Fit) - Mempertahankan proporsi rasio asli video [Shortcut: S]"
            >
              <Shrink className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Asli (Fit)</span>
            </button>
          </div>

          {/* Native Fullscreen Button (F11 Full Monitor) */}
          <button
            type="button"
            onClick={toggleNativeFullscreen}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer shadow-lg ${
              isNativeFullscreen
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:text-white hover:bg-slate-700'
            }`}
            title={isNativeFullscreen ? 'Keluar Fullscreen (F)' : 'Masuk Fullscreen Monitor Penuh (F / F11)'}
          >
            {isNativeFullscreen ? <Minimize className="w-4 h-4 text-emerald-400" /> : <Maximize className="w-4 h-4 text-teal-400" />}
            <span className="hidden sm:inline font-bold">
              {isNativeFullscreen ? 'Keluar Fullscreen' : 'Layar Penuh (F11)'}
            </span>
          </button>

          {/* Play / Pause Button */}
          <button
            type="button"
            onClick={togglePlayPause}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer shadow-lg"
            title={isPlaying ? 'Jeda Video (Spasi)' : 'Putar Video (Spasi)'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current text-teal-400" />}
          </button>

          {/* Restart Video Button */}
          <button
            type="button"
            onClick={restartCurrentVideo}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer shadow-lg"
            title="Putar Ulang dari Awal (R)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Sound / Mute Toggle */}
          <button
            type="button"
            onClick={toggleMute}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer shadow-lg ${
              isMuted
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                : 'bg-slate-800/90 border-slate-700 text-teal-300 hover:bg-slate-700'
            }`}
            title={isMuted ? 'Aktifkan Suara (M)' : 'Bisukan Suara (M)'}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isMuted ? 'Hening' : 'Suara Aktif'}</span>
          </button>

          {/* Pin Controls Toggle */}
          <button
            type="button"
            onClick={() => {
              setIsPinned(!isPinned);
              showToast(!isPinned ? 'Kontrol Disematkan (Tidak Otomatis Sembunyi)' : 'Kontrol Otomatis Tersembunyi');
            }}
            className={`p-2.5 rounded-xl border transition cursor-pointer shadow-lg ${
              isPinned 
                ? 'bg-teal-500/20 border-teal-500/50 text-teal-300' 
                : 'bg-slate-800/90 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700'
            }`}
            title={isPinned ? 'Lepas Sematan Kontrol (Otomatis Sembunyi)' : 'Sematkan Kontrol Layar'}
          >
            {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
          </button>

          {/* Tutup Video Button */}
          <button
            type="button"
            onClick={handleClose}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-extrabold text-xs sm:text-sm border border-rose-400 shadow-xl shadow-rose-950/60 transition cursor-pointer"
            title="Tutup Video (ESC)"
          >
            <X className="w-5 h-5" />
            <span>Tutup Video</span>
          </button>
        </div>
      </div>

      {/* Autoplay Fallback Sound Banner */}
      {hasAutoplayFailedWithSound && isMuted && isControlsVisible && (
        <div 
          onClick={toggleMute}
          className="absolute top-20 inset-x-6 z-40 mx-auto max-w-lg p-3 rounded-xl bg-amber-500/90 text-slate-950 font-bold text-xs flex items-center justify-between shadow-2xl cursor-pointer hover:bg-amber-400 transition animate-bounce"
        >
          <div className="flex items-center gap-2">
            <VolumeX className="w-4 h-4 shrink-0" />
            <span>Browser membisukan video otomatis. Klik di sini untuk mengaktifkan suara.</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded bg-black/20 font-mono">BUNYIKAN</span>
        </div>
      )}

      {/* Error Alert Banner */}
      {videoLoadError && (
        <div className="absolute top-20 inset-x-6 z-40 mx-auto max-w-md p-3.5 rounded-xl bg-rose-900/90 border border-rose-500 text-white text-xs flex items-center gap-2.5 shadow-2xl">
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          <span className="leading-snug">{videoLoadError}</span>
        </div>
      )}

      {/* Temporary Toast HUD Notification */}
      {toastMessage && (
        <div className="absolute top-24 inset-x-0 z-50 flex justify-center pointer-events-none transition-all duration-300 animate-fade-in">
          <div className="px-5 py-2.5 rounded-2xl bg-black/85 border border-teal-500/50 text-teal-300 text-xs sm:text-sm font-extrabold shadow-2xl backdrop-blur-md flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-teal-400 animate-ping"></span>
            {toastMessage}
          </div>
        </div>
      )}

      {/* Main Fullscreen Video: Double-click to toggle native fullscreen or cycle fit */}
      <div 
        className="relative w-full h-full flex items-center justify-center bg-black overflow-hidden cursor-pointer"
        onDoubleClick={toggleNativeFullscreen}
      >
        <video
          ref={videoRef}
          key={currentVideo.id}
          src={videoUrl}
          onEnded={handleVideoEnded}
          onError={handleVideoError}
          loop={videos.length === 1}
          autoPlay
          playsInline
          muted={isMuted}
          controls={false}
          className={`w-full h-full transition-all duration-200 ${fitClass}`}
        />
      </div>

      {/* Bottom Subtle Overlay Hint (Fades out along with controls) */}
      <div 
        className={`absolute bottom-0 inset-x-0 z-40 px-6 py-3 flex items-center justify-between text-[11px] text-slate-400 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none transition-all duration-300 ${
          isControlsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
        }`}
      >
        <div className="flex items-center gap-4">
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">F</kbd> Layar Penuh</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">S</kbd> Ganti Ukuran Layar</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">Spasi</kbd> Jeda / Putar</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">M</kbd> Suara</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">ESC</kbd> Keluar</span>
        </div>
        <div>
          <span>Mode aktif: <strong className="text-teal-400 uppercase font-mono">{fitMode === 'cover' ? 'Penuh (Cover)' : fitMode === 'fill' ? 'Regang (Stretch)' : 'Asli (Fit)'}</strong></span>
        </div>
      </div>
    </div>,
    document.body
  );
};
