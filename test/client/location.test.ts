import { beforeEach, expect, it, vi } from 'vitest';

/** The Android app: positions come from the system, which carries on while the page is hidden. */
let fix: (p: object) => void;
let line: { open: boolean; lively: boolean };
const post = vi.fn(async (_: { data: object }) => {});
const send = vi.fn(() => line.open);
const beat = vi.fn();
/** Who is watching where the phone is, by number. */
let watching: string[];
let watches = 0;

vi.mock('@capacitor/core', () => ({
  CapacitorHttp: { post: (o: { data: object }) => post(o) },
  registerPlugin: () => ({
    addWatcher: async (_: object, fn: (p: object) => void) => {
      fix = fn;
      watching.push(String(++watches));
      return String(watches);
    },
    removeWatcher: async ({ id }: { id: string }) => void (watching = watching.filter((w) => w !== id)),
  }),
}));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { requestPermissions: async () => {} } }));
vi.mock('../../src/client/platform', () => ({ SERVER: 'https://game.test', native: true }));
const kept = vi.fn();
vi.mock('../../src/client/trail', () => ({ trail: { add: (at: object) => kept(at) } }));
vi.mock('../../src/client/net', () => ({
  net: { subscribe: () => {}, send: () => send(), beat: () => beat(), get: () => ({ code: 'BCDFG' }), token: () => 'secret', get lively() { return line.lively; } },
}));
vi.mock('react', () => ({}));

/** Walks for this many seconds, with a new position each one. */
async function walk(seconds: number) {
  for (let s = 0; s < seconds; s++) {
    fix({ latitude: 51.5 + (Date.now() % 1e8) * 2e-8, longitude: 0, accuracy: 5, bearing: null });
    await vi.advanceTimersByTimeAsync(1000);
  }
}

let locator: typeof import('../../src/client/location').locator;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.clearAllMocks();
  line = { open: true, lively: true };
  watching = [];
  vi.stubGlobal('document', { hidden: true });
  vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), setInterval: () => 0 });
  ({ locator } = await import('../../src/client/location'));
  await locator.start();
  locator.share(true);
});

it('keeps to one line in a pocket while that line works', async () => {
  await walk(60);
  expect(send.mock.calls.length).toBeGreaterThan(25);
  // Timers may be asleep in there, so every position checks the line too.
  expect(beat.mock.calls.length).toBe(send.mock.calls.length);
  expect(post).not.toHaveBeenCalled();
  // Every position is offered for the route, whether or not it can be sent.
  expect(kept.mock.calls.length).toBeGreaterThanOrEqual(send.mock.calls.length);
});

it.each([
  ['has gone quiet', { open: true, lively: false }],
  ['is gone', { open: false, lively: false }],
])('goes through the system when the line %s, but not too often', async (_, state) => {
  line = state;
  await walk(60);
  expect(post.mock.calls.length).toBeGreaterThanOrEqual(9);
  expect(post.mock.calls.length).toBeLessThanOrEqual(12);
});

it('takes along what was heard over Bluetooth', async () => {
  line = { open: true, lively: false };
  const heard: [string, number][] = [['a-hunter', -60]];
  locator.heard = () => heard.splice(0);
  await walk(12);
  const bodies = post.mock.calls.map(([o]) => o.data);
  expect(bodies[0]).toMatchObject({ acc: 5, heard: [['a-hunter', -60]] });
  expect(bodies[1]).not.toHaveProperty('heard');
});

it('does not wait for its turn when asked to hurry, but only says where we are while the game is on', async () => {
  line = { open: true, lively: false };
  await walk(6);
  const before = post.mock.calls.length;
  locator.heard = () => [['a-hunter', -60]];
  locator.detour();
  expect(post.mock.calls.length).toBe(before + 1);
  expect(post.mock.lastCall![0].data).toHaveProperty('heard');
  locator.share(false);
  locator.detour();
  expect(post.mock.calls.length).toBe(before + 1);
});

it('has the location service start again without a moment in between, and stays off when it was off', async () => {
  const [first] = watching;
  const renewed = locator.renew();
  expect(watching).toContain(first);
  await renewed;
  expect(watching).toHaveLength(1);
  expect(watching).not.toContain(first);
  await walk(6);
  expect(send).toHaveBeenCalled();
  locator.stop();
  expect(watching).toHaveLength(0);
  await locator.renew();
  expect(watching).toHaveLength(0);
});

it('is off when it was turned off while the service was starting again', async () => {
  const renewed = locator.renew();
  locator.stop();
  await renewed;
  expect(watching).toHaveLength(0);
});
