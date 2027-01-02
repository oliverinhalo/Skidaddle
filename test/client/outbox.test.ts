import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMsg, StateMsg } from '../../src/shared/protocol';

const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../src/client/platform', () => ({
  store: {
    get: (key: string, fallback: unknown) => (saved.has(key) ? structuredClone(saved.get(key)) : fallback),
    set: (key: string, value: unknown) => !!saved.set(key, structuredClone(value)),
    drop: (key: string) => void saved.delete(key),
  },
}));
const { Outbox, worth } = await import('../../src/client/outbox');

const NOW = 1_700_000_000_000;
const text = (words: string): ClientMsg => ({ t: 'text', to: 'team', text: words });
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  saved.clear();
});

describe('what is worth sending late', () => {
  const state = { game: { nextPing: NOW + 7000 } } as StateMsg;
  it.each<[string, ClientMsg, number]>([
    ['a call for help', { t: 'pause', help: true }, 600],
    ['a break', { t: 'pause' }, 60],
    ['a message', text('Hi'), 600],
    ['a catch by code', { t: 'catch', tag: '1234' }, 600],
    ['a catch without one', { t: 'catch' }, 0],
    ['a ghost, which is for the next ping', { t: 'ghost' }, 7],
    ['a decoy, the same', { t: 'decoy', at: { lat: 1, lng: 2 } }, 7],
    ['where somebody was', { t: 'loc', lat: 1, lng: 2, acc: 3 }, 0],
    ['leaving, which goes its own way', { t: 'leave' }, 0],
  ])('%s', (_, m, seconds) => expect(worth(m, state, NOW)).toBe(seconds * 1000));

  it('is nothing for a ping that is over, or without a game', () => {
    expect(worth({ t: 'ghost' }, state, NOW + 8000)).toBe(0);
    expect(worth({ t: 'ghost' }, null, NOW)).toBe(0);
  });
});

it('numbers everything upwards, also in one millisecond, after a restart, and when the clock goes back', () => {
  const box = new Outbox();
  const a = box.add(text('a'), 1000, false)!, b = box.add(text('b'), 1000, false)!;
  expect(b.n).toBe(a.n + 1);
  box.save('BCDFG');
  vi.setSystemTime(NOW - 60_000);
  const next = new Outbox();
  next.load('BCDFG');
  expect(next.add(text('c'), 1000, false)!.n).toBeGreaterThan(b.n);
  // The server can know of a higher one still, from before the page was closed.
  next.got(NOW + 5000);
  expect(next.list).toEqual([]);
  expect(next.add(text('d'), 1000, false)!.n).toBeGreaterThan(NOW + 5000);
});

it('says when a message was written, by the clock of the server', () => {
  const box = new Outbox();
  const { n } = box.add(text('a'), 60_000, true)!;
  box.add({ t: 'ghost' }, 60_000, true);
  vi.setSystemTime(NOW + 20_000);
  // However much later it goes, and also when the phone's own clock is five minutes slow.
  expect(box.due(300_000)).toEqual([{ ...text('a'), n, when: NOW + 300_000 }, { t: 'ghost', n: n + 1 }]);
  // No word from the server yet, so there is nothing to compare the clock with.
  expect(box.due(null)[0]).toEqual({ ...text('a'), n });
});

it('replaces only what cannot have left yet', () => {
  const box = new Outbox();
  box.add({ t: 'mark', at: null }, 1000, false);
  box.add({ t: 'mark', at: { lat: 1, lng: 2 } }, 1000, false);
  expect(box.list).toHaveLength(2);
  box.add({ t: 'mark', at: { lat: 3, lng: 4 } }, 1000, true);
  expect(box.list).toHaveLength(2);
  box.add(text('a'), 1000, true);
  box.add(text('b'), 1000, true);
  expect(box.list.map((u) => u.m.t)).toEqual(['mark', 'mark', 'text', 'text']);
});

it('leaves nothing behind once it is all there', () => {
  const box = new Outbox();
  const { n } = box.add(text('a'), 1000, true)!;
  box.save('BCDFG');
  expect(saved.has('unsent')).toBe(true);
  box.got(n);
  box.save('BCDFG');
  expect(saved.has('unsent')).toBe(false);
  // What makes no sense in there is not worth a crash.
  for (const odd of [null, 7, 'x', { code: 'BCDFG' }, { code: 'BCDFG', list: 'x' }]) {
    saved.set('unsent', odd);
    expect(() => new Outbox().load('BCDFG')).not.toThrow();
  }
});
