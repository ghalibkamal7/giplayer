import React, { useState, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import {
  nativePlayer,
  type NativeAudioTrack,
  type NativeSubtitleTrack,
  type SidecarSubtitleFile,
} from '../../services/nativeMediaScanner';
import {
  X,
  Music,
  Languages,
  Layout,
  List,
  Globe,
  Info,
  Share2,
  Scissors,
  Bookmark,
  BookOpen,
  Sliders,
  Sun,
  ToggleLeft,
  ToggleRight,
  Repeat,
  Trash2,
  Play,
  Edit2,
} from 'lucide-react';

export interface MoreOptionsVideo {
  url: string;
  path?: string;
  name: string;
  file?: File;
}

interface PlaylistItem {
  id: string;
  name: string;
  videos: { name: string; url: string }[];
}

interface BookmarkItem {
  id: string;
  time: number;
  note: string;
}

function srtToVtt(srt: string): string {
  const vttBody = srt
    .replace(/\r\n|\r/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${vttBody}`;
}

const MoreOptionsMenu = React.memo(function MoreOptionsMenu({
  video,
  onClose,
  nativeActive = false,
  nativeMeta,
  initialModal = null,
}: {
  video: MoreOptionsVideo;
  onClose: () => void;
  nativeActive?: boolean;
  nativeMeta?: { duration: number; videoWidth: number; videoHeight: number };
  initialModal?: string | null;
}) {
  const [activeModal, setActiveModal] = useState<string | null>(initialModal);
  const [videoDisplay, setVideoDisplay] = useState(
    () => localStorage.getItem('giplayer-video-display') !== 'false'
  );
  const [shortcutsEnabled, setShortcutsEnabled] = useState(
    () => localStorage.getItem('giplayer-shortcuts') !== 'false'
  );

  const toggleSetting = (key: string, setter: (v: boolean) => void, current: boolean) => () => {
    const next = !current;
    localStorage.setItem(key, String(next));
    setter(next);
    window.dispatchEvent(new Event('giplayer-setting-changed'));
  };

  const getVideoEl = () => document.querySelector('video') as HTMLVideoElement | null;

  const items = [
    { id: 'audio', icon: <Music className="w-5 h-5" />, label: 'Audio Track' },
    { id: 'subtitle', icon: <Languages className="w-5 h-5" />, label: 'Subtitle' },
    { id: 'aspect', icon: <Layout className="w-5 h-5" />, label: 'Aspect Ratio' },
    { id: 'display', icon: <Sun className="w-5 h-5" />, label: 'Display Settings' },
    { id: 'playlists', icon: <List className="w-5 h-5" />, label: 'Playlists' },
    { id: 'network', icon: <Globe className="w-5 h-5" />, label: 'Network Stream' },
    { id: 'info', icon: <Info className="w-5 h-5" />, label: 'Information' },
    { id: 'share', icon: <Share2 className="w-5 h-5" />, label: 'Share' },
    { id: 'cut', icon: <Scissors className="w-5 h-5" />, label: 'Cut' },
    { id: 'bookmark', icon: <Bookmark className="w-5 h-5" />, label: 'Bookmark' },
    { id: 'tutorial', icon: <BookOpen className="w-5 h-5" />, label: 'Tutorial' },
    { id: 'more', icon: <Sliders className="w-5 h-5" />, label: 'More' },
  ];

  // 1. Audio Track Modal
  const AudioTrackModal = () => {
    const videoEl = getVideoEl() as (HTMLVideoElement & { audioTracks?: any }) | null;
    const htmlTracks = videoEl?.audioTracks ? Array.from(videoEl.audioTracks as any[]) : [];
    const [selectedIdx, setSelectedIdx] = useState(() =>
      Math.max(0, htmlTracks.findIndex((t: any) => t.enabled))
    );
    const [nativeTracks, setNativeTracks] = useState<NativeAudioTrack[]>([]);
    const [nativeSelected, setNativeSelected] = useState<number>(-1);
    const [loadingTracks, setLoadingTracks] = useState(nativeActive);

    useEffect(() => {
      if (!nativeActive) return;
      let cancelled = false;
      nativePlayer
        .getAudioTracks()
        .then((res) => {
          if (cancelled) return;
          setNativeTracks(res?.tracks || []);
          setNativeSelected(typeof res?.selectedIndex === 'number' ? res.selectedIndex : -1);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingTracks(false);
        });
      return () => {
        cancelled = true;
      };
    }, []);

    const selectHtmlTrack = (idx: number) => {
      htmlTracks.forEach((t: any, i: number) => {
        t.enabled = i === idx;
      });
      setSelectedIdx(idx);
    };

    const selectNativeTrack = async (index: number) => {
      try {
        const res = await nativePlayer.selectAudioTrack(index);
        setNativeTracks(res?.tracks || nativeTracks);
        setNativeSelected(typeof res?.selectedIndex === 'number' ? res.selectedIndex : index);
      } catch {
        // ignore
      }
    };

    return (
      <ModalShell title="Audio Track" onClose={() => setActiveModal(null)}>
        {nativeActive ? (
          loadingTracks ? (
            <p className="text-sm text-gray-400">Loading audio tracks...</p>
          ) : nativeTracks.length > 0 ? (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {nativeTracks.map((t) => (
                <button
                  key={t.index}
                  onClick={() => selectNativeTrack(t.index)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition flex items-center justify-between ${
                    nativeSelected === t.index
                      ? 'border-emerald-500 bg-emerald-500/20 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <span className="text-sm font-medium">{t.label}</span>
                  {nativeSelected === t.index && (
                    <span className="text-xs text-emerald-400 font-semibold">Active</span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-300">Default audio track is active.</p>
          )
        ) : htmlTracks.length > 0 ? (
          <div className="space-y-2">
            {htmlTracks.map((t: any, idx: number) => (
              <button
                key={idx}
                onClick={() => selectHtmlTrack(idx)}
                className={`w-full text-left px-3 py-2 rounded-lg border transition ${
                  selectedIdx === idx
                    ? 'border-emerald-500 bg-emerald-500/20 text-white'
                    : 'border-gray-700 bg-gray-800 text-gray-300'
                }`}
              >
                {t.label || `Track ${idx + 1}`} {t.language ? `(${t.language})` : ''}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-300">
            Default audio track is active. Multi-track switching requires browser/WebView `audioTracks` support.
          </p>
        )}
      </ModalShell>
    );
  };

  // 2. Subtitle Modal
  const SubtitleModal = () => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [status, setStatus] = useState('');
    const [fontSize, setFontSize] = useState(() =>
      localStorage.getItem('giplayer-sub-size') || '18'
    );
    const [subEnabled, setSubEnabled] = useState(
      () => localStorage.getItem('giplayer-sub-enabled') !== 'false'
    );
    const [embeddedTracks, setEmbeddedTracks] = useState<NativeSubtitleTrack[]>([]);
    const [selectedEmbedded, setSelectedEmbedded] = useState<number>(-1);
    const [sidecarFiles, setSidecarFiles] = useState<SidecarSubtitleFile[]>([]);

    useEffect(() => {
      if (!nativeActive) return;
      let cancelled = false;
      nativePlayer
        .getSubtitleTracks()
        .then((res) => {
          if (cancelled) return;
          setEmbeddedTracks(res?.tracks || []);
          setSelectedEmbedded(typeof res?.selectedIndex === 'number' ? res.selectedIndex : -1);
        })
        .catch(() => {});

      const vPath = video.path || video.url;
      if (vPath) {
        nativePlayer
          .findSidecarSubtitles(vPath)
          .then((res) => {
            if (cancelled) return;
            setSidecarFiles(res?.files || []);
          })
          .catch(() => {});
      }
      return () => {
        cancelled = true;
      };
    }, []);

    const selectEmbeddedTrack = async (index: number) => {
      try {
        // Clear external cues when switching to an embedded track or Off
        window.dispatchEvent(
          new CustomEvent('giplayer-subtitle-loaded', {
            detail: { name: '', content: '' },
          })
        );
        const res = await nativePlayer.selectSubtitleTrack(index);
        setEmbeddedTracks(res?.tracks || embeddedTracks);
        setSelectedEmbedded(typeof res?.selectedIndex === 'number' ? res.selectedIndex : index);
        if (index >= 0) {
          setSubEnabled(true);
          localStorage.setItem('giplayer-sub-enabled', 'true');
          window.dispatchEvent(new Event('giplayer-setting-changed'));
          setStatus('Embedded subtitle selected.');
        } else {
          setStatus('Subtitles turned off.');
        }
      } catch {
        setStatus('Could not switch subtitle track.');
      }
    };

    const loadSidecarFile = async (file: SidecarSubtitleFile) => {
      try {
        await nativePlayer.selectSubtitleTrack(-1);
        setSelectedEmbedded(-1);
        const res = await nativePlayer.readTextFile(file.path);
        window.dispatchEvent(
          new CustomEvent('giplayer-subtitle-loaded', {
            detail: { name: file.name, content: res.content || '' },
          })
        );
        setSubEnabled(true);
        localStorage.setItem('giplayer-sub-enabled', 'true');
        window.dispatchEvent(new Event('giplayer-setting-changed'));
        setStatus(`Loaded: ${file.name}`);
      } catch {
        setStatus(`Failed to load ${file.name}`);
      }
    };

    const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const text = await file.text();
      if (nativeActive) {
        await nativePlayer.selectSubtitleTrack(-1).catch(() => {});
        setSelectedEmbedded(-1);
        window.dispatchEvent(
          new CustomEvent('giplayer-subtitle-loaded', {
            detail: { name: file.name, content: text },
          })
        );
        setSubEnabled(true);
        localStorage.setItem('giplayer-sub-enabled', 'true');
        window.dispatchEvent(new Event('giplayer-setting-changed'));
        setStatus(`Loaded subtitle: ${file.name}`);
        return;
      }

      const videoEl = getVideoEl();
      if (!videoEl) return;

      const vttContent = file.name.toLowerCase().endsWith('.srt') ? srtToVtt(text) : text;
      const blob = new Blob([vttContent], { type: 'text/vtt' });
      const url = URL.createObjectURL(blob);

      Array.from(videoEl.querySelectorAll('track')).forEach((el) => el.remove());
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.src = url;
      track.label = file.name;
      track.srclang = 'en';
      track.default = true;
      videoEl.appendChild(track);
      if (videoEl.textTracks[0]) {
        videoEl.textTracks[0].mode = 'showing';
      }
      setStatus(`Loaded subtitle: ${file.name}`);
    };

    const toggleSubtitles = () => {
      const next = !subEnabled;
      setSubEnabled(next);
      localStorage.setItem('giplayer-sub-enabled', String(next));
      window.dispatchEvent(new Event('giplayer-setting-changed'));
      const videoEl = getVideoEl();
      if (videoEl) {
        Array.from(videoEl.textTracks).forEach((t) => {
          t.mode = next ? 'showing' : 'hidden';
        });
      }
    };

    const updateFontSize = (val: string) => {
      setFontSize(val);
      localStorage.setItem('giplayer-sub-size', val);
      window.dispatchEvent(new Event('giplayer-setting-changed'));
    };

    return (
      <ModalShell title="Subtitles" onClose={() => setActiveModal(null)}>
        <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
          <div className="flex items-center justify-between">
            <span className="text-sm">Show Subtitles</span>
            <button
              onClick={toggleSubtitles}
              className={`px-3 py-1 rounded-full text-xs font-medium ${
                subEnabled ? 'bg-emerald-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              {subEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {nativeActive && embeddedTracks.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-gray-400">Embedded Tracks</p>
              <button
                onClick={() => selectEmbeddedTrack(-1)}
                className={`w-full text-left px-3 py-2 rounded-lg border text-sm transition flex items-center justify-between ${
                  selectedEmbedded < 0
                    ? 'border-emerald-500 bg-emerald-500/20 text-white'
                    : 'border-gray-700 bg-gray-800 text-gray-300'
                }`}
              >
                <span>Off</span>
                {selectedEmbedded < 0 && <span className="text-xs text-emerald-400">Active</span>}
              </button>
              {embeddedTracks.map((t) => (
                <button
                  key={t.index}
                  onClick={() => selectEmbeddedTrack(t.index)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-sm transition flex items-center justify-between ${
                    selectedEmbedded === t.index
                      ? 'border-emerald-500 bg-emerald-500/20 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <span>{t.label}</span>
                  {selectedEmbedded === t.index && (
                    <span className="text-xs text-emerald-400">Active</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {nativeActive && sidecarFiles.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-gray-400">Found Next to Video</p>
              {sidecarFiles.map((f) => (
                <button
                  key={f.path}
                  onClick={() => loadSidecarFile(f)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-gray-700 bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 truncate"
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs text-gray-400 mb-1">Load .SRT or .VTT file</label>
            <input
              type="file"
              accept=".srt,.vtt"
              ref={fileInputRef}
              onChange={handleSubtitleFile}
              className="w-full text-sm text-gray-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:bg-emerald-600 file:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Font Size ({fontSize}px)</label>
            <input
              type="range"
              min={12}
              max={32}
              value={fontSize}
              onChange={(e) => updateFontSize(e.target.value)}
              className="w-full accent-emerald-500"
            />
          </div>
          {status && <p className="text-xs text-emerald-400">{status}</p>}
        </div>
      </ModalShell>
    );
  };

  // 3. Aspect Ratio Modal
  const AspectRatioModal = () => {
    const [activeRatio, setActiveRatio] = useState(
      () => localStorage.getItem('giplayer-aspect-ratio') || 'fit'
    );
    const ratios = [
      { id: 'fit', label: 'Fit' },
      { id: 'fill', label: 'Fill' },
      { id: 'stretch', label: 'Stretch' },
      { id: 'crop', label: 'Crop' },
      { id: 'original', label: 'Original' },
      { id: '16:9', label: '16:9' },
      { id: '4:3', label: '4:3' },
    ];

    const applyRatio = (ratio: string) => {
      const videoEl = getVideoEl();
      setActiveRatio(ratio);
      localStorage.setItem('giplayer-aspect-ratio', ratio);
      if (nativeActive) {
        nativePlayer.setAspect(ratio);
      }
      if (videoEl) {
        videoEl.style.aspectRatio = '';
        switch (ratio) {
          case 'fit':
            videoEl.style.objectFit = 'contain';
            break;
          case 'fill':
          case 'stretch':
            videoEl.style.objectFit = 'fill';
            break;
          case 'crop':
            videoEl.style.objectFit = 'cover';
            break;
          case 'original':
            videoEl.style.objectFit = 'none';
            break;
          case '16:9':
            videoEl.style.objectFit = 'cover';
            videoEl.style.aspectRatio = '16 / 9';
            break;
          case '4:3':
            videoEl.style.objectFit = 'cover';
            videoEl.style.aspectRatio = '4 / 3';
            break;
        }
      }
      window.dispatchEvent(new Event('giplayer-setting-changed'));
    };

    return (
      <ModalShell title="Aspect Ratio" onClose={() => setActiveModal(null)}>
        <div className="grid grid-cols-2 gap-2">
          {ratios.map((r) => (
            <button
              key={r.id}
              onClick={() => applyRatio(r.id)}
              className={`p-2.5 rounded-lg border text-sm transition ${
                activeRatio === r.id
                  ? 'border-emerald-500 bg-emerald-600/20 text-white'
                  : 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </ModalShell>
    );
  };

  // 4. Display Settings Modal
  const DisplaySettingsModal = () => {
    const [brightness, setBrightness] = useState(() =>
      parseFloat(localStorage.getItem('giplayer-brightness') || '1')
    );
    const [wakeLock, setWakeLock] = useState(false);
    const wakeLockRef = useRef<any>(null);
    const [wakeMsg, setWakeMsg] = useState('');

    useEffect(() => {
      const videoEl = getVideoEl();
      if (videoEl) videoEl.style.filter = `brightness(${brightness})`;
      localStorage.setItem('giplayer-brightness', String(brightness));
    }, [brightness]);

    const toggleWake = async () => {
      try {
        if (!wakeLock) {
          if (!('wakeLock' in navigator)) {
            setWakeMsg('Screen WakeLock is not supported on this browser.');
            return;
          }
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
          wakeLockRef.current.addEventListener('release', () => setWakeLock(false));
          setWakeLock(true);
          setWakeMsg('Screen will stay awake.');
        } else {
          await wakeLockRef.current?.release();
          setWakeLock(false);
          setWakeMsg('WakeLock released.');
        }
      } catch {
        setWakeMsg('Could not activate WakeLock.');
      }
    };

    return (
      <ModalShell title="Display Settings" onClose={() => setActiveModal(null)}>
        <div className="space-y-4">
          <div>
            <label className="block text-sm mb-1">
              Brightness ({Math.round(brightness * 100)}%)
            </label>
            <input
              type="range"
              min={0.3}
              max={1.8}
              step={0.05}
              value={brightness}
              onChange={(e) => setBrightness(parseFloat(e.target.value))}
              className="w-full accent-emerald-500"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm">Keep Screen Awake</span>
            <button
              onClick={toggleWake}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                wakeLock ? 'bg-emerald-600 text-white' : 'bg-gray-700 text-gray-200'
              }`}
            >
              {wakeLock ? 'Enabled' : 'Enable'}
            </button>
          </div>
          {wakeMsg && <p className="text-xs text-emerald-400">{wakeMsg}</p>}
        </div>
      </ModalShell>
    );
  };

  // 5. Playlists Modal
  const PlaylistsModal = () => {
    const [playlists, setPlaylists] = useState<PlaylistItem[]>(() => {
      try {
        const raw = JSON.parse(localStorage.getItem('giplayer-playlists') || '[]');
        return Array.isArray(raw)
          ? raw.map((p: any, i: number) =>
              typeof p === 'string'
                ? { id: `${i}-${p}`, name: p, videos: [] }
                : p
            )
          : [];
      } catch {
        return [];
      }
    });
    const [newName, setNewName] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');

    const savePlaylists = (updated: PlaylistItem[]) => {
      setPlaylists(updated);
      localStorage.setItem('giplayer-playlists', JSON.stringify(updated));
    };

    const addPlaylist = () => {
      if (!newName.trim()) return;
      savePlaylists([
        ...playlists,
        { id: Date.now().toString(), name: newName.trim(), videos: [] },
      ]);
      setNewName('');
    };

    const addCurrentVideo = (id: string) => {
      const updated = playlists.map((pl) => {
        if (pl.id !== id) return pl;
        if (pl.videos.some((v) => v.name === video.name)) return pl;
        return { ...pl, videos: [...pl.videos, { name: video.name, url: video.url }] };
      });
      savePlaylists(updated);
    };

    const renamePlaylist = (id: string) => {
      if (!editName.trim()) return;
      savePlaylists(playlists.map((pl) => (pl.id === id ? { ...pl, name: editName.trim() } : pl)));
      setEditingId(null);
      setEditName('');
    };

    return (
      <ModalShell title="Playlists" onClose={() => setActiveModal(null)}>
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              placeholder="New playlist name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded bg-gray-800 border border-gray-700 text-sm text-white"
            />
            <button
              onClick={addPlaylist}
              className="px-3 py-1.5 bg-emerald-600 rounded text-sm font-medium"
            >
              Create
            </button>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {playlists.length === 0 && (
              <p className="text-xs text-gray-400">No playlists created yet.</p>
            )}
            {playlists.map((pl) => (
              <div key={pl.id} className="p-2.5 bg-gray-800 rounded-lg border border-gray-700">
                <div className="flex items-center justify-between gap-2">
                  {editingId === pl.id ? (
                    <div className="flex gap-1 flex-1">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 px-2 py-1 rounded bg-gray-900 text-xs"
                      />
                      <button
                        onClick={() => renamePlaylist(pl.id)}
                        className="px-2 py-1 bg-emerald-600 rounded text-xs"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <span className="text-sm font-medium truncate">
                      {pl.name} ({pl.videos.length})
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => addCurrentVideo(pl.id)}
                      className="px-2 py-1 bg-emerald-600/30 text-emerald-300 rounded text-xs"
                    >
                      + Current
                    </button>
                    <button
                      onClick={() => {
                        setEditingId(pl.id);
                        setEditName(pl.name);
                      }}
                      className="p-1 text-gray-400 hover:text-white"
                      title="Rename"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => savePlaylists(playlists.filter((p) => p.id !== pl.id))}
                      className="p-1 text-red-400 hover:text-red-300"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </ModalShell>
    );
  };

  // 6. Network Stream Modal
  const NetworkStreamModal = () => {
    const [url, setUrl] = useState('');
    const [error, setError] = useState('');

    const applyStream = () => {
      const trimmed = url.trim();
      if (!/^https?:\/\/.+/i.test(trimmed)) {
        setError('Please enter a valid http:// or https:// media URL.');
        return;
      }
      const videoEl = getVideoEl();
      if (!videoEl) return;

      if (trimmed.includes('.m3u8') && Hls.isSupported()) {
        const hls = new Hls();
        hls.loadSource(trimmed);
        hls.attachMedia(videoEl);
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) setError('Failed to load HLS stream.');
        });
      } else {
        videoEl.src = trimmed;
        videoEl.play().catch(() => {});
      }
      setActiveModal(null);
      onClose();
    };

    return (
      <ModalShell title="Network Stream" onClose={() => setActiveModal(null)}>
        <div className="space-y-3">
          <input
            placeholder="https://example.com/video.mp4 or .m3u8"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError('');
            }}
            className="w-full px-3 py-2 rounded bg-gray-800 border border-gray-700 text-sm text-white"
          />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            onClick={applyStream}
            className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 rounded-lg text-sm font-medium"
          >
            Play Stream
          </button>
        </div>
      </ModalShell>
    );
  };

  // 7. Information Modal
  const InformationModal = () => {
    const videoEl = getVideoEl();
    const sizeMB = video.file ? `${(video.file.size / (1024 * 1024)).toFixed(2)} MB` : 'Local Device';
    const type = video.file?.type || video.name.split('.').pop()?.toUpperCase() || 'Video';
    const rawDur = nativeActive ? nativeMeta?.duration : videoEl?.duration;
    const durationStr = rawDur && Number.isFinite(rawDur) && rawDur > 0
      ? `${Math.floor(rawDur / 60)}m ${Math.floor(rawDur % 60)}s`
      : 'Unknown';
    const w = nativeActive ? nativeMeta?.videoWidth : videoEl?.videoWidth;
    const h = nativeActive ? nativeMeta?.videoHeight : videoEl?.videoHeight;
    const resolution = w && h ? `${w} × ${h}` : 'Unknown';

    return (
      <ModalShell title="Media Information" onClose={() => setActiveModal(null)}>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between py-1 border-b border-gray-800">
            <span className="text-gray-400">Name</span>
            <span className="text-right truncate max-w-[200px]">{video.name}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-gray-800">
            <span className="text-gray-400">Type</span>
            <span>{type}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-gray-800">
            <span className="text-gray-400">Resolution</span>
            <span>{resolution}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-gray-800">
            <span className="text-gray-400">Duration</span>
            <span>{durationStr}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-gray-400">Size</span>
            <span>{sizeMB}</span>
          </div>
        </div>
      </ModalShell>
    );
  };

  // 8. Share Modal
  const ShareModal = () => {
    const [msg, setMsg] = useState('');
    const handleShare = async () => {
      const shareUrl = video.url.startsWith('http') ? video.url : window.location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: video.name, text: `Watch ${video.name} on GIPlayer`, url: shareUrl });
          setMsg('Shared successfully.');
        } else {
          await navigator.clipboard.writeText(shareUrl);
          setMsg('Link copied to clipboard.');
        }
      } catch {
        setMsg('Share cancelled or unavailable.');
      }
    };

    return (
      <ModalShell title="Share" onClose={() => setActiveModal(null)}>
        <div className="space-y-3">
          <p className="text-xs text-gray-400">
            Shares via native Web Share API or copies link without exposing local device paths.
          </p>
          <button
            onClick={handleShare}
            className="w-full py-2 bg-emerald-600 rounded-lg text-sm font-medium"
          >
            Share / Copy Link
          </button>
          {msg && <p className="text-xs text-emerald-400">{msg}</p>}
        </div>
      </ModalShell>
    );
  };

  // 9. Cut Modal
  const CutModal = () => {
    const videoEl = getVideoEl();
    const [start, setStart] = useState(0);
    const [end, setEnd] = useState(() => Math.min(10, Math.floor(videoEl?.duration || 10)));
    const [status, setStatus] = useState('');
    const supported =
      typeof MediaRecorder !== 'undefined' &&
      videoEl &&
      typeof (videoEl as any).captureStream === 'function';

    const recordClip = () => {
      if (!supported || !videoEl) return;
      if (end <= start) {
        setStatus('End time must be greater than start time.');
        return;
      }
      setStatus('Recording clip...');
      const stream = (videoEl as any).captureStream();
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `clip-${video.name}.webm`;
        a.click();
        setStatus('Clip downloaded! Original file preserved.');
      };
      videoEl.currentTime = start;
      videoEl.play();
      recorder.start();
      setTimeout(() => {
        recorder.stop();
        videoEl.pause();
      }, (end - start) * 1000);
    };

    return (
      <ModalShell title="Cut / Clip" onClose={() => setActiveModal(null)}>
        {supported ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-xs text-gray-400 mb-1">Start (sec)</label>
                <input
                  type="number"
                  min={0}
                  value={start}
                  onChange={(e) => setStart(Number(e.target.value))}
                  className="w-full p-1.5 bg-gray-800 rounded text-sm"
                />
              </div>
              <div className="flex-1">
                <label className="block text-xs text-gray-400 mb-1">End (sec)</label>
                <input
                  type="number"
                  min={1}
                  value={end}
                  onChange={(e) => setEnd(Number(e.target.value))}
                  className="w-full p-1.5 bg-gray-800 rounded text-sm"
                />
              </div>
            </div>
            <button
              onClick={recordClip}
              className="w-full py-2 bg-emerald-600 rounded-lg text-sm font-medium"
            >
              Export Clip
            </button>
            {status && <p className="text-xs text-emerald-400">{status}</p>}
          </div>
        ) : (
          <p className="text-sm text-gray-300">
            In-browser video clipping (`captureStream` + `MediaRecorder`) is not supported on this device/browser.
          </p>
        )}
      </ModalShell>
    );
  };

  // 10. Bookmark Modal
  const BookmarkModal = () => {
    const storageKey = `giplayer-bookmarks-${video.name}`;
    const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => {
      try {
        return JSON.parse(localStorage.getItem(storageKey) || '[]');
      } catch {
        return [];
      }
    });
    const [note, setNote] = useState('');

    const save = (updated: BookmarkItem[]) => {
      setBookmarks(updated);
      localStorage.setItem(storageKey, JSON.stringify(updated));
    };

    const addBookmark = async () => {
      let cur = 0;
      if (nativeActive) {
        try {
          const st = await nativePlayer.getState();
          cur = st.currentTime || 0;
        } catch {
          cur = 0;
        }
      } else {
        const videoEl = getVideoEl();
        if (!videoEl) return;
        cur = videoEl.currentTime;
      }
      save([
        ...bookmarks,
        { id: Date.now().toString(), time: cur, note: note.trim() },
      ]);
      setNote('');
    };

    const jumpTo = (time: number) => {
      if (nativeActive) {
        nativePlayer.seek(time);
      } else {
        const videoEl = getVideoEl();
        if (videoEl) videoEl.currentTime = time;
      }
      setActiveModal(null);
      onClose();
    };

    return (
      <ModalShell title="Bookmarks" onClose={() => setActiveModal(null)}>
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              placeholder="Optional note..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded bg-gray-800 border border-gray-700 text-sm"
            />
            <button
              onClick={addBookmark}
              className="px-3 py-1.5 bg-emerald-600 rounded text-sm font-medium"
            >
              + Save
            </button>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto">
            {bookmarks.length === 0 && (
              <p className="text-xs text-gray-400">No bookmarks saved for this video.</p>
            )}
            {bookmarks.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between p-2 bg-gray-800 rounded-lg text-sm"
              >
                <div className="truncate">
                  <span className="text-emerald-400 font-mono mr-2">{b.time.toFixed(1)}s</span>
                  <span className="text-gray-300">{b.note || 'Bookmark'}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => jumpTo(b.time)}
                    className="p-1 text-green-400 hover:text-green-300"
                    title="Jump"
                  >
                    <Play className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => save(bookmarks.filter((item) => item.id !== b.id))}
                    className="p-1 text-red-400 hover:text-red-300"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </ModalShell>
    );
  };

  // 11. Tutorial Modal
  const TutorialModal = () => (
    <ModalShell title="Player Gestures & Controls" onClose={() => setActiveModal(null)}>
      <ul className="space-y-2 text-sm text-gray-300">
        <li>• <strong>Swipe Left Side Up/Down:</strong> Adjust screen brightness.</li>
        <li>• <strong>Swipe Right Side Up/Down:</strong> Adjust volume.</li>
        <li>• <strong>Double-Tap Left/Right:</strong> Seek -10s / +10s.</li>
        <li>• <strong>Long-Press Video:</strong> Temporary 2× fast playback.</li>
        <li>• <strong>Keyboard:</strong> Space (Play/Pause), ←/→ (±5s), F (Fullscreen).</li>
      </ul>
    </ModalShell>
  );

  // 12. More Modal
  const MoreModal = () => {
    const [repeat, setRepeat] = useState(() => localStorage.getItem('giplayer-repeat') === 'true');
    const [sleepMins, setSleepMins] = useState(15);
    const [timerMsg, setTimerMsg] = useState('');

    const toggleRepeat = () => {
      const next = !repeat;
      setRepeat(next);
      localStorage.setItem('giplayer-repeat', String(next));
      if (nativeActive) nativePlayer.setLooping(next);
      window.dispatchEvent(new Event('giplayer-setting-changed'));
    };

    const startTimer = () => {
      if (sleepMins <= 0) return;
      setTimerMsg(`Sleep timer set for ${sleepMins} min(s).`);
      window.setTimeout(() => {
        if (nativeActive) {
          nativePlayer.pause();
        } else {
          const videoEl = getVideoEl();
          if (videoEl) videoEl.pause();
        }
      }, sleepMins * 60 * 1000);
    };

    return (
      <ModalShell title="Playback Preferences" onClose={() => setActiveModal(null)}>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm">Repeat Current Video</span>
            <button
              onClick={toggleRepeat}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs ${
                repeat ? 'bg-emerald-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              <Repeat className="w-4 h-4" />
              {repeat ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">Sleep Timer (min)</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                value={sleepMins}
                onChange={(e) => setSleepMins(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-16 p-1 bg-gray-800 border border-gray-700 rounded text-sm text-center"
              />
              <button
                onClick={startTimer}
                className="px-3 py-1 bg-emerald-600 rounded text-xs font-medium"
              >
                Start
              </button>
            </div>
          </div>
          {timerMsg && <p className="text-xs text-emerald-400">{timerMsg}</p>}
        </div>
      </ModalShell>
    );
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
      >
        <div className="bg-gray-900 border border-gray-800 text-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 shadow-2xl">
          <div className="flex justify-between items-center mb-5">
            <h2 className="text-lg font-semibold">More Options</h2>
            <button
              onClick={onClose}
              className="p-1.5 rounded-full border border-gray-700 hover:border-emerald-500 hover:text-emerald-400 transition"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-4 mb-6">
            {items.map((it) => (
              <button
                key={it.id}
                onClick={() => setActiveModal(it.id)}
                className="flex flex-col items-center gap-2 p-2 rounded-xl hover:bg-gray-800/70 transition group"
              >
                <span className="w-11 h-11 rounded-full border border-white/40 group-hover:border-emerald-400 group-hover:text-emerald-400 flex items-center justify-center transition">
                  {it.icon}
                </span>
                <span className="text-xs text-center text-gray-200">{it.label}</span>
              </button>
            ))}
          </div>

          <div className="border-t border-gray-800 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-200">Video Display</span>
              <button
                onClick={toggleSetting('giplayer-video-display', setVideoDisplay, videoDisplay)}
                className="flex items-center"
                aria-label="Toggle Video Display"
              >
                {videoDisplay ? (
                  <ToggleRight className="w-7 h-7 text-emerald-500" />
                ) : (
                  <ToggleLeft className="w-7 h-7 text-gray-500" />
                )}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-200">Shortcuts</span>
              <button
                onClick={toggleSetting('giplayer-shortcuts', setShortcutsEnabled, shortcutsEnabled)}
                className="flex items-center"
                aria-label="Toggle Shortcuts"
              >
                {shortcutsEnabled ? (
                  <ToggleRight className="w-7 h-7 text-emerald-500" />
                ) : (
                  <ToggleLeft className="w-7 h-7 text-gray-500" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {activeModal === 'audio' && <AudioTrackModal />}
      {activeModal === 'subtitle' && <SubtitleModal />}
      {activeModal === 'aspect' && <AspectRatioModal />}
      {activeModal === 'display' && <DisplaySettingsModal />}
      {activeModal === 'playlists' && <PlaylistsModal />}
      {activeModal === 'network' && <NetworkStreamModal />}
      {activeModal === 'info' && <InformationModal />}
      {activeModal === 'share' && <ShareModal />}
      {activeModal === 'cut' && <CutModal />}
      {activeModal === 'bookmark' && <BookmarkModal />}
      {activeModal === 'tutorial' && <TutorialModal />}
      {activeModal === 'more' && <MoreModal />}
    </>
  );
});

export default MoreOptionsMenu;

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div className="bg-gray-900 border border-gray-700 text-white rounded-2xl p-5 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-full border border-gray-700 hover:border-emerald-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
