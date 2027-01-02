import { describe, expect, it, vi } from 'vitest';
import type { GameView, PublicPlayer, StateMsg, You } from '../../src/shared/protocol';
import type { ZoneState } from '../../src/shared/zone';

vi.mock('../../src/client/net', () => ({ net: {} }));
vi.mock('../../src/client/fx', () => ({}));
vi.mock('../../src/client/ui/kit', () => ({}));
const { carryOn, missed } = await import('../../src/client/alone');
const { bandFor } = await import('../../src/client/signal');

const T = 1000, NOW = 1_700_000_000_000;
const zone = (stage: number, end: number) => ({ stage, end }) as ZoneState;
const player = (id: string, more: Partial<PublicPlayer> = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), role: 'runner', caughtAt: null, waiting: false, ...more }) as PublicPlayer;
function state(game: Partial<GameView> = {}, players = [player('me'), player('bea'), player('cal')], you: Partial<You> = {}): StateMsg {
  return {
    t: 'state', now: NOW, live: {}, marks: {}, pings: {}, players,
    you: { id: 'me', role: 'runner', lastPing: null, ...you },
    game: {
      code: 'BCDFG', phase: 'active', rounds: 1, pause: null, settings: { pingEvery: 60 }, hideUntil: NOW, nextPing: NOW + 60 * T, endsAt: NOW + 600 * T,
      live: zone(1, NOW + 100 * T), drop: null, objectives: null, ...game,
    },
  } as unknown as StateMsg;
}

describe('a game without signal', () => {
  it('goes on by the clock', () => {
    const hiding = state({ phase: 'hiding', hideUntil: NOW + 30 * T });
    expect(carryOn(hiding, NOW + 29 * T)).toBe(hiding);
    expect(carryOn(hiding, NOW + 30 * T).game.phase).toBe('active');
  });

  it('has nothing left to run to once time is up', () => {
    const was = state({ drop: { lat: 1, lng: 2, until: NOW + 900 * T } as GameView['drop'], nextPing: NOW + 9000 * T, live: null }, undefined, { outsideSince: NOW });
    expect(carryOn(was, NOW + 599 * T)).toBe(was);
    const is = carryOn(was, NOW + 600 * T);
    expect(is).toMatchObject({ you: { outsideSince: null }, game: { drop: null } });
    expect(carryOn(is, NOW + 601 * T)).toBe(is);
  });

  it('counts down to one ping after the other, without losing the beat', () => {
    const was = state();
    expect(carryOn(was, NOW + 59 * T)).toBe(was);
    expect(carryOn(was, NOW + 60 * T).game.nextPing).toBe(NOW + 120 * T);
    expect(carryOn(was, NOW + 200 * T).game.nextPing).toBe(NOW + 240 * T);
  });

  it('moves the zone on when it knows the next one, and only once', () => {
    const was = state({ ahead: zone(2, NOW + 200 * T) });
    const is = carryOn(was, NOW + 100 * T);
    expect(is.game.live).toMatchObject({ stage: 2 });
    expect(is.game.ahead).toBeNull();
    expect(carryOn(is, NOW + 300 * T).game.live).toMatchObject({ stage: 2 });
    // In any other game it does not, and stays at what it last heard.
    const plain = state();
    expect(carryOn(plain, NOW + 50 * T)).toBe(plain);
  });

  it('takes away a supply drop that is over', () => {
    const was = state({ drop: { until: NOW + 20 * T } as GameView['drop'] });
    expect(carryOn(was, NOW + 19 * T)).toBe(was);
    expect(carryOn(was, NOW + 20 * T).game.drop).toBeNull();
  });

  it('stands still while it is paused, in the lobby and at the end', () => {
    for (const game of [{ pause: { at: NOW, by: 'bea', help: [] } }, { phase: 'lobby' }, { phase: 'ended' }] as Partial<GameView>[]) {
      const was = state(game);
      expect(carryOn(was, NOW + 1e6)).toBe(was);
    }
  });
});

