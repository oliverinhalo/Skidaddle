import { beforeEach, describe, expect, it } from 'vitest';
import { Game, type Player, Refused } from '../src/server/game';
import { type LatLng, offset } from '../src/shared/geo';
import { CLAIM_ASK, CLAIM_JUDGE, CLAIM_WAIT, type ClientMsg, GRAB_HOLD, type GameEvent, type StateMsg } from '../src/shared/protocol';
import type { Settings } from '../src/shared/settings';

const CENTER = { lat: 51.5073, lng: -0.1657 };
const at = (metres: number, bearing = 90) => offset(CENTER, metres, bearing);

let now: number;
let game: Game;
/** Ada hunts, Bob and Cat run, and Dan hosts and is one more runner. */
let ada: Player, bob: Player, cat: Player, dan: Player;
let where: Map<Player, [LatLng, number]>;

const send = (p: Player, m: ClientMsg) => game.handle(p.id, m, now);
const go = (p: Player, to: LatLng, acc = 5) => {
  where.set(p, [to, acc]);
  send(p, { t: 'loc', ...to, acc });
};
const view = (p: Player): StateMsg => game.viewFor(p, now);
const events = (p: Player) => game.outbox.filter((o) => o.to === p.id).map((o) => o.event);
const caught = () => events(dan).filter((e): e is Extract<GameEvent, { kind: 'caught' }> => e.kind === 'caught');
/** Everyone stays where they are, and their phones keep saying so. */
function wait(ms: number) {
  for (let t = 0; t < ms; t += 1000) {
    now += 1000;
    for (const [p, [to, acc]] of where) if (t % 5000 === 0) send(p, { t: 'loc', ...to, acc });
    game.advance(now);
  }
}
const hears = (runner: Player, hunter: Player, dbm: number) => send(runner, { t: 'heard', heard: [[view(hunter).you.beacon!, dbm]] });

