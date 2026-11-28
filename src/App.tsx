import { useState } from 'react';
import AdvancedPlayer from './components/player/AdvancedPlayer';
import { VideoLibrary } from './components/library/VideoLibrary';
import type { VideoFile } from './components/library/VideoLibrary';

export default function App() {
  const [selectedVideo, setSelectedVideo] = useState<VideoFile | null>(null);
  const [playlistQueue, setPlaylistQueue] = useState<VideoFile[]>([]);

  const handleSelect = (video: VideoFile, folderVideos?: VideoFile[]) => {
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
  };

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
