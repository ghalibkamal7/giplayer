import { useState, useEffect, useCallback } from 'react';
import AdvancedPlayer from './components/player/AdvancedPlayer';
import { VideoLibrary } from './components/library/VideoLibrary';
import type { VideoFile } from './components/library/VideoLibrary';

export default function App() {
  const [selectedVideo, setSelectedVideo] = useState<VideoFile | null>(null);
  const [playlistQueue, setPlaylistQueue] = useState<VideoFile[]>([]);

  const handleSelect = useCallback((video: VideoFile, folderVideos?: VideoFile[]) => {
    try {
      localStorage.setItem(
        'giplayer-last-played',
        JSON.stringify({
          name: video.name,
          url: video.url.startsWith('blob:') ? '' : video.url,
          lastModified: video.lastModified,
        })
      );
    } catch {
      // ignore storage errors
    }
    setSelectedVideo(video);
    if (folderVideos && folderVideos.length > 0) {
      setPlaylistQueue(folderVideos);
    } else {
      setPlaylistQueue([video]);
    }
  }, []);

  // Auto-resume last played video when app returns from background (native Android)
  useEffect(() => {
    const tryAutoResume = () => {
      // Only auto-resume if no video is currently playing
      if (selectedVideo) return;

      try {
        const raw = localStorage.getItem('giplayer-last-played');
        if (!raw) return;
        const lastPlayed = JSON.parse(raw) as VideoFile;
        // Only auto-resume if the video has a valid URL (native URLs persist, blob: don't)
        if (lastPlayed && lastPlayed.url && !lastPlayed.url.startsWith('blob:')) {
          handleSelect(lastPlayed);
        }
      } catch {
        // ignore parse errors
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tryAutoResume();
      }
    };

    // Check on mount (app opened fresh or restored)
    // Small delay to let native scanner have a chance
    const mountTimer = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem('giplayer-last-played');
        if (raw) {
          const lastPlayed = JSON.parse(raw) as VideoFile;
          if (lastPlayed && lastPlayed.url && !lastPlayed.url.startsWith('blob:')) {
            // Don't auto-select on mount for web (user needs to pick folder)
            // Only auto-select on native Android where URLs persist
            const isNative =
              typeof (window as any).Capacitor !== 'undefined' &&
              (window as any).Capacitor?.isNativePlatform?.();
            if (isNative) {
              handleSelect(lastPlayed);
            }
          }
        }
      } catch {
        // ignore
      }
    }, 500);

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(mountTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [selectedVideo, handleSelect]);

  const handleBack = () => {
    setSelectedVideo(null);
  };

  const currentIdx = selectedVideo
    ? playlistQueue.findIndex((v) => v.url === selectedVideo.url)
    : -1;

  const handlePrev =
    currentIdx > 0
      ? () => setSelectedVideo(playlistQueue[currentIdx - 1])
      : undefined;

  const handleNext =
    currentIdx >= 0 && currentIdx < playlistQueue.length - 1
      ? () => setSelectedVideo(playlistQueue[currentIdx + 1])
      : undefined;

  return selectedVideo ? (
    <AdvancedPlayer
      video={selectedVideo}
      onBack={handleBack}
      onPrev={handlePrev}
      onNext={handleNext}
    />
  ) : (
    <VideoLibrary onSelect={handleSelect} />
  );
}
