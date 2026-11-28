import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.giplayer.app',
  appName: 'GIPlayer',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
