import { describe, expect, it } from 'vitest';
import { type Piece, outline } from '../../src/client/map/outline';
import { type LatLng, type XY, fromXY, pointInPolygon, ringArea, selfIntersects, toXY } from '../../src/shared/geo';

const MID: LatLng = { lat: 51.5, lng: -0.16 };
/** A ring through these points, in metres east and north of the middle. */
const ring = (...points: [number, number][]) => [...points, points[0]].map(([x, y]) => {
  const p = fromXY({ x, y }, MID);
  return [p.lng, p.lat];
});
const box = (left: number, low: number, right: number, high: number) => ring([left, low], [right, low], [right, high], [left, high]);
const tap = (x: number, y: number) => fromXY({ x, y }, MID);
const trace = (pieces: Piece[], at = MID, most = 24): XY[] | null => outline(pieces, at, most)?.map((p) => toXY(p, MID)) ?? null;
/** Both ways round count, and nobody can tap out a corner to the metre. */
const covers = (got: XY[] | null, area: number) => Math.abs(ringArea(got ?? []) - area) / area < 0.03;

describe('the outline of what was tapped', () => {
  it('follows a simple shape with no more corners than it has', () => {
    const got = trace([[box(-300, -200, 300, 200)]])!;
    expect(got).toHaveLength(4);
    expect(covers(got, 600 * 400)).toBe(true);
  });

  it('joins the pieces that the tiles cut it into', () => {
    const got = trace([[box(-300, -200, 5, 200)], [box(-5, -200, 300, 200)], [box(-300, 190, 300, 400)]])!;
    expect(got).toHaveLength(4);
    expect(covers(got, 600 * 600)).toBe(true);
  });

  it('goes round the outside, and takes no notice of a pond in it', () => {
    const got = trace([[box(-300, -300, 300, 300), box(50, 50, 150, 150)]])!;
    expect(got).toHaveLength(4);
    expect(covers(got, 600 * 600)).toBe(true);
  });

  it('takes only the part that was tapped', () => {
    const parts: Piece[] = [[box(-300, -100, -100, 100)], [box(100, -100, 300, 100)]];
    const got = trace(parts, tap(200, 0))!;
    expect(got.every((p) => p.x > 90)).toBe(true);
    expect(covers(got, 200 * 200)).toBe(true);
    expect(trace(parts, tap(0, 0))).toBeNull();
    expect(trace(parts, tap(0, 5000))).toBeNull();
    expect(trace([])).toBeNull();
  });

  it('never uses more corners than allowed, and never crosses itself', () => {
    // A wavy coast, a star, and a road that winds back on itself.
    const wavy = Array.from({ length: 400 }, (_, i): [number, number] => {
      const a = (i / 400) * 2 * Math.PI, r = 300 + 40 * Math.sin(9 * a) + 15 * Math.sin(31 * a);
      return [r * Math.cos(a), r * Math.sin(a)];
    });
    const star = Array.from({ length: 40 }, (_, i): [number, number] => {
      const a = (i / 40) * 2 * Math.PI, r = i % 2 ? 80 : 400;
      return [r * Math.cos(a), r * Math.sin(a)];
    });
    const arm = (turn: number, r: number): [number, number] => [r * Math.cos(turn), r * Math.sin(turn)];
    const spiral = [
      ...Array.from({ length: 120 }, (_, i) => arm(i / 8, 20 + 3 * i)),
      ...Array.from({ length: 120 }, (_, i) => arm((119 - i) / 8, 8 + 3 * (119 - i))),
    ];
    for (const [shape, at] of [[wavy, tap(0, 0)], [star, tap(0, 0)], [spiral, tap(...arm(10, 254))]] as const) {
      for (const most of [40, 24, 12]) {
        const got = trace([[ring(...shape)]], at, most);
        if (!got) continue;
        expect(got.length).toBeLessThanOrEqual(most);
        expect(selfIntersects(got)).toBe(false);
      }
    }
    const round = trace([[ring(...wavy)]], tap(0, 0), 24)!;
    expect(pointInPolygon({ x: 0, y: 0 }, round)).toBe(true);
    expect(Math.abs(ringArea(round) / ringArea(wavy.map(([x, y]) => ({ x, y }))) - 1)).toBeLessThan(0.08);
  });

  it('can be one thin strip, or as small as a shed', () => {
    const strip = trace([[box(-500, -4, 500, 4)]])!;
    expect(strip).toHaveLength(4);
    // A grid this long has cells of 2 m, so its width is only right to one of those.
    expect(Math.abs(ringArea(strip) / 1000 - 8)).toBeLessThan(2.1);
    expect(covers(trace([[box(-4, -3, 4, 3)]]), 48)).toBe(true);
  });
});
