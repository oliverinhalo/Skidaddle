import { describe, expect, it } from 'vitest';
import { chaseAt, closeUp, momentsOf, waitingAt } from '../src/client/moments';
import { offset } from '../src/shared/geo';
import type { GameView, PublicPlayer, Replay, Track } from '../src/shared/protocol';
import type { ZonePlan } from '../src/shared/zone';

const MID = { lat: 51.5073, lng: -0.1657 };
/** One point every five seconds, at these distances east of the middle. */
const line = (...metres: number[]): Track => metres.map((m, i) => {
  const p = offset(MID, m, 90);
  return [i * 5000, p.lat, p.lng];
});
const player = (id: string, startRole: 'hunter' | 'runner', more: Partial<PublicPlayer> = {}) =>
  ({ id, startRole, role: startRole, caughtAt: null, caughtBy: null, caughtHow: null, ...more }) as PublicPlayer;
const replay = (tracks: Replay['tracks'], freed: Replay['freed'] = []) => ({ tracks, freed }) as Replay;
const game = { hideUntil: 0, endedAt: 200_000 };

describe('moments', () => {
  it('finds a close shave, but not one from before they ever parted', () => {
    const players = [player('h', 'hunter'), player('r', 'runner')];
    const still = Array.from({ length: 8 }, () => 0);
    expect(momentsOf(game, players, replay({ h: line(...still), r: line(5, 10, 30, 80, 90, 20, 60, 100) }))).toMatchObject([
      { kind: 'shave', at: 25_000, runner: 'r', hunter: 'h', metres: expect.closeTo(20, 0) },
    ]);
    expect(momentsOf(game, players, replay({ h: line(...still), r: line(5, 10, 30, 80, 90, 95, 60, 100) }))).toEqual([]);
  });

  it('does not count the chase that ended in a catch', () => {
    const players = [player('h', 'hunter'), player('r', 'runner', { caughtAt: 40_000, caughtBy: 'h', caughtHow: 'tag' })];
    expect(momentsOf(game, players, replay({ h: line(0, 0, 0, 0, 0, 0, 0, 0, 0), r: line(200, 150, 100, 80, 70, 30, 20, 10, 2) }))).toMatchObject([
      { kind: 'first', at: 40_000, runner: 'r', hunter: 'h' },
    ]);
  });

  it('counts a caught runner as a hunter only from when they changed sides', () => {
    const cat = player('c', 'runner', { role: 'hunter', caughtAt: 20_000, caughtBy: 'h', caughtHow: 'tag' });
    const players = [player('h', 'hunter'), cat, player('r', 'runner')];
    const far = line(900, 900, 900, 900, 900, 900, 900, 900, 900);
    const found = momentsOf(game, players, replay({ h: far, c: line(0, 0, 0, 0, 0, 0, 0, 0, 0), r: line(100, 10, 100, 100, 100, 100, 25, 100, 100) }));
    expect(found.map((m) => [m.kind, m.at])).toEqual([['first', 20_000], ['shave', 30_000]]);
  });

  describe('when somebody was set free', () => {
    const freed = [{ id: 'r', by: 'h', at: 60_000, until: 90_000 }];
    const guard = line(...Array.from({ length: 41 }, () => 0));

    it('does not call the catch a close shave, nor starting out beside the hunter', () => {
      const players = [player('h', 'hunter'), player('r', 'runner')];
      // Chased and caught at 60 seconds, set free at 90 with the hunter 10 metres away, and gone for good.
      const chase = [200, 180, 160, 140, 120, 100, 80, 70, 65, 35, 20, 10, 2, 2, 2, 2, 2, 2, 2, 10, 30, 70, 120, 200];
      expect(momentsOf(game, players, replay({ h: guard, r: line(...chase) }, freed))).toMatchObject([{ kind: 'first', at: 60_000, runner: 'r', hunter: 'h' }]);
      // Without the rescue the same steps are an escape, so it is the rescue that makes the difference.
      expect(momentsOf(game, players, replay({ h: guard, r: line(...chase) })).map((m) => m.kind)).toEqual(['shave']);
      // Coming back for another look is one again.
      expect(momentsOf(game, players, replay({ h: guard, r: line(...chase, 200, 15, 200) }, freed)).map((m) => [m.kind, m.at])).toEqual([['first', 60_000], ['shave', 125_000]]);
    });

    it('still counts them as the first to be caught, and never as the last', () => {
      const undone = player('r', 'runner');
      const lost = player('a', 'runner', { caughtAt: 50_000, caughtHow: 'zone' });
      expect(momentsOf(game, [player('h', 'hunter'), undone, lost], replay({}, freed)).map((m) => [m.kind, m.runner, !!m.zone])).toEqual([['first', 'a', true]]);
      const later = { ...lost, caughtAt: 120_000 };
      expect(momentsOf(game, [player('h', 'hunter'), undone, later], replay({}, freed)).map((m) => [m.kind, m.runner, m.hunter])).toEqual([['first', 'r', 'h'], ['last', 'a', null]]);
      // The same runner, caught twice.
      expect(momentsOf(game, [player('h', 'hunter'), { ...undone, caughtAt: 150_000, caughtBy: 'h', caughtHow: 'tag' }], replay({}, freed)).map((m) => [m.kind, m.at])).toEqual([['first', 60_000], ['last', 150_000]]);
    });

    it('knows when they were out of the chase', () => {
      expect([59_999, 60_000, 89_999, 90_000].map((t) => waitingAt(freed, 'r', t))).toEqual([false, true, true, false]);
      expect(waitingAt(freed, 'h', 70_000)).toBe(false);
    });
  });

  it('names the first and last to be caught, and copes with missing routes', () => {
    const players = [
      player('h', 'hunter'),
      player('a', 'runner', { caughtAt: 90_000, caughtHow: 'zone' }),
      player('b', 'runner', { caughtAt: 60_000, caughtBy: 'h', caughtHow: 'tag' }),
      player('c', 'runner', { caughtAt: 30_000, caughtHow: 'left' }),
    ];
    expect(momentsOf(game, players, replay({}))).toMatchObject([
      { kind: 'first', runner: 'b', place: null }, { kind: 'last', runner: 'a', hunter: null },
    ]);
  });
});

