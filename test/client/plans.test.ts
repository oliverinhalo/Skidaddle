import { expect, it, vi } from 'vitest';
import { dayAndTime, forField, fullDay, ideas, timeLeft } from '../../src/client/plans';

vi.stubGlobal('navigator', { language: 'en-GB' });
const time = Date.prototype.toLocaleTimeString;
vi.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (this: Date, _, options) {
  return time.call(this, 'en-GB', options);
});

/** Wednesday 13 January 2027. */
const on = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
const now = on(13, 12);

it('says when a game is in as few words as there is no doubt about', () => {
  expect([on(13, 18), on(14, 9, 30), on(16, 14), on(19, 14), on(20, 14)].map((at) => dayAndTime(at, now)))
    .toEqual(['today at 18:00', 'tomorrow at 9:30', 'Saturday at 14:00', 'Tuesday at 14:00', 'Wednesday 20 January at 14:00']);
  // Two minutes to midnight, and two minutes past.
  expect(dayAndTime(on(14, 0, 2), on(13, 23, 58))).toBe('tomorrow at 0:02');
  expect(fullDay(on(16, 14))).toBe('Saturday 16 January at 14:00');
});

it('counts down on the day itself', () => {
  expect([on(13, 12, 1), on(13, 12, 40), on(13, 13, 5), on(13, 18), on(14, 14)].map((at) => timeLeft(at, now)))
    .toEqual(['In 1 min.', 'In 40 min.', 'In 1 hour.', 'In 6 hours.', '']);
});

it('has three ideas at any time of any day, all still to come', () => {
  const words = (now: number) => ideas(now).map((at) => dayAndTime(at, now));
  expect(words(now)).toEqual(['today at 18:00', 'Saturday at 14:00', 'Sunday at 14:00']);
  expect(words(on(13, 20))).toEqual(['tomorrow at 18:00', 'Saturday at 14:00', 'Sunday at 14:00']);
  expect(words(on(16, 15))).toEqual(['today at 18:00', 'tomorrow at 14:00', 'tomorrow at 18:00']);
  for (let hour = 0; hour < 24 * 7; hour++) {
    const from = on(11, hour, 30);
    const times = ideas(from);
    expect(new Set(times).size).toBe(3);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(from);
  }
});

it('fills in the field by the clock on this phone', () => {
  const summer = new Date(2027, 6, 3, 14).getTime();
  for (const at of [now, summer]) expect(new Date(forField(at)).getTime()).toBe(at);
});
