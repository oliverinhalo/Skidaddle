import { beforeEach, describe, expect, it } from 'vitest';
import { Game, type GameData, type Player, Refused } from '../src/server/game';
import { type LatLng, distance, offset } from '../src/shared/geo';
import { type ClientMsg, type GameEvent, LAST_TEAM, POINTS, type StateMsg } from '../src/shared/protocol';
import { DEFAULTS, type Settings, infectionOn, mergeSettings, rescueOn } from '../src/shared/settings';

const CENTER = { lat: 51.5073, lng: -0.1657 };
const at = (metres: number, bearing = 90) => offset(CENTER, metres, bearing);
const [BLUE, GREEN, YELLOW] = [0, 1, 2];

let now: number;
let game: Game;
let people: Player[];
let ann: Player, bea: Player, cal: Player, dot: Player, eli: Player, fay: Player;

const send = (p: Player, m: ClientMsg) => game.handle(p.id, m, now);
const go = (p: Player, to: LatLng) => send(p, { t: 'loc', ...to, acc: 5 });
const wait = (seconds: number) => {
  for (let i = 0; i < seconds; i++) game.advance((now += 1000));
};
const view = (p: Player): StateMsg => game.viewFor(p, now);
const events = (p: Player) => game.outbox.filter((o) => o.to === p.id).map((o) => o.event);
const heard = <K extends GameEvent['kind']>(p: Player, kind: K) => events(p).filter((e): e is Extract<GameEvent, { kind: K }> => e.kind === kind);
const teams = () => people.map((p) => p.team);
const score = () => view(ann).game.teams!.list.map((t) => t.points);
/** The round after makes new objects of everybody. */
const again = () => {
  send(ann, { t: 'again' });
  people = people.map((p) => game.player(p.id)!);
  [ann, bea, cal, dot, eli, fay] = people;
};
const tag = (hunter: Player, runner: Player) => send(hunter, { t: 'catch', tag: runner.tag });

