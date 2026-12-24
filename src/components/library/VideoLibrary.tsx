import React, { useEffect, useState, ChangeEvent, useCallback } from 'react';
import {
  FolderOpen,
  Play,
  Search,
  Grid,
  List,
  ArrowLeft,
  Music,
  Share2,
  Shield,
  Video,
  RefreshCw,
  HardDrive,
  Download,
} from 'lucide-react';
import {
  isNativeAndroid,
  hasAllFilesPermission,
  requestAllFilesPermission,
  scanNativeVideos,
  getNativeThumbnails,
  exitApp,
} from '../../services/nativeMediaScanner';

export type VideoFile = {
  id?: string;
  file?: File;
  url: string;
  path?: string;
  name: string;
  thumbnail?: string;
  lastModified?: number;
  sourceId?: string;
  relativePath?: string;
};

type Folder = {
  name: string;
  videos: VideoFile[];
};

const generateThumbnail = (src: string): Promise<string | undefined> => {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const finish = (data?: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(data);
    };

    const timer = window.setTimeout(() => finish(undefined), 1500);

    video.addEventListener('loadeddata', () => {
      try {
        video.currentTime = video.duration > 0.5 ? 0.5 : 0;
      } catch {
        finish(undefined);
      }
    });

    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 90;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.6));
      } catch {
        finish(undefined);
      }
    });

    video.addEventListener('error', () => finish(undefined));
    video.src = src;
  });
};

