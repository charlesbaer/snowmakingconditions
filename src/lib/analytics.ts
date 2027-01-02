import { type FirebaseOptions, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';

/**
 * Public Firebase Web SDK configuration for the snowmaking-conditions project.
 * These identifiers are intentionally client-side (not server credentials).
 */
export const FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyDf1nlSfqYlZqxuWED56-5cQkm2szYBRHs',
  authDomain: 'snowmaking-conditions.firebaseapp.com',
  projectId: 'snowmaking-conditions',
  storageBucket: 'snowmaking-conditions.firebasestorage.app',
  messagingSenderId: '29580033912',
  appId: '1:29580033912:web:0544dd29af19a7ebd1128d',
  measurementId: 'G-WNNGXVRKDL',
};

/**
 * Only report analytics from the live Firebase Hosting origins so local dev,
 * preview channels, tests, and GitHub Pages do not pollute production metrics.
 */
const ALLOWED_ANALYTICS_HOSTS = new Set([
  'snowmaking-conditions.web.app',
  'snowmaking-conditions.firebaseapp.com',
]);

export function shouldEnableAnalytics(hostname: string): boolean {
  return ALLOWED_ANALYTICS_HOSTS.has(hostname.trim().toLowerCase());
}

let analyticsInitStarted = false;

export async function initAnalytics(): Promise<boolean> {
  if (analyticsInitStarted || typeof window === 'undefined') {
    return false;
  }
  if (!shouldEnableAnalytics(window.location.hostname)) {
    return false;
  }
  analyticsInitStarted = true;

  try {
    const supported = await isSupported();
    if (!supported) {
      return false;
    }
    const app = initializeApp(FIREBASE_CONFIG);
    getAnalytics(app);
    return true;
  } catch {
    // Analytics must never break the weather app if blocked by a browser or extension.
    return false;
  }
}
