import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web', isPluginAvailable: () => false },
  registerPlugin: () => ({}),
}));
vi.stubGlobal('navigator', { language: 'en-GB', userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux', maxTouchPoints: 0 });
vi.stubGlobal('location', { origin: 'https://skiddadle.example', host: 'skiddadle.example', search: '' });

const { androidAppLink, calendarLink, directionsLink } = await import('../../src/client/platform');

describe('Android app link', () => {
  it('opens the installed package and falls back to the website', () => {
    expect(androidAppLink()).toBe(
      'intent://skiddadle.example/#Intent;scheme=https;package=app.skiddadle;' +
      `S.browser_fallback_url=${encodeURIComponent('https://skiddadle.example/')};end`,
    );
  });
});

describe('a planned game on Android', () => {
  it('goes into the calendar that takes a link', () => {
    const at = Date.UTC(2027, 0, 16, 14);
    const link = new URL(calendarLink({ code: 'BCDFG', name: 'Skidaddle with Ada & Bob', at, lasts: 32 * 60_000 }));
    expect(link.origin).toBe('https://calendar.google.com');
    expect(Object.fromEntries(link.searchParams)).toEqual({
      action: 'TEMPLATE', text: 'Skidaddle with Ada & Bob', dates: '20270116T140000Z/20270116T143200Z',
      details: 'The code is BCDFG. Open this to join: https://skiddadle.example/BCDFG',
    });
  });

  it('can be found with the phone’s own maps', () => {
    expect(directionsLink({ lat: 51.50731234, lng: -0.16567 })).toBe('https://www.google.com/maps/dir/?api=1&destination=51.50731,-0.16567');
  });
});