function begin(patch: Partial<Settings> = {}) {
  send(dan, { t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
  send(dan, { t: 'settings', patch: { duration: 30, pingEvery: 600, headStart: 0, shrinks: 0, infection: false, drops: false, ...patch } });
  for (const p of [ada, bob, cat, dan]) send(dan, { t: 'pin', id: p.id, pin: p === ada ? 'hunter' : 'runner' });
  send(dan, { t: 'start' });
  wait(1000);
  go(ada, at(0));
  go(bob, at(12));
  go(cat, at(200));
  go(dan, at(300));
  game.outbox = [];
}

beforeEach(() => {
  now = 1_700_000_000_000;
  where = new Map();
  let seed = 7;
  game = new Game(Game.create('BCDFG', 'key', false, now), () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  dan = game.join('Dan', 'key', now);
  ada = game.join('Ada', undefined, now);
  bob = game.join('Bob', undefined, now);
  cat = game.join('Cat', undefined, now);
});

describe('a hunter says who they caught', () => {
  beforeEach(() => begin());

  it('counts when the runner agrees', () => {
    send(ada, { t: 'claim', id: bob.id });
    expect(events(bob)).toContainEqual({ kind: 'claimed', id: bob.id, by: ada.id });
    expect(bob.role).toBe('runner');
    send(bob, { t: 'answer', by: ada.id, yes: true });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, by: ada.id, how: 'tag', proof: 'yes' })]);
    expect(view(ada).players.find((p) => p.id === ada.id)!.catches).toBe(1);
    expect(game.d.claims).toEqual([]);
  });

  it('refuses one from far away, tells nobody, and makes the hunter wait', () => {
    expect(() => send(ada, { t: 'claim', id: cat.id })).toThrow(/not close enough to Cat/);
    expect(events(cat)).toEqual([]);
    expect(() => send(ada, { t: 'claim', id: bob.id })).toThrow(/Wait 30 seconds/);
    wait(CLAIM_WAIT);
    send(ada, { t: 'claim', id: bob.id });
    expect(game.d.claims).toHaveLength(1);
  });

  it('never says how far away the runner is', () => {
    const says = (m: number) => {
      go(cat, at(m));
      ada.claimAfter = 0;
      try {
        send(ada, { t: 'claim', id: cat.id });
      } catch (e) {
        return (e as Error).message;
      }
    };
    now += 5000;
    const far = says(400);
    now += 5000;
    expect(far).toBe(says(60));
    now += 5000;
    go(cat, at(12, 0));
    ada.claimAfter = 0;
    send(ada, { t: 'claim', id: cat.id });
    expect(view(ada).game.claims[0].metres).toBeNull();
    expect(view(cat).game.claims[0].metres).toBeNull();
  });

  it('lets the host decide when the runner says no, and says how far apart the phones were', () => {
    send(ada, { t: 'claim', id: bob.id });
    expect(view(dan).game.claims).toEqual([]);
    send(bob, { t: 'answer', by: ada.id, yes: false });
    expect(bob.role).toBe('runner');
    expect(view(dan).game.claims).toEqual([expect.objectContaining({ by: ada.id, id: bob.id, said: 'no', judge: dan.id, metres: 12 })]);
    expect(events(dan)).toContainEqual({ kind: 'unsure', id: bob.id, by: ada.id, judge: dan.id });
    // Nobody but the host.
    send(ada, { t: 'judge', by: ada.id, id: bob.id, yes: true });
    send(cat, { t: 'judge', by: ada.id, id: bob.id, yes: true });
    expect(bob.role).toBe('runner');
    send(dan, { t: 'judge', by: ada.id, id: bob.id, yes: true });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'judge' })]);
    // For everyone to see when the game is over.
    expect(view(cat).players.find((p) => p.id === bob.id)!.caughtProof).toBe('judge');
  });

  it('does not count when the host says so, and the hunter waits', () => {
    send(ada, { t: 'claim', id: bob.id });
    send(bob, { t: 'answer', by: ada.id, yes: false });
    send(dan, { t: 'judge', by: ada.id, id: bob.id, yes: false });
    expect(bob.role).toBe('runner');
    expect(events(bob)).toContainEqual({ kind: 'cleared', id: bob.id, by: ada.id });
    expect(events(ada)).toContainEqual({ kind: 'cleared', id: bob.id, by: ada.id });
    expect(() => send(ada, { t: 'claim', id: bob.id })).toThrow(/Wait 30 seconds/);
    // A code still works.
    send(ada, { t: 'catch', tag: bob.tag });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'code' })]);
  });

  it('goes to the host when the runner does not answer, and is dropped when nobody does', () => {
    send(ada, { t: 'claim', id: bob.id });
    wait(CLAIM_ASK);
    expect(view(dan).game.claims[0]).toMatchObject({ said: 'nothing', judge: dan.id });
    wait(CLAIM_JUDGE);
    expect(game.d.claims).toEqual([]);
    expect(bob.role).toBe('runner');
  });

  it('never lets the host decide about themselves', () => {
    now += 1000;
    go(dan, at(5));
    send(ada, { t: 'claim', id: dan.id });
    send(dan, { t: 'answer', by: ada.id, yes: false });
    expect(dan.role).toBe('runner');
    expect(game.d.claims).toEqual([]);
    // Somebody who is out has nothing to gain.
    wait(CLAIM_WAIT);
    send(dan, { t: 'role', id: cat.id, role: 'out' });
    send(ada, { t: 'claim', id: dan.id });
    send(dan, { t: 'answer', by: ada.id, yes: false });
    expect(game.d.claims[0].judge).toBe(cat.id);
  });

  it('asks somebody else when the one who decides goes away', () => {
    send(dan, { t: 'role', id: cat.id, role: 'out' });
    send(ada, { t: 'claim', id: bob.id });
    send(bob, { t: 'answer', by: ada.id, yes: false });
    game.setOnline(dan.id, false, now);
    wait(1000);
    expect(game.d.claims[0].judge).toBe(cat.id);
  });

  it('asks when nobody knows how far apart they are', () => {
    where.delete(bob);
    wait(40_000);
    send(ada, { t: 'claim', id: bob.id });
    expect(game.d.claims[0].metres).toBeNull();
  });

  it('takes one at a time, from hunters only', () => {
    send(cat, { t: 'claim', id: bob.id });
    expect(game.d.claims).toEqual([]);
    send(ada, { t: 'claim', id: bob.id });
    expect(() => send(ada, { t: 'claim', id: cat.id })).toThrow(/settled/);
    send(cat, { t: 'answer', by: ada.id, yes: true });
    expect(bob.role).toBe('runner');
  });

  it('is over once they are caught some other way, and waits while the game is paused', () => {
    send(ada, { t: 'claim', id: bob.id });
    send(dan, { t: 'pause' });
    wait(CLAIM_ASK * 2);
    expect(() => send(bob, { t: 'answer', by: ada.id, yes: false })).toThrow(/paused/);
    send(dan, { t: 'carryOn' });
    expect(game.d.claims[0].judge).toBeNull();
    send(ada, { t: 'catch', tag: bob.tag });
    expect(game.d.claims).toEqual([]);
    expect(caught()).toHaveLength(1);
  });
});

