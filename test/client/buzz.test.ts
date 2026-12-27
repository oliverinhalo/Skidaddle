import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ native: false, hasShell: false, isIOS: false, felt: [] as unknown[], strength: null as number | null, sirens: 0, alarm: false }));
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('navigator', { vibrate: (pattern: number[]) => void phone.felt.push(pattern) });
vi.mock('../../src/client/platform', () => ({
  Shell: {
    buzz: async ({ pattern, strength }: { pattern: number[]; strength: number }) => {
      phone.felt.push(pattern);
      phone.strength = strength;
    },
    alarm: async () => void phone.sirens++,
  },
  shellCan: () => phone.alarm,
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
const feel = async (how: Partial<typeof phone>, name: 'tap' | 'beat' | 'near1' | 'near2' | 'near3' | 'alert' | 'ring') => {
  Object.assign(phone, { native: false, hasShell: false, isIOS: false, felt: [], strength: null, sirens: 0, alarm: false }, how);
  vi.resetModules();
  const { play, ring } = await import('../../src/client/fx');
  if (name === 'ring') ring('Get back in the zone', 'Go north');
  else play(name);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(2000);
  return phone.felt;
};

const android = { native: true, hasShell: true, alarm: true };
const oldAndroid = { native: true };
const iPhone = { native: true, isIOS: true };

describe('buzzes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { hidden: false, documentElement: { hasAttribute: () => false } });
  });

  it('are one, two and three for near, close and right here, with the same gaps everywhere', async () => {
    for (const how of [{}, android]) {
      expect(await feel(how, 'near1')).toEqual([[120]]);
      expect(await feel(how, 'near2')).toEqual([[75, 100, 75]]);
      expect(await feel(how, 'near3')).toEqual([[50, 60, 50, 60, 90]]);
    }
    expect(await feel(oldAndroid, 'near2')).toEqual([75, 75]);
    expect(await feel(iPhone, 'near3')).toEqual(['medium', 'medium', 'medium']);
  });

  it('are soft, where a phone can do that', async () => {
    await feel(android, 'alert');
    expect(phone.strength).toBeLessThan(0.6);
  });

  it('stay away from what happens all the time', async () => {
    for (const how of [{}, android, oldAndroid, iPhone]) {
      expect(await feel(how, 'tap')).toEqual([]);
      expect(await feel(how, 'beat')).toEqual([]);
    }
  });

  it('are at their strongest outside the zone, whatever the rest is like', async () => {
    expect(await feel({}, 'ring')).toEqual([[400, 100, 400, 100, 700]]);
    expect(await feel(android, 'ring')).toEqual([[400, 100, 400, 100, 700]]);
    expect([phone.strength, phone.sirens]).toEqual([1, 1]);
    expect(await feel(iPhone, 'ring')).toEqual(['heavy', 'heavy', 'heavy']);
  });
});
