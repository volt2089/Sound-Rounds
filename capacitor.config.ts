/**
 * Capacitor configuration for packaging VoltByte Sound Rounds as a native
 * Android (.apk / .aab) or iOS (.ipa) application.
 *
 * Usage:
 *   npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
 *   npm run build
 *   npx cap add android   # and/or: npx cap add ios (macOS + Xcode required)
 *   npx cap sync
 *   npx cap open android  # opens Android Studio to build the .apk
 */

interface CapacitorConfigShape {
  appId: string;
  appName: string;
  webDir: string;
  backgroundColor?: string;
  server?: {
    androidScheme?: 'https' | 'http';
    iosScheme?: string;
    cleartext?: boolean;
  };
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
  };
  ios?: {
    contentInset?: 'automatic' | 'scrollableAxes' | 'never' | 'always';
    backgroundColor?: string;
    allowsLinkPreview?: boolean;
  };
}

const config: CapacitorConfigShape = {
  appId: 'com.voltbyte.soundrounds',
  appName: 'VoltByte Sound Rounds',
  webDir: 'dist',
  backgroundColor: '#07070A',
  server: {
    // HTTPS scheme ensures Web AudioWorklet & getUserMedia microphone APIs work natively
    androidScheme: 'https',
    iosScheme: 'capacitor',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#07070A',
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#07070A',
    allowsLinkPreview: false,
  },
};

export default config;
