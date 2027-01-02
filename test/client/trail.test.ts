import { beforeEach, describe, expect, it, vi } from 'vitest';

type Steps = [number, number, number][];
const world = vi.hoisted(() => ({
  saved: new Map<string, unknown>(), sent: [] as [number, number, number][][], subs: [] as (() => void)[], close: () => {},
  net: { code: 'BCDFG', link: 'open', state: { game: { phase: 'active' } } as object | null }, lively: true, kept: (_: number) => {},
  cargo: [] as (() => { steps?: [number, number, number][] })[],
}));
vi.mock('../../src/client/platform', () => ({
  store: {
    get: (key: string, fallback: unknown) => (world.saved.has(key) ? structuredClone(world.saved.get(key)) : fallback),
    set: (key: string, value: unknown) => !!world.saved.set(key, structuredClone(value)),
    drop: (key: string) => void world.saved.delete(key),
  },
}));
vi.mock('../../src/client/net', () => ({
  net: {
    cargo: world.cargo, get: () => world.net, now: () => Date.now(), get lively() { return world.lively; },
    subscribe: (fn: () => void) => void world.subs.push(fn),
    send: (m: { steps: Steps }) => !!world.sent.push(m.steps),
    set onKept(fn: (until: number) => void) { world.kept = fn; },
  },
}));

const open = async () => {
  vi.resetModules();
  world.cargo.length = 0;
  world.subs = [];
  vi.stubGlobal('window', { addEventListener: (_: string, fn: () => void) => void (world.close = fn) });
  return (await import('../../src/client/trail')).trail;
};
const link = (to: string, more: object = {}) => {
  world.net = { ...world.net, link: to, ...more };
  world.lively = to === 'open';
  world.subs.forEach((fn) => fn());
};
let trail: Awaited<ReturnType<typeof open>>;
const walk = (seconds: number) => {
  for (let s = 0; s < seconds; s++) {
    trail.add({ lat: 51.5 + s * 1e-5, lng: 0 });
    vi.advanceTimersByTime(1000);
  }
};

beforeEach(async () => {
  vi.useFakeTimers();
  world.saved.clear();
  world.sent = [];
  world.net = { code: 'BCDFG', link: 'open', state: { game: { phase: 'active' } } };
  world.lively = true;
  trail = await open();
});

describe('the route without signal', () => {
  it('is kept, and sent in one go with a little from before when the signal is back', () => {
    walk(300);
    const lost = Date.now();
    link('lost');
    walk(120);
    expect(world.sent).toEqual([]);
    link('open');
    const [steps] = world.sent;
    expect(steps.filter(([at]) => at >= lost).length).toBe(24);
    // A line is dead for a while before anyone notices.
    expect(lost - steps[0][0]).toBeGreaterThan(10_000);
    expect(steps.length).toBeLessThan(30);
    // Until the server has it, it could be lost again on the way.
    link('lost');
    link('open');
    expect(world.sent[1]).toEqual(steps);
    world.kept(steps.at(-1)![0]);
    link('lost');
    link('open');
    expect(world.sent.length).toBe(2);
  });

  it('survives the page being closed', async () => {
    link('lost');
    walk(33);
    world.close();
    link('connecting', { state: null });
    trail = await open();
    link('open', { state: { game: { phase: 'ended' } } });
    expect(world.sent[0].length).toBe(7);
    world.kept(Infinity);
    expect(world.saved.has('trail')).toBe(false);
  });

  it('goes in pieces small enough for the server', () => {
    link('lost');
    walk(2500);
    link('open');
    expect(world.sent.map((s) => s.length)).toEqual([200, 200, 100]);
    expect(Math.max(...world.sent.map((steps) => JSON.stringify({ t: 'trail', steps }).length))).toBeLessThan(8192);
  });

  it('goes along in a letter where no line will open, once there is enough of it and never too much at once', () => {
    link('lost');
    walk(20);
    expect(world.cargo[0]()).toEqual({});
    walk(600);
    const first = world.cargo[0]().steps!;
    expect(first).toHaveLength(60);
    world.kept(first.at(-1)![0]);
    const next = world.cargo[0]().steps!;
    expect(next[0][0]).toBeGreaterThan(first.at(-1)![0]);
    world.net = { ...world.net, code: 'QKWRZ' };
    expect(world.cargo[0]()).toEqual({});
  });

  it('is of no use to another game, or to the next round', () => {
    link('lost');
    walk(20);
    link('open', { state: { game: { phase: 'lobby' } } });
    link('lost');
    walk(20);
    link('open', { code: 'QKWRZ' });
    expect(world.sent).toEqual([]);
    expect(world.saved.has('trail')).toBe(false);
  });
});
