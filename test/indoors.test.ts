import { beforeEach, describe, expect, it } from 'vitest';
import { Game, type Player, Refused } from '../src/server/game';
import { type ClientMsg, type GameEvent, POINTS, RESCUE_HOLD, SWAP_SAFE, type StateMsg, TAG_SAFE, TRY_EVERY } from '../src/shared/protocol';
import { DEFAULTS, INDOORS, type Settings, huntersFor, mergeSettings, rescueOn } from '../src/shared/settings';

const CENTER = { lat: 51.5073, lng: -0.1657 };
const ZONE = { type: 'circle', center: CENTER, radius: 300 } as const;

let now: number;
let game: Game;
let ann: Player, bea: Player, cal: Player, dot: Player;
let people: Player[];

const send = (p: Player, m: ClientMsg) => game.handle(p.id, m, now);
const wait = (seconds: number) => {
  for (let i = 0; i < seconds; i++) game.advance((now += 1000));
};
const view = (p: Player): StateMsg => game.viewFor(p, now);
const heard = <K extends GameEvent['kind']>(p: Player, kind: K) =>
  game.outbox.filter((o) => o.to === p.id).map((o) => o.event).filter((e): e is Extract<GameEvent, { kind: K }> => e.kind === kind);
const tag = (hunter: Player, runner: Player) => send(hunter, { t: 'catch', tag: runner.tag });
const settle = (patch: Partial<Settings>) => send(ann, { t: 'settings', patch });
const kinds = () => game.log().map((e) => e.kind);

/** Ann hosts and hunts, unless it is sardines: then Ann hides. */
function begin(patch: Partial<Settings> = {}) {
  settle({ indoors: true, ...patch });
  settle({ headStart: 0, ...patch });
  if (!game.d.settings.teams) for (const p of people) send(ann, { t: 'pin', id: p.id, pin: (p === ann) === (patch.play === 'sardines') ? 'runner' : 'hunter' });
  send(ann, { t: 'start' });
  wait(1);
  game.outbox = [];
}

