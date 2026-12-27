import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web', isPluginAvailable: () => false },
  registerPlugin: () => ({}),
}));
vi.stubGlobal('navigator', { language: 'en-GB', userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux', maxTouchPoints: 0 });
vi.stubGlobal('location', { origin: 'https://skiddadle.example', host: 'skiddadle.example', search: '' });

const { androidAppLink } = await import('../../src/client/platform');

describe('Android app link', () => {
  it('opens the installed package and falls back to the latest APK download', () => {
    const apk = 'https://github.com/oliverinhalo/Skiddadle/releases/latest/download/skiddadle.apk';
    expect(androidAppLink(apk)).toBe(
      'intent://skiddadle.example/#Intent;scheme=https;package=app.skiddadle;' +
      `S.browser_fallback_url=${encodeURIComponent(apk)};end`,
    );
  });
});
