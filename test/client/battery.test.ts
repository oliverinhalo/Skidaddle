import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let app: { knows: boolean; says: { percent: number; charging: boolean } | null };
vi.mock('../../src/client/platform', () => ({
  get liveKnowsBattery() { return app.knows; },
  Live: { battery: async () => app.says ?? Promise.reject(new Error('no')) },
}));
let stop: (() => void) | undefined;
vi.mock('react', () => ({
  useSyncExternalStore: (subscribe: (fn: () => void) => () => void, get: () => unknown) => {
    stop ??= subscribe(() => {});
    return get();
  },
}));

/** A battery as a browser has it. */
class Battery extends EventTarget {
  level = 1;
  charging = false;
  now(level: number, charging = false) {
    Object.assign(this, { level, charging });
    this.dispatchEvent(new Event('levelchange'));
    this.dispatchEvent(new Event('chargingchange'));
  }
}
const open = async (navigator: object) => {
  vi.stubGlobal('navigator', navigator);
  vi.resetModules();
  stop = undefined;
  const { useLowBattery } = await import('../../src/client/battery');
  useLowBattery();
  await vi.advanceTimersByTimeAsync(1);
  return useLowBattery;
};

beforeEach(() => {
  vi.useFakeTimers();
  app = { knows: false, says: null };
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('speaks up from 20 percent down, unless the phone is charging', async () => {
  const battery = new Battery();
  const low = await open({ getBattery: async () => battery });
  expect(low()).toBeNull();
  battery.now(0.21);
  expect(low()).toBeNull();
  battery.now(0.2);
  expect(low()).toBe(20);
  battery.now(0.07);
  expect(low()).toBe(7);
  battery.now(0.07, true);
  expect(low()).toBeNull();
});

it('asks the iPhone app, again and again', async () => {
  app = { knows: true, says: { percent: 50, charging: false } };
  const low = await open({});
  expect(low()).toBeNull();
  app.says = { percent: 12, charging: false };
  await vi.advanceTimersByTimeAsync(61_000);
  expect(low()).toBe(12);
  app.says = null;
  await vi.advanceTimersByTimeAsync(61_000);
  expect(low()).toBe(12);
});

it('says nothing where nobody knows', async () => {
  expect((await open({}))()).toBeNull();
  expect((await open({ getBattery: async () => Promise.reject(new Error('no')) }))()).toBeNull();
});
