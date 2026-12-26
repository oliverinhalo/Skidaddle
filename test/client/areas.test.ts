import { describe, expect, it } from 'vitest';
import { type Areas, areasOf, finish, moveCorner, remove, tapArea, takeShape, undo } from '../../src/client/areas';
import { type LatLng, offset } from '../../src/shared/geo';

const O: LatLng = { lat: 51.5, lng: -0.16 };
const spot = (east: number, north: number) => offset(offset(O, east, 90), north, 0);
const box = (x: number, y = 0, half = 20) => [spot(x - half, y - half), spot(x + half, y - half), spot(x + half, y + half), spot(x - half, y + half)];
const tap = (s: Areas, ...at: LatLng[]) => at.reduce(tapArea, s);
const sizes = (s: Areas) => s.list.map((a) => a.length);

describe('marking what is off limits', () => {
  it('starts an area with a tap, and adds a corner with every other', () => {
    let s = tap(areasOf(), spot(0, 0));
    expect([sizes(s), s.active]).toEqual([[1], 0]);
    s = tap(s, spot(50, 0), spot(50, 50), spot(0, 50));
    expect([sizes(s), s.active]).toEqual([[4], 0]);
    // Another one begins only when they say that this one is done.
    s = tap(finish(s), spot(200, 0));
    expect([sizes(s), s.active]).toEqual([[4, 1], 1]);
  });

  it('picks an area that is tapped, but never while another one is only begun', () => {
    const s = areasOf([box(0), box(200)]);
    expect(s.active).toBeNull();
    expect(tap(s, spot(205, 5)).active).toBe(1);
    expect(tap(s, spot(205, 5), spot(5, 5)).active).toBe(0);
    expect(sizes(tap(s, spot(205, 5), spot(5, 5)))).toEqual([4, 4]);
    // Areas may overlap, so this is a corner.
    expect(sizes(tap(s, spot(100, 0), spot(5, 5)))).toEqual([4, 4, 2]);
  });

  it('stops at 5 areas, and at 12 corners', () => {
    const full = areasOf([0, 100, 200, 300, 400].map((x) => box(x)));
    expect(tap(full, spot(0, 500))).toBe(full);
    expect(tap(full, spot(300, 0)).active).toBe(3);
    const many = tap(areasOf(), ...Array.from({ length: 14 }, (_, i) => offset(O, 100, i * 25)));
    expect(sizes(many)).toEqual([12]);
  });

  it('takes a shape from the map in place of the corner that was tapped, and is done with it', () => {
    const s = takeShape(tap(areasOf([box(0)]), spot(200, 0)), box(200));
    expect([sizes(s), s.active]).toEqual([[4, 4], null]);
    expect(s.list[1]).toEqual(box(200));
    expect(sizes(tap(s, spot(400, 0)))).toEqual([4, 4, 1]);
  });

  it('forgets one that was never finished', () => {
    expect(sizes(finish(tap(areasOf([box(0)]), spot(200, 0), spot(250, 0))))).toEqual([4]);
  });

  it('can undo everything, with a whole drag as one step', () => {
    let s = tap(areasOf([box(0)]), spot(5, 5));
    expect(s.past).toHaveLength(0);
    for (let i = 1; i < 9; i++) s = moveCorner(s, 2, spot(20 + i, 20 + i));
    expect(s.list[0][2]).toEqual(spot(28, 28));
    expect(undo(s).list).toEqual([box(0)]);
    s = remove(s);
    expect([sizes(s), s.active]).toEqual([[], null]);
    s = undo(s);
    expect([sizes(s), s.active]).toEqual([[4], 0]);
    s = undo(s);
    expect(s.list).toEqual([box(0)]);
    expect(undo(s)).toBe(s);
    const taken = takeShape(tap(areasOf(), spot(0, 0)), box(0));
    expect(sizes(undo(taken))).toEqual([1]);
  });
});