describe('what was missed', () => {
  const caught = { role: 'out', caughtAt: 5 } as Partial<PublicPlayer>;
  it('is told in one sentence', () => {
    const was = state({ objectives: { taken: 1 } as GameView['objectives'] }, [player('me'), player('bea'), player('cal'), player('dan', { role: 'out', waiting: true })]);
    const is = state({ objectives: { taken: 2 } as GameView['objectives'] }, [player('me'), player('bea', caught), player('cal', caught), player('dan')], { lastPing: { lat: 1, lng: 2, at: 3, age: 0 } });
    expect(missed(was, is)).toBe('While you had no signal, Bea and Cal were caught, Dan was set free, 1 objective was taken and you were pinged.');
    expect(missed(was, state({ objectives: { taken: 1 } as GameView['objectives'] }, [player('me'), player('bea', caught), player('cal'), player('dan', { role: 'out', waiting: true })]))).toBe('While you had no signal, Bea was caught.');
  });

  it('is nothing when nothing happened, when it was me, or when the round is another one', () => {
    expect(missed(state(), state())).toBe('');
    expect(missed(state(), state({}, [player('me', caught), player('bea'), player('cal')]))).toBe('');
    expect(missed(state(), state({ phase: 'ended' }, [player('me'), player('bea', caught)]))).toBe('');
    expect(missed(state(), state({ rounds: 2 }, [player('me'), player('bea', caught)]))).toBe('');
  });

  it('tells a hunter that there was a ping', () => {
    const hunter = (at: number) => ({ ...state({}, undefined, { role: 'hunter' }), pings: { bea: [{ lat: 1, lng: 2, at, age: 0 }] } }) as StateMsg;
    expect(missed(hunter(1), hunter(2))).toBe('While you had no signal, there was a ping.');
    expect(missed(hunter(1), hunter(1))).toBe('');
  });
});

describe('what the screen says about it', () => {
  const snap = (more: object = {}) => ({ code: 'BCDFG', link: 'lost', state: state(), replay: null, lines: [], bye: null, unsent: [], weak: true, lostAt: NOW, wordAt: NOW, ...more }) as Parameters<typeof bandFor>[0];
  const one = { unsent: [{}] };
  it.each<[string, string | null, object, number]>([
    ['nothing while all is well', null, { link: 'open' }, 0],
    ['that something takes long', 'Weak signal. Still sending 1 thing.', { link: 'open', ...one }, 0],
    ['only that it reconnects, at first', 'Reconnecting. Your route is kept for the replay.', {}, 3],
    ['how long it has been', 'No signal for 1:20. Your route is kept for the replay.', {}, 80],
    ['that something waits', 'No signal for 1:20. 1 thing to send.', one, 80],
    ['how old this is when letters get through', 'Weak signal. This is from 4 sec ago.', { lostAt: NOW - 60 * T }, 4],
    ['that there is none after all when they stop', 'No signal for 0:30. Your route is kept for the replay.', { lostAt: NOW - 60 * T }, 30],
  ])('%s', (_, words, more, after) => {
    expect(bandFor(snap(more), NOW + after * T, NOW + after * T, true)).toBe(words);
  });

  it('says who everyone waits for when time is up, but not to them', () => {
    const waits = (...awaits: string[]) => snap({ link: 'open', state: state({ awaits } as Partial<GameView>) });
    const say = (s: ReturnType<typeof snap>) => bandFor(s, NOW + 600 * T, NOW + 600 * T, true);
    expect(say(waits('bea'))).toBe('Time is up. Waiting a moment for Bea, who has no signal.');
    expect(say(waits('bea', 'me', 'cal'))).toBe('Time is up. Waiting a moment for Bea and Cal, who have no signal.');
    expect(say(waits('me'))).toBeNull();
  });

  it('says so when time is up', () => {
    expect(bandFor(snap(), NOW + 600 * T, NOW + 600 * T, true)).toBe('Time is up. The result comes with the signal.');
    expect(bandFor(snap({ state: state({ phase: 'lobby' }) }), NOW + 80 * T, NOW + 80 * T, false)).toBe('No signal for 1:20.');
  });
});
