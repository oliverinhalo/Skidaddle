import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WitnessState } from '../../src/client/platform';
import { type Claim, type ClientMsg, type PublicPlayer, type StateMsg, TOUCH_DBM } from '../../src/shared/protocol';

const HUNTER = '3f2b8c1e-7a4d-4c55-9e10-aabb00000001';
const OTHER = '3f2b8c1e-7a4d-4c55-9e10-aabb00000002';
const CLOSE = TOUCH_DBM;
const THERE = TOUCH_DBM - 10;

/** A stand-in for the phone. */
const works: WitnessState = { allowed: 'yes', on: true, sends: true, listens: true };
let can: WitnessState;
let answer: WitnessState;
let has = true;
let listeners: { heard?: (e: { heard: [string, number][] }) => void; state?: (e: WitnessState) => void } = {};
const Witness = {
  state: vi.fn(async () => can),
  allow: vi.fn(async () => (can = answer)),
  be: vi.fn(async (_: { beacon: string | null; listen: string[]; hard: boolean }) => {}),
  addListener: vi.fn(async (event: string, fn: never) => void (listeners = { ...listeners, [event]: fn })),
};
let subs = new Set<() => void>();
const net = {
  state: null as StateMsg | null, link: 'open', lively: true,
  get: () => ({ state: net.state, link: net.link }),
  subscribe: (fn: () => void) => (subs.add(fn), () => void subs.delete(fn)),
  send: vi.fn((_: ClientMsg) => true),
};
let moved: () => void = () => {};
const locator = {
  gps: 'ok', heard: (): [string, number][] => [], detour: vi.fn(),
  get: () => ({ gps: locator.gps }),
  subscribe: (fn: () => void) => ((moved = fn), () => void (moved = () => {})),
};
let looked: () => void = () => {};

vi.mock('../../src/client/platform', () => ({ Witness, get hasWitness() { return has; } }));
vi.mock('../../src/client/net', () => ({ net }));
vi.mock('../../src/client/location', () => ({ locator }));
vi.mock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));

function game(role: 'hunter' | 'runner' | 'out', change: { game?: object; you?: object; witness?: boolean } = {}): StateMsg {
  const listen = role === 'runner' ? [HUNTER, OTHER] : [];
  return {
    game: { phase: 'active', practice: false, pause: null, claims: [], ...change.game },
    you: { id: 'Me', role, grab: null, beacon: role === 'hunter' ? HUNTER : null, listen, ...change.you },
    players: [{ id: 'Me', role, witness: change.witness ?? true } as PublicPlayer],
  } as unknown as StateMsg;
}
const claim = { by: 'Ana', id: 'Me', judge: null, said: null, metres: null, until: 0 } as Claim;

/** News from the server. */
const now = (s: StateMsg | null) => {
  net.state = s;
  subs.forEach((fn) => fn());
};
const settle = () => vi.advanceTimersByTimeAsync(0);
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const doing = () => Witness.be.mock.lastCall?.[0];
const hear = (...heard: [string, number][]) => listeners.heard!({ heard });
const sent = (t: ClientMsg['t']) => net.send.mock.calls.map(([m]) => m).filter((m) => m.t === t);

let witness: typeof import('../../src/client/witness');
let stop: (() => void) | undefined;
async function open(s: StateMsg | null) {
  net.state = s;
  witness = await import('../../src/client/witness');
  stop = witness.followWitness();
  await settle();
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.clearAllMocks();
  subs = new Set();
  listeners = {};
  has = true;
  can = works;
  Object.assign(net, { state: null, link: 'open', lively: true });
  Object.assign(locator, { gps: 'ok', heard: () => [] });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (_: string, fn: () => void) => (looked = fn), removeEventListener: () => (looked = () => {}) });
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
});

it('does nothing at all on the website, or in an app too old for it', async () => {
  has = false;
  await open(game('runner'));
  now(game('hunter'));
  expect(stop).toBeUndefined();
  expect(witness.useWitness()).toBeNull();
  for (const fn of [Witness.state, Witness.be, Witness.allow, Witness.addListener]) expect(fn).not.toHaveBeenCalled();
  expect(net.send).not.toHaveBeenCalled();
  expect(locator.heard()).toEqual([]);
});

