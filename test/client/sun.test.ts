import { expect, it } from 'vitest';
import { darkBetween, sunHeight } from '../../src/client/sun';

const LONDON = { lat: 51.5073, lng: -0.1657 }, NEW_YORK = { lat: 40.7826, lng: -73.9656 }, SYDNEY = { lat: -33.8688, lng: 151.2093 }, TROMSO = { lat: 69.6492, lng: 18.9553 };
const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

it('knows how high the sun gets', () => {
  // At noon in midsummer it is 90 degrees, less how far north you are, plus the tilt of the earth.
  expect(sunHeight(at('2026-06-21T12:03Z'), LONDON)).toBeCloseTo(90 - 51.5073 + 23.44, 1);
  expect(sunHeight(at('2026-12-21T11:59Z'), LONDON)).toBeCloseTo(90 - 51.5073 - 23.44, 1);
  // On the equator, on the day that is as long as the night, it is overhead at noon and below your feet at midnight.
  expect(sunHeight(at('2026-03-20T12:07Z'), { lat: 0, lng: 0 })).toBeGreaterThan(89.5);
  expect(sunHeight(at('2026-03-20T00:07Z'), { lat: 0, lng: 0 })).toBeLessThan(-89);
});

it('sets at the time in the almanac', () => {
  // Half a degree is the width of the sun, and the rest is how the air bends its light.
  const sets = (when: string, where: typeof LONDON) => Math.abs(sunHeight(at(when), where) + 0.83);
  expect(sets('2026-12-21T15:53Z', LONDON)).toBeLessThan(0.25);
  expect(sets('2026-06-21T20:21Z', LONDON)).toBeLessThan(0.25);
  expect(sets('2026-12-21T21:32Z', NEW_YORK)).toBeLessThan(0.25);
  expect(sets('2026-12-21T09:05Z', SYDNEY)).toBeLessThan(0.25);
});

it('says when it gets dark, if that is during the game', () => {
  const four = at('2026-12-21T16:00Z');
  const dark = darkBetween(four, four + HOUR, LONDON)!;
  expect(Math.abs(dark - at('2026-12-21T16:33Z'))).toBeLessThanOrEqual(2 * 60_000);
  expect(darkBetween(four, four + 0.4 * HOUR, LONDON), 'over before that').toBeNull();
  expect(darkBetween(at('2026-12-21T19:00Z'), at('2026-12-21T20:00Z'), LONDON), 'dark already').toBeNull();
  expect(darkBetween(at('2026-06-21T20:00Z'), at('2026-06-21T20:45Z'), LONDON), 'a summer evening').toBeNull();
  expect(darkBetween(at('2026-06-21T12:00Z'), at('2026-06-22T12:00Z'), TROMSO), 'the sun never sets').toBeNull();
});
