import { useState, useCallback } from 'react';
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
          path: video.path || '',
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

  const handleBack = useCallback(() => {
    setSelectedVideo(null);
  }, []);

  const currentIdx = selectedVideo
    ? playlistQueue.findIndex((v) => v.url === selectedVideo.url)
    : -1;

  const handlePrev =
    currentIdx > 0
      ? () => handleSelect(playlistQueue[currentIdx - 1], playlistQueue)
      : undefined;

  const handleNext =
    currentIdx >= 0 && currentIdx < playlistQueue.length - 1
      ? () => handleSelect(playlistQueue[currentIdx + 1], playlistQueue)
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
