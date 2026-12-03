import React, { useRef, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { FolderVideo } from '../types';
import { resolveApiUrl } from '../utils/api';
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
  PinOff,
  Image as ImageIcon,
  Timer,
  FileVideo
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
  
  // Fit mode state: 'contain' (original ratio without cropping), 'cover' (full edge-to-edge), 'fill' (stretched)
  const [fitMode, setFitMode] = useState<FitMode>(() => {
    const saved = localStorage.getItem('qgate_video_fit_mode');
    // If user previously saved 'fill', keep it; if not set or was previously 'cover', default to 'contain' (Original Fit)
    if (saved === 'fill') return 'fill';
    if (saved === 'contain') return 'contain';
    // Clear old 'cover' default from user's browser localStorage
    localStorage.setItem('qgate_video_fit_mode', 'contain');
    return 'contain';
  });

  // Native browser fullscreen state
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(Boolean(document.fullscreenElement));

  // Dynamic stream signed URLs map to support seamless token auto-renewal
  const [signedUrls, setSignedUrls] = useState<Record<number, string>>({});

  useEffect(() => {
    if (videos && videos.length > 0) {
      const initial: Record<number, string> = {};
      videos.forEach(v => {
        if (v.stream_url) initial[v.id] = resolveApiUrl(v.stream_url);
      });
      setSignedUrls(initial);
    }
  }, [videos]);

  // Auto-hide controls state
  const [isControlsVisible, setIsControlsVisible] = useState<boolean>(true);
  const [isPinned, setIsPinned] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Photo countdown state
  const [photoCountdown, setPhotoCountdown] = useState<number>(0);
  const photoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  // Helper to get current item
  const currentItem = videos[currentIndex] || videos[0];
  const isCurrentPhoto = currentItem?.media_type === 'image';

  // Advance to next item in the loop
  const advanceToNext = useCallback(() => {
    setCurrentIndex(prev => (prev + 1) % videos.length);
  }, [videos.length]);

  // Clear photo timers
  const clearPhotoTimers = useCallback(() => {
    if (photoTimerRef.current) {
      clearTimeout(photoTimerRef.current);
      photoTimerRef.current = null;
    }
    if (photoIntervalRef.current) {
      clearInterval(photoIntervalRef.current);
      photoIntervalRef.current = null;
    }
  }, []);

  // Start photo countdown timer
  const startPhotoTimer = useCallback((duration: number) => {
    clearPhotoTimers();
    setPhotoCountdown(duration);

    // Countdown tick every second
    photoIntervalRef.current = setInterval(() => {
      setPhotoCountdown(prev => {
        if (prev <= 1) {
          if (photoIntervalRef.current) {
            clearInterval(photoIntervalRef.current);
            photoIntervalRef.current = null;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Advance after full duration
    photoTimerRef.current = setTimeout(() => {
      advanceToNext();
    }, duration * 1000);
  }, [clearPhotoTimers, advanceToNext]);

  // Handle auto-playing current item whenever index or isOpen changes
  useEffect(() => {
    if (!isOpen || !videos || videos.length === 0) return;

    setVideoLoadError(null);
    clearPhotoTimers();

    const item = videos[currentIndex] || videos[0];

    if (item?.media_type === 'image') {
      // For photos: start countdown then advance
      const duration = item.display_duration_seconds || 10;
      setIsPlaying(true);
      startPhotoTimer(duration);
      return;
    }

    // For videos: attempt play
    const video = videoRef.current;
    if (!video) return;

    video.currentTime = 0;

    const attemptPlay = async () => {
      try {
        video.muted = isMuted;
        await video.play();
        setIsPlaying(true);
      } catch (err: unknown) {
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

  // Cleanup photo timers when closing
  useEffect(() => {
    if (!isOpen) {
      clearPhotoTimers();
      setPhotoCountdown(0);
    }
  }, [isOpen, clearPhotoTimers]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearPhotoTimers();
    };
  }, [clearPhotoTimers]);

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
        showToast('Mode: Maximum Fullscreen (F11)');
      } else {
        await document.exitFullscreen();
        showToast('Exited Fullscreen');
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
      showToast('Screen Mode: Cover (Full) - No Black Bars');
    } else if (mode === 'fill') {
      showToast('Screen Mode: Stretch (100%)');
    } else {
      showToast('Screen Mode: Original Ratio (Fit)');
    }
  };

  // Cycle through fit modes
  const cycleFitMode = () => {
    const modes: FitMode[] = ['contain', 'cover', 'fill'];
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
    showToast(newMuted ? 'Muted' : 'Audio On');
  };

  // Toggle play/pause (only for videos; for photos it pauses/resumes the timer)
  const togglePlayPause = () => {
    if (isCurrentPhoto) {
      if (isPlaying) {
        // Pause photo timer
        clearPhotoTimers();
        setIsPlaying(false);
        showToast('Photo Paused');
      } else {
        // Resume photo timer with remaining countdown
        setIsPlaying(true);
        const remaining = photoCountdown > 0 ? photoCountdown : (currentItem?.display_duration_seconds || 10);
        startPhotoTimer(remaining);
        showToast('Photo Resumed');
      }
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().then(() => setIsPlaying(true)).catch(() => {});
      showToast('Video Playing');
    } else {
      video.pause();
      setIsPlaying(false);
      showToast('Video Paused');
    }
  };

  // Restart current item
  const restartCurrentItem = () => {
    if (isCurrentPhoto) {
      const duration = currentItem?.display_duration_seconds || 10;
      setIsPlaying(true);
      startPhotoTimer(duration);
      showToast('Photo Timer Restarted');
      return;
    }
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      showToast('Video Restarted from Beginning');
    }
  };

  // Clean close: exit fullscreen if active, WAIT for it to complete, then onClose
  const handleClose = async () => {
    clearPhotoTimers();
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore fullscreen exit errors
      }
      // Give browser extra time to finalize layout after fullscreen exit
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    onClose();
  };

  // Handle changing index manually (clear photo timers first)
  const handleSetIndex = useCallback((idx: number) => {
    clearPhotoTimers();
    setCurrentIndex(idx);
  }, [clearPhotoTimers]);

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
        restartCurrentItem();
      } else if (e.key === 'ArrowRight' && videos.length > 1) {
        e.preventDefault();
        clearPhotoTimers();
        setCurrentIndex(prev => (prev + 1) % videos.length);
      } else if (e.key === 'ArrowLeft' && videos.length > 1) {
        e.preventDefault();
        clearPhotoTimers();
        setCurrentIndex(prev => (prev - 1 + videos.length) % videos.length);
      }

      handleUserActivity();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, fitMode, isMuted, isPlaying, isPinned, videos.length, handleUserActivity, isCurrentPhoto, photoCountdown, currentItem]);


  // Looping handler for videos
  const handleVideoEnded = () => {
    if (videos.length > 1) {
      setCurrentIndex(prev => (prev + 1) % videos.length);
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

  const renewStreamUrl = useCallback(async (videoId: number): Promise<string | null> => {
    try {
      const currentUrl = signedUrls[videoId] || '';
      const queryIdx = currentUrl.indexOf('?');
      const queryStr = queryIdx !== -1 ? currentUrl.substring(queryIdx) : '';
      const res = await fetch(resolveApiUrl(`/videos/stream/${videoId}/renew${queryStr}`));
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.stream_url) {
          setSignedUrls(prev => ({ ...prev, [videoId]: resolveApiUrl(data.stream_url) }));
          return resolveApiUrl(data.stream_url);
        }
      }
    } catch (err) {
      console.warn('Auto renewal of stream url failed:', err);
    }
    return null;
  }, [signedUrls]);

  // Periodic renewal every 25 minutes while loop is open
  useEffect(() => {
    if (!isOpen || !currentItem) return;
    const interval = setInterval(() => {
      renewStreamUrl(currentItem.id);
    }, 25 * 60 * 1000);
    return () => clearInterval(interval);
  }, [isOpen, currentItem?.id, renewStreamUrl]);

  const handleVideoError = async () => {
    console.error(`Error loading video stream: ${currentItem?.original_name}`);
    if (currentItem) {
      const refreshedUrl = await renewStreamUrl(currentItem.id);
      if (refreshedUrl && videoRef.current) {
        videoRef.current.load();
        videoRef.current.play().catch(() => {});
        return;
      }
    }

    if (videos.length > 1) {
      setVideoLoadError(`Failed to play video: "${currentItem.original_name}". Switching to next item...`);
      setTimeout(() => {
        setCurrentIndex(prev => (prev + 1) % videos.length);
        setVideoLoadError(null);
      }, 2000);
    } else {
      setVideoLoadError(`Video file "${currentItem.original_name}" failed to load from server.`);
    }
  };

  const mediaUrl = currentItem
    ? resolveApiUrl(signedUrls[currentItem.id] || currentItem.stream_url || `/api/videos/stream/${currentItem.id}`)
    : '';

  // Fit class mapping
  const fitClass = fitMode === 'cover' 
    ? 'object-cover' 
    : fitMode === 'fill' 
    ? 'object-fill' 
    : 'object-contain';

  // Progress percentage for photo countdown bar
  const totalDuration = currentItem?.display_duration_seconds || 10;
  const countdownProgress = isCurrentPhoto
    ? ((totalDuration - photoCountdown) / totalDuration) * 100
    : 0;

  if (!isOpen || !videos || videos.length === 0) return null;

  // Render via React Portal directly into document.body to ensure zero stacking context leaks
  return createPortal(
    <div 
      className="fixed inset-0 z-[99999] w-screen h-screen bg-black overflow-hidden select-none m-0 p-0 top-0 left-0 right-0 bottom-0 flex flex-col justify-between"
      onMouseMove={handleUserActivity}
      onClick={handleUserActivity}
      onTouchStart={handleUserActivity}
    >
      {/* Top Overlay Bar */}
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
                {partName || 'Quality Inspection SOP Media'}
              </h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 font-semibold border border-teal-500/30 flex items-center gap-1.5 shadow-sm">
                <RefreshCw className="w-3 h-3 animate-spin text-teal-400" /> 
                Looping Active
              </span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-300">
              <span className={`font-bold flex items-center gap-1 ${isCurrentPhoto ? 'text-violet-400' : 'text-teal-400'}`}>
                {isCurrentPhoto ? <ImageIcon className="w-3.5 h-3.5" /> : <FileVideo className="w-3.5 h-3.5" />}
                {isCurrentPhoto ? 'Photo' : 'Video'} {currentIndex + 1} of {videos.length}:
              </span>
              <span className="truncate max-w-sm sm:max-w-md text-slate-200">
                {currentItem.original_name}
              </span>
              {isCurrentPhoto && (
                <span className="flex items-center gap-1 text-violet-300 font-mono">
                  <Timer className="w-3 h-3" />
                  {photoCountdown}s
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center: playlist pills (if multiple items) */}
        {videos.length > 1 && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-black/70 border border-slate-700/80 rounded-full backdrop-blur-md shadow-lg">
            {videos.map((v, idx) => (
              <button
                key={v.id}
                type="button"
                onClick={() => handleSetIndex(idx)}
                className={`h-2.5 rounded-full transition-all duration-300 cursor-pointer ${
                  idx === currentIndex
                    ? v.media_type === 'image'
                      ? 'w-8 bg-violet-400 shadow-[0_0_10px_#a78bfa]'
                      : 'w-8 bg-teal-400 shadow-[0_0_10px_#2dd4bf]'
                    : 'w-2.5 bg-slate-600/80 hover:bg-slate-400'
                }`}
                title={`Switch to ${v.media_type === 'image' ? 'Photo' : 'Video'} ${idx + 1}: ${v.original_name}`}
              />
            ))}
            <button
              type="button"
              onClick={() => { clearPhotoTimers(); setCurrentIndex(prev => (prev + 1) % videos.length); }}
              className="p-1 text-slate-400 hover:text-white rounded-full transition ml-1"
              title="Next Item (Right Arrow)"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Right: Controls */}
        <div className="flex items-center gap-2">
          {/* Fit Mode Switcher */}
          <div className="flex items-center bg-black/80 border border-slate-700/80 rounded-xl p-1 gap-1 backdrop-blur-md shadow-lg">
            <button
              type="button"
              onClick={() => changeFitMode('contain')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'contain'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Original Ratio (Fit) - Preserves original aspect ratio without cropping [Shortcut: S]"
            >
              <Shrink className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Original (Fit)</span>
            </button>

            <button
              type="button"
              onClick={() => changeFitMode('cover')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'cover'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Full Screen (Cover) - Fills screen without black sidebars [Shortcut: S]"
            >
              <Expand className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Cover (Full)</span>
            </button>

            <button
              type="button"
              onClick={() => changeFitMode('fill')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                fitMode === 'fill'
                  ? 'bg-teal-500 text-slate-950 shadow-md shadow-teal-500/30 font-extrabold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title="Stretch Full - Adjusts to 100% width & height [Shortcut: S]"
            >
              <StretchHorizontal className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Stretch</span>
            </button>
          </div>

          {/* Native Fullscreen Button */}
          <button
            type="button"
            onClick={toggleNativeFullscreen}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer shadow-lg ${
              isNativeFullscreen
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:text-white hover:bg-slate-700'
            }`}
            title={isNativeFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F / F11)'}
          >
            {isNativeFullscreen ? <Minimize className="w-4 h-4 text-emerald-400" /> : <Maximize className="w-4 h-4 text-teal-400" />}
            <span className="hidden sm:inline font-bold">
              {isNativeFullscreen ? 'Exit Fullscreen' : 'Fullscreen (F11)'}
            </span>
          </button>

          {/* Play / Pause Button */}
          <button
            type="button"
            onClick={togglePlayPause}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer shadow-lg"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current text-teal-400" />}
          </button>

          {/* Restart Button */}
          <button
            type="button"
            onClick={restartCurrentItem}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer shadow-lg"
            title="Restart from Beginning (R)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Sound / Mute Toggle (only relevant for videos) */}
          <button
            type="button"
            onClick={toggleMute}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer shadow-lg ${
              isMuted
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                : 'bg-slate-800/90 border-slate-700 text-teal-300 hover:bg-slate-700'
            }`}
            title={isMuted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Audio On'}</span>
          </button>

          {/* Pin Controls Toggle */}
          <button
            type="button"
            onClick={() => {
              setIsPinned(!isPinned);
              showToast(!isPinned ? 'Controls Pinned (Always Visible)' : 'Controls Auto-Hide Enabled');
            }}
            className={`p-2.5 rounded-xl border transition cursor-pointer shadow-lg ${
              isPinned 
                ? 'bg-teal-500/20 border-teal-500/50 text-teal-300' 
                : 'bg-slate-800/90 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700'
            }`}
            title={isPinned ? 'Unpin Controls (Auto-Hide)' : 'Pin Controls'}
          >
            {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
          </button>

          {/* Close Button */}
          <button
            type="button"
            onClick={handleClose}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-extrabold text-xs sm:text-sm border border-rose-400 shadow-xl shadow-rose-950/60 transition cursor-pointer"
            title="Close (ESC)"
          >
            <X className="w-5 h-5" />
            <span>Close</span>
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
            <span>Browser automatically muted audio. Click here to enable sound.</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded bg-black/20 font-mono">UNMUTE</span>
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

      {/* Main Content Area */}
      <div 
        className="relative w-full h-full flex items-center justify-center bg-black overflow-hidden cursor-pointer"
        onDoubleClick={toggleNativeFullscreen}
      >
        {isCurrentPhoto ? (
          /* ─── PHOTO DISPLAY ─── */
          <div className="w-full h-full flex items-center justify-center relative">
            <img
              key={currentItem.id}
              src={mediaUrl}
              alt={currentItem.original_name}
              className={`w-full h-full transition-all duration-300 ${fitClass}`}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
              draggable={false}
            />

            {/* Photo info overlay (bottom-center) */}
            <div className={`absolute bottom-12 inset-x-0 flex flex-col items-center gap-3 pointer-events-none transition-all duration-300 ${isControlsVisible ? 'opacity-100' : 'opacity-0'}`}>
              {/* Countdown pill */}
              <div className="flex items-center gap-2 px-4 py-2 bg-black/80 border border-violet-500/50 rounded-full backdrop-blur-md shadow-2xl">
                <ImageIcon className="w-4 h-4 text-violet-400" />
                <span className="text-violet-300 font-mono font-bold text-sm">
                  {photoCountdown}s
                </span>
                <span className="text-slate-400 text-xs">remaining</span>
              </div>

              {/* Progress bar */}
              <div className="w-64 h-1.5 bg-slate-700/60 rounded-full overflow-hidden backdrop-blur-sm">
                <div
                  className="h-full bg-gradient-to-r from-violet-500 to-violet-300 rounded-full transition-all duration-1000 ease-linear"
                  style={{ width: `${countdownProgress}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          /* ─── VIDEO DISPLAY ─── */
          <video
            ref={videoRef}
            key={currentItem.id}
            src={mediaUrl}
            onEnded={handleVideoEnded}
            onError={handleVideoError}
            loop={videos.length === 1}
            autoPlay
            playsInline
            muted={isMuted}
            controls={false}
            className={`w-full h-full transition-all duration-200 ${fitClass}`}
          />
        )}
      </div>

      {/* Bottom Subtle Overlay Hint */}
      <div 
        className={`absolute bottom-0 inset-x-0 z-40 px-6 py-3 flex items-center justify-between text-[11px] text-slate-400 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none transition-all duration-300 ${
          isControlsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
        }`}
      >
        <div className="flex items-center gap-4">
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">F</kbd> Fullscreen</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">S</kbd> Resize Mode</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">Space</kbd> Pause / Play</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">M</kbd> Audio</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">→ ←</kbd> Next / Prev</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">ESC</kbd> Close</span>
        </div>
        <div className="flex items-center gap-3">
          {isCurrentPhoto && (
            <span className="flex items-center gap-1 text-violet-400 font-mono">
              <ImageIcon className="w-3 h-3" />
              Photo: {photoCountdown}s left
            </span>
          )}
          <span>Active Mode: <strong className="text-teal-400 uppercase font-mono">{fitMode === 'cover' ? 'Cover (Full)' : fitMode === 'fill' ? 'Stretch' : 'Original (Fit)'}</strong></span>
        </div>
      </div>
    </div>,
    document.body
  );
};
