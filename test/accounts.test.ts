import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { Replay, StateMsg } from '../src/shared/protocol';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

const { AccountStore } = await import('../src/server/accounts');

function storeFor(adminEmail = 'admin@example.com') {
  const db = new DatabaseSync(':memory:');
  let ready: Promise<unknown> = Promise.resolve();
  const ctx = {
    blockConcurrencyWhile: (work: () => Promise<unknown>) => { ready = work(); },
    storage: {
      sql: {
        exec: (query: string, ...values: (string | number)[]) => {
          const statement = db.prepare(query);
          if (/^\s*SELECT/i.test(query) || /^\s*UPDATE[\s\S]*RETURNING/i.test(query)) {
            const rows = statement.all(...values);
            return { toArray: () => rows };
          }
          statement.run(...values);
          return { toArray: () => [] };
        },
      },
    },
  };
  const store = new AccountStore(ctx as never, { ADMIN_EMAIL: adminEmail });
  return { store, ready };
}

describe('account storage', () => {
  it('verifies a short-lived code, issues a session, and scopes admin to the configured email', async () => {
    const { store, ready } = storeFor();
    await ready;
    expect(store.createAccount('admin@example.com', 'Admin', 'salt', 'hash', 'user-1')).toBe(true);
    store.createChallenge('challenge-1', 'user-1', 'good-hash', Date.now() + 60_000);
    expect(await store.verifyChallenge('challenge-1', 'wrong-hash', 'bad-session', Date.now() + 60_000)).toBeNull();
    const account = await store.verifyChallenge('challenge-1', 'good-hash', 'session-hash', Date.now() + 60_000);
    expect(account).toMatchObject({ id: 'user-1', email: 'admin@example.com', name: 'Admin' });
    expect(await store.accountForSession('session-hash')).toMatchObject({ id: 'user-1' });
    expect(await store.adminForSession('session-hash')).toBe(true);
    expect(await store.adminForSession('bad-session')).toBe(false);
    expect(store.availableHostPasses('user-1')).toBe(1);
    expect(store.consumeHostPass('user-1', 'admin@example.com', 'GAME1')).toBe(true);
    expect(store.availableHostPasses('user-1')).toBe(0);
    store.createChallenge('challenge-2', 'user-1', 'next-hash', Date.now() + 60_000);
    await store.verifyChallenge('challenge-2', 'next-hash', 'session-2', Date.now() + 60_000);
    expect(store.availableHostPasses('user-1')).toBe(0);
  });

  it('compresses consented replay data and lets the owner delete their own leaderboard entry', async () => {
    const { store, ready } = storeFor();
    await ready;
    store.createAccount('player@example.com', 'Runner', 'salt', 'hash', 'user-2');
    const state = {
      you: { id: 'player-1' },
      game: { winner: 'hunters' },
      players: [{ id: 'player-1', startRole: 'hunter', points: 7, catches: 2, distance: 125 }],
    } as unknown as StateMsg;
    const replay = {
      tracks: { 'player-1': [[1, 51.5, -0.1]] },
      freed: [],
      plan: { circles: [], windows: [] },
    } as unknown as Replay;
    await store.recordRun('BCDFG:123', 'user-2', state, replay);
    expect((await store.getRun('BCDFG:123', 'user-2'))?.replay).toEqual(replay);
    expect(store.leaderboard()).toMatchObject([{ name: 'Runner', games: 1, wins: 1, score: 7, catches: 2, distance: 125 }]);
    store.deleteRun('BCDFG:123', 'another-user');
    expect(store.leaderboard()).toHaveLength(1);
    store.deleteRun('BCDFG:123', 'user-2');
    expect(store.leaderboard()).toHaveLength(0);
  });

  it('attaches a lifetime grant to an account created later', async () => {
    const { store, ready } = storeFor();
    await ready;
    store.grantLifetime('future@example.com', 'grant-1');
    expect(store.createAccount('future@example.com', 'Future', 'salt', 'hash', 'user-3')).toBe(true);
    expect(store.hasLifetimePass('user-3', 'future@example.com')).toBe(true);
  });

  it('searches verified accounts by partial name or email and reports lifetime access', async () => {
    const { store, ready } = storeFor();
    await ready;
    store.createAccount('ada@example.com', 'Ada Lovelace', 'salt', 'hash', 'user-4');
    store.createAccount('grace@example.com', 'Grace Hopper', 'salt', 'hash', 'user-5');
    store.createChallenge('ada-challenge', 'user-4', 'ada-code', Date.now() + 60_000);
    store.createChallenge('grace-challenge', 'user-5', 'grace-code', Date.now() + 60_000);
    await store.verifyChallenge('ada-challenge', 'ada-code', 'ada-session', Date.now() + 60_000);
    await store.verifyChallenge('grace-challenge', 'grace-code', 'grace-session', Date.now() + 60_000);
    store.grantLifetime('ada@example.com', 'grant-2');

    expect(store.searchAccounts('lovelace')).toEqual([{
      name: 'Ada Lovelace', email: 'ada@example.com', lifetime: 1, gamePasses: 1, paidGamePasses: 0,
    }]);
    expect(store.searchAccounts('GRACE@')).toEqual([{
      name: 'Grace Hopper', email: 'grace@example.com', lifetime: 0, gamePasses: 1, paidGamePasses: 0,
    }]);
    expect(store.searchAccounts('')).toHaveLength(2);
    expect(store.searchAccounts('', 1)).toHaveLength(1);
  });

  it('counts available purchased passes and revokes all unused hosting access', async () => {
    const { store, ready } = storeFor();
    await ready;
    store.createAccount('player@example.com', 'Player', 'salt', 'hash', 'player');
    store.createChallenge('player-challenge', 'player', 'player-code', Date.now() + 60_000);
    await store.verifyChallenge('player-challenge', 'player-code', 'player-session', Date.now() + 60_000);
    for (const [id, reference] of [['game-1', 'sumup-1'], ['game-2', 'sumup-2']]) {
      store.createPayment(id, 'player', 'player@example.com', 'game', 50);
      store.setPaymentReference(id, reference);
      expect(store.completePayment(reference, 50, 'GBP')).toBe(true);
    }
    store.grantLifetime('player@example.com', 'lifetime-1');

    expect(store.searchAccounts('player')).toEqual([{
      name: 'Player', email: 'player@example.com', lifetime: 1, gamePasses: 3, paidGamePasses: 2,
    }]);
    expect(store.consumeHostPass('player', 'player@example.com', 'GAME1')).toBe(true);
    expect(store.revokeHostingAccess('player@example.com')).toBe(true);
    expect(store.hasLifetimePass('player', 'player@example.com')).toBe(false);
    expect(store.availableHostPasses('player')).toBe(0);
    expect(store.canHost('player', 'player@example.com')).toBe(false);
    expect(store.revokeHostingAccess('missing@example.com')).toBe(false);
  });

  it('grants a paid game pass once, consumes it once, and makes a lifetime pass unlimited', async () => {
    const { store, ready } = storeFor();
    await ready;
    store.createAccount('player@example.com', 'Player', 'salt', 'hash', 'player');
    store.createChallenge('player-challenge', 'player', 'player-code', Date.now() + 60_000);
    await store.verifyChallenge('player-challenge', 'player-code', 'player-session', Date.now() + 60_000);
    store.createPayment('payment-game', 'player', 'player@example.com', 'game', 50);
    store.setPaymentReference('payment-game', 'sumup-game');

    expect(store.completePayment('sumup-game', 50, 'GBP')).toBe(true);
    expect(store.completePayment('sumup-game', 50, 'GBP')).toBe(true);
    expect(store.availableHostPasses('player')).toBe(2);
    expect(store.consumeHostPass('player', 'player@example.com', 'GAME2')).toBe(true);
    expect(store.availableHostPasses('player')).toBe(1);
    expect(store.completePayment('sumup-game', 500, 'GBP')).toBe(false);

    store.createPayment('payment-life', 'player', 'player@example.com', 'lifetime', 500);
    store.setPaymentReference('payment-life', 'sumup-life');
    expect(store.completePayment('sumup-life', 500, 'GBP')).toBe(true);
    expect(store.canHost('player', 'player@example.com')).toBe(true);
    expect(store.consumeHostPass('player', 'player@example.com', 'GAME3')).toBe(true);
    expect(store.hasLifetimePass('player', 'player@example.com')).toBe(true);
  });
});
