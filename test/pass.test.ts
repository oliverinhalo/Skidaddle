import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Room } from './room';

const CENTER = { lat: 51.5073, lng: -0.1657 };

beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }));
afterEach(() => void vi.useRealTimers());

async function lobby(room: Room) {
  const ada = await room.phone({ t: 'join', name: 'Ada', hostKey: room.hostKey });
  const bob = await room.phone({ t: 'join', name: 'Bob' });
  await vi.advanceTimersByTimeAsync(1000);
  await ada.say({ t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
  await ada.say({ t: 'pin', id: ada.id, pin: 'hunter' });
  return { ada, bob };
}

const accountsFor = (claimHostPass: (accountId: string, gameId: string) => Promise<boolean>) => ({
  getByName: () => ({ claimHostPass, recordModes: async () => {} }),
});

it('uses a game pass only when the host starts, and only once per room', async () => {
  const claimed = new Set<string>();
  const attempts: string[] = [];
  let passes = 1;
  const accounts = accountsFor(async (accountId, gameId) => {
    expect(accountId).toBe('user-1');
    if (claimed.has(gameId)) return true;
    attempts.push(gameId);
    if (!passes) return false;
    passes--;
    claimed.add(gameId);
    return true;
  });
  const room = await Room.open(false, { ACCOUNTS: accounts }, 'user-1');
  const { ada, bob } = await lobby(room);
  expect(attempts).toEqual([]);

  await ada.say({ t: 'start' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatch(/^BCDFG:\d+$/);
  expect(passes).toBe(0);
  expect(ada.state.game.phase).toBe('hiding');
  expect(bob.state.game.phase).toBe('hiding');

  await ada.say({ t: 'end' });
  await vi.advanceTimersByTimeAsync(1000);
  await ada.say({ t: 'again' });
  await vi.advanceTimersByTimeAsync(1000);
  await ada.say({ t: 'start' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(attempts).toHaveLength(1);
  expect(claimed.size).toBe(1);
  expect(ada.state.game.phase).toBe('hiding');
});

it('keeps the lobby open and explains when no game pass is available to start', async () => {
  const accounts = accountsFor(async () => false);
  const room = await Room.open(false, { ACCOUNTS: accounts }, 'user-1');
  const { ada, bob } = await lobby(room);
  await ada.say({ t: 'start' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(ada.state.game.phase).toBe('lobby');
  expect(bob.state.game.phase).toBe('lobby');
  expect(ada.last('error')?.msg).toBe('Buy a single-game or lifetime hosting pass to start a game.');
});