describe('Bluetooth', () => {
  beforeEach(() => begin());

  it('settles it on a weaker sound too, but only when GPS agrees that they are near', () => {
    go(bob, at(12), 300);
    now += 31_000;
    hears(bob, ada, -72);
    send(ada, { t: 'claim', id: bob.id });
    expect(caught()).toEqual([]);
    expect(game.d.claims).toHaveLength(1);
    go(ada, at(0));
    go(bob, at(12));
    wait(1000);
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'phones' })]);
  });

  it('tells phones what to send and listen for from the head start on', () => {
    send(dan, { t: 'end' });
    send(dan, { t: 'again' });
    [dan, ada, bob, cat] = game.d.players;
    where.clear();
    begin({ headStart: 120 });
    expect(game.d.phase).toBe('hiding');
    expect(view(bob).you).toMatchObject({ beacon: null, listen: [view(ada).you.beacon] });
    expect(view(ada).you).toMatchObject({ beacon: expect.any(String), listen: [] });
  });

  it('settles it at once when the runner’s own phone heard the hunter beside it', () => {
    hears(bob, ada, -55);
    send(ada, { t: 'claim', id: bob.id });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, by: ada.id, proof: 'phones' })]);
  });

  it('beats a runner who says no', () => {
    send(ada, { t: 'claim', id: bob.id });
    send(bob, { t: 'answer', by: ada.id, yes: false });
    hears(bob, ada, -60);
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'phones' })]);
  });

  it('is not enough when it is weak, or old, or the hunter says nothing', () => {
    hears(bob, ada, -80);
    send(ada, { t: 'claim', id: bob.id });
    expect(game.d.claims).toHaveLength(1);
    send(bob, { t: 'answer', by: ada.id, yes: false });
    send(dan, { t: 'judge', by: ada.id, id: bob.id, yes: false });
    hears(bob, ada, -50);
    wait(CLAIM_WAIT);
    expect(bob.role).toBe('runner');
    send(ada, { t: 'claim', id: bob.id });
    expect(game.d.claims).toHaveLength(1);
  });

  it('cannot be made up by a hunter', () => {
    const beacon = view(ada).you.beacon!;
    for (const p of [ada, cat]) send(p, { t: 'heard', heard: [[beacon, -40]] });
    send(ada, { t: 'claim', id: bob.id });
    expect(caught()).toEqual([]);
    // Runners are never told to send anything, so nobody can find one that way.
    expect(view(bob).you.beacon).toBeNull();
    expect(view(ada).you.listen).toEqual([]);
    expect(view(bob).you.listen).toEqual([beacon]);
  });

  it('is not believed when the phones are far apart', () => {
    hears(cat, ada, -40);
    expect(() => send(ada, { t: 'claim', id: cat.id })).toThrow(/not close enough/);
  });

  it('takes no nonsense', () => {
    const beacon = view(ada).you.beacon!;
    for (const heard of [null, 'x', [null], [[beacon]], [[beacon, NaN]], [[beacon, 9999]], [[5, -40]]]) {
      send(bob, { t: 'heard', heard } as unknown as ClientMsg);
    }
    expect(bob.heard).toEqual({});
  });

  it('gives every hunter one, late ones too, all starting the same', () => {
    send(dan, { t: 'role', id: cat.id, role: 'hunter' });
    const eve = game.join('Eve', undefined, now);
    send(dan, { t: 'role', id: eve.id, role: 'hunter' });
    const all = view(bob).you.listen;
    expect(new Set(all).size).toBe(3);
    expect(new Set(all.map((b) => b.slice(0, 28))).size).toBe(1);
    for (const b of all) expect(b).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });
});