beforeEach(() => {
  now = 1_700_000_000_000;
  let seed = 11;
  game = new Game(Game.create('BCDFG', 'key', false, now), () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  people = ['Ann', 'Bea', 'Cal', 'Dot'].map((name, i) => game.join(name, i ? undefined : 'key', now));
  for (const p of people) game.setOnline(p.id, true, now);
  [ann, bea, cal, dot] = people;
});

describe('the settings', () => {
  it('start each way to play from what suits it, and the host goes on from there', () => {
    const hide = mergeSettings(DEFAULTS, { indoors: true });
    expect(hide).toMatchObject({ indoors: true, play: 'hide', ...INDOORS.hide, shrinks: 0, drops: false, objectives: 0 });
    const tag = mergeSettings(hide, { play: 'tag', duration: 7 });
    expect(tag).toMatchObject({ play: 'tag', ...INDOORS.tag, duration: 7 });
    expect(mergeSettings(tag, { swap: 3 })).toMatchObject({ play: 'tag', swap: 3, duration: 7 });
  });

  it('leave out whatever needs a map', () => {
    const s = mergeSettings(DEFAULTS, { indoors: true, objectives: 5, drops: true, compassOnly: true, autoCatch: true, shrinks: 4, rescue: true });
    expect(s).toMatchObject({ objectives: 0, drops: false, compassOnly: false, autoCatch: false, shrinks: 0, rescue: false });
    expect(mergeSettings(s, { drops: true, play: 'moon' })).toEqual(s);
  });

  it('only let people be set free in freeze tag, and only make teams where sides last', () => {
    const freeze = mergeSettings(DEFAULTS, { indoors: true, play: 'freeze', teams: 2, infection: true });
    expect(rescueOn(freeze)).toBe(true);
    expect(freeze.teams).toBe(2);
    expect(mergeSettings(freeze, { play: 'tag' })).toMatchObject({ teams: 0, rescue: false, vip: false });
    expect(mergeSettings(freeze, { play: 'sardines', swap: 9 }).swap).toBe(0);
  });

  it('go back to what a game outside starts from, with what the host asks for on top', () => {
    const back = mergeSettings(mergeSettings(DEFAULTS, { indoors: true, play: 'tag', hunters: 2 }), { indoors: false, duration: 45 });
    expect(back).toEqual({ ...DEFAULTS, hunters: 2, duration: 45 });
    // Nobody plays tag without a house round it.
    expect(mergeSettings(DEFAULTS, { play: 'tag' })).toEqual(DEFAULTS);
  });

  it('never end up in practice, because nobody finds a bot in a house', () => {
    const practice = new Game(Game.create('BCDFG', 'key', true, now));
    const me = practice.join('Ann', 'key', now);
    practice.handle(me.id, { t: 'settings', patch: { indoors: true } }, now);
    expect(practice.d.settings).toMatchObject({ indoors: false, play: 'hide' });
  });
});

describe('a game without a map', () => {
  it('starts without a zone, and nobody has a place in it', () => {
    expect(game.startBlocker(now)).toBe('Set the zone first.');
    send(ann, { t: 'zone', zone: ZONE });
    settle({ indoors: true });
    expect(game.startBlocker(now)).toBeNull();
    expect(view(bea).game.zone).toBeNull();
    begin();
    send(bea, { t: 'loc', ...CENTER, acc: 5 });
    wait(90);
    expect(view(ann)).toMatchObject({ game: { phase: 'active', zone: null, live: null, drop: null, objectives: null }, live: {}, pings: {} });
    expect(view(ann).players.some((p) => p.lost)).toBe(false);
    expect(game.fillIn(bea.id, [[now, 51.5, -0.1]], now)).toBe(0);
    expect(game.tracks).toEqual([]);
    send(ann, { t: 'end' });
    send(ann, { t: 'again' });
    // The zone is still there for when it stops raining.
    send(ann, { t: 'settings', patch: { indoors: false } });
    expect(view(game.player(bea.id)!).game.zone).toEqual(ZONE);
  });

  it('makes the phones of free runners squeak at each ping', () => {
    begin({ infection: false });
    tag(ann, dot);
    send(bea, { t: 'ghost' });
    wait(60);
    expect(heard(ann, 'squeak')).toEqual([{ kind: 'squeak', loud: false }]);
    expect(heard(bea, 'squeak')).toEqual([{ kind: 'squeak', loud: false }]);
    expect(heard(bea, 'ghosted')).toHaveLength(1);
    expect(heard(cal, 'squeak')).toEqual([{ kind: 'squeak', loud: true }]);
    expect(heard(dot, 'squeak')).toEqual([{ kind: 'squeak', loud: false }]);
    expect(heard(cal, 'pinged')).toEqual([]);
    wait(60);
    expect(heard(bea, 'squeak').at(-1)).toEqual({ kind: 'squeak', loud: true });
  });

  it('squeaks for a scan too, and has no decoys', () => {
    begin();
    expect(view(bea).you.powerups).toEqual({ ghost: 1, decoy: 0, scan: 0 });
    send(bea, { t: 'decoy', at: CENTER });
    expect(view(bea).you.armed).toBeNull();
    send(ann, { t: 'scan' });
    expect(heard(bea, 'squeak')).toEqual([{ kind: 'squeak', loud: true }]);
  });

  it('asks who it was when more than one could have', () => {
    begin({ infection: true });
    send(dot, { t: 'caught' });
    expect(dot).toMatchObject({ role: 'hunter', caughtBy: ann.id });
    expect(() => send(cal, { t: 'caught' })).toThrow('Say who caught you.');
    expect(() => send(cal, { t: 'caught', by: bea.id })).toThrow(Refused);
    send(cal, { t: 'caught', by: dot.id });
    expect(cal.caughtBy).toBe(dot.id);
  });

  it('believes the runner, or the phones, and nobody else', () => {
    begin();
    expect(() => send(ann, { t: 'catch' })).toThrow('Type the 4 digits on their screen.');
    send(ann, { t: 'claim', id: bea.id });
    expect(view(bea).game.claims).toMatchObject([{ by: ann.id, metres: null }]);
    send(bea, { t: 'answer', by: ann.id, yes: true });
    expect(bea).toMatchObject({ role: 'hunter', caughtProof: 'yes' });
    send(cal, { t: 'heard', heard: [[ann.beacon, -60]] });
    send(ann, { t: 'claim', id: cal.id });
    expect(cal.caughtProof).toBe('phones');
  });
});

describe('hot and cold', () => {
  it('needs a phone on each side that can tell', () => {
    begin();
    wait(1);
    expect(view(ann).you.warmth).toBeNull();
    send(ann, { t: 'witness', on: true });
    wait(1);
    expect(view(ann).you.warmth).toBeNull();
    send(bea, { t: 'witness', on: true });
    wait(1);
    expect([ann, bea, cal].map((p) => view(p).you.warmth)).toEqual(['cold', 'cold', null]);
  });

  it('goes by what was heard last, and cools down again', () => {
    begin();
    for (const p of [ann, bea, cal]) send(p, { t: 'witness', on: true });
    send(bea, { t: 'heard', heard: [[ann.beacon, -79]] });
    game.fresh.clear();
    wait(1);
    expect([ann, bea, cal].map((p) => view(p).you.warmth)).toEqual(['warm', 'warm', 'cold']);
    expect(game.fresh.has(ann.id)).toBe(true);
    send(cal, { t: 'heard', heard: [[ann.beacon, -50]] });
    wait(1);
    expect([ann, bea, cal].map((p) => view(p).you.warmth)).toEqual(['hot', 'warm', 'hot']);
    wait(12);
    expect([ann, bea, cal].map((p) => view(p).you.warmth)).toEqual(['cold', 'cold', 'cold']);
    // Nobody is told which of them it was.
    expect(JSON.stringify(view(ann).you)).not.toContain(cal.id);
  });

  it('is not for games outside, which have better ways', () => {
    send(ann, { t: 'zone', zone: ZONE });
    for (const p of people) send(p, { t: 'witness', on: true });
    settle({ headStart: 0 });
    send(ann, { t: 'start' });
    wait(3);
    expect(people.map((p) => view(p).you.warmth)).toEqual([null, null, null, null]);
  });
});

describe('sides that change when nobody is caught', () => {
  it('swaps a hunter and a runner, who gets time to hide', () => {
    begin({ swap: 2, infection: false, duration: 10 });
    const due = view(ann).game.swapAt;
    expect(due - now).toBe(119_000);
    wait(118);
    expect(ann.role).toBe('hunter');
    wait(1);
    expect(ann).toMatchObject({ role: 'runner', startRole: 'runner', caughtAt: null, safeUntil: now + SWAP_SAFE });
    expect(ann.tag).toMatch(/^\d{4}$/);
    const next = people.find((p) => p.role === 'hunter')!;
    expect(people.filter((p) => p.role === 'hunter')).toHaveLength(1);
    expect(heard(cal, 'swapped')).toEqual([{ kind: 'swapped', hunter: next.id, runner: ann.id }]);
    // Nobody squeaks while they look for a place.
    expect(heard(ann, 'squeak')).toHaveLength(1);
    expect(view(ann).game).toMatchObject({ swapAt: now + 120_000, nextPing: now + 60_000 });
    expect(() => tag(next, ann)).toThrow('is safe for a moment');
    wait(30);
    tag(next, ann);
    expect(ann.role).toBe('out');
    expect(game.turns()).toMatchObject([{ id: next.id, role: 'hunter' }, { id: ann.id, role: 'runner' }]);
  });

  it('starts again at each catch, and never comes in the last moments', () => {
    begin({ swap: 3, infection: false, duration: 5 });
    wait(60);
    tag(ann, bea);
    expect(view(ann).game.swapAt).toBe(now + 180_000);
    wait(80);
    tag(ann, cal);
    expect(view(ann).game.swapAt).toBe(0);
    wait(200);
    expect(game.d.phase).toBe('ended');
    expect(kinds()).not.toContain('swapped');
  });

  it('waits for somebody who still has to say whether they were caught, and for the clock', () => {
    begin({ swap: 1 });
    wait(45);
    send(ann, { t: 'pause' });
    now += 300_000;
    game.advance(now);
    send(ann, { t: 'carryOn' });
    wait(10);
    send(ann, { t: 'claim', id: bea.id });
    wait(10);
    expect(ann.role).toBe('hunter');
    send(bea, { t: 'answer', by: ann.id, yes: false });
    wait(70);
    expect(ann.role).toBe('runner');
  });

  it('takes the hunter who has gone without the longest, and never the VIP', () => {
    begin({ swap: 2, infection: false, vip: true });
    send(ann, { t: 'role', id: dot.id, role: 'hunter' });
    wait(30);
    const vip = game.d.vip;
    tag(ann, [bea, cal].find((p) => p.id !== vip)!);
    wait(120);
    // Only the VIP is free, and the hunters must not learn who that is.
    expect(kinds()).not.toContain('swapped');
    expect(game.running).toBe(true);
  });

  it('works outside as well', () => {
    send(ann, { t: 'zone', zone: ZONE });
    settle({ headStart: 0, swap: 1, hunters: 1 });
    send(ann, { t: 'start' });
    wait(1);
    const hunter = people.find((p) => p.role === 'hunter')!;
    people.forEach((p) => send(p, { t: 'loc', ...CENTER, acc: 5 }));
    wait(60);
    expect(hunter.role).toBe('runner');
    // Fresh power-ups for the new side, and the old ones kept for going back.
    expect(hunter.powerups).toEqual({ ghost: 1, decoy: 1, scan: 0 });
    expect(hunter.spare).toEqual({ ghost: 0, decoy: 0, scan: 1 });
  });

  it('counts for both as having hunted', () => {
    begin({ swap: 1, infection: false });
    wait(61);
    const next = people.find((p) => p.role === 'hunter')!;
    send(ann, { t: 'end' });
    send(ann, { t: 'again' });
    expect(game.d.players.filter((p) => p.hunts).map((p) => p.id).sort()).toEqual([ann.id, next.id].sort());
  });

  it('lets the next team hunt, with everyone in it', () => {
    settle({ teams: 2 });
    // Blue is Ann and Cal, Green is Bea and Dot.
    begin({ teams: 2, play: 'freeze', swap: 2 });
    wait(5);
    tag(ann, bea);
    expect(bea.wait).not.toBeNull();
    wait(120);
    expect(people.map((p) => p.role)).toEqual(['runner', 'hunter', 'runner', 'hunter']);
    expect(heard(cal, 'sides')).toEqual([{ kind: 'sides', team: 1 }]);
    expect(view(ann).game.teams).toMatchObject({ hunting: 1 });
    expect(bea).toMatchObject({ wait: null, caughtAt: null });
    wait(30);
    send(ann, { t: 'end' });
    expect(game.d.teams.map((t) => t.hunts).slice(0, 2)).toEqual([1, 1]);
    expect(game.d.teams[0].points).toBe(2 * POINTS.away + POINTS.catch);
  });
});

describe('tag', () => {
  it('makes whoever is caught it, and lets the other one run', () => {
    begin({ play: 'tag' });
    wait(10);
    tag(ann, bea);
    expect(bea).toMatchObject({ role: 'hunter', caughtAt: null });
    expect(ann).toMatchObject({ role: 'runner', safeUntil: now + TAG_SAFE });
    expect(heard(cal, 'it')).toEqual([{ kind: 'it', id: bea.id, by: ann.id }]);
    expect(heard(cal, 'caught')).toEqual([]);
    expect(() => tag(bea, ann)).toThrow('is safe for a moment');
    expect(view(cal).players.find((p) => p.id === ann.id)!.it).toEqual({ time: 10_000, since: null });
    expect(view(cal).players.find((p) => p.id === bea.id)!.it).toEqual({ time: 0, since: now });
  });

  it('is won by whoever was it for the shortest time', () => {
    begin({ play: 'tag', duration: 5, swap: 0 });
    wait(20);
    tag(ann, bea);
    wait(50);
    tag(bea, cal);
    wait(15);
    tag(cal, dot);
    wait(400);
    expect(game.d).toMatchObject({ phase: 'ended', winner: 'runners', winners: [cal.id] });
    expect(people.map((p) => Math.round(p.it!.time / 1000))).toEqual([20, 50, 15, 214]);
    expect(people.map((p) => p.points)).toEqual([0, 0, POINTS.away, 0]);
  });

  it('does not count a pause, whoever leaves during it', () => {
    begin({ play: 'tag' });
    wait(10);
    send(ann, { t: 'pause' });
    now += 60_000;
    game.advance(now);
    game.leave(ann.id, now);
    now += 60_000;
    send(game.player(game.d.hostId)!, { t: 'carryOn' });
    wait(5);
    expect(ann.it).toEqual({ time: 10_000, since: null });
    const it = people.find((p) => p.role === 'hunter')!;
    expect(it.it!.time + now - it.it!.since!).toBe(5000);
  });

  it('finds someone else when the one who is it goes home, and ends when one is left', () => {
    begin({ play: 'tag' });
    wait(3);
    game.leave(ann.id, now);
    const it = people.find((p) => p.role === 'hunter')!;
    expect(heard(people.find((p) => p !== ann && p !== it)!, 'it')).toEqual([{ kind: 'it', id: it.id, by: null }]);
    const rest = people.filter((p) => p !== ann && p !== it);
    for (const p of rest) game.leave(p.id, now);
    expect(game.d).toMatchObject({ phase: 'ended', winners: [it.id] });
  });

  it('gives somebody a run when everyone left is it', () => {
    begin({ play: 'tag' });
    send(ann, { t: 'role', id: bea.id, role: 'hunter' });
    send(ann, { t: 'role', id: cal.id, role: 'hunter' });
    wait(2);
    game.leave(dot.id, now);
    expect(people.filter((p) => p.role === 'runner')).toHaveLength(1);
    expect(game.running).toBe(true);
  });

  it('gives latecomers a side, but no easy win', () => {
    begin({ play: 'tag', duration: 5 });
    const eve = game.join('Eve', undefined, now);
    send(ann, { t: 'role', id: eve.id, role: 'runner' });
    wait(5);
    for (const p of [bea, cal, dot]) {
      const it = people.find((q) => q.role === 'hunter')!;
      tag(it, p);
      wait(12);
    }
    wait(400);
    expect(eve.it).toEqual({ time: 0, since: null });
    expect(game.d.winners).not.toContain(eve.id);
  });

  it('begins with somebody else next time, whoever was it in between', () => {
    begin({ play: 'tag' });
    tag(ann, bea);
    send(ann, { t: 'end' });
    send(ann, { t: 'again' });
    expect(game.d.players.map((p) => p.hunts)).toEqual([1, 0, 0, 0]);
  });
});

describe('freeze tag', () => {
  it('freezes whoever is caught until a friend types their code', () => {
    begin({ play: 'freeze' });
    const old = bea.tag;
    tag(ann, bea);
    expect(bea).toMatchObject({ role: 'out', wait: { spot: null } });
    expect(bea.tag).toMatch(/^\d{4}$/);
    expect(view(bea).you.tag).toBe(bea.tag);
    expect(view(cal).game.waiting).toEqual([]);
    expect(view(cal).players.find((p) => p.id === bea.id)!.waiting).toBe(true);
    if (old !== bea.tag) expect(() => send(cal, { t: 'free', tag: old })).toThrow('No frozen friend has that code.');
    // It is no use to a hunter.
    send(ann, { t: 'free', tag: bea.tag });
    expect(() => tag(ann, bea)).toThrow('No runner has that tag code.');
    send(cal, { t: 'free', tag: bea.tag });
    expect(bea).toMatchObject({ role: 'runner', wait: null, caughtAt: null });
    expect(heard(ann, 'freed')).toEqual([{ kind: 'freed', id: bea.id, by: null }]);
    expect(cal.rescues).toBe(1);
  });

  it('does not let two friends free each other for ever, or anyone guess', () => {
    begin({ play: 'freeze' });
    tag(ann, bea);
    send(cal, { t: 'free', tag: bea.tag });
    tag(ann, dot);
    expect(() => send(bea, { t: 'free', tag: dot.tag })).toThrow('You were only just set free yourself');
    for (let i = 0; i < 5; i++) expect(() => send(cal, { t: 'free', tag: 'nope' })).toThrow();
    expect(() => send(cal, { t: 'free', tag: dot.tag })).toThrow('Too many tries');
  });

  it('frees them by holding two phones together in the apps', () => {
    begin({ play: 'freeze' });
    expect(view(cal).you.listen).toEqual([ann.beacon]);
    tag(ann, bea);
    expect(view(bea).you).toMatchObject({ beacon: bea.beacon, listen: [] });
    expect(view(cal).you.listen).toEqual([ann.beacon, bea.beacon]);
    send(cal, { t: 'heard', heard: [[bea.beacon, -55]] });
    wait(1);
    expect(view(cal).you.thaw).toEqual({ id: bea.id, held: 0 });
    expect(view(ann).you.thaw).toBeNull();
    for (let i = 0; i < RESCUE_HOLD / 1000; i++) {
      expect(bea.role).toBe('out');
      send(cal, { t: 'heard', heard: [[bea.beacon, -55]] });
      wait(1);
    }
    expect(bea.role).toBe('runner');
    expect(cal.rescues).toBe(1);
    // A hunter beside them does nothing.
    tag(ann, dot);
    expect(view(ann).you.listen).toEqual([]);
  });

  it('stops freeing them when the friend walks off', () => {
    begin({ play: 'freeze' });
    tag(ann, bea);
    send(cal, { t: 'heard', heard: [[bea.beacon, -55]] });
    wait(3);
    expect(view(bea).you.thaw).toMatchObject({ id: bea.id });
    wait(8);
    expect(view(bea).you.thaw).toBeNull();
    expect(bea.role).toBe('out');
  });

  it('is over when everyone is frozen', () => {
    begin({ play: 'freeze' });
    for (const p of [bea, cal, dot]) tag(ann, p);
    expect(game.d).toMatchObject({ phase: 'ended', winner: 'hunters', winners: null });
    expect(people.map((p) => p.tag)).toEqual(['', '', '', '']);
  });
});

describe('sardines', () => {
  it('has one who hides, and everyone else looks', () => {
    settle({ indoors: true, play: 'sardines' });
    expect(huntersFor(game.d.settings, 4)).toBe(3);
    game.leave(dot.id, now);
    expect(game.startBlocker(now)).toBeNull();
    game.leave(cal.id, now);
    expect(game.startBlocker(now)).toBe('You need at least 3 players.');
  });

  it('squeezes in whoever finds them, and the last one looking loses', () => {
    begin({ play: 'sardines' });
    expect(people.map((p) => p.role)).toEqual(['runner', 'hunter', 'hunter', 'hunter']);
    tag(cal, ann);
    expect(cal).toMatchObject({ role: 'runner', catches: 1 });
    expect(heard(bea, 'spotted')).toEqual([{ kind: 'spotted', id: cal.id, by: ann.id, left: 2 }]);
    // Any of those who hide will do.
    tag(bea, cal);
    expect(game.d).toMatchObject({ phase: 'ended', winner: 'runners' });
    expect(game.d.winners).toEqual([ann.id, bea.id, cal.id]);
    expect(people.map((p) => p.points)).toEqual([0, POINTS.catch, POINTS.catch, 0]);
  });

  it('is won by the first one if time runs out', () => {
    begin({ play: 'sardines', duration: 5 });
    tag(cal, ann);
    wait(400);
    expect(game.d).toMatchObject({ phase: 'ended', winners: [ann.id] });
    expect(people.map((p) => p.points)).toEqual([POINTS.away, 0, POINTS.catch, 0]);
  });

  it('is over when nobody hides any more', () => {
    begin({ play: 'sardines' });
    game.leave(ann.id, now);
    expect(game.d).toMatchObject({ phase: 'ended', winner: 'hunters', winners: [] });
  });

  it('gives everyone a turn at hiding', () => {
    settle({ indoors: true, play: 'sardines' });
    const hid: string[] = [];
    for (let i = 0; i < 4; i++) {
      send(game.player(ann.id)!, { t: 'start' });
      hid.push(game.d.players.find((p) => p.role === 'runner')!.name);
      send(game.player(ann.id)!, { t: 'end' });
      send(game.player(ann.id)!, { t: 'again' });
    }
    expect(hid.sort()).toEqual(['Ann', 'Bea', 'Cal', 'Dot']);
  });
});

it('gives every phone a noise of its own, which everybody is told', () => {
  const noises = () => view(ann).players.map((p) => p.noise);
  expect(noises()).toEqual([undefined, undefined, undefined, undefined]);
  send(bea, { t: 'noise', noise: 'quack' });
  send(cal, { t: 'noise', noise: 'meow' });
  expect(noises()).toEqual([undefined, 'quack', 'meow', undefined]);
  for (const noise of ['siren', '', 7, null, {}]) send(bea, { t: 'noise', noise } as unknown as ClientMsg);
  send(cal, { t: 'noise', noise: 'squeak' });
  expect(noises()).toEqual([undefined, 'quack', undefined, undefined]);
  begin();
  expect(() => send(bea, { t: 'noise', noise: 'robot' })).toThrow(Refused);
  send(ann, { t: 'end' });
  send(ann, { t: 'again' });
  expect(noises()).toEqual([undefined, 'quack', undefined, undefined]);
});

it('lets the host hear every phone in turn before they start, one round at a time', () => {
  send(ann, { t: 'try' });
  expect(heard(bea, 'try')).toEqual([]);
  settle({ indoors: true });
  game.setOnline(dot.id, false, now);
  send(ann, { t: 'pin', id: cal.id, pin: 'referee' });
  expect(() => send(bea, { t: 'try' })).toThrow(Refused);
  send(ann, { t: 'try' });
  now += TRY_EVERY;
  send(ann, { t: 'try' });
  for (const p of [ann, bea, cal]) expect(heard(p, 'try')).toEqual([{ kind: 'try', order: [ann.id, bea.id] }]);
  now += TRY_EVERY;
  send(ann, { t: 'try' });
  expect(heard(bea, 'try')).toHaveLength(2);
  game.setOnline(dot.id, true, now);
  begin();
  expect(() => send(ann, { t: 'try' })).toThrow(Refused);
});

it('says before a game whose phone nobody would hear', () => {
  const mute = () => view(ann).players.map((p) => !!p.mute);
  send(bea, { t: 'mute', on: true });
  expect(mute()).toEqual([false, true, false, false]);
  begin();
  expect(mute()).toEqual([false, false, false, false]);
  send(ann, { t: 'end' });
  send(ann, { t: 'again' });
  expect(mute()).toEqual([false, true, false, false]);
  send(bea, { t: 'mute', on: 'x' } as unknown as ClientMsg);
  expect(mute()).toEqual([false, false, false, false]);
});

it('carries on with a game that an older version saved', () => {
  send(ann, { t: 'zone', zone: ZONE });
  send(ann, { t: 'start' });
  wait(130);
  const old = JSON.parse(JSON.stringify(game.d));
  for (const key of ['swapAt', 'winners', 'turns']) delete old[key];
  for (const key of ['indoors', 'play', 'swap']) delete old.settings[key];
  for (const p of old.players) for (const key of ['hunted', 'idle', 'spare', 'it', 'latecomer', 'warmth', 'thaw']) delete p[key];
  game = new Game(old);
  wait(60);
  const hunter = game.d.players.find((p) => p.role === 'hunter')!;
  expect(hunter.hunted).toBe(true);
  expect(game.viewFor(hunter, now).game).toMatchObject({ swapAt: 0, winners: null, settings: { indoors: false, play: 'hide', swap: 0 } });
  expect(game.viewFor(hunter, now).you).toMatchObject({ warmth: null, thaw: null });
});