export const VideoLibrary: React.FC<{
  onSelect: (video: VideoFile, folderVideos?: VideoFile[]) => void;
}> = ({ onSelect }) => {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<Folder | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [gridView, setGridView] = useState(true);
  const [sortOption, setSortOption] = useState<'name' | 'date'>('name');
  const [musicOnly, setMusicOnly] = useState(false);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [nativePermissionMissing, setNativePermissionMissing] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [lastPlayed, setLastPlayed] = useState<VideoFile | null>(() => {
    try {
      const raw = localStorage.getItem('giplayer-last-played');
      return raw ? (JSON.parse(raw) as VideoFile) : null;
    } catch {
      return null;
    }
  });

  const loadNativeFolders = useCallback(async () => {
    if (!isNativeAndroid()) return;
    setIsScanning(true);
    const granted = await hasAllFilesPermission();
    if (!granted) {
      setNativePermissionMissing(true);
      setIsScanning(false);
      return;
    }
    setNativePermissionMissing(false);
    const scanned = await scanNativeVideos();
    const map = new Map<string, VideoFile[]>();
    for (const item of scanned) {
      const arr = map.get(item.folderName) ?? [];
      arr.push({
        name: item.name,
        url: item.url,
        path: item.path,
        thumbnail: item.thumbnail,
        lastModified: item.lastModified,
      });
      map.set(item.folderName, arr);
    }
    const nextFolders = Array.from(map.entries()).map(([name, videos]) => ({
      name,
      videos,
    }));
    setFolders(nextFolders);
    setIsScanning(false);
  }, []);

  useEffect(() => {
    if (isNativeAndroid()) {
      loadNativeFolders();
      const onResume = () => {
        if (document.visibilityState === 'visible') {
          loadNativeFolders();
        }
      };
      document.addEventListener('visibilitychange', onResume);
      window.addEventListener('focus', loadNativeFolders);
      return () => {
        document.removeEventListener('visibilitychange', onResume);
        window.removeEventListener('focus', loadNativeFolders);
      };
    }

    const saved = localStorage.getItem('giplayer-last-folder');
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Folder[];
        setFolders(parsed);
      } catch {
        // ignore invalid snapshot
      }
    }
  }, [loadNativeFolders]);

  useEffect(() => {
    if (folders.length === 0) return;
    const last = localStorage.getItem('giplayer-last-opened-folder');
    if (last) {
      try {
        const parsed = JSON.parse(last) as { name: string };
        const match = folders.find((f) => f.name === parsed.name);
        if (match) setSelectedFolder(match);
      } catch {
        // ignore
      }
    }
  }, [folders]);

  // Generate missing native Android thumbnails in batches when opening a folder
  useEffect(() => {
    if (!isNativeAndroid() || !selectedFolder) return;
    const missingPaths = selectedFolder.videos
      .filter((v) => v.path && !v.thumbnail)
      .map((v) => v.path as string);
    if (missingPaths.length === 0) return;

    let cancelled = false;
    const folderName = selectedFolder.name;

    (async () => {
      for (let i = 0; i < missingPaths.length; i += 4) {
        if (cancelled) break;
        const batch = missingPaths.slice(i, i + 4);
        const generated = await getNativeThumbnails(batch);
        if (cancelled || Object.keys(generated).length === 0) continue;

        const applyThumbs = (videos: VideoFile[]) =>
          videos.map((v) =>
            v.path && generated[v.path] ? { ...v, thumbnail: generated[v.path] } : v
          );

        setFolders((prev) =>
          prev.map((f) => (f.name === folderName ? { ...f, videos: applyThumbs(f.videos) } : f))
        );
        setSelectedFolder((prev) =>
          prev && prev.name === folderName
            ? { ...prev, videos: applyThumbs(prev.videos) }
            : prev
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedFolder?.name]);

  const handleFolderSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const mediaExts = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'mp3', 'wav', 'flac', 'm4a'];
    const map = new Map<string, VideoFile[]>();
    const toThumb: VideoFile[] = [];

    for (const file of Array.from(files)) {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!ext || !mediaExts.includes(ext)) continue;
      const pathParts = (file as any).webkitRelativePath?.split('/') ?? [];
      const folderName = pathParts.length > 1 ? pathParts[pathParts.length - 2] : 'Root';
      const url = URL.createObjectURL(file);
      const video: VideoFile = { file, url, name: file.name, lastModified: file.lastModified };
      if (!['mp3', 'wav', 'flac', 'm4a'].includes(ext)) {
        toThumb.push(video);
      }
      const arr = map.get(folderName) ?? [];
      arr.push(video);
      map.set(folderName, arr);
    }

    const newFolders: Folder[] = Array.from(map.entries()).map(([name, videos]) => ({
      name,
      videos,
    }));
    setFolders(newFolders);

    // Save lightweight metadata only (no base64 thumbnails in localStorage to prevent lag)
    const lightweight = newFolders.map((f) => ({
      name: f.name,
      videos: f.videos.map((v) => ({ name: v.name, url: '', lastModified: v.lastModified })),
    }));
    try {
      localStorage.setItem('giplayer-last-folder', JSON.stringify(lightweight));
    } catch {
      // ignore quota errors
    }

    // Generate thumbnails in small batches of 2 so UI never freezes
    for (let i = 0; i < toThumb.length; i += 2) {
      const batch = toThumb.slice(i, i + 2);
      await Promise.all(
        batch.map(async (vid) => {
          const thumb = await generateThumbnail(vid.url);
          if (thumb) vid.thumbnail = thumb;
        })
      );
      setFolders([...newFolders]);
    }
  };

  const handleFolderClick = (folder: Folder) => {
    setSelectedFolder(folder);
    localStorage.setItem('giplayer-last-opened-folder', JSON.stringify({ name: folder.name }));
  };

  const handleBack = useCallback(() => {
    if (selectedFolder) {
      setSelectedFolder(null);
      localStorage.removeItem('giplayer-last-opened-folder');
    } else if (!isNativeAndroid()) {
      setFolders([]);
      localStorage.removeItem('giplayer-last-folder');
    }
  }, [selectedFolder]);

  useEffect(() => {
    const onHwBack = () => {
      if (selectedFolder) {
        handleBack();
      } else {
        exitApp();
      }
    };
    window.addEventListener('giplayer-hardware-back', onHwBack);
    return () => window.removeEventListener('giplayer-hardware-back', onHwBack);
  }, [selectedFolder, handleBack]);

  const handleQuickShare = async () => {
    const shareUrl = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: 'GIPlayer', url: shareUrl }).catch(() => {});
    } else {
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      setInfoBanner('GIPlayer link copied to clipboard.');
    }
  };

  const sortVideos = (videos: VideoFile[]) => {
    let list = videos;
    if (musicOnly) {
      list = list.filter((v) => /\.(mp3|wav|flac|m4a)$/i.test(v.name));
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter((v) => v.name.toLowerCase().includes(q));
    }
    if (sortOption === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return [...list].sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0));
  };

  const filteredFolders = folders
    .filter((f) => {
      const q = searchTerm.toLowerCase();
      return (
        f.name.toLowerCase().includes(q) ||
        f.videos.some((v) => v.name.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const resumeLastPlayed = () => {
    if (lastPlayed) {
      // Try to find matching video & its folder queue in currently loaded folders
      for (const folder of folders) {
        const match = folder.videos.find(
          (v) => (lastPlayed.path && v.path === lastPlayed.path) || v.name === lastPlayed.name
        );
        if (match && match.url) {
          onSelect(match, folder.videos);
          return;
        }
      }
      if (lastPlayed.url || lastPlayed.path) {
        onSelect(lastPlayed);
        return;
      }
    }
    // Fallback: play first available video in selected folder or any folder
    if (selectedFolder) {
      const firstInFolder = selectedFolder.videos.find((v) => v.url);
      if (firstInFolder) {
        onSelect(firstInFolder, selectedFolder.videos);
        return;
      }
    }
    for (const folder of folders) {
      const first = folder.videos.find((v) => v.url);
      if (first) {
        onSelect(first, folder.videos);
        return;
      }
    }
    setInfoBanner('Select your folder again to resume playback in the browser.');
  };

  const savedLastTime = (() => {
    if (!lastPlayed) return 0;
    const raw = localStorage.getItem(`giplayer-pos-${lastPlayed.name}`);
    const parsed = raw ? parseFloat(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  })();

  const formatTimeShort = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = Math.floor(sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const renderVideoItem = (video: VideoFile, folderVideos: VideoFile[]) => {
    const disabled = !video.url;
    return (
      <button
        key={`${video.name}-${video.url}`}
        onClick={() => {
          if (disabled) {
            setInfoBanner('Browser security requires re-selecting your folder after reload.');
            return;
          }
          setLastPlayed(video);
          onSelect(video, folderVideos);
        }}
        className={`flex min-w-0 w-full overflow-hidden ${
          gridView ? 'flex-col items-start' : 'flex-row items-center gap-3'
        } bg-gray-800/80 hover:bg-gray-700/80 border border-gray-800 p-2.5 rounded-xl transition text-left`}
      >
        {video.thumbnail ? (
          <img
            src={video.thumbnail}
            alt={video.name}
            className={
              gridView
                ? 'w-full h-24 object-cover rounded-lg mb-2'
                : 'w-20 h-12 object-cover rounded-lg shrink-0'
            }
          />
        ) : (
          <div
            className={`${
              gridView ? 'w-full h-24 mb-2' : 'w-20 h-12 shrink-0'
            } bg-gray-900 rounded-lg flex items-center justify-center`}
          >
            <Play className="w-6 h-6 text-emerald-400" />
          </div>
        )}
        <div className="min-w-0 w-full flex-1">
          <p className="truncate w-full text-sm font-medium text-gray-100" title={video.name}>
            {video.name}
          </p>
          {video.lastModified && Date.now() - video.lastModified < 24 * 60 * 60 * 1000 && (
            <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-600/30 text-emerald-300 rounded">
              NEW
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden box-border bg-[#12141a] text-white p-4 pb-24">
      {/* Header quick-access */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center">
            <Play className="w-4 h-4 fill-white text-white ml-0.5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">GIPlayer</h1>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setMusicOnly((prev) => !prev)}
            className={`p-2 rounded-full border transition ${
              musicOnly
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/15'
                : 'border-gray-700 hover:border-emerald-400'
            }`}
            title="Music Filter"
          >
            <Music className="w-4 h-4" />
          </button>
          <button
            onClick={() =>
              setInfoBanner(
                isNativeAndroid()
                  ? 'All Files Access lets GIPlayer automatically load your device videos offline.'
                  : 'Web browsers only allow access to folders you explicitly pick.'
              )
            }
            className="p-2 rounded-full border border-gray-700 hover:border-emerald-400 transition"
            title="Privacy & Permissions"
          >
            <Shield className="w-4 h-4" />
          </button>
          <button
            onClick={handleQuickShare}
            className="p-2 rounded-full border border-gray-700 hover:border-emerald-400 transition"
            title="GIPlayer Share"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              const saved = localStorage.getItem('giplayer-playlists');
              const count = saved ? JSON.parse(saved).length : 0;
              setInfoBanner(`Saved playlists: ${count}. Open any video → More Options → Playlists to manage.`);
            }}
            className="p-2 rounded-full border border-gray-700 hover:border-emerald-400 transition"
            title="Video Playlists"
          >
            <Video className="w-4 h-4" />
          </button>
          {!isNativeAndroid() && (
            <a
              href="/GIPlayer.apk"
              download="GIPlayer.apk"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white transition"
              title="Download Android APK"
            >
              <Download className="w-3.5 h-3.5" />
              <span>APK</span>
            </a>
          )}
        </div>
      </div>

      {infoBanner && (
        <div className="mb-4 px-3 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-xs text-emerald-200 flex items-center justify-between">
          <span>{infoBanner}</span>
          <button onClick={() => setInfoBanner(null)} className="ml-2 text-emerald-300 font-bold">
            ×
          </button>
        </div>
      )}

      {/* Native Android All Files Access prompt matching MX Player Pro */}
      {isNativeAndroid() && nativePermissionMissing && (
        <div className="mb-6 p-5 rounded-2xl bg-[#1a1d24] border border-gray-800 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-600 flex items-center justify-center">
            <HardDrive className="w-7 h-7 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">All files access</h2>
            <p className="text-xs text-gray-400 mt-1">
              Allow GIPlayer to access and organize all video folders automatically without selecting folders manually.
            </p>
          </div>
          <button
            onClick={() => requestAllFilesPermission()}
            className="px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-sm font-medium transition"
          >
            Allow access to manage all files
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {selectedFolder && (
          <button
            onClick={handleBack}
            className="p-2 rounded-full border border-gray-700 hover:border-emerald-400"
            aria-label="Back to folders"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}

        {isNativeAndroid() ? (
          <button
            onClick={loadNativeFolders}
            className="flex items-center gap-1.5 bg-gray-800 hover:bg-gray-700 px-3 py-2 rounded-xl text-sm"
          >
            <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Scanning...' : 'Refresh'}</span>
          </button>
        ) : (
          <label className="flex items-center gap-2 cursor-pointer bg-emerald-600 hover:bg-emerald-500 px-3 py-2 rounded-xl text-sm font-medium transition">
            <FolderOpen className="w-4 h-4" />
            <span>Select Folder</span>
            {/* @ts-ignore */}
            <input type="file" webkitdirectory="true" multiple onChange={handleFolderSelect} className="hidden" />
          </label>
        )}

        <div className="flex-1 min-w-[160px] relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search videos & folders..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-gray-800 text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <select
          value={sortOption}
          onChange={(e) => setSortOption(e.target.value as 'name' | 'date')}
          className="bg-gray-800 text-white text-sm rounded-xl px-2.5 py-2 border border-gray-700"
        >
          <option value="name">Name</option>
          <option value="date">Date</option>
        </select>

        <button
          onClick={() => setGridView(!gridView)}
          className="p-2 rounded-xl bg-gray-800 border border-gray-700 hover:border-emerald-400"
          aria-label="Toggle grid or list view"
        >
          {gridView ? <List className="w-4 h-4" /> : <Grid className="w-4 h-4" />}
        </button>
      </div>

      {/* Continue / Recently Played on Home Screen */}
      {!selectedFolder && lastPlayed && (
        <button
          onClick={resumeLastPlayed}
          className="w-full mb-4 flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-600/20 to-gray-800/80 border border-emerald-500/30 hover:border-emerald-400 transition text-left overflow-hidden"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-full bg-emerald-600 flex items-center justify-center shrink-0">
              <Play className="w-4 h-4 fill-white text-white ml-0.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                Recently Played
              </p>
              <p className="text-sm font-medium text-white truncate">{lastPlayed.name}</p>
            </div>
          </div>
          {savedLastTime > 0 && (
            <span className="text-xs font-mono text-emerald-300 shrink-0">
              {formatTimeShort(savedLastTime)}
            </span>
          )}
        </button>
      )}

      {/* Folder or Video List */}
      {selectedFolder ? (
        <div className="w-full min-w-0">
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2 min-w-0">
            <FolderOpen className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="truncate">{selectedFolder.name} ({selectedFolder.videos.length})</span>
          </h2>
          <div className={gridView ? 'grid grid-cols-2 md:grid-cols-4 gap-3 w-full max-w-full overflow-hidden' : 'space-y-2 w-full max-w-full overflow-hidden'}>
            {sortVideos(selectedFolder.videos).map((v) =>
              renderVideoItem(v, sortVideos(selectedFolder.videos))
            )}
          </div>
          {(selectedFolder.videos.length > 0 || lastPlayed) && (
            <button
              onClick={resumeLastPlayed}
              className="fixed bottom-5 right-5 z-30 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full p-4 shadow-xl transition"
              title={lastPlayed ? 'Resume Recent Video' : 'Play First Video'}
              aria-label={lastPlayed ? 'Resume Recent Video' : 'Play First Video'}
            >
              <Play className="w-6 h-6 fill-white" />
            </button>
          )}
        </div>
      ) : filteredFolders.length === 0 ? (
        <div className="text-center py-16 text-gray-400 text-sm">
          {isNativeAndroid()
            ? 'No videos found yet. Tap Refresh or grant All files access.'
            : 'Tap "Select Folder" above to load your local video folders.'}
        </div>
      ) : (
        <div className="space-y-3 w-full min-w-0">
          {filteredFolders.map((folder) => (
            <button
              key={folder.name}
              onClick={() => handleFolderClick(folder)}
              className="w-full min-w-0 overflow-hidden flex items-center justify-between p-3.5 rounded-2xl bg-[#1a1d24] hover:bg-gray-800 border border-gray-800 transition text-left"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-11 h-11 rounded-xl bg-emerald-600/20 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-5 h-5 text-emerald-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm truncate">{folder.name}</p>
                  <p className="text-xs text-gray-400">{folder.videos.length} videos</p>
                </div>
              </div>
              {folder.videos.some(
                (v) => v.lastModified && Date.now() - v.lastModified < 24 * 60 * 60 * 1000
              ) && (
                <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-600/30 text-emerald-300 rounded-full shrink-0">
                  NEW
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Floating Resume / Play Button on Home Screen */}
      {!selectedFolder && (lastPlayed || folders.length > 0) && (
        <button
          onClick={resumeLastPlayed}
          className="fixed bottom-5 right-5 z-30 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full p-4 shadow-xl transition"
          title="Resume Recent Video"
          aria-label="Resume Recent Video"
        >
          <Play className="w-6 h-6 fill-white" />
        </button>
      )}
    </div>
  );
};
