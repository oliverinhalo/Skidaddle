import { describe, expect, it, vi } from 'vitest';
import type { LogEntry } from '../../src/shared/protocol';
import type { LoggedPlayer } from '../../src/client/log';

vi.hoisted(() => vi.stubGlobal('navigator', { language: 'en-GB' }));
vi.mock('../../src/client/net', () => ({ net: {} }));
const { fateOf, headline, logLines } = await import('../../src/client/log');
const { Squeaks } = await import('../../src/client/indoors');

const player = (id: string, startRole: LoggedPlayer['startRole'], more: Partial<LoggedPlayer> = {}): LoggedPlayer =>
  ({ id, name: id, startRole, catches: 0, distance: 0, caughtAt: null, caughtBy: null, caughtHow: null, caughtProof: null, team: null, ...more });
const round = { startedAt: 1000, endedAt: 301_000, practice: false, teams: null, winner: 'runners' };
const words = (play: 'hide' | 'tag' | 'freeze' | 'sardines', log: LogEntry[], players: LoggedPlayer[], more: object = {}) =>
  logLines({ ...round, play, log, players, ...more }).map((l) => l.text);

describe('tag in words', () => {
  const [ann, bob, cat] = [player('Ann', 'runner', { it: { time: 0, since: null } }), player('Bob', 'hunter', { it: { time: 95_000, since: null } }), player('Cat', 'runner', { it: { time: 0, since: null } })];
  const game = { ...round, play: 'tag' as const, players: [ann, bob, cat] };

  it('goes by how long everyone was it', () => {
    expect([ann, bob].map((p) => fateOf(p, game))).toEqual(['Never it', 'It for 1:35']);
    expect(fateOf(player('Dan', 'runner', { caughtHow: 'left', caughtAt: 61_000 }), game)).toBe('Left after 1:00');
  });

  it('names the winners, or counts them', () => {
    const won = (...winners: string[]) => headline({ ...game, winners });
    expect(won('Ann')).toBe('Ann wins');
    expect(won('Ann', 'Cat')).toBe('Ann and Cat win');
    expect(won('Ann', 'Bob', 'Cat')).toBe('3 winners');
    expect(won()).toBe('Nobody wins');
  });

  it('tells who tagged whom', () => {
    expect(words('tag', [
      { kind: 'released', at: 2000 }, { kind: 'it', id: 'Bob', by: 'Ann', at: 3000 }, { kind: 'it', id: 'Cat', by: null, at: 4000 }, { kind: 'swapped', hunter: 'Bob', runner: 'Cat', at: 5000 },
    ], game.players, { winners: ['Ann'] })).toEqual([
      'The game began', 'The chase began', 'Ann tagged Bob', 'Cat was it next', 'Nobody was caught, so Bob and Cat swapped', 'Ann won',
    ]);
  });
});

describe('sardines in words', () => {
  it('knows who hid, who found them, and who was last', () => {
    const players = [player('Ann', 'runner'), player('Bob', 'runner', { catches: 1 }), player('Cat', 'hunter')];
    const log: LogEntry[] = [{ kind: 'released', at: 2000 }, { kind: 'spotted', id: 'Bob', by: 'Ann', left: 1, at: 61_000 }];
    const game = { ...round, play: 'sardines' as const, players, log, winners: ['Ann', 'Bob'] };
    expect(players.map((p) => fateOf(p, game))).toEqual(['Hid first', 'Found them at 1:00', 'The last one looking']);
    expect(headline(game)).toBe('Cat was last');
    expect(words('sardines', log, players, { winners: game.winners })).toEqual(['The game began', 'The search began', 'Bob found them, one still looking', 'Cat was last']);
  });

  it('does not say that nobody found them when somebody did', () => {
    const players = [player('Ann', 'runner'), player('Bob', 'runner', { catches: 1 }), player('Cat', 'hunter'), player('Dan', 'hunter')];
    expect(headline({ ...round, play: 'sardines' as const, players, winners: ['Ann'] })).toBe('Time is up');
  });

  it('says so when nobody found them', () => {
    const players = [player('Ann', 'runner'), player('Bob', 'hunter'), player('Cat', 'hunter')];
    const game = { ...round, play: 'sardines' as const, players, winners: ['Ann'] };
    expect(headline(game)).toBe('Never found');
    expect(players.map((p) => fateOf(p, game))).toEqual(['Never found', 'Still looking', 'Still looking']);
  });
});

describe('hide and seek and freeze tag in words', () => {
  it('keeps the words for both sides', () => {
    const bob = player('Bob', 'runner', { caughtAt: 62_000, caughtBy: 'Ada', caughtHow: 'tag' });
    const players = [player('Ada', 'hunter', { catches: 1 }), bob];
    expect(fateOf(bob, { ...round, play: 'freeze', players })).toBe('Frozen at 1:01 by Ada');
    expect(fateOf(bob, { ...round, play: 'hide', players })).toBe('Caught at 1:01 by Ada');
    expect(headline({ ...round, play: 'hide', players, winner: 'hunters' })).toBe('Hunters win');
    expect(words('hide', [{ kind: 'ghost', id: 'Bob', at: 1000 }, { kind: 'scan', id: 'Ada', at: 1000 }], players))
      .toEqual(['The game began', 'Bob kept quiet for a squeak', 'Ada made every phone squeak', 'The runners won']);
  });
});

describe('when the phones squeak', () => {
  const game = (nextPing: number) => ({ phase: 'active' as const, pause: null, nextPing, endsAt: 1_000_000, swapAt: 0 });

  it('is once for each, by the clock of the phone or the word of the server', () => {
    const squeaks = new Squeaks();
    expect([29_800, 29_900].map((now) => squeaks.due(game(30_000), now))).toEqual([false, false]);
    expect(squeaks.due(game(30_000), 30_020)).toBe(true);
    expect(squeaks.told(30_150)).toBe(false);
    expect(squeaks.due(game(60_000), 30_200)).toBe(false);
  });

  it('stays quiet for a phone that was hushed, also if the game has already moved on to the next one', () => {
    const squeaks = new Squeaks();
    squeaks.due(game(30_000), 29_900, true);
    expect(squeaks.due(game(60_000), 30_020, false)).toBe(true);
    expect(squeaks.hushed).toBe(true);
    // That was for one of them.
    squeaks.due(game(60_000), 59_900, false);
    expect(squeaks.due(game(60_000), 60_010, false)).toBe(true);
    expect(squeaks.hushed).toBe(false);
  });
});
