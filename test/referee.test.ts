import { beforeEach, describe, expect, it } from 'vitest';
import { Game, type Player } from '../src/server/game';
import { offset } from '../src/shared/geo';
import type { ClientMsg, StateMsg } from '../src/shared/protocol';
import type { Settings } from '../src/shared/settings';

const CENTER = { lat: 51.5073, lng: -0.1657 };

let now: number;
let game: Game;
/** Rae looks after the game. Ada hunts, and Bob and Cat run. */
let rae: Player, ada: Player, bob: Player, cat: Player;

const send = (p: Player, m: ClientMsg) => game.handle(p.id, m, now);
const go = (p: Player, metres: number) => send(p, { t: 'loc', ...offset(CENTER, metres, 90), acc: 5 });
const view = (p: Player): StateMsg => game.viewFor(p, now);
const wait = (ms: number) => game.advance((now += ms));
const events = (p: Player) => game.outbox.filter((o) => o.to === p.id).map((o) => o.event);

function begin(patch: Partial<Settings> = {}) {
  send(rae, { t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
  send(rae, { t: 'settings', patch: { headStart: 0, shrinks: 0, infection: false, drops: false, ...patch } });
  for (const [p, pin] of [[rae, 'referee'], [ada, 'hunter'], [bob, 'runner'], [cat, 'runner']] as const) send(rae, { t: 'pin', id: p.id, pin });
  send(rae, { t: 'start' });
  wait(1000);
  go(ada, 0);
  go(bob, 100);
  go(cat, 200);
  game.outbox = [];
}

beforeEach(() => {
  now = 1_700_000_000_000;
  let seed = 7;
  game = new Game(Game.create('BCDFG', 'key', false, now), () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  rae = game.join('Rae', 'key', now);
  ada = game.join('Ada', undefined, now);
  bob = game.join('Bob', undefined, now);
  cat = game.join('Cat', undefined, now);
  for (const p of [rae, ada, bob, cat]) game.setOnline(p.id, true, now);
});

describe('a referee', () => {
  it('is on neither side, and sees both all the time', () => {
    begin({ compassOnly: true, huntersLive: false, runnersTogether: false });
    expect([rae.role, rae.startRole, rae.tag]).toEqual(['out', 'out', '']);
    expect(rae.powerups).toEqual({ ghost: 0, decoy: 0, scan: 0 });
    expect(Object.keys(view(rae).live).sort()).toEqual([ada.id, bob.id, cat.id].sort());
    // They change nothing about what the others know.
    expect(view(ada).live).toEqual({});
    expect(view(bob).live).toEqual({});
  });

  it('is never on the map', () => {
    begin();
    go(rae, 50);
    expect(rae.fix).toBeNull();
    for (const p of [ada, bob, cat]) expect(view(p).live[rae.id]).toBeUndefined();
  });

  it('knows the VIP, and how it goes at the objectives', () => {
    begin({ vip: true, objectives: 3 });
    expect(view(rae).game.vip).toBe(game.d.vip);
    expect(view(ada).game.vip).toBeNull();
    const [first] = game.d.objectives!.open;
    first.held = 5000;
    expect(view(rae).game.objectives!.open[0].held).toBeGreaterThan(0);
    expect(view(ada).game.objectives!.open[0].held).toBe(0);
  });

  it('is told about a battery on either side', () => {
    begin();
    send(ada, { t: 'battery', low: 9 });
    send(bob, { t: 'battery', low: 12 });
    const seen = (p: Player) => view(p).players.filter((q) => q.battery !== null).map((q) => q.name);
    expect(seen(rae)).toEqual(['Ada', 'Bob']);
    expect(seen(cat)).toEqual(['Bob']);
  });

  it('is not counted when the sides are drawn', () => {
    send(rae, { t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
    send(rae, { t: 'pin', id: rae.id, pin: 'referee' });
    send(rae, { t: 'kick', id: cat.id });
    send(rae, { t: 'kick', id: bob.id });
    expect(() => send(rae, { t: 'start' })).toThrow('You need at least 2 players besides the referee.');
    bob = game.join('Bob', undefined, now);
    send(rae, { t: 'start' });
    expect([ada.role, bob.role].sort()).toEqual(['hunter', 'runner']);
    expect(rae.role).toBe('out');
  });

  it('is in no team, and a team of referees has nobody in it', () => {
    send(rae, { t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
    send(rae, { t: 'settings', patch: { teams: 2 } });
    for (const [p, team] of [[rae, 0], [ada, 1], [bob, 1], [cat, 1]] as const) send(rae, { t: 'team', id: p.id, team });
    send(rae, { t: 'pin', id: rae.id, pin: 'referee' });
    send(rae, { t: 'hunting', team: 0 });
    expect(() => send(rae, { t: 'start' })).toThrow('Nobody is in');
    send(rae, { t: 'hunting', team: 1 });
    expect(() => send(rae, { t: 'start' })).toThrow('Everyone is in');
    send(rae, { t: 'shuffle' });
    expect([ada, bob, cat].map((p) => p.team).sort()).not.toEqual([1, 1, 1]);
    send(rae, { t: 'start' });
    expect(rae.role).toBe('out');
    expect(view(ada).players.map((p) => p.team === null)).toEqual([true, false, false, false]);
  });

  it('talks to everyone without asking, and hears no side', () => {
    begin();
    game.d.hostId = ada.id;
    send(rae, { t: 'text', to: 'all', text: 'Mind the road' });
    expect(game.linesFor(bob).map((l) => l.text)).toEqual(['Mind the road']);
    send(rae, { t: 'ask', on: true });
    expect(game.d.floor.asking).toEqual([]);
    now += 5000;
    expect(() => send(bob, { t: 'text', to: 'all', text: 'Me too' })).toThrow('Ask the host first');
    send(bob, { t: 'text', to: 'team', text: 'By the lake' });
    expect(game.linesFor(cat).map((l) => l.text)).toContain('By the lake');
    expect(game.linesFor(rae).map((l) => l.text)).not.toContain('By the lake');
    expect(() => send(rae, { t: 'text', to: 'team', text: 'To nobody' })).toThrow('on no side');
    const late = game.join('Late', undefined, now);
    expect(game.reaches(rae, 'team', late)).toBe(false);
    expect(game.reaches(late, 'team', rae)).toBe(false);
  });

  it('decides when a catch is in doubt, before the host does', () => {
    begin();
    game.d.hostId = cat.id;
    wait(1000);
    go(bob, 25);
    send(ada, { t: 'claim', id: bob.id });
    send(bob, { t: 'answer', by: ada.id, yes: false });
    expect(game.d.claims[0].judge).toBe(rae.id);
    send(rae, { t: 'judge', by: ada.id, id: bob.id, yes: true });
    expect(bob.role).toBe('out');
  });

  it('can become the host during a game, which a latecomer cannot', () => {
    begin();
    const late = game.join('Late', undefined, now);
    game.setOnline(late.id, true, now);
    game.d.hostId = ada.id;
    for (const p of [bob, cat]) game.setOnline(p.id, false, now);
    send(ada, { t: 'leave' });
    expect(game.d.hostId).not.toBe(late.id);
  });

  it('plays after all once the host gives them a side, and knows no more than others then', () => {
    begin();
    send(rae, { t: 'role', id: rae.id, role: 'runner' });
    expect([rae.role, rae.startRole]).toEqual(['runner', 'runner']);
    expect(rae.tag).toMatch(/^\d{4}$/);
    send(rae, { t: 'role', id: rae.id, role: 'hunter' });
    expect(Object.keys(view(rae).live)).toEqual([ada.id]);
  });

  it('stops the game and starts it again without being the host, which nobody else can', () => {
    begin();
    game.d.hostId = ada.id;
    expect(() => send(bob, { t: 'pause' })).toThrow();
    send(rae, { t: 'pause' });
    expect(game.d.pause?.by).toBe(rae.id);
    expect(() => send(bob, { t: 'carryOn' })).toThrow();
    send(rae, { t: 'carryOn' });
    expect(game.d.pause).toBeNull();
    // The rest stays with the host.
    expect(() => send(rae, { t: 'end' })).toThrow();
    expect(() => send(rae, { t: 'role', id: bob.id, role: 'out' })).toThrow();
  });

  it('is still one after sleeping through the end of a round', () => {
    begin();
    game.d.hostId = ada.id;
    const { token } = rae;
    game.setOnline(rae.id, false, now);
    send(ada, { t: 'end' });
    send(ada, { t: 'again' });
    expect(game.player(rae.id)).toBeUndefined();
    expect(game.comeBack(token, now)!.pin).toBe('referee');
  });

  it('stays one in the next round, and earns nothing', () => {
    begin();
    send(rae, { t: 'end' });
    expect(events(rae).some((e) => e.kind === 'ended')).toBe(true);
    expect(game.insider(rae)).toBe(true);
    expect(rae.points).toBe(0);
    send(rae, { t: 'again' });
    const again = game.player(rae.id)!;
    expect(again.pin).toBe('referee');
    send(again, { t: 'start' });
    expect(again.role).toBe('out');
  });

  it('is not somebody who came late, whatever they were before', () => {
    begin();
    const late = game.join('Late', undefined, now);
    expect(game.insider(late)).toBe(false);
    expect(view(late).live).toEqual({});
    expect(view(late).game.vip).toBeNull();
    // And nobody becomes one while the game is on.
    expect(() => send(rae, { t: 'pin', id: late.id, pin: 'referee' })).toThrow();
    expect(game.insider(late)).toBe(false);
  });

  it('is no part of practice', () => {
    const alone = new Game(Game.create('BCDFG', 'key', true, now), Math.random);
    const me = alone.join('Me', 'key', now);
    alone.handle(me.id, { t: 'pin', id: me.id, pin: 'referee' }, now);
    expect(me.pin).toBe('auto');
  });
});
