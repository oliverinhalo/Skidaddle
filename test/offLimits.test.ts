import { beforeEach, describe, expect, it } from 'vitest';
import { Game, type Player } from '../src/server/game';
import { wayRound } from '../src/server/wayRound';
import { type LatLng, distance, lerpLatLng, offset, toXY } from '../src/shared/geo';
import type { ClientMsg, GameEvent } from '../src/shared/protocol';
import type { Settings } from '../src/shared/settings';
import {
  type Zone, checkZone, edgeAt, edgeDistance, finalRadius, inPlay, insideBase, insideZone, lastMiddle, offDistance,
  planZone, roomiest, wayBack, zoneStateAt,
} from '../src/shared/zone';

const O: LatLng = { lat: 51.5073, lng: -0.1657 };
const spot = (east: number, north: number) => offset(offset(O, east, 90), north, 0);
/** Four corners, given as metres from the middle. */
const box = (west: number, south: number, east: number, north: number) =>
  [spot(west, south), spot(east, south), spot(east, north), spot(west, north)];
const circle = (radius: number, ...off: LatLng[][]): Zone => ({ type: 'circle', center: O, radius, off });
const field = (half: number, ...off: LatLng[][]): Zone => ({ type: 'polygon', points: box(-half, -half, half, half), off });
const pond = box(-40, -40, 40, 40);
const still = (zone: Zone) => zoneStateAt(planZone(zone, 0, 1000, { stages: 0, finalPct: 15, wander: false }, Math.random), 0);

