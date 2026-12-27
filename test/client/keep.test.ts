import { beforeEach, describe, expect, it } from 'vitest';
import { Keeper } from '../../src/client/map/keep';

const is = { zoom: 15, x: 256, y: 170 };
const closer = (by: number) => ({ ...is, zoom: is.zoom + by });
const down = (pixels: number) => ({ ...is, y: is.y + pixels / 2 ** is.zoom });

describe('a map that shows the whole zone', () => {
  let keeper: Keeper;
  beforeEach(() => void (keeper = new Keeper()));

  it('stays where it is for as long as everything fits', () => {
    for (let t = 0; t < 60_000; t += 500) expect(keeper.moves(is, down(10), t)).toBe(false);
    for (let t = 0; t < 60_000; t += 500) expect(keeper.moves(is, closer(-0.05), t)).toBe(false);
  });

  it('draws back at once when something would be cut off', () => {
    expect(keeper.moves(is, closer(-0.2), 0)).toBe(true);
    expect(keeper.moves(is, down(40), 500)).toBe(true);
  });

  it('closes in once there has been room for that for a while', () => {
    const moved = Array.from({ length: 12 }, (_, i) => keeper.moves(is, closer(0.5), i * 500));
    expect(moved.indexOf(true)).toBe(8);
    expect(moved.filter(Boolean)).toHaveLength(1);
  });

  it('closes in at once when the phone has been turned', () => {
    expect(keeper.moves(is, closer(0.5), 0)).toBe(false);
    keeper.hurry();
    expect(keeper.moves(is, closer(0.5), 500)).toBe(true);
    keeper.hurry();
    expect(keeper.moves(is, is, 1000)).toBe(false);
    expect(keeper.moves(is, closer(0.5), 1500)).toBe(false);
  });

  it('is not moved to and fro by a line in the panel that comes and goes', () => {
    for (let t = 0; t < 60_000; t += 500) expect(keeper.moves(is, t % 6000 < 3000 ? closer(0.4) : is, t)).toBe(false);
  });

  it('closes in step by step while the zone does', () => {
    let at = is, steps = 0;
    for (let t = 0; t <= 60_000; t += 500) {
      const fits = closer((t / 60_000) * 1.2);
      if (keeper.moves(at, fits, t)) [at, steps] = [fits, steps + 1];
    }
    expect(steps).toBeGreaterThan(2);
    expect(steps).toBeLessThan(8);
    expect(at.zoom).toBeGreaterThan(15.9);
  });
});
