import { describe, expect, it } from 'vitest';
import { amReferee, watchOver } from '../../src/client/referee';
import { offset } from '../../src/shared/geo';
import type { LivePositions, PublicPlayer, StateMsg } from '../../src/shared/protocol';

const MID = { lat: 51.5, lng: -0.16 };
const RING = { c: MID, r: 300 };
const player = (id: string, more: Partial<PublicPlayer> = {}) =>
  ({ id, name: id, role: 'runner', startRole: 'runner', pin: 'auto', gps: 'ok', online: true, bot: false, lost: false, waiting: false, battery: null, ...more }) as PublicPlayer;
const state = (players: PublicPlayer[], waiting: object[] = []) => ({
  you: { id: 'Rae' }, players: [player('Rae', { role: 'out', startRole: 'out', pin: 'referee' }), ...players],
  game: { phase: 'active', waiting, live: { base: { type: 'circle', center: MID, radius: 300 }, from: RING, to: RING, start: 0, end: 0, stage: 0, stages: 0 } },
}) as unknown as StateMsg;
const at = (metres: number, acc = 5): [number, number, number] => {
  const { lat, lng } = offset(MID, metres, 90);
  return [lat, lng, acc];
};
const seen = (s: StateMsg, live: LivePositions) => watchOver(s, live, 0).map(({ p, trouble }) => [p.id, trouble]);

describe('what a referee sees', () => {
  it('knows its own phone as one, and nobody who was given a side since', () => {
    const s = state([player('Ada')]);
    expect(amReferee(s)).toBe(true);
    expect(amReferee({ ...s, you: { id: 'Ada' } } as StateMsg)).toBe(false);
    s.players[0].startRole = 'runner';
    expect(amReferee(s)).toBe(false);
    // Somebody who came late to a game is not one either.
    expect(amReferee({ ...state([player('Late', { role: 'out', startRole: 'out' })]), you: { id: 'Late' } } as StateMsg)).toBe(false);
  });

  it('puts whoever may need somebody first, and the rest in one order', () => {
    const s = state([
      player('Ada', { role: 'hunter' }), player('Bob'), player('Cat', { lost: true }), player('Dan'), player('Eve', { role: 'out' }),
      player('Flo', { battery: 9 }), player('Gus', { gps: 'denied' }),
    ]);
    const live = { Ada: at(0), Bob: at(50), Cat: at(100), Dan: at(400), Flo: at(20) };
    expect(seen(s, live)).toEqual([
      ['Cat', 'Signal lost'], ['Dan', 'Outside the zone'], ['Flo', 'Battery 9%'], ['Gus', 'Location off'], ['Bob', null], ['Ada', null],
    ]);
  });

  it('is as patient at the edge as the rules are', () => {
    const s = state([player('Bob')]);
    expect(seen(s, { Bob: at(310, 40) })).toEqual([['Bob', null]]);
    expect(seen(s, { Bob: at(330, 40) })).toEqual([['Bob', 'Outside the zone']]);
  });

  it('finds somebody who waits to be set free where they were caught', () => {
    const s = state([player('Bob', { role: 'out', waiting: true })], [{ id: 'Bob', ...MID, held: 0 }]);
    expect(watchOver(s, {}, 0)).toMatchObject([{ at: MID, trouble: null }]);
  });
});