/** Small deterministic generator, so that a failure happens again. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe('checking areas that are off limits', () => {
  it('keeps them with the zone, and leaves them out when there are none', () => {
    const zone = checkZone({ ...circle(300, pond), extra: 1 }) as Zone;
    expect(zone.off).toHaveLength(1);
    expect(zone.off![0]).toHaveLength(4);
    zone.off![0].forEach((p, i) => expect(distance(p, pond[i])).toBeLessThan(0.2));
    expect(checkZone(zone)).toEqual(zone);
    expect(checkZone(circle(300))).toStrictEqual({ type: 'circle', center: O, radius: 300 });
    expect(checkZone({ type: 'circle', center: O, radius: 300 })).toStrictEqual({ type: 'circle', center: O, radius: 300 });
    expect((checkZone(field(300, pond)) as Zone).off).toHaveLength(1);
  });

  it('takes up to 5, with 3 to 12 corners', () => {
    const small = (n: number) => box(n * 40, 0, n * 40 + 20, 20);
    expect((checkZone(circle(400, ...[-2, -1, 0, 1, 2].map(small))) as Zone).off).toHaveLength(5);
    expect(checkZone(circle(400, ...[-3, -2, -1, 0, 1, 2].map(small)))).toMatch(/at most 5/);
    const round = (n: number) => Array.from({ length: n }, (_, i) => offset(O, 30, (i * 360) / n));
    expect((checkZone(circle(400, round(12))) as Zone).off![0]).toHaveLength(12);
    expect(checkZone(circle(400, round(13)))).toMatch(/at most 12 corners/);
    expect(checkZone(circle(400, round(2)))).toMatch(/at least 3 corners/);
  });

  it('refuses nonsense', () => {
    for (const off of ['x', 5, {}, [null], [5], [['a', 'b', 'c']], [[null, null, null]], [[...pond.slice(1), { lat: NaN, lng: 0 }]], [[...pond.slice(1), { lat: 1 }]]]) {
      expect(typeof checkZone({ type: 'circle', center: O, radius: 300, off }), JSON.stringify(off)).toBe('string');
    }
  });

  it('refuses crossing sides, specks, and areas outside the zone', () => {
    const [a, b, c, d] = pond;
    expect(checkZone(circle(300, [a, c, b, d]))).toMatch(/cross/);
    expect(checkZone(circle(300, box(0, 0, 5, 5)))).toMatch(/too small/);
    expect(checkZone(circle(300, box(400, 0, 450, 50)))).toMatch(/outside the zone/);
    expect(checkZone(field(300, box(310, 0, 400, 50)))).toMatch(/outside the zone/);
    expect(checkZone(circle(300, [a, b, offset(O, 90_000, 0)]))).toMatch(/too big/);
  });

  it('is happy with one that is only partly inside, whichever way they overlap', () => {
    expect(checkZone(circle(300, box(250, -50, 400, 50)))).toHaveProperty('off');
    expect(checkZone(field(300, box(250, -50, 400, 50)))).toHaveProperty('off');
    // A road right across: no corner of either is inside the other.
    expect(checkZone(circle(300, box(-400, -10, 400, 10)))).toHaveProperty('off');
    expect(checkZone(field(300, box(-400, -10, 400, 10)))).toHaveProperty('off');
  });

  it('refuses a zone with too little left to play in', () => {
    expect(checkZone(circle(300, box(-400, -400, 400, 400)))).toMatch(/too little room/);
    expect(checkZone(circle(300, box(-400, -400, 400, 270)))).toHaveProperty('off');
    expect(checkZone(circle(300, box(-400, -400, 400, 290)))).toMatch(/too little room/);
    // One open spot, but hardly bigger than that.
    expect(checkZone(circle(30, box(8, -40, 60, 40)))).toMatch(/too little room/);
    expect(checkZone(circle(30, box(15, -40, 60, 40)))).toHaveProperty('off');
    // Plenty of ground, but all of it in strips too narrow to stand in.
    expect(checkZone(circle(100, ...[-82, -45, -10, 25, 62].map((y) => box(-120, y, 120, y + 20))))).toMatch(/too little room/);
    expect(checkZone(circle(100, ...[-80, -45, 25, 60].map((y) => box(-120, y, 120, y + 20))))).toHaveProperty('off');
  });

  it('fits in one message at its very biggest', () => {
    const big: Zone = {
      type: 'polygon',
      points: Array.from({ length: 40 }, (_, i) => offset({ lat: -51.5073, lng: -170.1657 }, 900, i * 9)),
      off: Array.from({ length: 5 }, (_, k) => Array.from({ length: 12 }, (_, i) => offset(offset({ lat: -51.5073, lng: -170.1657 }, 500, k * 72), 40, i * 30))),
    };
    expect(typeof checkZone(big)).toBe('object');
    expect(JSON.stringify({ t: 'zone', zone: big }).length).toBeLessThan(8192);
  });
});

describe('the edge of an area', () => {
  it('counts exactly like the edge of the zone', () => {
    const z = still(circle(300, pond));
    expect(edgeDistance(z, spot(100, 0), 0)).toBeCloseTo(60, 0);
    expect(edgeDistance(z, spot(30, 0), 0)).toBeCloseTo(-10, 0);
    expect(edgeDistance(z, spot(290, 0), 0)).toBeCloseTo(10, 0);
    expect(edgeAt(z, spot(100, 0), 0).off).toBe(true);
    expect(edgeAt(z, spot(290, 0), 0).off).toBe(false);
    expect(insideZone(z, O, 0)).toBe(false);
    expect(insideZone(z, spot(100, 0), 0)).toBe(true);
    const f = still(field(300, pond));
    expect(edgeDistance(f, spot(30, 0), 0)).toBeCloseTo(-10, 0);
    expect(edgeDistance(f, spot(290, 0), 0)).toBeCloseTo(10, 0);
    expect(insideZone(f, O, 0)).toBe(false);
  });

  it('is left at the nearest way out that is still in play', () => {
    const z = still(circle(300, pond));
    const out = wayBack(z, spot(30, 5), 0);
    expect(out.off).toBe(true);
    const { x, y } = toXY(out.to!, O);
    expect(x).toBeGreaterThan(40);
    expect(x).toBeLessThan(45);
    expect(y).toBeCloseTo(5, 0);
    // Nowhere to send someone who is out already, and only waiting for the game to notice.
    expect(wayBack(z, spot(44, 5), 0)).toEqual({ off: true, to: null });
    // The near side leads out of the zone, and another area lies against the top.
    const wall = still(circle(300, box(200, -40, 310, 40), box(150, 30, 310, 90)));
    const { off, to } = wayBack(wall, spot(280, 25), 0);
    expect(off).toBe(true);
    expect(toXY(to!, O).y).toBeLessThan(-40);
    expect(insideZone(wall, to!, 0)).toBe(true);
    // Nor is it any good to come out where the zone has closed already.
    const small = { ...still(circle(300, box(60, -40, 140, 40))), from: { c: O, r: 100 }, to: { c: O, r: 100 } };
    const back = wayBack(small, spot(95, 30), 0);
    expect(back.off).toBe(true);
    expect(insideZone(small, back.to!, 0)).toBe(true);
  });

  it('is not why, for someone who has left the zone itself', () => {
    const z = still(circle(300, pond));
    expect(wayBack(z, spot(400, 0), 0)).toEqual({ off: false, to: O });
    const both = still(circle(300, box(250, -40, 500, 40)));
    expect(wayBack(both, spot(450, 0), 0).off).toBe(false);
  });
});

describe('the last circle', () => {
  const opts = { stages: 4, finalPct: 15, wander: true };
  /** Whether somebody could stand in the circle with 8 metres free all round, checked from scratch. */
  const standing = (zone: Zone, k: { c: LatLng; r: number }) => {
    for (let x = -k.r; x <= k.r; x += Math.max(1.5, k.r / 40)) {
      for (let y = -k.r; y <= k.r; y += Math.max(1.5, k.r / 40)) {
        if (Math.hypot(x, y) > k.r - 8) continue;
        const at = offset(offset(k.c, x, 90), y, 0);
        if (insideBase(zone, at) && offDistance(zone, at) >= 8) return true;
      }
    }
    return false;
  };
  const zones: [string, Zone][] = [
    ['a pond in the middle', circle(300, pond)],
    ['a lake with a path round it', circle(300, Array.from({ length: 12 }, (_, i) => offset(O, 270, i * 30)))],
    ['a road across a square', field(200, box(-300, -30, 300, 30))],
    ['all but one corner', field(300, box(-310, -310, 310, 200), box(-310, 150, 200, 310))],
    ['a small park', circle(45, box(-30, -46, 0, 46))],
  ];

  it.each(zones)('has room to stand in, with %s', (_, zone) => {
    expect(typeof checkZone(zone)).toBe('object');
    const random = seeded(3);
    for (let run = 0; run < 25; run++) {
      const finalPct = [5, 10, 15, 30, 50, 80][run % 6];
      const plan = planZone(zone, 0, 600_000, { stages: 1 + (run % 5), finalPct, wander: run % 2 === 0 }, random);
      const last = plan.circles.at(-1)!;
      expect(last.r).toBeCloseTo(finalRadius(zone, finalPct), 5);
      expect(standing(zone, last), `${finalPct}%, run ${run}`).toBe(true);
      for (let i = 1; i < plan.circles.length; i++) {
        const [a, b] = [plan.circles[i - 1], plan.circles[i]];
        expect(distance(a.c, b.c) + b.r).toBeLessThanOrEqual(a.r + 0.5);
      }
    }
  });

  it('is on free ground whenever it can be, and still wanders', () => {
    const zone = circle(300, pond);
    const random = seeded(5);
    const lasts = Array.from({ length: 40 }, () => planZone(zone, 0, 600_000, opts, random).circles.at(-1)!);
    for (const k of lasts) expect(offDistance(zone, k.c)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...lasts.map((k) => distance(k.c, lasts[0].c)))).toBeGreaterThan(150);
  });

  it('sits as near the middle as it can when the zone does not wander, where the host was shown it', () => {
    const zone = circle(300, pond);
    const last = planZone(zone, 0, 600_000, { ...opts, wander: false }, Math.random).circles.at(-1)!;
    expect(distance(last.c, lastMiddle(zone, last.r))).toBeLessThan(0.5);
    expect(distance(last.c, O)).toBeLessThan(110);
    expect(distance(last.c, O)).toBeGreaterThan(45);
    const plain: Zone = { type: 'circle', center: O, radius: 300 };
    expect(lastMiddle(plain, 45)).toEqual(O);
    // An area well away from the middle changes nothing.
    expect(distance(lastMiddle(circle(300, box(200, 0, 250, 50)), 45), O)).toBeLessThan(0.01);
  });

  it('can be found in the zones that a host is likely to draw', () => {
    const random = seeded(11);
    let played = 0;
    for (let i = 0; i < 60; i++) {
      const size = 60 + random() * 900;
      const area = () => {
        const mid = offset(O, random() * size, random() * 360);
        const n = 3 + Math.floor(random() * 10);
        return Array.from({ length: n }, (_, k) => offset(mid, size * (0.1 + random() * 0.45), (k * 360) / n));
      };
      const zone = checkZone((i % 2 ? circle : field)(size, ...Array.from({ length: 1 + (i % 5) }, area)));
      if (typeof zone === 'string') continue;
      played++;
      const plan = planZone(zone, 0, 600_000, { ...opts, finalPct: 5 + random() * 75, wander: i % 3 > 0 }, random);
      expect(standing(zone, plan.circles.at(-1)!), `zone ${i}`).toBe(true);
      const { at, room } = roomiest(zone, plan.circles.at(-1)!);
      expect(room).toBeGreaterThan(8);
      expect(inPlay(zone, at, 8)).toBe(true);
    }
    expect(played).toBeGreaterThan(20);
  });
});

