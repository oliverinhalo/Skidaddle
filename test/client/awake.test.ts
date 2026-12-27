import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ native: false, can: false, told: [] as unknown[] }));
vi.mock('../../src/client/platform', () => ({
  get native() { return phone.native; },
  shellCan: () => phone.can,
  Shell: { awake: async (o: object) => void phone.told.push(o) },
}));
vi.mock('@capacitor-community/keep-awake', () => ({ KeepAwake: { keepAwake: async () => void phone.told.push('on'), allowSleep: async () => void phone.told.push('off') } }));

let locks: { released: boolean; letGo: () => void }[];
let refuse: boolean;
const on: Record<string, () => void> = {};
const doc = { visibilityState: 'visible', addEventListener: (what: string, fn: () => void) => void (on[what] = fn) };
const open = async (how: Partial<typeof phone> = {}) => {
  Object.assign(phone, { native: false, can: false, told: [] }, how);
  locks = [];
  refuse = false;
  doc.visibilityState = 'visible';
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { addEventListener: doc.addEventListener });
  vi.stubGlobal('navigator', {
    wakeLock: {
      request: async () => {
        if (refuse) throw new Error('no');
        let released = () => {};
        const lock = {
          released: false,
          addEventListener: (_: string, fn: () => void) => void (released = fn),
          release: async () => lock.letGo(),
          letGo: () => {
            lock.released = true;
            released();
          },
        };
        locks.push(lock);
        return lock;
      },
    },
  });
  return (await import('../../src/client/awake')).keepAwake;
};
const held = () => locks.filter((l) => !l.released).length;
const settle = () => vi.advanceTimersByTimeAsync(1);

describe('staying awake', () => {
  let keepAwake: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => void (keepAwake = await open()));

  it('takes hold again whenever the phone lets go, and lets go itself at the end', async () => {
    await keepAwake(true);
    expect(held()).toBe(1);
    locks[0].letGo();
    await settle();
    expect(held()).toBe(1);
    // Out of sight a browser says no, so there is no point in asking.
    doc.visibilityState = 'hidden';
    locks[1].letGo();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(held()).toBe(0);
    doc.visibilityState = 'visible';
    on.visibilitychange();
    await settle();
    expect(held()).toBe(1);
    await keepAwake(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(held()).toBe(0);
  });

  it('tries again after a touch, and says so once if that does not help', async () => {
    refuse = true;
    const sleepy = vi.fn();
    await keepAwake(true, sleepy);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sleepy).not.toHaveBeenCalled();
    on.pointerdown();
    on.pointerdown();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sleepy).toHaveBeenCalledTimes(1);
    refuse = false;
    on.pointerdown();
    await settle();
    expect(held()).toBe(1);
  });

  it('leaves it to the app where there is one, also an older one', async () => {
    await (await open({ native: true, can: true }))(true);
    expect(phone.told).toEqual([{ on: true }]);
    const old = await open({ native: true });
    await old(true);
    await old(false);
    expect(phone.told).toEqual(['on', 'off']);
    expect(locks).toEqual([]);
  });
});
