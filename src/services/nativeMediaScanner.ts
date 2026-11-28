import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeVideoEntry {
  name: string;
  path: string;
  folderName: string;
  lastModified: number;
  size: number;
}

interface MediaScannerPlugin {
  hasAllFilesPermission(): Promise<{ granted: boolean }>;
  requestAllFilesPermission(): Promise<{ granted: boolean }>;
  scanVideos(): Promise<{ videos: NativeVideoEntry[] }>;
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
  { name: string; url: string; folderName: string; lastModified: number }[]
> {
  if (!isNativeAndroid()) return [];
  const res = await MediaScanner.scanVideos();
  return (res?.videos || []).map((v) => ({
    name: v.name,
    url: Capacitor.convertFileSrc(v.path),
    folderName: v.folderName || 'Internal Storage',
    lastModified: v.lastModified || Date.now(),
  }));
}
