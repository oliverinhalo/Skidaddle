import { expect, it, vi } from 'vitest';
import type { GameInfo } from '../../src/shared/protocol';
import { timeOf } from '../../src/client/plans';
import { aboutGame, initialOf, metres, onFoot, wide } from '../../src/client/ui/format';

vi.hoisted(() => vi.stubGlobal('navigator', { language: 'en-GB' }));
const now = new Date(2027, 0, 13, 12).getTime();
vi.mock('../../src/client/net', () => ({ net: { now: () => now } }));

it('rounds the size of a zone, but not how far away something is', () => {
  expect([555, 600, 1000, 83, 97, 326].map(wide)).toEqual(['560 m', '600 m', '1.0 km', '85 m', '95 m', '330 m']);
  expect(wide(996)).toBe('1.0 km');
  expect(metres(83)).toBe('83 m');
});

it('knows how long a zone takes to walk across', () => {
  expect([50, 200, 600, 3000].map(onFoot)).toEqual([1, 3, 8, 38]);
});

it('says at the door what joining now means', () => {
  const about = (over: Partial<GameInfo>) => aboutGame({ phase: 'lobby', practice: false, indoors: false, host: 'Ada', players: 4, full: false, ago: 0, meetAt: 0, ...over });
  expect(about({})).toBe('4 players are here. It has not begun.');
  expect(about({ players: 1 })).toBe('You are the first to arrive.');
  const meetAt = now + 2 * 3600_000;
  expect(about({ meetAt })).toBe(`Today at ${timeOf(meetAt)}. 4 players are in so far.`);
  expect(about({ meetAt, players: 1 })).toBe(`Today at ${timeOf(meetAt)}. One player is in so far.`);
  expect(about({ meetAt: now - 60_000 })).toBe('4 players are here. It has not begun.');
  expect(about({ phase: 'hiding', ago: 40_000 })).toBe('It has just begun, so you watch first.');
  expect(about({ phase: 'active', ago: 12.8 * 60_000 })).toBe('It began 12 min ago, so you watch first.');
  expect(about({ phase: 'ended', ago: 40 * 60_000 })).toBe('It is over. Join for the next one.');
  expect(about({ phase: 'active', players: 50, full: true })).toBe('It is full, with 50 players.');
});

it('shows one whole character for somebody', () => {
  expect(['bob', '', 'éa', '\u{1F1EC}\u{1F1E7} Tom', '\u{1F468}\u200D\u{1F469}\u200D\u{1F466}x'].map(initialOf))
    .toEqual(['B', '', 'É', '\u{1F1EC}\u{1F1E7}', '\u{1F468}\u200D\u{1F469}\u200D\u{1F466}']);
});
