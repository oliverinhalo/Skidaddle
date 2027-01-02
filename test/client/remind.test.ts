import { beforeEach, expect, it, vi } from 'vitest';
import type { StateMsg } from '../../src/shared/protocol';

const MIN = 60_000;
const NOON = new Date(2027, 0, 9, 12).getTime();
const phone = vi.hoisted(() => ({
  saved: new Map<string, unknown>(), subs: [] as (() => void)[], plans: {} as Record<string, number>, set: new Map<number, { body: string; at: number }>(), leave: 'granted',
}));

vi.mock('../../src/client/platform', () => ({
  native: true, isIOS: false, SERVER: '',
  store: { get: (key: string, or: unknown) => phone.saved.get(key) ?? or, set: (key: string, value: unknown) => void phone.saved.set(key, value) },
}));
vi.mock('../../src/client/net', () => ({ net: { subscribe: (fn: () => void) => void phone.subs.push(fn), planOf: (code: string) => phone.plans[code] ?? 0 } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    requestPermissions: async () => ({ display: phone.leave }),
    cancel: async ({ notifications }: { notifications: { id: number }[] }) => { for (const { id } of notifications) phone.set.delete(id); },
    schedule: async ({ notifications }: { notifications: { id: number; body: string; schedule: { at: Date } }[] }) => {
      for (const { id, body, schedule } of notifications) phone.set.set(id, { body, at: schedule.at.getTime() });
    },
  },
}));

const game = (code: string, meetAt: number) => ({ game: { code, meetAt } }) as StateMsg;
const plan = async (code: string, at: number) => {
  phone.plans[code] = at;
  for (const fn of phone.subs) fn();
  await settle();
};
const settle = () => new Promise((done) => setTimeout(done, 5));
const times = () => [...phone.set.values()].map(({ at }) => at);

beforeEach(() => {
  vi.resetModules();
  phone.saved.clear();
  phone.set.clear();
  phone.subs = [];
  phone.plans = {};
  phone.leave = 'granted';
  vi.useFakeTimers({ now: NOON, toFake: ['Date'] });
});

it('has an app say something half an hour before, and moves that with the game', async () => {
  const { remind } = await import('../../src/client/remind');
  await plan('BCDFG', NOON + 300 * MIN);
  await plan('HJKLM', NOON + 400 * MIN);
  expect(await remind(game('BCDFG', NOON + 300 * MIN), true)).toBe('done');
  expect(await remind(game('HJKLM', NOON + 400 * MIN), true)).toBe('done');
  expect(times()).toEqual([NOON + 270 * MIN, NOON + 370 * MIN]);
  expect([...phone.set.values()][0].body).toMatch(/^Your game is planned for .*(17|5):00/);

  await plan('BCDFG', NOON + 360 * MIN);
  expect(times().sort()).toEqual([NOON + 330 * MIN, NOON + 370 * MIN]);
  // It has begun, or they left it.
  await plan('BCDFG', 0);
  expect(times()).toEqual([NOON + 370 * MIN]);
  expect(await remind(game('HJKLM', NOON + 400 * MIN), false)).toBe('done');
  expect(times()).toEqual([]);
  expect(phone.saved.get('remind')).toEqual({});
});

it('still knows after the app was closed', async () => {
  await plan('BCDFG', NOON + 300 * MIN);
  await (await import('../../src/client/remind')).remind(game('BCDFG', NOON + 300 * MIN), true);
  vi.resetModules();
  phone.subs = [];
  await import('../../src/client/remind');
  await plan('BCDFG', NOON + 100 * MIN);
  expect(times()).toEqual([NOON + 70 * MIN]);
});

it('sets nothing without leave, or when it would be too late', async () => {
  const { remind } = await import('../../src/client/remind');
  phone.leave = 'denied';
  expect(await remind(game('BCDFG', NOON + 300 * MIN), true)).toBe('refused');
  expect(phone.saved.get('remind')).toBeUndefined();
  phone.leave = 'granted';
  expect(await remind(game('BCDFG', NOON + 20 * MIN), true)).toBe('done');
  expect(times()).toEqual([]);
});
