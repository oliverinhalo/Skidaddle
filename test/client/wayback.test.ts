import { describe, expect, it } from 'vitest';
import { type Stage, stageAt, startOf } from '../../src/client/wayback';
import { distance, offset } from '../../src/shared/geo';
import type { Track } from '../../src/shared/protocol';

const MID = { lat: 51.5073, lng: -0.1657 };
const T0 = 1_000_000;
/** Sets off this many metres from the middle, so long after the start, and then runs far away. */
const from = (metres: number, way = 0, after = 0): Track => [metres, 900].map((m, i) => {
  const p = offset(MID, m, way);
  return [T0 + after + i * 5000, p.lat, p.lng];
});
const start = (...tracks: Track[]) => startOf(Object.fromEntries(tracks.map((t, i) => [`p${i}`, t])), T0);

describe('the way back to the start', () => {
  it('leads to where most people set off, whoever was somewhere else', () => {
    expect(distance(start(from(10), from(20, 180), from(15, 90), from(700))!, MID)).toBeLessThan(10);
  });

  it('is not offered when people did not start together', () => {
    expect(start(from(0), from(300))).toBeNull();
    expect(start(from(0), from(10), from(400), from(400, 180))).toBeNull();
    expect(start(from(5))).toBeNull();
    expect(start([], from(5))).toBeNull();
    expect(start()).toBeNull();
  });

  it('does not take somebody turning up late for the start', () => {
    expect(start(from(0), from(5, 0, 90_000))).toBeNull();
    expect(start(from(0), from(5, 0, 30_000))).not.toBeNull();
  });

  const walk = (...metres: (number | null)[]) => metres.reduce<Stage[]>((all, m) => [...all, stageAt(all.at(-1) ?? 'new', m)], []);

  it('is there from a little way off until people are back, and then stays away', () => {
    expect(walk(40, 60, 40, 24, 60, 300)).toEqual(['new', 'going', 'going', 'back', 'back', 'back']);
  });

  it('is not for those who already went home', () => {
    expect(walk(6000, 9000)).toEqual(['new', 'new']);
  });

  it('does not take a phone that lost its place for one that is back', () => {
    expect(walk(null, 300, null, 280)).toEqual(['new', 'going', 'going', 'going']);
  });
});
