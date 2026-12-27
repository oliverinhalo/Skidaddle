import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../../src/shared/settings';
import type { PublicPlayer, StateMsg } from '../../src/shared/protocol';
import { evenRounds, myTeam, standingLine, standings, withMe } from '../../src/client/teams';

type Some = Pick<StateMsg, 'game' | 'you' | 'players'>;
/** A letter for each player, and the team they are in. The first is me. */
function state(teams: [points: number, hunts: number][] | null, people: [team: number | null, role?: PublicPlayer['role']][] = [[0], [1], [2]]): Some {
  return {
    game: { settings: DEFAULTS, teams: teams && { list: teams.map(([points, hunts], i) => ({ name: 'ABCDEF'[i], points, hunts })), hunting: 0, next: 1 } },
    you: { id: '0', role: people[0][1] ?? 'runner' },
    players: people.map(([team, role = 'runner'], i) => ({ id: String(i), team, role, waiting: false })),
  } as unknown as Some;
}
const line = (...teams: [number, number][]) => standingLine(standings(state(teams)));

describe('how the teams stand', () => {
  it('puts the best first, with level ones sharing a place', () => {
    const table = standings(state([[2, 1], [5, 1], [2, 0]]));
    expect(table.map((t) => [t.name, t.place])).toEqual([['B', 1], ['A', 2], ['C', 2]]);
  });

  it('leaves out a team with nobody in it, unless they earned something', () => {
    expect(standings(state([[0, 0], [0, 0], [0, 0]], [[0], [0]])).map((t) => t.name)).toEqual(['A']);
    expect(standings(state([[0, 0], [0, 0], [3, 1]], [[0], [0]])).map((t) => t.name)).toEqual(['C', 'A']);
  });

  it('has a winner only once everybody has hunted as often', () => {
    expect(line([1, 1], [4, 0], [0, 0])).toBe('In the lead: B, with 4 points');
    expect(line([1, 1], [4, 1], [0, 1])).toBe('Winners: B, with 4 points');
    expect(line([4, 1], [4, 1], [1, 1])).toBe('A draw at 4 points: A and B');
    expect(line([1, 1], [1, 0], [0, 0])).toBe('Level at 1 point: A and B');
    expect(line([1, 1], [1, 0], [1, 0])).toBe('Level at 1 point: A, B and C');
    expect(line([0, 1], [0, 0], [0, 0])).toBe('');
  });

  it('does not wait for a team that has gone home', () => {
    expect(evenRounds(standings(state([[1, 2], [4, 2], [3, 1]], [[0], [1]])))).toBe(true);
    expect(evenRounds(standings(state([[1, 1]], [[0]])))).toBe(false);
  });
});

it('knows who is with me', () => {
  const s = state([[0, 0], [0, 0]], [[0], [0], [1], [1, 'out']]);
  expect(s.players.map((p) => withMe(s, p))).toEqual([true, true, false, true]);
  expect(myTeam(s)?.name).toBe('A');
  const none = state(null, [[null], [null]]);
  expect(none.players.every((p) => withMe(none, p))).toBe(true);
  expect(myTeam(none)).toBeNull();
});