describe('the way round', () => {
  const walk = (zone: Zone, from: LatLng, to: LatLng) => {
    let at = from, far = 0;
    for (let i = 0; i < 2000; i++) {
      if (distance(at, to) < 1) return far;
      const next = wayRound(zone, at, to, (p) => insideBase(zone, p));
      if (!next) return null;
      const step = Math.min(3, distance(at, next));
      at = lerpLatLng(at, next, step / distance(at, next));
      far += step;
      expect(offDistance(zone, at)).toBeGreaterThan(-0.01);
    }
    return null;
  };

  it('is straight when nothing is in the way', () => {
    expect(wayRound(circle(300, pond), spot(-100, 60), spot(100, 60), () => true)).toEqual(spot(100, 60));
    expect(wayRound({ type: 'circle', center: O, radius: 300 }, spot(-100, 0), spot(100, 0), () => true)).toEqual(spot(100, 0));
  });

  it('keeps out of every area, and is not much longer than it has to be', () => {
    const far = walk(circle(300, pond), spot(-100, 0), spot(100, 0))!;
    expect(far).toBeGreaterThan(220);
    expect(far).toBeLessThan(245);
    // Out of a dead end, which walking towards the other side never finds.
    const cup = [spot(-60, -60), spot(60, -60), spot(60, 60), spot(-60, 60), spot(-60, 40), spot(40, 40), spot(40, -40), spot(-60, -40)];
    expect(walk(circle(300, cup), O, spot(150, 0))).toBeGreaterThan(200);
  });

  it('says so when there is none', () => {
    expect(walk(circle(300, box(-400, -10, 400, 10)), spot(0, -100), spot(0, 100))).toBeNull();
  });
});

