import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export interface NativeVideoEntry {
  name: string;
  path: string;
  folderName: string;
  lastModified: number;
  size: number;
  thumbnailPath?: string;
}

export interface NativeAudioTrack {
  index: number;
  language: string;
  label: string;
}

export interface NativeSubtitleTrack {
  index: number;
  language: string;
  label: string;
}

export interface SidecarSubtitleFile {
  name: string;
  path: string;
}

export interface NativePlayResult {
  duration: number;
  videoWidth: number;
  videoHeight: number;
  tracks: NativeAudioTrack[];
  selectedIndex: number;
}

export interface NativePlayerState {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  videoWidth?: number;
  videoHeight?: number;
}

interface MediaScannerPlugin {
  hasAllFilesPermission(): Promise<{ granted: boolean }>;
  requestAllFilesPermission(): Promise<{ granted: boolean }>;
  scanVideos(): Promise<{ videos: NativeVideoEntry[] }>;
  getThumbnails(opts: { paths: string[] }): Promise<{ thumbnails: Record<string, string> }>;
  setImmersiveMode(opts: { enabled: boolean }): Promise<void>;
  exitApp(): Promise<void>;
  nativePlay(opts: {
    path: string;
    startTime?: number;
    aspectMode?: string;
  }): Promise<NativePlayResult>;
  nativePause(): Promise<void>;
  nativeResume(): Promise<void>;
  nativeSeek(opts: { time: number }): Promise<{
    beforeMs?: number;
    targetMs?: number;
    afterMs?: number;
    durationMs?: number;
    seekable?: boolean;
    error?: string;
  }>;
  nativeSetSpeed(opts: { speed: number }): Promise<void>;
  nativeSetVolume(opts: { volume: number }): Promise<void>;
  nativeSetLooping(opts: { looping: boolean }): Promise<void>;
  nativeSetAspect(opts: { mode: string }): Promise<void>;
  nativeGetAudioTracks(): Promise<{ tracks: NativeAudioTrack[]; selectedIndex: number }>;
  nativeSelectAudioTrack(opts: { index: number }): Promise<{
    tracks: NativeAudioTrack[];
    selectedIndex: number;
  }>;
  nativeGetSubtitleTracks(): Promise<{ tracks: NativeSubtitleTrack[]; selectedIndex: number }>;
  nativeSelectSubtitleTrack(opts: { index: number }): Promise<{
    tracks: NativeSubtitleTrack[];
    selectedIndex: number;
  }>;
  findSidecarSubtitles(opts: { videoPath: string }): Promise<{ files: SidecarSubtitleFile[] }>;
  readTextFile(opts: { path: string }): Promise<{ content: string }>;
  nativeGetState(): Promise<NativePlayerState>;
  nativeStop(): Promise<void>;
  addListener(
    eventName: 'nativePlayerEvent',
    listenerFunc: (event: { type: string; text?: string; what?: number; extra?: number }) => void
  ): Promise<PluginListenerHandle>;
}

const MediaScanner = registerPlugin<MediaScannerPlugin>('MediaScanner');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function hasAllFilesPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await MediaScanner.hasAllFilesPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestAllFilesPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await MediaScanner.requestAllFilesPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function scanNativeVideos(): Promise<
  { name: string; url: string; path: string; folderName: string; lastModified: number; thumbnail?: string }[]
> {
  if (!isNativeAndroid()) return [];
  const res = await MediaScanner.scanVideos();
  return (res?.videos || []).map((v) => ({
    name: v.name,
    url: Capacitor.convertFileSrc(v.path),
    path: v.path,
    folderName: v.folderName || 'Internal Storage',
    lastModified: v.lastModified || Date.now(),
    thumbnail: v.thumbnailPath ? Capacitor.convertFileSrc(v.thumbnailPath) : undefined,
  }));
}

export async function getNativeThumbnails(paths: string[]): Promise<Record<string, string>> {
  if (!isNativeAndroid() || paths.length === 0) return {};
  try {
    const res = await MediaScanner.getThumbnails({ paths });
    const raw = res?.thumbnails || {};
    const converted: Record<string, string> = {};
    for (const [videoPath, thumbPath] of Object.entries(raw)) {
      if (thumbPath) {
        converted[videoPath] = Capacitor.convertFileSrc(thumbPath);
      }
    }
    return converted;
  } catch {
    return {};
  }
}

export async function setImmersiveMode(enabled: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MediaScanner.setImmersiveMode({ enabled });
  } catch {
    // ignore
  }
}

export async function exitApp(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MediaScanner.exitApp();
  } catch {
    // ignore
  }
}

export const nativePlayer = {
  play: (path: string, startTime = 0, aspectMode = 'fit') =>
    MediaScanner.nativePlay({ path, startTime, aspectMode }),
  pause: () => MediaScanner.nativePause(),
  resume: () => MediaScanner.nativeResume(),
  seek: (time: number) => MediaScanner.nativeSeek({ time }),
  setSpeed: (speed: number) => MediaScanner.nativeSetSpeed({ speed }),
  setVolume: (volume: number) => MediaScanner.nativeSetVolume({ volume }),
  setLooping: (looping: boolean) => MediaScanner.nativeSetLooping({ looping }),
  setAspect: (mode: string) => MediaScanner.nativeSetAspect({ mode }),
  getAudioTracks: () => MediaScanner.nativeGetAudioTracks(),
  selectAudioTrack: (index: number) => MediaScanner.nativeSelectAudioTrack({ index }),
  getSubtitleTracks: () => MediaScanner.nativeGetSubtitleTracks(),
  selectSubtitleTrack: (index: number) => MediaScanner.nativeSelectSubtitleTrack({ index }),
  findSidecarSubtitles: (videoPath: string) => MediaScanner.findSidecarSubtitles({ videoPath }),
  readTextFile: (path: string) => MediaScanner.readTextFile({ path }),
  getState: () => MediaScanner.nativeGetState(),
  stop: () => MediaScanner.nativeStop(),
  addListener: (cb: (event: { type: string; text?: string; what?: number; extra?: number }) => void) =>
    MediaScanner.addListener('nativePlayerEvent', cb),
};