/** Blue is Ann and Dot, Green is Bea and Eli, and Yellow is Cal and Fay. Ann hosts. */
function begin(patch: Partial<Settings> = {}) {
  send(ann, { t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
  send(ann, { t: 'settings', patch: { duration: 10, headStart: 0, pingEvery: 600, shrinks: 0, drops: false, ...patch } });
  send(ann, { t: 'start' });
  wait(1);
  people.forEach((p, i) => go(p, at(i * 60)));
  game.outbox = [];
}

beforeEach(() => {
  now = 1_700_000_000_000;
  let seed = 11;
  game = new Game(Game.create('BCDFG', 'key', false, now), () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  people = ['Ann', 'Bea', 'Cal', 'Dot', 'Eli', 'Fay'].map((name, i) => game.join(name, i ? undefined : 'key', now));
  [ann, bea, cal, dot, eli, fay] = people;
  send(ann, { t: 'settings', patch: { teams: 3 } });
});

describe('making teams', () => {
  it('puts everyone in one, as level as can be, and so for whoever comes later', () => {
    expect(teams()).toEqual([BLUE, GREEN, YELLOW, BLUE, GREEN, YELLOW]);
    expect(game.join('Gus', undefined, now).team).toBe(BLUE);
    expect(view(ann).game.teams).toEqual({
      list: ['Blue', 'Green', 'Yellow'].map((name) => ({ name, points: 0, hunts: 0 })), hunting: BLUE, next: BLUE,
    });
    send(ann, { t: 'settings', patch: { teams: 0 } });
    expect(view(ann).game.teams).toBeNull();
    expect(view(ann).players.every((p) => p.team === null)).toBe(true);
  });

  it('moves as few as it can when there are more or fewer of them', () => {
    send(ann, { t: 'settings', patch: { teams: 2 } });
    expect(teams().filter((t) => t === BLUE)).toHaveLength(3);
    expect([ann.team, dot.team, bea.team, eli.team]).toEqual([BLUE, BLUE, GREEN, GREEN]);
    send(ann, { t: 'settings', patch: { teams: 6 } });
    expect([...teams()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // One team is no game.
    expect(mergeSettings(DEFAULTS, { teams: 1 }).teams).toBe(0);
    expect(mergeSettings(DEFAULTS, { teams: 99 }).teams).toBe(6);
  });

  it('lets people pick their own, and only the host pick for others', () => {
    send(bea, { t: 'team', id: bea.id, team: YELLOW });
    expect(bea.team).toBe(YELLOW);
    expect(() => send(bea, { t: 'team', id: cal.id, team: BLUE })).toThrow(Refused);
    send(ann, { t: 'team', id: cal.id, team: BLUE });
    expect(cal.team).toBe(BLUE);
    for (const team of [3, -1, 1.5, '1', null]) send(bea, { t: 'team', id: bea.id, team } as unknown as ClientMsg);
    expect(bea.team).toBe(YELLOW);
    for (const m of [{ t: 'shuffle' }, { t: 'hunting', team: GREEN }] as ClientMsg[]) expect(() => send(bea, m)).toThrow(Refused);
    begin();
    expect(() => send(bea, { t: 'team', id: bea.id, team: GREEN })).toThrow(Refused);
  });

  it('shuffles into teams that are level', () => {
    for (const p of people) send(ann, { t: 'team', id: p.id, team: BLUE });
    send(ann, { t: 'shuffle' });
    expect([...teams()].sort()).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('can be given a name by those in them, each its own', () => {
    send(bea, { t: 'teamName', team: GREEN, name: '  The   Badgers ' });
    expect(view(cal).game.teams!.list[GREEN].name).toBe('The Badgers');
    expect(() => send(bea, { t: 'teamName', team: BLUE, name: 'Losers' })).toThrow(Refused);
    expect(() => send(cal, { t: 'teamName', team: YELLOW, name: 'the badgers' })).toThrow(/already/);
    send(ann, { t: 'teamName', team: GREEN, name: ' ' });
    expect(view(cal).game.teams!.list[GREEN].name).toBe('Green');
  });
});

describe('playing in teams', () => {
  it('has one team hunt, whatever else was set, and the next one after that', () => {
    send(ann, { t: 'pin', id: ann.id, pin: 'runner' });
    begin({ hunters: 5 });
    expect(people.map((p) => p.role)).toEqual(['hunter', 'runner', 'runner', 'hunter', 'runner', 'runner']);
    send(ann, { t: 'end' });
    expect(view(bea).game.teams).toMatchObject({ hunting: BLUE, next: GREEN });
    again();
    expect(view(bea).game.teams).toMatchObject({ hunting: GREEN, next: GREEN });
    begin();
    expect(people.filter((p) => p.role === 'hunter')).toEqual([bea, eli]);
    send(ann, { t: 'end' });
    again();
    // Yellow's turn, but the host would rather go again.
    expect(view(bea).game.teams!.hunting).toBe(YELLOW);
    send(ann, { t: 'hunting', team: BLUE });
    begin();
    expect(people.filter((p) => p.role === 'hunter')).toEqual([ann, dot]);
  });

  it('needs somebody on each side, and passes over a team with nobody awake', () => {
    for (const p of [ann, dot]) send(ann, { t: 'team', id: p.id, team: GREEN });
    expect(view(ann).game.teams!.hunting).toBe(GREEN);
    send(ann, { t: 'hunting', team: BLUE });
    expect(() => begin()).toThrow(/Nobody is in Blue/);
    for (const p of people) send(ann, { t: 'team', id: p.id, team: BLUE });
    expect(() => begin()).toThrow(/Everyone is in Blue/);
    expect(game.d.phase).toBe('lobby');
    // Whose turn it is was only decided for that start, so it is looked at again.
    send(ann, { t: 'shuffle' });
    for (const p of people) send(ann, { t: 'team', id: p.id, team: GREEN });
    expect(() => begin()).toThrow(/Everyone is in Green/);
    for (const p of [ann, bea]) send(ann, { t: 'team', id: p.id, team: BLUE });
    expect(view(ann).game.teams!.hunting).toBe(BLUE);
    send(ann, { t: 'shuffle' });
    for (const p of people) if (p.team === BLUE && p !== ann) game.setOnline(p.id, false, now);
    for (const p of people) if (p.team === ann.team && p !== ann) game.setOnline(p.id, false, now);
    const asleep = [0, 1, 2].find((t) => people.every((p) => p.team !== t || !p.online));
    if (asleep !== undefined) expect(view(ann).game.teams!.hunting).not.toBe(asleep);
  });

  it('shows runners their own team and nobody else’s', () => {
    begin();
    expect(Object.keys(view(bea).live).sort()).toEqual([ann.id, dot.id, eli.id].sort());
    expect(Object.keys(view(ann).live)).toEqual([dot.id]);
    send(bea, { t: 'mark', at: at(10) });
    expect(Object.keys(view(eli).marks)).toEqual([bea.id]);
    expect(view(cal).marks).toEqual({});
    now += 10_000;
    send(bea, { t: 'say', what: 'near' });
    for (const kind of ['marked', 'said'] as const) {
      expect(heard(eli, kind)).toHaveLength(1);
      for (const p of [ann, cal, fay]) expect(heard(p, kind)).toEqual([]);
    }
    expect(people.filter((q) => game.reaches(bea, 'team', q))).toEqual([eli]);
    expect(people.filter((q) => game.reaches(bea, 'all', q))).toHaveLength(5);
  });

  it('never has anyone hunt their own team', () => {
    begin({ infection: true });
    tag(ann, bea);
    expect(bea.role).toBe('out');
    expect(infectionOn(game.d.settings)).toBe(false);
    expect(rescueOn({ ...DEFAULTS, teams: 2, rescue: true, infection: true })).toBe(true);
  });

  it('says when a team is gone, and only while others are not', () => {
    begin();
    tag(ann, bea);
    expect(heard(cal, 'wiped')).toEqual([]);
    tag(ann, eli);
    expect(heard(cal, 'wiped')).toEqual([{ kind: 'wiped', team: GREEN }]);
    tag(ann, cal);
    tag(ann, fay);
    expect(heard(cal, 'wiped')).toHaveLength(1);
    expect(game.d).toMatchObject({ phase: 'ended', winner: 'hunters' });
  });

  it('lets only their own team set someone free, until none of it is left', () => {
    begin({ rescue: true, infection: false });
    tag(ann, bea);
    const { spot } = bea.wait!;
    expect(view(eli).game.waiting).toHaveLength(1);
    expect(view(cal).game.waiting).toEqual([]);
    for (let i = 0; i < 15; i++) {
      go(cal, spot!);
      wait(1);
    }
    expect(bea.role).toBe('out');
    for (let i = 0; i < 11; i++) {
      go(eli, spot!);
      wait(1);
    }
    expect(bea.role).toBe('runner');
    expect(heard(fay, 'freeing')).toEqual([]);
    expect(heard(fay, 'freed')).toEqual([{ kind: 'freed', id: bea.id, by: null }]);
    expect(heard(bea, 'freed')).toEqual([{ kind: 'freed', id: bea.id, by: eli.id }]);
    wait(21);
    tag(ann, bea);
    tag(ann, eli);
    expect([bea.wait, eli.wait]).toEqual([null, null]);
    expect(heard(cal, 'caught').at(-1)).toMatchObject({ id: eli.id, waiting: false });
  });

  it('does not name whoever took an objective to another team', () => {
    begin({ objectives: 3 });
    const [spot] = game.d.objectives!.open;
    for (let i = 0; i < 17; i++) {
      go(bea, spot);
      wait(1);
    }
    expect(game.d.objectives!.taken).toBe(1);
    expect(heard(eli, 'taken')).toEqual([{ kind: 'taken', id: bea.id, left: 2 }]);
    for (const p of [ann, cal, fay]) expect(heard(p, 'taken')).toEqual([{ kind: 'taken', id: null, left: 2 }]);
  });

  it('does not have a bot wait beside someone it cannot set free', () => {
    begin({ rescue: true, infection: false });
    tag(ann, bea);
    cal.bot = game.d.practice = true;
    const { spot } = bea.wait!;
    cal.fix = { ...spot!, acc: 5, at: now };
    for (const p of [ann, dot]) p.fix = null;
    wait(30);
    expect(distance(cal.fix, spot!)).toBeGreaterThan(20);
  });

  it('asks somebody from a third team to decide, if there is one', () => {
    begin();
    tag(ann, cal);
    wait(1);
    go(bea, at(5));
    go(dot, at(0));
    // Ann hosts, but she is with the hunters.
    send(dot, { t: 'claim', id: bea.id });
    send(bea, { t: 'answer', by: dot.id, yes: false });
    expect(game.d.claims[0].judge).toBe(cal.id);
  });

  it('puts a late arrival in the team that plays that side', () => {
    begin();
    const gus = game.join('Gus', undefined, now);
    expect([gus.role, gus.team]).toEqual(['out', BLUE]);
    send(ann, { t: 'role', id: gus.id, role: 'runner' });
    expect([gus.role, gus.team]).toEqual(['runner', GREEN]);
    send(ann, { t: 'role', id: gus.id, role: 'hunter' });
    expect([gus.role, gus.team]).toEqual(['hunter', BLUE]);
  });
});

describe('the score', () => {
  it('goes to the team, also when somebody has left', () => {
    begin();
    tag(ann, bea);
    tag(dot, cal);
    send(cal, { t: 'leave' });
    wait(600);
    expect(game.d.winner).toBe('runners');
    expect(score()).toEqual([2 * POINTS.catch, POINTS.away, POINTS.away]);
    expect(view(ann).game.teams!.list.map((t) => t.hunts)).toEqual([1, 0, 0]);
  });

  it('has something for the last team standing when nobody got away', () => {
    begin();
    for (const p of [bea, cal, fay, eli]) {
      wait(1);
      tag(ann, p);
    }
    expect(score()).toEqual([4 * POINTS.catch, LAST_TEAM, 0]);
    // With only one team to catch, that would be a prize for being caught.
    again();
    send(ann, { t: 'settings', patch: { teams: 2 } });
    begin();
    for (const p of people.filter((q) => q.role === 'runner')) tag(people.find((q) => q.role === 'hunter')!, p);
    expect(score()).toEqual([3 * POINTS.catch, 0]);
  });

  it('adds up over the rounds, and starts again with new teams', () => {
    begin();
    send(ann, { t: 'end' });
    again();
    begin();
    send(ann, { t: 'end' });
    expect(score()).toEqual([2 * POINTS.away, 2 * POINTS.away, 4 * POINTS.away]);
    again();
    expect(teams()).toEqual([BLUE, GREEN, YELLOW, BLUE, GREEN, YELLOW]);
    send(bea, { t: 'team', id: bea.id, team: BLUE });
    expect(score()).toEqual([6, 6, 12]);
    send(ann, { t: 'shuffle' });
    expect(score()).toEqual([0, 0, 0]);
    expect(view(ann).game.teams!.hunting).toBe(BLUE);
  });
});

it('carries on a game saved before there were teams', () => {
  send(ann, { t: 'settings', patch: { teams: 0 } });
  begin();
  const old = JSON.parse(JSON.stringify(game.d)) as GameData;
  for (const key of ['teams', 'hunting'] as const) delete (old as Partial<GameData>)[key];
  delete (old.settings as Partial<Settings>).teams;
  for (const p of old.players) delete (p as Partial<Player>).team;
  game = new Game(old);
  const [first] = game.d.players;
  expect(game.viewFor(first, now).game.teams).toBeNull();
  game.handle(first.id, { t: 'end' }, now);
  game.handle(first.id, { t: 'again' }, now);
  game.handle(first.id, { t: 'settings', patch: { teams: 2 } }, now);
  expect(game.d.players.map((p) => p.team).sort()).toEqual([0, 0, 0, 1, 1, 1]);
});