describe('playing round an area', () => {
  let now: number, game: Game, ada: Player, bob: Player, cat: Player;
  const send = (p: Player, m: ClientMsg) => game.handle(p.id, m, now);
  const go = (p: Player, to: LatLng, acc = 5) => send(p, { t: 'loc', ...to, acc });
  const events = (p: Player) => game.outbox.filter((o) => o.to === p.id).map((o) => o.event as GameEvent & { off?: boolean });
  const kinds = (p: Player) => events(p).map((e) => e.kind);
  const wait = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      game.advance(now);
      each?.();
    }
  };
  /** Ada hunts; Bob and Cat run. */
  const begin = (zone: Zone, patch: Partial<Settings> = {}) => {
    send(ada, { t: 'zone', zone });
    send(ada, { t: 'settings', patch: { duration: 10, pingEvery: 60, headStart: 0, shrinks: 0, infection: false, ...patch } });
    send(ada, { t: 'pin', id: ada.id, pin: 'hunter' });
    send(ada, { t: 'start' });
    go(ada, spot(-150, 0));
    go(bob, spot(100, 0));
    go(cat, spot(0, 150));
    wait(1);
  };
  const lake = Array.from({ length: 12 }, (_, i) => offset(O, 240, i * 30));

  beforeEach(() => {
    now = 1_700_000_000_000;
    game = new Game(Game.create('BCDFG', 'key', false, now), seeded(7));
    ada = game.join('Ada', 'key', now);
    bob = game.join('Bob', undefined, now);
    cat = game.join('Cat', undefined, now);
  });

  it('refuses a bad one in the lobby, and shows a good one to everyone', () => {
    expect(() => send(ada, { t: 'zone', zone: circle(300, box(-400, -400, 400, 400)) })).toThrow(/too little room/);
    send(ada, { t: 'zone', zone: circle(300, pond) });
    expect(game.viewFor(bob, now).game.zone?.off).toHaveLength(1);
  });

  it('warns a runner who stands in one, then shows them, and forgives them on the way out', () => {
    begin(circle(300, pond), { grace: 20 });
    go(bob, spot(10, 0));
    wait(1);
    expect(events(bob)).toContainEqual({ kind: 'outside', off: true });
    expect(kinds(cat)).not.toContain('outside');
    wait(18);
    expect(game.viewFor(ada, now).live).toEqual({});
    wait(2);
    expect(events(ada)).toContainEqual({ kind: 'exposed', id: bob.id, off: true });
    expect(game.viewFor(ada, now).live[bob.id]).toBeDefined();
    go(bob, spot(60, 0));
    wait(1);
    expect(kinds(bob)).toContain('back');
    expect(game.viewFor(ada, now).live).toEqual({});
    go(bob, spot(400, 0));
    wait(1);
    expect(events(bob)).toContainEqual({ kind: 'outside' });
  });

  it('can knock runners out instead', () => {
    begin(circle(300, pond), { grace: 5, penalty: 'out' });
    go(bob, spot(10, 0));
    wait(7);
    expect(bob.role).toBe('out');
    expect(bob.caughtHow).toBe('zone');
  });

  it('allows for poor GPS as much as at the edge of the zone', () => {
    begin(circle(300, pond));
    go(bob, spot(28, 0), 30);
    go(cat, spot(0, 312), 30);
    wait(1);
    expect([bob.outsideSince, cat.outsideSince]).toEqual([null, null]);
    now += 1000;
    go(bob, spot(22, 0), 30);
    go(cat, spot(0, 318), 30);
    wait(1);
    expect([bob.outsideSince, cat.outsideSince]).not.toContain(null);
  });

  it.each([
    // Only a ring is free, so anything placed blindly ends up in the lake.
    ['round a lake', circle(300, lake)],
    // So little is free here that picking spots at random hardly ever finds any.
    ['in the last corner', circle(300, box(-400, -400, 400, 260))],
  ])('lands supply drops and objectives on free ground %s', (_, zone) => {
    begin(zone, { duration: 60, objectives: 8, shrinks: 3, pingEvery: 600, grace: 120 });
    let drops = 0, last = 0;
    const seen = new Set<number>();
    wait(3300, () => {
      const { drop, objectives } = game.d;
      if (drop && drop.at !== last) {
        last = drop.at;
        drops++;
        expect(offDistance(game.d.zone!, drop)).toBeGreaterThan(4);
        expect(insideBase(game.d.zone!, drop)).toBe(true);
      }
      for (const o of objectives!.open) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        expect(offDistance(game.d.zone!, o)).toBeGreaterThan(4);
        expect(insideBase(game.d.zone!, o)).toBe(true);
      }
    });
    expect(drops).toBeGreaterThan(3);
    expect(seen.size).toBeGreaterThan(5);
  });

  it('does not take a decoy in one', () => {
    begin(circle(300, pond), { powerups: 1 });
    expect(() => send(bob, { t: 'decoy', at: O })).toThrow(/off limits/);
    expect(() => send(bob, { t: 'decoy', at: spot(400, 0) })).toThrow(/inside the zone/);
    expect(bob.powerups.decoy).toBe(1);
  });

  it('takes one beside it, but not where a rounded ping would put it over the line', () => {
    const [west, east] = [spot(-40, 0), spot(40, 0)];
    begin(circle(300, [west, spot(0, -40), east, spot(0, 40)]), { powerups: 1 });
    let taken = 0;
    for (let i = 0; i < 400; i++) {
      const at = offset(lerpLatLng(east, spot(0, 40), i / 400), 0.01, 45);
      try {
        send(bob, { t: 'decoy', at });
      } catch {
        continue;
      }
      taken++;
      const said = { lat: Math.round(bob.decoyAt!.lat * 1e6) / 1e6, lng: Math.round(bob.decoyAt!.lng * 1e6) / 1e6 };
      expect(offDistance(game.d.zone!, said)).toBeGreaterThanOrEqual(0);
      bob.powerups.decoy = 1;
      bob.armed = null;
    }
    expect(taken).toBeGreaterThan(50);
    expect(taken).toBeLessThan(400);
  });

  it('has people wait for a friend beside one and not in it', () => {
    begin(circle(300, pond), { rescue: true });
    go(bob, spot(25, 0));
    send(ada, { t: 'catch', tag: bob.tag });
    expect(offDistance(game.d.zone!, bob.wait!.spot!)).toBeGreaterThan(4);
    expect(distance(bob.wait!.spot!, spot(25, 0))).toBeLessThan(25);
    go(cat, spot(0, 340));
    send(ada, { t: 'catch', tag: cat.tag });
    expect(distance(cat.wait?.spot ?? spot(0, 340), spot(0, 340))).toBeLessThan(1);
  });

  it('is walked round by bots, who can still play a whole game', () => {
    let steps = 0;
    for (let seed = 1; seed <= 6; seed++) {
      game = new Game(Game.create('BCDFG', 'key', true, now), seeded(seed));
      const me = game.join('Me', 'key', now);
      game.handle(me.id, { t: 'zone', zone: circle(250, box(-150, -20, 150, 20), box(-20, 60, 60, 160)) }, now);
      game.handle(me.id, { t: 'settings', patch: { duration: 10, pingEvery: 60, headStart: 15, shrinks: 3, infection: seed % 2 === 0, objectives: seed % 3 } }, now);
      game.handle(me.id, { t: 'bots', n: 5 }, now);
      game.handle(me.id, { t: 'start' }, now);
      wait(700, () => {
        for (const b of game.d.players) {
          if (!b.bot || !b.fix || b.role === 'out' || game.d.phase === 'ended') continue;
          steps++;
          expect(offDistance(game.d.zone!, b.fix), `seed ${seed}`).toBeGreaterThan(-0.05);
        }
      });
      expect(game.d.phase).toBe('ended');
    }
    expect(steps).toBeGreaterThan(5000);
  });

  it('does not hold up a bot who hunts somebody last seen in one', () => {
    game = new Game(Game.create('BCDFG', 'key', true, now), seeded(4));
    const me = game.join('Me', 'key', now);
    game.handle(me.id, { t: 'zone', zone: circle(300, box(-100, -100, 100, 100)) }, now);
    game.handle(me.id, { t: 'settings', patch: { duration: 30, pingEvery: 600, headStart: 0, shrinks: 0, hunters: 1 } }, now);
    game.handle(me.id, { t: 'pin', id: me.id, pin: 'runner' }, now);
    game.handle(me.id, { t: 'bots', n: 1 }, now);
    game.handle(me.id, { t: 'start' }, now);
    game.handle(me.id, { t: 'loc', ...O, acc: 5 }, now);
    const bot = game.d.players.find((p) => p.bot)!;
    wait(1);
    me.pings = [{ ...O, at: now, age: 0 }];
    bot.target = null;
    wait(240);
    expect(distance(bot.fix!, O)).toBeLessThan(160);
    game.handle(me.id, { t: 'loc', ...spot(0, 290), acc: 5 }, now);
    const been: LatLng[] = [];
    wait(400, () => been.push({ ...bot.fix! }));
    expect(Math.max(...been.map((p) => distance(p, been[0])))).toBeGreaterThan(100);
  });

  it('is nothing to games that were saved before', () => {
    begin({ type: 'circle', center: O, radius: 300 });
    game = new Game(JSON.parse(JSON.stringify(game.d)), seeded(7));
    wait(30);
    expect(game.d.zone).not.toHaveProperty('off');
    expect(game.d.phase).toBe('active');
  });
});
