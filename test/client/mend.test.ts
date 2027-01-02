import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Mender } from '../../src/client/map/mend';

const ask = vi.fn();
const one = { z: 14, x: 1, y: 2 }, two = { z: 14, x: 1, y: 3 };
const after = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
let online = () => {};
let mender: Mender;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('addEventListener', (_: string, fn: () => void) => (online = fn));
  vi.stubGlobal('removeEventListener', () => (online = () => {}));
  ask.mockClear();
  mender = new Mender(ask);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('asks for nothing while nothing is missing', () => {
  after(600);
  mender.hurry();
  expect(ask).not.toHaveBeenCalled();
});

it('asks again for the tiles that never came, each once and all together', () => {
  mender.missed(one);
  mender.missed(two);
  mender.missed({ ...one });
  expect(ask).not.toHaveBeenCalled();
  after(3);
  expect(ask.mock.calls).toEqual([[[one, two]]]);
  after(600);
  expect(ask).toHaveBeenCalledTimes(1);
});

it('starts from the beginning when even the list of tiles is missing', () => {
  mender.missed(one);
  mender.missed();
  after(3);
  expect(ask.mock.calls).toEqual([[null]]);
});

it('goes on for as long as it takes, but less and less often', () => {
  ask.mockImplementation(() => mender.missed());
  mender.missed();
  after(60);
  const soon = ask.mock.calls.length;
  expect(soon).toBeGreaterThanOrEqual(4);
  expect(soon).toBeLessThanOrEqual(5);
  after(600);
  ask.mockClear();
  after(600);
  expect(ask.mock.calls.length).toBeGreaterThanOrEqual(8);
  expect(ask.mock.calls.length).toBeLessThanOrEqual(13);
  // It worked, and much later something else goes wrong.
  ask.mockReset();
  after(600);
  ask.mockClear();
  mender.missed(two);
  after(3);
  expect(ask).toHaveBeenCalledTimes(1);
});

it('tries at once when the signal is back', () => {
  ask.mockImplementation(() => mender.missed(one));
  mender.missed(one);
  after(200);
  ask.mockReset();
  online();
  expect(ask.mock.calls).toEqual([[[one]]]);
  after(600);
  expect(ask).toHaveBeenCalledTimes(1);
});

it('waits while nobody is looking, and stops with the map', () => {
  mender.resting = true;
  mender.missed(one);
  after(600);
  online();
  expect(ask).not.toHaveBeenCalled();
  mender.resting = false;
  after(3);
  expect(ask).toHaveBeenCalledTimes(1);
  mender.missed(one);
  mender.stop();
  after(600);
  online();
  expect(ask).toHaveBeenCalledTimes(1);
});