describe('the replay', () => {
  const rules = { infection: true, teams: 0 } as GameView['settings'];
  /** Eighty minutes, or thirty seconds of replay, with a zone that has halved after twenty and again after forty. */
  const min = 60_000;
  const long = { settings: rules, startedAt: 0, endedAt: 80 * min };
  const plan = {
    base: { type: 'circle', center: MID, radius: 400 },
    circles: [400, 200, 100].map((r) => ({ c: MID, r })),
    windows: [20, 40].map((end) => ({ reveal: 0, start: 0, end: end * min })),
  } as ZonePlan;
  /** One point a minute. */
  const walk = (far: (minute: number) => number): Track => Array.from({ length: 81 }, (_, i) => {
    const p = offset(MID, far(i), 90);
    return [i * min, p.lat, p.lng];
  });
  const view = (players: PublicPlayer[], tracks: Replay['tracks'], freed: Replay['freed'] = []) => {
    const close = closeUp(long, players, { tracks, freed, plan });
    return (minute: number) => close(minute * min);
  };

  it('closes in each time the zone has', () => {
    const close = view([player('h', 'hunter'), player('r', 'runner')], { h: walk(() => 0), r: walk(() => 50) });
    expect([0, 19, 21, 39, 41, 80].map(close)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('draws back before somebody leaves the picture, and stays back until they are in it again', () => {
    const close = view([player('h', 'hunter'), player('r', 'runner')], { h: walk(() => 0), r: walk((m) => (m >= 55 && m <= 60 ? 180 : 50)) });
    expect([45, 53, 57, 60, 62].map(close)).toEqual([2, 1, 1, 1, 2]);
  });

  it('does not wait for somebody who is out of the chase', () => {
    const out = player('r', 'runner', { caughtAt: 10 * min, caughtHow: 'left' });
    const tracks = { h: walk(() => 0), r: walk(() => 390) };
    expect(view([player('h', 'hunter'), out], tracks)(41)).toBe(2);
    expect(view([player('h', 'hunter'), player('r', 'runner')], tracks)(41)).toBe(0);
    expect(view([player('h', 'hunter'), player('r', 'runner')], tracks, [{ id: 'r', at: 0, until: 80 * min + 1 } as Replay['freed'][number]])(41)).toBe(2);
  });

  it('shows a caught runner on the side they went to, if they went to one', () => {
    const players = [player('h', 'hunter'), player('r', 'runner', { caughtAt: 30 * min, caughtHow: 'tag' })];
    const tracks = { tracks: { h: walk(() => 0), r: walk(() => 50) }, freed: [] };
    const sides = (settings: GameView['settings'], minute: number) => chaseAt({ settings }, players, tracks, minute * min).map(({ p, side }) => [p.id, side]);
    expect(sides(rules, 29)).toEqual([['h', 'hunter'], ['r', 'runner']]);
    expect(sides(rules, 31)).toEqual([['h', 'hunter'], ['r', 'hunter']]);
    expect(sides({ ...rules, infection: false }, 31)).toEqual([['h', 'hunter']]);
  });
});
