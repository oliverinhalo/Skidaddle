import { expect, it } from 'vitest';
import type { PastGame } from '../../src/client/history';
import { rivals } from '../../src/client/rivals';

/** Who caught whom, by name. Every game gives everybody a new id. */
let n = 0;
const game = (names: string[], catches: [by: string, who: string][], { log = true, ...more }: { log?: boolean; practice?: boolean } = {}) => {
  const id = (name: string) => `${name} ${n}`;
  n++;
  return {
    practice: false, me: id('Me'),
    players: ['Me', ...names].map((name) => ({ id: id(name), name, caughtBy: catches.filter(([, who]) => who === name).map(([by]) => id(by)).at(-1) ?? null })),
    log: log ? [{ kind: 'released', at: 0 }, ...catches.map(([by, who]) => ({ kind: 'caught', id: id(who), by: id(by), at: 0 }))] : [],
    ...more,
  } as unknown as PastGame;
};

it('adds up who caught whom, over all the games', () => {
  expect(rivals([
    game(['Ada', 'Bob'], [['Me', 'Bob'], ['Me', 'Bob'], ['Ada', 'Me']]),
    game(['Ada'], [['Ada', 'Me']]),
    game(['ada', 'Cat'], [['Me', 'ada'], ['ada', 'Cat']]),
  ])).toEqual([
    { name: 'Ada', games: 3, yours: 1, theirs: 2 },
    { name: 'Bob', games: 1, yours: 2, theirs: 0 },
    { name: 'Cat', games: 1, yours: 0, theirs: 0 },
  ]);
});

it('goes by the result where the log is missing', () => {
  expect(rivals([game(['Ada'], [['Ada', 'Me']], { log: false })])).toEqual([{ name: 'Ada', games: 1, yours: 0, theirs: 1 }]);
});

it('counts a game once when two people share a name, and leaves out practice', () => {
  expect(rivals([game(['Bob', 'Bob'], []), game(['Biscuit'], [['Biscuit', 'Me']], { practice: true })])).toEqual([{ name: 'Bob', games: 1, yours: 0, theirs: 0 }]);
  expect(rivals([])).toEqual([]);
});
