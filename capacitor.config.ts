import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig & { bundledWebRuntime?: boolean } = {
  appId: 'com.vishalwave.music',
  appName: 'VishalWave Music',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#080B14',
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
