import { describe, expect, it } from 'vitest';
import { FIREBASE_CONFIG, shouldEnableAnalytics } from '../analytics';

describe('analytics', () => {
  it('enables analytics only on live Firebase Hosting production origins', () => {
    expect(shouldEnableAnalytics('snowmaking-conditions.web.app')).toBe(true);
    expect(shouldEnableAnalytics('snowmaking-conditions.firebaseapp.com')).toBe(true);
    expect(shouldEnableAnalytics('SNOWMAKING-CONDITIONS.WEB.APP')).toBe(true);
  });

  it('disables analytics on local dev, preview channels, and other hosts', () => {
    expect(shouldEnableAnalytics('localhost')).toBe(false);
    expect(shouldEnableAnalytics('127.0.0.1')).toBe(false);
    expect(shouldEnableAnalytics('snowmaking-conditions--pr-42-abcd1234.web.app')).toBe(false);
    expect(shouldEnableAnalytics('charlesbaer.github.io')).toBe(false);
    expect(shouldEnableAnalytics('')).toBe(false);
  });

  it('includes the expected Firebase project and measurement IDs', () => {
    expect(FIREBASE_CONFIG.projectId).toBe('snowmaking-conditions');
    expect(FIREBASE_CONFIG.measurementId).toBe('G-WNNGXVRKDL');
  });
});
