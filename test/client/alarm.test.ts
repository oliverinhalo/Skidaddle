import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StateMsg } from '../../src/shared/protocol';

const world = vi.hoisted(() => ({ state: null as unknown, link: 'open', me: null as object | null, rung: [] as string[], quiet: 0, told: () => {} }));
vi.mock('../../src/client/fx', () => ({ ring: (title: string) => void world.rung.push(title), stopRinging: () => void world.quiet++ }));
vi.mock('../../src/client/live', () => ({ liveView: () => ({ title: 'Get back', detail: '' }) }));
vi.mock('../../src/client/location', () => ({ locator: { get: () => ({ me: world.me }), subscribe: () => () => {} } }));
vi.mock('../../src/client/net', () => ({
  net: {
    get: () => ({ state: world.state, link: world.link }),
    now: () => Date.now(),
    live: {},
    subscribe: (fn: () => void) => {
      world.told = fn;
      return () => {};
    },
    guessOutside: (out: boolean) => {
      const { you } = world.state as { you: { outsideSince: number | null } };
      if (out !== (you.outsideSince !== null)) you.outsideSince = out ? Date.now() : null;
    },
  },
}));
const { followAlarm } = await import('../../src/client/alarm');

const CENTER = { lat: 51.5, lng: -0.16 };
const circle = { c: CENTER, r: 100 };
const game = (outsideSince: number | null, more: object = {}, you: object = {}) => ({
  game: {
    phase: 'active', pause: null, endsAt: Infinity, ...more,
    live: { base: { type: 'circle', center: CENTER, radius: 100 }, from: circle, to: circle, stage: 0, stages: 0, start: 0, end: 0, reveal: 0 },
  },
  you: { role: 'runner', outsideSince, ...you },
}) as unknown as StateMsg;
const near = (metres: number) => ({ lat: 51.5 + metres / 111_195, lng: -0.16, acc: 5, at: Date.now() });

let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(world, { link: 'open', me: null, rung: [], quiet: 0, state: game(null) });
  stop = followAlarm();
});
afterEach(() => stop());
const pass = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);

describe('the alarm outside the zone', () => {
  it('sounds at once, again and again, and stops the moment they are back', () => {
    pass(10);
    expect(world.rung).toEqual([]);
    world.state = game(Date.now());
    world.told();
    expect(world.rung).toEqual(['Get back']);
    pass(30);
    expect(world.rung.length).toBe(6);
    world.state = game(null);
    world.told();
    expect(world.quiet).toBe(1);
    pass(30);
    expect([world.rung.length, world.quiet]).toEqual([6, 1]);
  });

  it('calms down after two minutes, but does not give up', () => {
    world.state = game(Date.now());
    pass(125);
    const loud = world.rung.length;
    pass(120);
    expect(world.rung.length - loud).toBe(4);
  });

  it('is only for runners in a game that is on', () => {
    for (const state of [game(1, { pause: { at: 0 } }), game(1, { phase: 'ended' }), game(1, {}, { role: 'out' }), null]) {
      world.state = state;
      pass(10);
    }
    expect(world.rung).toEqual([]);
  });

  it('stops when time is up, also where nobody can tell this phone', () => {
    world.link = 'lost';
    world.state = game(null, { endsAt: Date.now() + 20_000 });
    for (let i = 0; i < 40; i++) {
      world.me = near(150);
      pass(1);
    }
    expect([world.rung.length, world.quiet]).toEqual([4, 1]);
  });

  it('works without signal, both ways', () => {
    world.link = 'lost';
    world.me = near(150);
    pass(1);
    expect(world.rung.length).toBe(1);
    world.me = near(50);
    pass(1);
    expect(world.quiet).toBe(1);
    // An old position says nothing.
    world.me = { ...near(150), at: Date.now() - 60_000 };
    pass(20);
    expect(world.rung.length).toBe(1);
  });
});