describe('what the phone does', () => {
  it('sends for a hunter, listens for a runner, and rests for everyone else', async () => {
    await open(game('hunter'));
    expect(doing()).toEqual({ beacon: HUNTER, listen: [], hard: false });
    now(game('runner'));
    expect(doing()).toEqual({ beacon: null, listen: [HUNTER, OTHER], hard: false });
    for (const rest of [game('out'), game('runner', { game: { phase: 'ended' }, you: { listen: [] } }), null]) {
      now(game('runner'));
      now(rest);
      expect(doing()).toEqual({ beacon: null, listen: [], hard: false });
    }
  });

  it('is told only when something changes', async () => {
    await open(game('runner'));
    const before = Witness.be.mock.calls.length;
    for (let i = 0; i < 5; i++) now(game('runner'));
    expect(Witness.be.mock.calls.length).toBe(before);
  });

  it.each([
    ['someone says they caught me', { game: { claims: [claim] } }, true],
    ['a hunter is right next to me', { you: { grab: { by: 'Ana', at: 0 } } }, true],
    ['someone else is said to be caught', { game: { claims: [{ ...claim, id: 'Ben' }] } }, false],
    ['the game is stopped', { game: { claims: [claim], pause: { at: 0 } } }, false],
  ])('listens hard or not when %s', async (_, change, hard) => {
    await open(game('runner'));
    now(game('runner', change));
    expect(doing()).toEqual({ beacon: null, listen: [HUNTER, OTHER], hard });
  });

  it('stays off until the person has said yes, and when they have to be asked it is by the button only', async () => {
    can = { ...works, allowed: 'ask' };
    await open(game('runner', { witness: false }));
    expect(doing()).toEqual({ beacon: null, listen: [], hard: false });
    expect(Witness.allow).not.toHaveBeenCalled();
    expect(net.send).not.toHaveBeenCalled();
    answer = works;
    await witness.allowWitness();
    expect(doing()).toEqual({ beacon: null, listen: [HUNTER, OTHER], hard: false });
    expect(sent('witness')).toEqual([{ t: 'witness', on: true }]);
  });

  it('stops with the game, and stops what is left over from a page that went away', async () => {
    await open(null);
    expect(Witness.be.mock.calls[0]).toEqual([{ beacon: null, listen: [], hard: false }]);
    now(game('hunter'));
    stop!();
    expect(doing()).toEqual({ beacon: null, listen: [], hard: false });
  });

  it('uses no Bluetooth in a practice game', async () => {
    await open(game('hunter', { game: { practice: true }, witness: false }));
    expect(doing()).toEqual({ beacon: null, listen: [], hard: false });
    expect(net.send).not.toHaveBeenCalled();
  });
});

describe('whether it can be a witness', () => {
  const lobby = (witness: boolean) => game('runner', { game: { phase: 'lobby' }, you: { listen: [] }, witness });

  it('is said in the lobby, and again when it changes', async () => {
    await open(lobby(false));
    expect(sent('witness')).toEqual([{ t: 'witness', on: true }]);
    now(lobby(true));
    listeners.state!({ ...works, on: false });
    listeners.state!({ ...works, on: false });
    expect(sent('witness').slice(1)).toEqual([{ t: 'witness', on: false }]);
  });

  it('is not said when the server has it right', async () => {
    await open(lobby(true));
    can = { ...works, on: false };
    now(lobby(true));
    expect(sent('witness')).toEqual([]);
  });

  it('is said again if it got lost', async () => {
    await open(lobby(false));
    now(lobby(false));
    expect(sent('witness')).toHaveLength(1);
    // The line broke before it arrived.
    net.link = 'lost';
    now(lobby(false));
    net.link = 'open';
    now(lobby(false));
    expect(sent('witness')).toHaveLength(2);
    await later(3500);
    now(lobby(false));
    expect(sent('witness')).toHaveLength(3);
  });

  it.each([
    ['refused', { allowed: 'no' }], ['not asked yet', { allowed: 'ask' }], ['switched off', { on: false }], ['stopped by something else', { listens: false }],
  ] as const)('is no when Bluetooth is %s', async (_, change) => {
    can = { ...works, ...change };
    await open(game('runner', { witness: true }));
    expect(sent('witness')).toEqual([{ t: 'witness', on: false }]);
  });

  it('is a matter of sending for hunters, and of listening for runners', async () => {
    can = { ...works, sends: false };
    await open(game('runner'));
    expect(sent('witness')).toEqual([]);
    now(game('hunter'));
    expect(sent('witness')).toEqual([{ t: 'witness', on: false }]);
  });

  it('is looked up again back from the settings, and once the phone knows where it is', async () => {
    can = { ...works, allowed: 'no' };
    await open(lobby(false));
    can = works;
    looked();
    await settle();
    expect(sent('witness')).toEqual([{ t: 'witness', on: true }]);
    const asked = Witness.state.mock.calls.length;
    moved();
    expect(Witness.state.mock.calls.length).toBe(asked);
    locator.gps = 'denied';
    moved();
    expect(Witness.state.mock.calls.length).toBe(asked + 1);
  });
});

