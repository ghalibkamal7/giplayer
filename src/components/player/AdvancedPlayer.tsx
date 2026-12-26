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
import {
  isNativeAndroid,
  nativePlayer,
  setImmersiveMode,
} from '../../services/nativeMediaScanner';
import {
  parseSubtitles,
  getActiveCueText,
  type SubtitleCue,
} from '../../utils/subtitles';

export type AdvancedPlayerProps = {
  video: MoreOptionsVideo;
  onBack?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
};

const ASPECT_MODES = [
  { id: 'fit', fit: 'contain' as const, label: 'Fit' },
  { id: 'crop', fit: 'cover' as const, label: 'Fill (Crop)' },
  { id: 'stretch', fit: 'fill' as const, label: 'Stretch' },
  { id: 'original', fit: 'none' as const, label: 'Original' },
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
  const currentTimeRef = useRef<number>(0);
  const isSeekingRef = useRef<boolean>(false);
  const seekLockUntilRef = useRef<number>(0);
  const lastSeekCallRef = useRef<number>(0);
  const lastTouchTimeRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    vol: number;
    bright: number;
    startTime: number;
    seekTarget?: number;
    mode: 'none' | 'brightness' | 'volume' | 'seek';
  } | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const canUseNative = isNativeAndroid() && !video.url.startsWith('blob:');
  const [useNativeSurface, setUseNativeSurface] = useState(canUseNative);
  const [nativeVolume, setNativeVolume] = useState(1);
  const [nativeMeta, setNativeMeta] = useState<{
    duration: number;
    videoWidth: number;
    videoHeight: number;
  }>({ duration: 0, videoWidth: 0, videoHeight: 0 });

  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [locked, setLocked] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tempFast, setTempFast] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [moreInitialModal, setMoreInitialModal] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [aspectIdx, setAspectIdx] = useState(() => {
    const saved = localStorage.getItem('giplayer-aspect-ratio');
    const idx = ASPECT_MODES.findIndex((m) => m.id === saved);
    return idx >= 0 ? idx : 0;
  });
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
  const [subEnabled, setSubEnabled] = useState(
    () => localStorage.getItem('giplayer-sub-enabled') !== 'false'
  );
  const [subFontSize, setSubFontSize] = useState(
    () => parseInt(localStorage.getItem('giplayer-sub-size') || '18', 10) || 18
  );
  const [embeddedSubText, setEmbeddedSubText] = useState('');
  const [externalCues, setExternalCues] = useState<SubtitleCue[]>([]);

  // Enter Android immersive fullscreen on mount, restore on unmount
  useEffect(() => {
    setImmersiveMode(true);
    return () => {
      setImmersiveMode(false);
      if (isNativeAndroid()) {
        nativePlayer.stop();
      }
      document.documentElement.classList.remove('native-player-active');
    };
  }, []);

  useEffect(() => {
    if (useNativeSurface) {
      document.documentElement.classList.add('native-player-active');
    } else {
      document.documentElement.classList.remove('native-player-active');
    }
  }, [useNativeSurface]);

  // Sync settings changes from MoreOptionsMenu
  useEffect(() => {
    const syncSettings = () => {
      setVideoDisplay(localStorage.getItem('giplayer-video-display') !== 'false');
      setShortcutsEnabled(localStorage.getItem('giplayer-shortcuts') !== 'false');
      setRepeatMode(localStorage.getItem('giplayer-repeat') === 'true');
      setSubEnabled(localStorage.getItem('giplayer-sub-enabled') !== 'false');
      const fz = parseInt(localStorage.getItem('giplayer-sub-size') || '18', 10);
      if (Number.isFinite(fz) && fz >= 12 && fz <= 32) setSubFontSize(fz);
      const b = parseFloat(localStorage.getItem('giplayer-brightness') || '1');
      setBrightness(b);
      const savedAspect = localStorage.getItem('giplayer-aspect-ratio');
      const idx = ASPECT_MODES.findIndex((m) => m.id === savedAspect);
      if (idx >= 0) setAspectIdx(idx);
    };
    const onSubLoaded = (e: Event) => {
      const detail = (e as CustomEvent<{ name: string; content: string }>).detail;
      if (!detail || !detail.content) {
        setExternalCues([]);
        return;
      }
      setEmbeddedSubText('');
      setExternalCues(parseSubtitles(detail.content));
    };
    window.addEventListener('giplayer-setting-changed', syncSettings);
    window.addEventListener('giplayer-subtitle-loaded', onSubLoaded);
    return () => {
      window.removeEventListener('giplayer-setting-changed', syncSettings);
      window.removeEventListener('giplayer-subtitle-loaded', onSubLoaded);
    };
  }, []);

  // Save playback position helper
  const saveCurrentPosition = useCallback(() => {
    const pos = useNativeSurface
      ? currentTimeRef.current
      : videoRef.current?.currentTime || 0;
    if (pos > 0) {
      localStorage.setItem(`giplayer-pos-${video.name}`, pos.toString());
    }
  }, [video.name, useNativeSurface]);

  // Start native playback on Android when video changes
  useEffect(() => {
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setDuration(0);

    const shouldUseNative = isNativeAndroid() && !video.url.startsWith('blob:');
    setUseNativeSurface(shouldUseNative);
    if (!shouldUseNative) {
      if (isNativeAndroid()) nativePlayer.stop();
      return;
    }

    let cancelled = false;
    setIsBuffering(true);

    const saved = localStorage.getItem(`giplayer-pos-${video.name}`);
    const startSec = saved ? parseFloat(saved) : 0;
    const validStart = Number.isFinite(startSec) && startSec > 0 ? startSec : 0;
    const source = video.path || video.url;
    const aspectId = ASPECT_MODES[aspectIdx]?.id || 'fit';

    nativePlayer
      .play(source, validStart, aspectId)
      .then((res) => {
        if (cancelled) return;
        setIsBuffering(false);
        setIsPlaying(true);
        if (res?.duration) {
          setDuration(res.duration);
          setNativeMeta({
            duration: res.duration,
            videoWidth: res.videoWidth || 0,
            videoHeight: res.videoHeight || 0,
          });
        }
        nativePlayer.setLooping(repeatMode);
        if (speed !== 1) nativePlayer.setSpeed(speed);

        // Auto-load sidecar .srt/.vtt or first embedded subtitle track
        setEmbeddedSubText('');
        setExternalCues([]);
        nativePlayer
          .findSidecarSubtitles(source)
          .then(async (subRes) => {
            if (cancelled) return;
            const firstSidecar = subRes?.files?.[0];
            if (firstSidecar) {
              try {
                const fileRes = await nativePlayer.readTextFile(firstSidecar.path);
                if (!cancelled && fileRes?.content) {
                  setExternalCues(parseSubtitles(fileRes.content));
                  return;
                }
              } catch {
                // ignore read errors
              }
            }
            const trackRes = await nativePlayer.getSubtitleTracks().catch(() => null);
            if (!cancelled && trackRes?.tracks && trackRes.tracks.length > 0) {
              await nativePlayer.selectSubtitleTrack(trackRes.tracks[0].index).catch(() => {});
            }
          })
          .catch(() => {});
      })
      .catch(() => {
        if (cancelled) return;
        // Ensure native MediaPlayer is stopped before falling back to HTML5 <video>
        nativePlayer.stop();
        setUseNativeSurface(false);
        setIsBuffering(false);
      });

    return () => {
      cancelled = true;
      nativePlayer.stop();
    };
  }, [video.url, video.path, video.name]);

  // Poll native player state every 250ms
  useEffect(() => {
    if (!useNativeSurface) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await nativePlayer.getState();
        if (
          !isSeekingRef.current &&
          performance.now() > seekLockUntilRef.current &&
          typeof st.currentTime === 'number'
        ) {
          currentTimeRef.current = st.currentTime;
          setCurrentTime(st.currentTime);
        }
        if (typeof st.duration === 'number' && st.duration > 0) {
          setDuration(st.duration);
        }
        setIsPlaying(Boolean(st.isPlaying));
      } catch {
        // ignore
      }
    }, 250);

    const listenerPromise = nativePlayer.addListener((evt) => {
      if (evt.type === 'ended') {
        setIsPlaying(false);
        if (onNext && !repeatMode) onNext();
      } else if (evt.type === 'subtitle') {
        setEmbeddedSubText(evt.text || '');
      }
    });

    return () => {
      window.clearInterval(timer);
      listenerPromise.then((h) => h.remove()).catch(() => {});
    };
  }, [useNativeSurface, onNext, repeatMode]);

  // Save playback position periodically and on background/hide/unload
  useEffect(() => {
    const id = window.setInterval(saveCurrentPosition, 2000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentPosition();
        if (useNativeSurface) nativePlayer.pause();
      }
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
  }, [saveCurrentPosition, useNativeSurface]);

  const handleBackClick = useCallback(() => {
    saveCurrentPosition();
    if (isNativeAndroid()) {
      nativePlayer.stop();
      setImmersiveMode(false);
    }
    if (onBack) onBack();
    else window.history.back();
  }, [onBack, saveCurrentPosition]);

  // Handle Android hardware Back button
  useEffect(() => {
    const onHwBack = () => {
      if (showMore) {
        setShowMore(false);
      } else {
        handleBackClick();
      }
    };
    window.addEventListener('giplayer-hardware-back', onHwBack);
    return () => window.removeEventListener('giplayer-hardware-back', onHwBack);
  }, [showMore, handleBackClick]);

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
      currentTimeRef.current = el.currentTime;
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
        currentTimeRef.current = parsed;
        setCurrentTime(parsed);
      }
    }
  };

  const togglePlay = useCallback(() => {
    if (useNativeSurface) {
      if (isPlaying) {
        nativePlayer.pause();
        setIsPlaying(false);
      } else {
        nativePlayer.resume();
        setIsPlaying(true);
      }
      scheduleHide();
      return;
    }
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
  }, [scheduleHide, useNativeSurface, isPlaying]);

  const commitSeek = useCallback(
    (targetSec: number) => {
      const maxDur = duration > 0 ? duration : videoRef.current?.duration || 999999;
      const clamped = Math.max(0, Math.min(maxDur, targetSec));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      seekLockUntilRef.current = performance.now() + 900;
      if (useNativeSurface) {
        nativePlayer
          .seek(clamped)
          .then((res) => {
            if (res && res.seekable === false) {
              setGestureHud({ type: 'seek', value: 'Seek not supported for this video' });
              window.setTimeout(() => setGestureHud(null), 1500);
            }
          })
          .catch(() => {
            setGestureHud({ type: 'seek', value: 'Seek failed' });
            window.setTimeout(() => setGestureHud(null), 1200);
          });
      } else if (videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
    },
    [duration, useNativeSurface]
  );

  const seek = useCallback(
    (seconds: number) => {
      commitSeek(currentTimeRef.current + seconds);
      setGestureHud({ type: 'seek', value: `${seconds > 0 ? '+' : ''}${seconds}s` });
      window.setTimeout(() => setGestureHud(null), 700);
    },
    [commitSeek]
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

  const handleCloseMore = useCallback(() => {
    setShowMore(false);
    setMoreInitialModal(null);
  }, []);

  const toggleSubtitlesQuick = () => {
    if (useNativeSurface) {
      setMoreInitialModal('subtitle');
      setShowMore(true);
      return;
    }
    const el = videoRef.current;
    if (!el || el.textTracks.length === 0) {
      setMoreInitialModal('subtitle');
      setShowMore(true);
      return;
    }
    const track = el.textTracks[0];
    track.mode = track.mode === 'showing' ? 'hidden' : 'showing';
  };

  // Check if a touch target is inside a control area (buttons, inputs, selects)
  const isTouchOnControl = (target: EventTarget | null): boolean => {
    if (!target || !(target instanceof HTMLElement)) return false;
    return !!(
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('[data-controls]')
    );
  };

  // Touch gestures: vertical swipe left = brightness, vertical swipe right = volume, horizontal swipe = seek, double-tap seek, long-press 2x
  const handleTouchStart = (e: React.TouchEvent) => {
    if (locked || e.touches.length !== 1) return;
    if (isTouchOnControl(e.target)) return;
    const touch = e.touches[0];
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      vol: useNativeSurface ? nativeVolume : (videoRef.current?.volume ?? 1),
      bright: brightness,
      startTime: currentTimeRef.current,
      mode: 'none',
    };

    longPressTimerRef.current = window.setTimeout(() => {
      if (useNativeSurface) {
        nativePlayer.setSpeed(2);
        setTempFast(true);
      } else if (videoRef.current) {
        videoRef.current.playbackRate = 2;
        setTempFast(true);
      }
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (locked || !touchStartRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dy = touchStartRef.current.y - touch.clientY;
    const signedDx = touch.clientX - touchStartRef.current.x;
    const dx = Math.abs(signedDx);

    if (Math.abs(dy) > 12 || dx > 12) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (touchStartRef.current.mode === 'none') {
      if (Math.abs(dy) > 16 && Math.abs(dy) > dx) {
        const isLeft = touchStartRef.current.x - rect.left < rect.width / 2;
        touchStartRef.current.mode = isLeft ? 'brightness' : 'volume';
      } else if (dx > 16 && dx > Math.abs(dy)) {
        touchStartRef.current.mode = 'seek';
        isSeekingRef.current = true;
      }
    }

    if (touchStartRef.current.mode === 'brightness') {
      const delta = dy / (rect.height * 0.6);
      const nextBright = Math.max(0.3, Math.min(1.8, touchStartRef.current.bright + delta));
      setBrightness(nextBright);
      localStorage.setItem('giplayer-brightness', String(nextBright));
      setGestureHud({ type: 'brightness', value: `${Math.round(nextBright * 100)}%` });
    } else if (touchStartRef.current.mode === 'volume') {
      const delta = dy / (rect.height * 0.6);
      const nextVol = Math.max(0, Math.min(1, touchStartRef.current.vol + delta));
      if (useNativeSurface) {
        setNativeVolume(nextVol);
        nativePlayer.setVolume(nextVol);
        setGestureHud({ type: 'volume', value: `${Math.round(nextVol * 100)}%` });
      } else if (videoRef.current) {
        videoRef.current.volume = nextVol;
        setGestureHud({ type: 'volume', value: `${Math.round(nextVol * 100)}%` });
      }
    } else if (touchStartRef.current.mode === 'seek') {
      const deltaSec = Math.round((signedDx / rect.width) * 90);
      const maxDur = duration > 0 ? duration : 999999;
      const target = Math.max(0, Math.min(maxDur, touchStartRef.current.startTime + deltaSec));
      touchStartRef.current.seekTarget = target;
      setCurrentTime(target);
      const diff = Math.round(target - touchStartRef.current.startTime);
      const sign = diff > 0 ? '+' : '';
      setGestureHud({
        type: 'seek',
        value: `${formatTime(target)} (${sign}${diff}s)`,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (tempFast) {
      if (useNativeSurface) {
        nativePlayer.setSpeed(speed);
      } else if (videoRef.current) {
        videoRef.current.playbackRate = speed;
      }
      setTempFast(false);
    }

    if (
      touchStartRef.current?.mode === 'seek' &&
      typeof touchStartRef.current.seekTarget === 'number'
    ) {
      commitSeek(touchStartRef.current.seekTarget);
      isSeekingRef.current = false;
      setGestureHud(null);
      touchStartRef.current = null;
      return;
    }
    isSeekingRef.current = false;

    setGestureHud(null);

    if (isTouchOnControl(e.target)) {
      touchStartRef.current = null;
      return;
    }

    if (locked) {
      setShowControls(true);
      touchStartRef.current = null;
      return;
    }

    lastTouchTimeRef.current = Date.now();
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
          now - lastTapRef.current.time < 360
        ) {
          seek(side === 'left' ? -10 : 10);
          lastTapRef.current = null;
        } else {
          lastTapRef.current = { time: now, side };
          setShowControls((prev) => {
            const next = !prev;
            if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
            if (next && !locked && !showMore) {
              hideTimerRef.current = window.setTimeout(() => {
                setShowControls(false);
              }, 3000);
            }
            return next;
          });
        }
      }
    }
    touchStartRef.current = null;
  };

  const handleTouchCancel = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (tempFast) {
      if (useNativeSurface) {
        nativePlayer.setSpeed(speed);
      } else if (videoRef.current) {
        videoRef.current.playbackRate = speed;
      }
      setTempFast(false);
    }
    if (
      touchStartRef.current?.mode === 'seek' &&
      typeof touchStartRef.current.seekTarget === 'number'
    ) {
      commitSeek(touchStartRef.current.seekTarget);
    }
    isSeekingRef.current = false;
    setGestureHud(null);
    touchStartRef.current = null;
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (locked) return;
    if (Date.now() - lastTouchTimeRef.current < 700) return;
    if (isTouchOnControl(e.target)) return;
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

  return (
    <div
      ref={containerRef}
      style={{ touchAction: 'none' }}
      className={`fixed inset-0 w-screen h-[100dvh] ${
        useNativeSurface ? 'bg-transparent' : 'bg-black'
      } text-white flex items-center justify-center select-none overflow-hidden`}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') scheduleHide();
      }}
      onDoubleClick={onDoubleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      {/* Brightness dim overlay for native SurfaceView */}
      {useNativeSurface && brightness < 1 && (
        <div
          className="absolute inset-0 bg-black pointer-events-none z-10"
          style={{ opacity: Math.min(0.7, Math.max(0, 1 - brightness)) }}
        />
      )}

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
            className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="flex-1 mx-3 text-sm font-medium truncate">{video.name}</span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setMoreInitialModal('audio');
                setShowMore(true);
              }}
              className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
              title="Audio Track"
            >
              <Volume2 className="w-4 h-4" />
            </button>
            <button
              onClick={toggleSubtitlesQuick}
              className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
              title="Subtitles"
            >
              <Languages className="w-4 h-4" />
            </button>
            <button
              onClick={handleRotate}
              className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
              title="Rotate Screen"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <select
              value={speed}
              onChange={(e) => {
                const s = parseFloat(e.target.value);
                setSpeed(s);
                if (useNativeSurface) {
                  nativePlayer.setSpeed(s);
                } else if (videoRef.current) {
                  videoRef.current.playbackRate = s;
                }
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
              onClick={() => {
                setMoreInitialModal(null);
                setShowMore(true);
              }}
              className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
              title="More Options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* HTML5 Video Element (used on Web or fallback) */}
      {!useNativeSurface && (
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
      )}

      {/* Video Display Off Notice */}
      {!videoDisplay && (
        <div className="absolute inset-0 bg-black flex items-center justify-center pointer-events-none z-10">
          <div className="px-4 py-2 rounded-full bg-gray-900/90 border border-gray-700 text-xs text-gray-300">
            Video Display is OFF (Audio Only)
          </div>
        </div>
      )}

      {/* Buffering / 2x Speed / Gesture HUD */}
      {isBuffering && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
          <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
        </div>
      )}

      {tempFast && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-emerald-600/90 text-xs font-semibold">
          2× Speed
        </div>
      )}

      {gestureHud && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-2.5 rounded-2xl bg-black/80 border border-white/20 flex items-center gap-2 text-sm font-medium pointer-events-none">
          {gestureHud.type === 'brightness' && <Sun className="w-4 h-4 text-yellow-400" />}
          {gestureHud.type === 'volume' && <Volume2 className="w-4 h-4 text-emerald-400" />}
          <span>{gestureHud.value}</span>
        </div>
      )}

      {/* Subtitle Overlay (works for auto-detected sidecar .srt/.vtt, loaded files & embedded tracks) */}
      {subEnabled && (() => {
        const subText =
          externalCues.length > 0
            ? getActiveCueText(externalCues, currentTime)
            : embeddedSubText;
        if (!subText) return null;
        return (
          <div
            className={`absolute left-4 right-4 z-20 flex justify-center pointer-events-none transition-all duration-150 ${
              showControls && !locked ? 'bottom-28' : 'bottom-8'
            }`}
          >
            <div
              className="px-3 py-1 rounded-md bg-black/55 text-white text-center font-medium leading-snug whitespace-pre-line text-shadow-subtitle max-w-[92%]"
              style={{ fontSize: `${subFontSize}px` }}
            >
              {subText}
            </div>
          </div>
        );
      })()}

      {/* Lock-only unlock button */}
      {locked && showControls && (
        <button
          onClick={() => setLocked(false)}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="absolute bottom-6 left-6 z-30 p-3 rounded-full bg-gray-900/90 border border-emerald-500 text-emerald-400 shadow-lg"
          aria-label="Unlock controls"
        >
          <Lock className="w-5 h-5" />
        </button>
      )}

      {/* Bottom Bar */}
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
            <div
              role="slider"
              aria-label="Seek bar"
              aria-valuemin={0}
              aria-valuemax={duration || 0}
              aria-valuenow={currentTime}
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (duration <= 0) return;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                isSeekingRef.current = true;
                seekLockUntilRef.current = performance.now() + 5000;
                if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const nextTime = ratio * duration;
                currentTimeRef.current = nextTime;
                setCurrentTime(nextTime);
              }}
              onPointerMove={(e) => {
                if (!isSeekingRef.current || duration <= 0) return;
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const nextTime = ratio * duration;
                currentTimeRef.current = nextTime;
                setCurrentTime(nextTime);
                const now = performance.now();
                if (useNativeSurface) {
                  if (now - lastSeekCallRef.current >= 160) {
                    lastSeekCallRef.current = now;
                    seekLockUntilRef.current = now + 900;
                    nativePlayer.seek(nextTime);
                  }
                } else if (videoRef.current) {
                  videoRef.current.currentTime = nextTime;
                }
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                if (!isSeekingRef.current) return;
                commitSeek(currentTimeRef.current);
                isSeekingRef.current = false;
                scheduleHide();
              }}
              onPointerCancel={(e) => {
                e.stopPropagation();
                if (!isSeekingRef.current) return;
                commitSeek(currentTimeRef.current);
                isSeekingRef.current = false;
                scheduleHide();
              }}
              className="relative flex-1 h-8 flex items-center cursor-pointer select-none"
            >
              <div className="w-full h-1.5 bg-white/25 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{
                    width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
                  }}
                />
              </div>
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-emerald-400 border-2 border-white shadow pointer-events-none"
                style={{
                  left: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
                }}
              />
            </div>
            <span className="text-xs font-mono text-gray-200 w-11 text-right">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <button
              onClick={() => setLocked(true)}
              className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
              title="Lock Controls"
            >
              <Unlock className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-4">
              <button
                onClick={onPrev || (() => seek(-10))}
                className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
                title="Previous"
              >
                <SkipBack className="w-5 h-5" />
              </button>
              <button
                onClick={togglePlay}
                className="p-3 rounded-full border-2 border-emerald-400 bg-emerald-600/20 hover:bg-emerald-600/40 text-white transition"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
              </button>
              <button
                onClick={onNext || (() => seek(10))}
                className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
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
                  const mode = ASPECT_MODES[nextIdx];
                  localStorage.setItem('giplayer-aspect-ratio', mode.id);
                  if (useNativeSurface) {
                    nativePlayer.setAspect(mode.id);
                  }
                  setGestureHud({ type: 'seek', value: mode.label });
                  window.setTimeout(() => setGestureHud(null), 800);
                }}
                className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
                title="Aspect Ratio"
              >
                <Layout className="w-4 h-4" />
              </button>
              <button
                onClick={toggleFullscreen}
                className="p-2 rounded-full border border-white/25 hover:border-emerald-400 hover:text-emerald-400 transition"
                title="Fullscreen"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {showMore && (
        <MoreOptionsMenu
          video={video}
          nativeActive={useNativeSurface}
          nativeMeta={nativeMeta}
          initialModal={moreInitialModal}
          onClose={handleCloseMore}
        />
      )}
    </div>
  );
};

export default AdvancedPlayer;
