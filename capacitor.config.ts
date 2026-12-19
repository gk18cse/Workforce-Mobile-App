import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.workforce.mobile',
  appName: 'WorkFlow Pro',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