describe('automatic catches', () => {
  it('warn the runner, and catch them if they stay', () => {
    begin({ autoCatch: true });
    wait(GRAB_HOLD * 2);
    expect(bob.role).toBe('runner');
    now += 1000;
    go(bob, at(6));
    wait(1000);
    expect(view(bob).you.grab).toEqual({ by: ada.id, at: now + GRAB_HOLD });
    expect(events(bob)).toContainEqual({ kind: 'grabbed', by: ada.id });
    expect(events(ada)).toEqual([]);
    wait(GRAB_HOLD);
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, by: ada.id, proof: 'near' })]);
  });

  it('let a runner who gets away go', () => {
    begin({ autoCatch: true });
    now += 1000;
    go(bob, at(6));
    wait(3000);
    go(bob, at(13));
    wait(1000);
    expect(view(bob).you.grab).not.toBeNull();
    go(bob, at(30));
    wait(1000);
    expect(view(bob).you.grab).toBeNull();
    wait(GRAB_HOLD * 2);
    expect(bob.role).toBe('runner');
  });

  it('never go by vague GPS, but do go by Bluetooth', () => {
    begin({ autoCatch: true });
    now += 1000;
    go(bob, at(4), 35);
    wait(GRAB_HOLD * 3);
    expect(bob.role).toBe('runner');
    for (let i = 0; i < 7; i++) {
      hears(bob, ada, -60);
      wait(1000);
    }
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'phones' })]);
  });

  it('let a runner go who got away in time, however well they were heard a moment ago', () => {
    begin({ autoCatch: true });
    now += 1000;
    hears(bob, ada, -55);
    wait(1000);
    expect(bob.grab).not.toBeNull();
    go(bob, at(60));
    wait(1000);
    expect(bob.grab).toBeNull();
    // Also when GPS does not know, because a phone that has gone quiet is no longer right here.
    go(bob, at(12), 60);
    hears(bob, ada, -55);
    wait(GRAB_HOLD * 3);
    expect(bob.role).toBe('runner');
  });

  it('are off unless the host turns them on', () => {
    begin();
    now += 1000;
    go(bob, at(1));
    hears(bob, ada, -40);
    wait(60_000);
    expect(bob.role).toBe('runner');
  });
});

describe('NFC tags', () => {
  const key = 'k7m2qxw4';

  it('belong to whoever touches them first, and catch their wearer when a hunter does', () => {
    send(bob, { t: 'touch', key });
    expect(view(ada).players.find((p) => p.id === bob.id)!.wears).toBe(true);
    expect(() => send(ada, { t: 'touch', key })).toThrow(/Bob is already wearing/);
    begin();
    send(ada, { t: 'touch', key });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, by: ada.id, proof: 'touch' })]);
  });

  it('only work where the runner is, so that keeping the link is no use', () => {
    send(cat, { t: 'touch', key });
    begin();
    expect(() => send(ada, { t: 'touch', key })).toThrow(/somewhere else/);
    expect(() => send(ada, { t: 'touch', key: 'abcdef12' })).toThrow(/No runner wears/);
    expect(cat.role).toBe('runner');
  });

  it('do not count from a hunter who does not say where they are', () => {
    send(cat, { t: 'touch', key });
    begin();
    where.delete(ada);
    wait(32_000);
    expect(() => send(ada, { t: 'touch', key })).toThrow(/know where you are/);
    ada.fix = null;
    expect(() => send(ada, { t: 'touch', key })).toThrow(/know where you are/);
    expect(cat.role).toBe('runner');
    go(ada, at(195));
    send(ada, { t: 'touch', key });
    expect(caught()).toEqual([expect.objectContaining({ id: cat.id, proof: 'touch' })]);
  });

  it('do count when it is the runner who went quiet, as far as they can have run since', () => {
    send(bob, { t: 'touch', key });
    begin();
    where.delete(bob);
    wait(4000);
    go(ada, at(60));
    expect(() => send(ada, { t: 'touch', key })).toThrow(/somewhere else/);
    wait(16_000);
    send(ada, { t: 'touch', key });
    expect(caught()).toEqual([expect.objectContaining({ id: bob.id, proof: 'touch' })]);
  });

  it('are free again when their wearer leaves, and say when they are no use', () => {
    send(bob, { t: 'touch', key });
    send(ada, { t: 'touch', key: 'abcdef12' });
    begin({ infection: true });
    expect(() => send(ada, { t: 'touch', key: 'abcdef12' })).toThrow(/your own/);
    send(ada, { t: 'touch', key });
    expect(bob.role).toBe('hunter');
    expect(() => send(ada, { t: 'touch', key })).toThrow(/Bob is not a runner/);
    send(bob, { t: 'leave' });
    send(cat, { t: 'touch', key });
    expect(cat.wears).toBe(key);
  });

  it('cannot be taken off or changed to get away', () => {
    send(bob, { t: 'touch', key });
    begin();
    expect(() => send(bob, { t: 'touch', key: null })).toThrow(Refused);
    expect(() => send(bob, { t: 'touch', key: 'abcdef12' })).toThrow(Refused);
    send(dan, { t: 'end' });
    send(dan, { t: 'again' });
    const again = game.player(bob.id)!;
    expect(again.wears).toBe(key);
    game.handle(bob.id, { t: 'touch', key: null }, now);
    expect(game.player(bob.id)!.wears).toBeNull();
  });

  it('take no nonsense', () => {
    for (const k of ['', 'short', 'UPPERCASE', 'a'.repeat(25), 5, {}]) send(bob, { t: 'touch', key: k } as unknown as ClientMsg);
    expect(bob.wears).toBeNull();
  });
});
