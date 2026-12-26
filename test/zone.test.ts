import { describe, expect, it } from 'vitest';
import { distance, offset } from '../src/shared/geo';
import { DEFAULTS, mergeSettings } from '../src/shared/settings';
import {
  type Zone,
  checkZone,
  circleAt,
  edgeDistance,
  insideBase,
  insideZone,
  lastCircle,
  offDistance,
  planZone,
  zoneArea,
  zoneCenter,
  zoneRing,
  zoneStateAt,
} from '../src/shared/zone';

const O = { lat: 40.7812, lng: -73.9665 };
const corner = (e: number, n: number) => offset(offset(O, e, 90), n, 0);
const circle: Zone = { type: 'circle', center: O, radius: 400 };
/** An L, so its centroid-ish middle is easy to get wrong. */
const ell: Zone = {
  type: 'polygon',
  points: [corner(0, 0), corner(600, 0), corner(600, 150), corner(150, 150), corner(150, 600), corner(0, 600)],
};
const opts = { stages: 4, finalPct: 15, wander: true };

describe('checkZone', () => {
  it('accepts good zones and clamps circles', () => {
    expect(checkZone(circle)).toEqual(circle);
    expect(checkZone(ell)).toEqual(ell);
    expect(checkZone({ ...circle, radius: 1 })).toMatchObject({ radius: 30 });
  });
  it('explains bad ones', () => {
    expect(checkZone({ type: 'polygon', points: [O, O] })).toMatch(/3 corners/);
    expect(
      checkZone({ type: 'polygon', points: [corner(0, 0), corner(200, 200), corner(200, 0), corner(0, 200)] }),
    ).toMatch(/cross/);
    expect(checkZone({ type: 'circle', center: { lat: NaN, lng: 0 }, radius: 50 })).toMatch(/not valid/);
    expect(checkZone(null)).toMatch(/not valid/);
  });
});

describe('geometry', () => {
  it('measures area and finds a centre inside a concave zone', () => {
    expect(zoneArea(ell)).toBeCloseTo(600 * 150 + 150 * 450, -3);
    expect(insideBase(ell, zoneCenter(ell))).toBe(true);
  });
  it('signs the distance to the edge', () => {
    const z = zoneStateAt(planZone(ell, 0, 1000, { ...opts, stages: 0 }, Math.random), 0);
    expect(edgeDistance(z, corner(75, 300), 0)).toBeCloseTo(75, 0);
    expect(edgeDistance(z, corner(300, 300), 0)).toBeCloseTo(-150, 0);
  });
});

describe.each([['circle', circle], ['concave polygon', ell]] as const)('shrinking a %s', (_, base) => {
  it('nests every circle in the last and never leaves the drawn zone', () => {
    for (let run = 0; run < 30; run++) {
      const plan = planZone(base, 0, 600_000, opts, Math.random);
      expect(plan.circles).toHaveLength(5);
      for (let i = 1; i < plan.circles.length; i++) {
        const [a, b] = [plan.circles[i - 1], plan.circles[i]];
        expect(distance(a.c, b.c) + b.r).toBeLessThanOrEqual(a.r + 0.5);
        expect(insideBase(base, b.c)).toBe(true);
      }
      const end = zoneStateAt(plan, 600_000);
      expect(circleAt(end, 600_000).r).toBeCloseTo(plan.circles[4].r);
      expect(zoneRing(base, circleAt(end, 600_000)).length).toBeGreaterThan(3);
    }
  });
  it('moves without jumping between stages', () => {
    const plan = planZone(base, 0, 600_000, opts, Math.random);
    let last = circleAt(zoneStateAt(plan, 0), 0);
    for (let t = 1000; t <= 600_000; t += 1000) {
      const k = circleAt(zoneStateAt(plan, t), t);
      expect(k.r).toBeLessThanOrEqual(last.r + 1e-6);
      expect(last.r - k.r).toBeLessThan(12);
      last = k;
    }
  });
});

