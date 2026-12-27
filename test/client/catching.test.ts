import { describe, expect, it, vi } from 'vitest';
import { offset } from '../../src/shared/geo';
import type { StateMsg } from '../../src/shared/protocol';

vi.mock('../../src/client/fx', () => ({}));
vi.mock('../../src/client/net', () => ({ net: {} }));
vi.mock('../../src/client/location', () => ({}));
vi.mock('../../src/client/ui/icons', () => ({}));
vi.mock('../../src/client/ui/kit', () => ({}));
vi.mock('../../src/client/screens/catching.css', () => ({}));

const { byNearness, hasJudge } = await import('../../src/client/screens/Catching');
const home = { lat: 51.5, lng: -0.1 };
const ping = (m: number) => [{ ...offset(home, m, 90), at: 0, age: 0 }];
const state = (pings: Record<string, unknown>) => ({
  players: ['Zed', 'Cat', 'Bob', 'Ann'].map((id) => ({ id, name: id, role: id === 'Ann' ? 'hunter' : 'runner' })), pings,
}) as unknown as StateMsg;
const order = (pings: Record<string, unknown>, me: typeof home | null = home) => byNearness(state(pings), me).map((p) => p.id);

describe('the names a hunter can pick from', () => {
  it('start with whoever is nearest on their own map', () => {
    expect(order({ Zed: ping(30), Bob: ping(300) })).toEqual(['Zed', 'Bob', 'Cat']);
  });

  it('are in order of the alphabet when the map does not say, so the list gives nothing away', () => {
    expect(order({})).toEqual(['Bob', 'Cat', 'Zed']);
    expect(order({ Zed: ping(30) }, null)).toEqual(['Bob', 'Cat', 'Zed']);
  });
});

it('knows when nobody is there to decide who is right', () => {
  const players = ['Ann', 'Bob', 'Cat'].map((id) => ({ id, name: id, online: true, bot: false, waiting: false, role: id === 'Ann' ? 'hunter' : 'runner', startRole: 'runner' }));
  const judged = (hostId: string, cat = {}) =>
    hasJudge({ game: { hostId }, players: players.map((p) => (p.id === 'Cat' ? { ...p, ...cat } : p)) } as unknown as StateMsg, { by: 'Ann', id: 'Bob' });
  // The host does, but not about themselves. Then it takes somebody who is out.
  expect(judged('Cat')).toBe(true);
  expect(judged('Ann')).toBe(false);
  expect(judged('Bob', { role: 'out' })).toBe(true);
  for (const not of [{ role: 'out', waiting: true }, { role: 'out', startRole: 'out' }, { role: 'out', online: false }]) expect(judged('Ann', not)).toBe(false);
});
