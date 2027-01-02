import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }));
vi.mock('../../src/client/platform', () => ({ native: false }));
vi.mock('../../src/client/trail', () => ({ trail: { add: () => {} } }));
vi.mock('../../src/client/net', () => ({ net: { cargo: [], subscribe: () => {}, send: () => true, get: () => ({ link: 'open' }) } }));
vi.mock('react', () => ({}));

let locator: typeof import('../../src/client/location').locator;
let allowed: () => Promise<{ state: string }>;
let found: (p: object) => void;
let failed: (e: object) => void;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), setInterval: () => 0 });
  vi.stubGlobal('navigator', {
    permissions: { query: () => allowed() },
    geolocation: { watchPosition: (ok: typeof found, no: typeof failed) => ([found, failed] = [ok, no], 1), clearWatch: () => {} },
  });
  ({ locator } = await import('../../src/client/location'));
});

it('asks nothing of somebody who has allowed it before, unless it takes long', async () => {
  allowed = async () => ({ state: 'granted' });
  void locator.resume();
  expect(locator.get().quiet).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(locator.get()).toMatchObject({ gps: 'asking', quiet: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(locator.get()).toMatchObject({ gps: 'asking', quiet: false });
  found({ coords: { latitude: 51.5, longitude: 0, accuracy: 5, heading: null } });
  expect(locator.get().gps).toBe('ok');
});

it('asks everybody else at once, also where the browser cannot say', async () => {
  for (const answer of [async () => ({ state: 'prompt' }), async () => { throw new TypeError(); }]) {
    allowed = answer;
    await locator.resume();
    expect(locator.get()).toMatchObject({ gps: 'none', quiet: false });
  }
});
