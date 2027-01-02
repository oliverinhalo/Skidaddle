import { describe, expect, it, vi } from 'vitest';
import type { PublicPlayer, Replay, StateMsg } from '../../src/shared/protocol';
import type { Play } from '../../src/shared/settings';

vi.hoisted(() => vi.stubGlobal('navigator', { language: 'en-GB' }));
vi.mock('../../src/client/net', () => ({ net: {} }));
const { lasted, together } = await import('../../src/client/lasted');

const player = (id: string, startRole: 'hunter' | 'runner' | 'out', more: Partial<PublicPlayer> = {}) =>
  ({ id, name: id, startRole, caughtAt: null, catches: 0, ...more }) as PublicPlayer;
const state = (play: Play, players: PublicPlayer[], winner: 'hunters' | 'runners' = 'runners') =>
  ({ game: { startedAt: 1000, endedAt: 101_000, winner, settings: { play } }, players }) as unknown as StateMsg;
const replay = (more: Partial<Replay> = {}) => ({ log: [], freed: [], turns: [], ...more }) as unknown as Replay;
const words = (s: StateMsg, r: Replay | null = replay()) => lasted(s, r).map((b) => `${b.name} ${b.words} ${b.share.toFixed(2)}`);

describe('how long everyone lasted', () => {
  it('puts whoever got away first', () => {
    expect(words(state('hide', [player('Ann', 'runner', { caughtAt: 31_000 }), player('Bob', 'hunter'), player('Cat', 'runner')]))).toEqual(['Cat Got away 1.00', 'Ann 0:30 0.30']);
  });

  it('counts only the time somebody was running, when sides changed', () => {
    const turns = [{ id: 'Ann', role: 'runner', at: 41_000 }] as Replay['turns'];
    expect(words(state('hide', [player('Ann', 'runner', { caughtAt: 61_000 })], 'hunters'), replay({ turns }))).toEqual(['Ann 0:20 0.20']);
  });

  it('leaves out the time somebody was frozen', () => {
    const freed = [{ id: 'Ann', by: 'Cat', at: 21_000, until: 51_000 }];
    expect(words(state('freeze', [player('Ann', 'runner')]), replay({ freed }))).toEqual(['Ann 1:10 0.70']);
  });

  it('puts the least time as it first in tag, and nobody who only watched', () => {
    expect(words(state('tag', [player('Ann', 'runner', { it: { time: 60_000, since: null } }), player('Bob', 'hunter', { it: { time: 5000, since: null } }), player('Dan', 'out')]))).toEqual(['Bob 0:05 0.05', 'Ann 1:00 0.60']);
  });

  it('puts a crowd that got away on one line, and you on your own', () => {
    const many = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((id) => player(id, 'runner'));
    const bars = lasted(state('hide', [...many, player('Gus', 'runner', { caughtAt: 11_000 })]), replay());
    expect(together(bars, 'Bob').map((b) => `${b.name}: ${b.words}`)).toEqual(['Ann, Cat, Dan and 2 others: Got away', 'Bob: Got away', 'Gus: 0:10']);
    expect(together(bars.slice(0, 3), 'Zed')).toEqual(bars.slice(0, 3));
  });

  it('says when each found the first one in sardines', () => {
    const log = [{ kind: 'spotted', id: 'Cat', by: 'Ann', left: 1, at: 41_000 }] as Replay['log'];
    const players = [player('Bob', 'hunter'), player('Cat', 'runner', { catches: 1 }), player('Ann', 'runner')];
    expect(words(state('sardines', players), replay({ log }))).toEqual(['Ann Hid for 0:40 0.40', 'Cat 0:40 0.40', 'Bob Still looking 1.00']);
    expect(words(state('sardines', players), null)).toEqual([]);
  });
});
