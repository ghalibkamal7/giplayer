import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  MoreVertical,
  Lock,
  Unlock,
  SkipBack,
  SkipForward,
  Maximize,
  Minimize,
  Volume2,
  Languages,
  RotateCcw,
  Layout,
  Loader2,
  Sun,
} from 'lucide-react';
import MoreOptionsMenu, { MoreOptionsVideo } from './MoreOptionsMenu';

export type AdvancedPlayerProps = {
  video: MoreOptionsVideo;
  onBack?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
};

const ASPECT_MODES = [
  { fit: 'contain' as const, label: 'Fit' },
  { fit: 'cover' as const, label: 'Fill (Crop)' },
  { fit: 'fill' as const, label: 'Stretch' },
  { fit: 'none' as const, label: 'Original' },
];

const AdvancedPlayer: React.FC<AdvancedPlayerProps> = ({
  video,
  onBack,
  onPrev,
  onNext,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastTimeUpdateRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    vol: number;
    bright: number;
    mode: 'none' | 'brightness' | 'volume';
  } | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [locked, setLocked] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tempFast, setTempFast] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [aspectIdx, setAspectIdx] = useState(0);
  const [brightness, setBrightness] = useState(() =>
    parseFloat(localStorage.getItem('giplayer-brightness') || '1')
  );
  const [gestureHud, setGestureHud] = useState<{
    type: 'volume' | 'brightness' | 'seek';
    value: string;
  } | null>(null);

  const [videoDisplay, setVideoDisplay] = useState(
    () => localStorage.getItem('giplayer-video-display') !== 'false'
  );
  const [shortcutsEnabled, setShortcutsEnabled] = useState(
    () => localStorage.getItem('giplayer-shortcuts') !== 'false'
  );
  const [repeatMode, setRepeatMode] = useState(
    () => localStorage.getItem('giplayer-repeat') === 'true'
  );

  // Sync settings changes from MoreOptionsMenu
  useEffect(() => {
    const syncSettings = () => {
      setVideoDisplay(localStorage.getItem('giplayer-video-display') !== 'false');
      setShortcutsEnabled(localStorage.getItem('giplayer-shortcuts') !== 'false');
      setRepeatMode(localStorage.getItem('giplayer-repeat') === 'true');
      const b = parseFloat(localStorage.getItem('giplayer-brightness') || '1');
      setBrightness(b);
    };
    window.addEventListener('giplayer-setting-changed', syncSettings);
    return () => window.removeEventListener('giplayer-setting-changed', syncSettings);
  }, []);

  // Save playback position helper
  const saveCurrentPosition = useCallback(() => {
    const el = videoRef.current;
    if (el && el.currentTime > 0) {
      localStorage.setItem(`giplayer-pos-${video.name}`, el.currentTime.toString());
    }
  }, [video.name]);

  // Reset state on video change
  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
  }, [video.url, video.name]);

  // Save playback position periodically and on background/hide/unload
  useEffect(() => {
    const id = window.setInterval(saveCurrentPosition, 2000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') saveCurrentPosition();
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', saveCurrentPosition);
    window.addEventListener('beforeunload', saveCurrentPosition);
    return () => {
      saveCurrentPosition();
      window.clearInterval(id);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', saveCurrentPosition);
      window.removeEventListener('beforeunload', saveCurrentPosition);
    };
  }, [saveCurrentPosition]);

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    setShowControls(true);
    if (!locked && !showMore) {
      hideTimerRef.current = window.setTimeout(() => {
        setShowControls(false);
      }, 3000);
    }
  }, [locked, showMore]);

  useEffect(() => {
    scheduleHide();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [scheduleHide]);

  // Throttled timeupdate (~4fps) to avoid heavy React re-renders and lag
  const onTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    const now = performance.now();
    if (now - lastTimeUpdateRef.current >= 250) {
      lastTimeUpdateRef.current = now;
      setCurrentTime(el.currentTime);
    }
  };

  const onLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    const dur = el.duration || 0;
    setDuration(dur);
    setIsBuffering(false);
    const saved = localStorage.getItem(`giplayer-pos-${video.name}`);
    if (saved) {
      const parsed = parseFloat(saved);
      if (Number.isFinite(parsed) && parsed > 0 && (dur === 0 || parsed < dur - 1)) {
        el.currentTime = parsed;
        setCurrentTime(parsed);
      }
    }
  };

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
    scheduleHide();
  }, [scheduleHide]);

  const seek = useCallback(
    (seconds: number) => {
      const el = videoRef.current;
      if (!el) return;
      const target = Math.max(0, Math.min(el.duration || duration, el.currentTime + seconds));
      el.currentTime = target;
      setCurrentTime(target);
      setGestureHud({ type: 'seek', value: `${seconds > 0 ? '+' : ''}${seconds}s` });
      window.setTimeout(() => setGestureHud(null), 700);
    },
    [duration]
  );

  // Keyboard shortcuts (respects Shortcuts toggle)
  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowRight':
          seek(5);
          break;
        case 'ArrowLeft':
          seek(-5);
          break;
        case 'f':
        case 'F':
          toggleFullscreen();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsEnabled, togglePlay, seek]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen may not be allowed in some WebViews
    }
  };

  const handleRotate = async () => {
    try {
      const orientation = (screen as any).orientation;
      if (orientation?.lock) {
        const nextType = orientation.type?.startsWith('landscape') ? 'portrait' : 'landscape';
        await orientation.lock(nextType);
      }
    } catch {
      // Orientation lock unsupported on desktop browsers
    }
  };

  const toggleSubtitlesQuick = () => {
    const el = videoRef.current;
    if (!el || el.textTracks.length === 0) {
      setShowMore(true);
      return;
    }
    const track = el.textTracks[0];
    track.mode = track.mode === 'showing' ? 'hidden' : 'showing';
  };

  // Touch gestures: vertical swipe left = brightness, vertical swipe right = volume, double-tap seek, long-press 2x
  const handleTouchStart = (e: React.TouchEvent) => {
    if (locked || e.touches.length !== 1) return;
    // Don't start gesture tracking if touching a control element
    if (isTouchOnControl(e.target)) return;
    const touch = e.touches[0];
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      vol: videoRef.current?.volume ?? 1,
      bright: brightness,
      mode: 'none',
    };

    longPressTimerRef.current = window.setTimeout(() => {
      if (videoRef.current) {
        videoRef.current.playbackRate = 2;
        setTempFast(true);
      }
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (locked || !touchStartRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dy = touchStartRef.current.y - touch.clientY;
    const dx = Math.abs(touch.clientX - touchStartRef.current.x);

    if (Math.abs(dy) > 12 || dx > 12) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    if (Math.abs(dy) > 16 && Math.abs(dy) > dx) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const isLeft = touchStartRef.current.x - rect.left < rect.width / 2;
      const delta = dy / (rect.height * 0.6);

      if (isLeft) {
        const nextBright = Math.max(0.3, Math.min(1.8, touchStartRef.current.bright + delta));
        setBrightness(nextBright);
        localStorage.setItem('giplayer-brightness', String(nextBright));
        setGestureHud({ type: 'brightness', value: `${Math.round(nextBright * 100)}%` });
      } else if (videoRef.current) {
        const nextVol = Math.max(0, Math.min(1, touchStartRef.current.vol + delta));
        videoRef.current.volume = nextVol;
        setGestureHud({ type: 'volume', value: `${Math.round(nextVol * 100)}%` });
      }
    }
  };

  // Check if a touch target is inside a control area (buttons, inputs, selects)
  const isTouchOnControl = (target: EventTarget | null): boolean => {
    if (!target || !(target instanceof HTMLElement)) return false;
    // Check if the target itself or any ancestor is a button, input, select, or has the data-controls attribute
    return !!(
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('[data-controls]')
    );
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (tempFast && videoRef.current) {
      videoRef.current.playbackRate = speed;
      setTempFast(false);
    }
    setGestureHud(null);

    // If the touch landed on a control element (button, input, select), don't toggle controls
    if (isTouchOnControl(e.target)) {
      touchStartRef.current = null;
      return;
    }

    if (locked) {
      setShowControls(true);
      touchStartRef.current = null;
      return;
    }

    const touch = e.changedTouches[0];
    const rect = containerRef.current?.getBoundingClientRect();
    if (touch && rect && touchStartRef.current) {
      const moved =
        Math.abs(touch.clientX - touchStartRef.current.x) > 12 ||
        Math.abs(touch.clientY - touchStartRef.current.y) > 12;
      if (!moved) {
        const side = touch.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
        const now = Date.now();
        if (
          lastTapRef.current &&
          lastTapRef.current.side === side &&
          now - lastTapRef.current.time < 280
        ) {
          seek(side === 'left' ? -10 : 10);
          lastTapRef.current = null;
        } else {
          lastTapRef.current = { time: now, side };
          setShowControls((prev) => !prev);
        }
      }
    }
    touchStartRef.current = null;
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (locked) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clickX = e.clientX - rect.left;
    seek(clickX < rect.width / 2 ? -10 : 10);
  };

  const formatTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return '00:00';
    const m = Math.floor(s / 60).toString().padStart(2, '0');
    const sec = Math.floor(s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
  };

  const handleBackClick = () => {
    if (onBack) onBack();
    else window.history.back();
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 w-screen h-[100dvh] bg-black text-white flex items-center justify-center select-none overflow-hidden"
      onMouseMove={scheduleHide}
      onDoubleClick={onDoubleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top Bar */}
      {showControls && !locked && (
        <div
          data-controls="top"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-3 py-2.5 bg-gradient-to-b from-black/85 to-transparent"
        >
          <button
            onClick={handleBackClick}
            className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="flex-1 mx-3 text-sm font-medium truncate">{video.name}</span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowMore(true)}
              className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
              title="Audio Track"
            >
              <Volume2 className="w-4 h-4" />
            </button>
            <button
              onClick={toggleSubtitlesQuick}
              className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
              title="Subtitles"
            >
              <Languages className="w-4 h-4" />
            </button>
            <button
              onClick={handleRotate}
              className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
              title="Rotate Screen"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <select
              value={speed}
              onChange={(e) => {
                const s = parseFloat(e.target.value);
                setSpeed(s);
                if (videoRef.current) videoRef.current.playbackRate = s;
              }}
              className="bg-gray-900/90 border border-white/25 text-white text-xs rounded-full px-2 py-1.5"
              aria-label="Playback Speed"
            >
              <option value={0.5}>0.5×</option>
              <option value={0.75}>0.75×</option>
              <option value={1}>1×</option>
              <option value={1.25}>1.25×</option>
              <option value={1.5}>1.5×</option>
              <option value={2}>2×</option>
            </select>
            <button
              onClick={() => setShowMore(true)}
              className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
              title="More Options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Video Element */}
      <video
        ref={videoRef}
        src={video.url}
        playsInline
        preload="metadata"
        loop={repeatMode}
        autoPlay
        controls={false}
        style={{
          objectFit: ASPECT_MODES[aspectIdx].fit,
          filter: `brightness(${brightness})`,
          opacity: videoDisplay ? 1 : 0,
        }}
        className="absolute inset-0 w-full h-full min-w-0 min-h-0 transition-opacity duration-200"
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          saveCurrentPosition();
        }}
        onCanPlay={() => setIsBuffering(false)}
      />

      {/* Video Display Off Notice */}
      {!videoDisplay && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="px-4 py-2 rounded-full bg-gray-900/90 border border-gray-700 text-xs text-gray-300">
            Video Display is OFF (Audio Only)
          </div>
        </div>
      )}

      {/* Buffering / 2x Speed / Gesture HUD */}
      {isBuffering && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
          <Loader2 className="w-10 h-10 text-blue-400 animate-spin" />
        </div>
      )}

      {tempFast && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-blue-600/90 text-xs font-semibold">
          2× Speed
        </div>
      )}

      {gestureHud && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-2.5 rounded-2xl bg-black/80 border border-white/20 flex items-center gap-2 text-sm font-medium pointer-events-none">
          {gestureHud.type === 'brightness' && <Sun className="w-4 h-4 text-yellow-400" />}
          {gestureHud.type === 'volume' && <Volume2 className="w-4 h-4 text-blue-400" />}
          <span>{gestureHud.value}</span>
        </div>
      )}

      {/* Lock-only unlock button */}
      {locked && showControls && (
        <button
          onClick={() => setLocked(false)}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="absolute bottom-6 left-6 z-30 p-3 rounded-full bg-gray-900/90 border border-blue-500 text-blue-400 shadow-lg"
          aria-label="Unlock controls"
        >
          <Lock className="w-5 h-5" />
        </button>
      )}

      {/* Bottom Bar (No horizontal volume line) */}
      {showControls && !locked && (
        <div
          data-controls="bottom"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="absolute bottom-0 left-0 right-0 z-20 px-4 pb-4 pt-6 bg-gradient-to-t from-black/90 via-black/60 to-transparent"
        >
          <div className="flex items-center gap-3 mb-3">
            <span className="text-xs font-mono text-gray-200 w-11">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const value = parseFloat(e.target.value);
                setCurrentTime(value);
                if (videoRef.current) videoRef.current.currentTime = value;
              }}
              className="flex-1 accent-blue-500 h-1.5 cursor-pointer"
              aria-label="Seek bar"
            />
            <span className="text-xs font-mono text-gray-200 w-11 text-right">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <button
              onClick={() => setLocked(true)}
              className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
              title="Lock Controls"
            >
              <Unlock className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-4">
              <button
                onClick={onPrev || (() => seek(-10))}
                className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
                title="Previous"
              >
                <SkipBack className="w-5 h-5" />
              </button>
              <button
                onClick={togglePlay}
                className="p-3 rounded-full border-2 border-blue-400 bg-blue-600/20 hover:bg-blue-600/40 text-white transition"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
              </button>
              <button
                onClick={onNext || (() => seek(10))}
                className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
                title="Next"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const nextIdx = (aspectIdx + 1) % ASPECT_MODES.length;
                  setAspectIdx(nextIdx);
                  setGestureHud({ type: 'seek', value: ASPECT_MODES[nextIdx].label });
                  window.setTimeout(() => setGestureHud(null), 800);
                }}
                className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
                title="Aspect Ratio"
              >
                <Layout className="w-4 h-4" />
              </button>
              <button
                onClick={toggleFullscreen}
                className="p-2 rounded-full border border-white/25 hover:border-blue-400 hover:text-blue-400 transition"
                title="Fullscreen"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {showMore && (
        <MoreOptionsMenu video={video} onClose={() => setShowMore(false)} />
      )}
    </div>
  );
};

export default AdvancedPlayer;
