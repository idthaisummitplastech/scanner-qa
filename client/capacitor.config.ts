import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.qgate.inspection',
  appName: 'System-QGate',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
  },
};

export default config;
