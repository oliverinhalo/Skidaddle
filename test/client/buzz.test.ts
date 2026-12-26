import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ native: false, hasShell: false, isIOS: false, felt: [] as unknown[] }));
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('navigator', { vibrate: (pattern: number[]) => void phone.felt.push(pattern) });
vi.mock('../../src/client/platform', () => ({
  Shell: { buzz: async ({ pattern }: { pattern: number[] }) => void phone.felt.push(pattern) },
  get hasShell() { return phone.hasShell; },
  get isIOS() { return phone.isIOS; },
  get native() { return phone.native; },
  store: { get: (_: string, fallback: unknown) => fallback, set() {} },
}));
vi.mock('@capacitor/haptics', () => ({
  ImpactStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  Haptics: {
    impact: async ({ style }: { style: string }) => void phone.felt.push(style),
    vibrate: async ({ duration }: { duration: number }) => void phone.felt.push(duration),
  },
}));

/** What a phone of this kind does for a sound. */
const feel = async (how: Partial<typeof phone>, name: 'tap' | 'near1' | 'near2' | 'near3' | 'alert') => {
  Object.assign(phone, { native: false, hasShell: false, isIOS: false, felt: [] }, how);
  vi.resetModules();
  const { play } = await import('../../src/client/fx');
  play(name);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(2000);
  return phone.felt;
};

const android = { native: true, hasShell: true };
const oldAndroid = { native: true };
const iPhone = { native: true, isIOS: true };

describe('buzzes', () => {
  beforeEach(() => void vi.useFakeTimers());

  it('are one, two and three for near, close and right here, with the same gaps everywhere', async () => {
    for (const how of [{}, android]) {
      expect(await feel(how, 'near1')).toEqual([[168]]);
      expect(await feel(how, 'near2')).toEqual([[105, 100, 105]]);
      expect(await feel(how, 'near3')).toEqual([[70, 60, 70, 60, 126]]);
    }
    expect(await feel(oldAndroid, 'near2')).toEqual([105, 105]);
    expect(await feel(iPhone, 'near3')).toEqual(['medium', 'medium', 'heavy']);
  });

  it('are the shortest there is for a tap', async () => {
    expect(await feel({}, 'tap')).toEqual([[8]]);
    // A plain number is the ordinary way, and a list the one that comes through like an alarm.
    for (const how of [android, oldAndroid]) expect(await feel(how, 'tap')).toEqual([12]);
    expect(await feel(iPhone, 'tap')).toEqual(['light']);
  });

  it('are still at their strongest for an alarm', async () => {
    expect(await feel(android, 'alert')).toEqual([[140, 80, 140, 80, 140]]);
    expect(await feel(iPhone, 'alert')).toEqual(['heavy', 'heavy', 'heavy']);
  });
});