it('plays the whole zone when shrinking is off', () => {
  const z = zoneStateAt(planZone(ell, 0, 1000, { ...opts, stages: 0 }, Math.random), 500);
  for (const p of [corner(5, 595), corner(595, 5), corner(5, 5)]) expect(insideZone(z, p, 500)).toBe(true);
});

it('clamps settings and ignores junk', () => {
  const s = mergeSettings(DEFAULTS, {
    duration: 9999, hunters: -3, pingEvery: 'x', penalty: 'explode', infection: 1, __proto__: { a: 1 }, extra: 1,
  });
  expect(s).toEqual({ ...DEFAULTS, duration: 180, hunters: 0 });
  expect(mergeSettings(DEFAULTS, { penalty: 'out', infection: false })).toMatchObject({ penalty: 'out', infection: false });
});

describe('an end that the host chose', () => {
  const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const pond = [corner(100, 100), corner(200, 100), corner(200, 200), corner(100, 200)];
  const middle = offset(O, 40, 180);
  const zones: [string, Zone, { lat: number; lng: number }, number][] = [
    ['well inside a circle', circle, corner(150, -80), 0.5],
    // The last circle has to fit in the zone, so it stops that far from the edge.
    ['at the edge of a circle', circle, corner(395, 0), 60],
    ['in the arm of an L', ell, corner(500, 75), 0.5],
    ['on a corner of an L', ell, corner(3, 597), 80],
    ['in a pond', { ...circle, off: [pond] }, corner(150, 150), 130],
  ];

  it.each(zones)('is where every game ends, %s', (_, zone, want, near) => {
    const drawn = checkZone({ ...zone, end: want }) as Zone;
    expect(distance(drawn.end!, want)).toBeLessThan(0.2);
    const random = seeded(7);
    for (let run = 0; run < 20; run++) {
      const finalPct = [5, 15, 15, 40][run % 4];
      const plan = planZone(drawn, 0, 600_000, { stages: 1 + (run % 6), finalPct, wander: run % 2 === 0 }, random);
      const last = plan.circles.at(-1)!;
      // Exactly the circle that everyone was shown in the lobby.
      const shown = lastCircle(drawn, finalPct);
      expect(distance(last.c, shown.c)).toBeLessThan(0.5);
      expect(last.r).toBeCloseTo(shown.r, 5);
      expect(insideBase(zone, last.c)).toBe(true);
      expect(offDistance(zone, last.c)).toBeGreaterThanOrEqual(9.9);
      if (finalPct === 15) expect(distance(last.c, want)).toBeLessThan(near);
      for (let i = 1; i < plan.circles.length; i++) {
        const [a, b] = [plan.circles[i - 1], plan.circles[i]];
        expect(distance(a.c, b.c) + b.r).toBeLessThanOrEqual(a.r + 0.5);
      }
    }
  });

  it('stays put when it is chosen again where it is shown, so that a finger can let go of it', () => {
    for (const [, zone, want] of zones) {
      const once = lastCircle({ ...zone, end: want }, 15).c;
      expect(distance(lastCircle({ ...zone, end: once }, 15).c, once)).toBeLessThan(0.3);
    }
  });

  it('is forgotten when the zone has moved away from it, and refused when it is nonsense', () => {
    expect(checkZone({ ...circle, end: corner(900, 0) })).toStrictEqual(circle);
    expect(checkZone({ ...circle, end: null })).toStrictEqual(circle);
    for (const end of ['here', {}, { lat: 'a', lng: 0 }, { lat: 91, lng: 0 }]) expect(checkZone({ ...circle, end })).toMatch(/not valid/);
    expect(checkZone(checkZone({ ...circle, end: middle, extra: 1 }))).toEqual(checkZone({ ...circle, end: middle }));
  });

  it('changes nothing for zones without one', () => {
    const plan = (zone: Zone) => planZone(zone, 0, 600_000, opts, seeded(11));
    expect(plan(circle)).toEqual(plan({ ...circle, end: undefined }));
    expect(lastCircle(circle, 15).c).toEqual(O);
  });
});