describe('what was heard', () => {
  it('goes at once the first time somebody is right here, and otherwise not more than every 2 seconds', async () => {
    await open(game('runner'));
    hear([HUNTER, THERE]);
    expect(sent('heard')).toEqual([{ t: 'heard', heard: [[HUNTER, THERE]] }]);
    await later(500);
    hear([HUNTER, CLOSE]);
    expect(sent('heard')).toHaveLength(2);
    await later(500);
    hear([HUNTER, CLOSE + 5], [OTHER, THERE]);
    await later(500);
    hear([HUNTER, CLOSE], [OTHER, THERE + 3]);
    expect(sent('heard')).toHaveLength(2);
    await later(1000);
    // The strongest of each since the last time.
    expect(sent('heard')[2]).toEqual({ t: 'heard', heard: [[HUNTER, CLOSE + 5], [OTHER, THERE + 3]] });
  });

  it('keeps saying so for as long as they stay', async () => {
    await open(game('runner'));
    for (let s = 0; s < 60; s++) {
      hear([HUNTER, CLOSE]);
      await later(1000);
    }
    expect(sent('heard').length).toBeGreaterThanOrEqual(29);
    expect(sent('heard').length).toBeLessThanOrEqual(31);
  });

  it('leaves out who is far away', async () => {
    await open(game('runner'));
    hear([HUNTER, -90], [OTHER, -101]);
    await later(5000);
    expect(sent('heard')).toEqual([]);
  });

  it('goes along with the position when the page’s own line is asleep, and at once if somebody is right here', async () => {
    await open(game('runner'));
    net.lively = false;
    hear([OTHER, THERE]);
    expect(locator.detour).not.toHaveBeenCalled();
    hear([HUNTER, CLOSE]);
    expect(locator.detour).toHaveBeenCalledTimes(1);
    expect(locator.heard()).toEqual([[OTHER, THERE], [HUNTER, CLOSE]]);
    // Said, so not said twice, and no hurry for the next one.
    expect(locator.heard()).toEqual([]);
    await later(1000);
    hear([HUNTER, CLOSE]);
    expect(locator.detour).toHaveBeenCalledTimes(1);
    expect(locator.heard()).toEqual([[HUNTER, CLOSE]]);
    expect(sent('heard')).toEqual([]);
  });

  it('is forgotten when it is too old to be true any more', async () => {
    await open(game('runner'));
    net.lively = false;
    hear([HUNTER, THERE]);
    await later(6000);
    expect(locator.heard()).toEqual([]);
    hear([HUNTER, THERE]);
    await later(6000);
    net.lively = true;
    hear([OTHER, THERE]);
    expect(sent('heard')).toEqual([{ t: 'heard', heard: [[OTHER, THERE]] }]);
  });

  it('is nobody’s business after the game', async () => {
    await open(game('runner'));
    stop!();
    hear([HUNTER, CLOSE]);
    await later(5000);
    expect(sent('heard')).toEqual([]);
  });
});
