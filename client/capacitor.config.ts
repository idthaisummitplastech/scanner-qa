import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.qgate.inspection',
  appName: 'System-QGate',
  webDir: 'dist',
  backgroundColor: '#090d16',
  server: {
    androidScheme: 'http',
  },
  android: {
    backgroundColor: '#090d16',
  },
};

export default config;
