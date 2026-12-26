import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let store: Record<string, unknown> = {};
let said: string[] = [];
let sent: { t: string; key?: string | null }[] = [];
let snap: { code: string | null; link: string; state: unknown } = { code: null, link: 'idle', state: null };
let subs: (() => void)[] = [];
let errors: ((m: string) => void)[] = [];
let found: string | null = null;
let gps = { gps: 'ok', me: { lat: 0, lng: 0 } as unknown };

vi.mock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
vi.mock('../../src/client/platform', () => ({
  SERVER: 'https://game.test',
  store: { get: (k: string, d: unknown) => store[k] ?? d, set: (k: string, v: unknown) => void (store[k] = v) },
}));
vi.mock('../../src/client/nfc', () => ({ followTags: () => ({ on: () => {}, stop: () => {} }) }));
vi.mock('../../src/client/ui/kit', () => ({ toast: (t: string) => said.push(t), tellProblem: (t: string) => said.push(t) }));
vi.mock('../../src/client/location', () => ({ locator: { get: () => gps, subscribe: () => () => {} } }));
vi.mock('../../src/client/net', () => ({
  net: {
    get: () => snap,
    subscribe: (fn: () => void) => (subs.push(fn), () => {}),
    onError: (fn: (m: string) => void) => (errors.push(fn), () => {}),
    token: (code: string) => (store.token === code ? 'secret' : undefined),
    current: async () => found,
    visit: (code: string) => void (store.token = code, move({ code, link: 'connecting' })),
    send: (m: { t: string }) => snap.link === 'open' && !!sent.push(m),
  },
}));

const move = (next: Partial<typeof snap>) => {
  snap = { ...snap, ...next };
  subs.forEach((fn) => fn());
};
const playing = (phase: string, role: string, wears = false) =>
  move({ link: 'open', state: { game: { phase }, you: { id: 'me', role }, players: [{ id: 'me', wears }] } });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let tags: typeof import('../../src/client/tags');
let stop = () => {};
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  [store, said, sent, subs, errors, found] = [{}, [], [], [], [], null];
  snap = { code: null, link: 'idle', state: null };
  gps = { gps: 'ok', me: { lat: 0, lng: 0 } };
  tags = await import('../../src/client/tags');
  stop = tags.watchTags();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const key = 'k7m2qxw4';

describe('the link on a tag', () => {
  it('is read from a web address, the app, or a path, and nothing else', () => {
    for (const link of [`https://game.test/t/${key}`, `https://game.test/t/${key.toUpperCase()}`, `https://game.test/t/${key}/?x=1#y`, `/t/${key}`, `skiddadle://t/${key}`, tags.tagLink(key), tags.appLink(key)]) {
      expect(tags.tagIn(link), link).toBe(key);
    }
    for (const link of [null, '', 'hello', 'https://game.test/BCDFG', 'https://game.test/t/', 'https://game.test/t/abc', `https://elsewhere.test/t/${key}`, `https://game.test/x/t/${key}`, `tel:${key}`, 'http://[']) {
      expect(tags.tagIn(link), String(link)).toBeNull();
    }
  });

  it('has a key of its own each time', async () => {
    const { isKey } = await import('../../src/shared/protocol');
    const keys = Array.from({ length: 200 }, tags.newKey);
    expect(new Set(keys).size).toBe(200);
    expect(keys.every((k) => isKey(k) && k.length === 8)).toBe(true);
  });
});

describe('setting one up', () => {
  it('never writes over anything unless somebody has said so for that very tag', () => {
    const tag = { id: '04a1', link: null, blank: false };
    expect(tags.plan({ ...tag, blank: true }, null)).toBe('write');
    expect(tags.plan(tag, null)).toBe('ask');
    expect(tags.plan({ ...tag, link: 'https://elsewhere.test' }, null)).toBe('ask');
    expect(tags.plan(tag, '04a1')).toBe('write');
    expect(tags.plan(tag, '04b2')).toBe('ask');
    expect(tags.plan({ ...tag, id: '' }, '')).toBe('ask');
  });

  it('keeps one that is ours as it is', () => {
    expect(tags.plan({ id: '04a1', link: `https://game.test/t/${key}`, blank: false }, '04a1')).toBe('keep');
  });
});

describe('a touch', () => {
  it('goes back into the game first, and is told once', async () => {
    found = 'BCDFG';
    void tags.touched(key);
    expect(tags.useTagPage()).toBe('looking');
    await wait(10);
    expect(snap.code).toBe('BCDFG');
    expect(tags.useTagPage()).toBeNull();
    expect(sent).toEqual([]);
    playing('lobby', 'runner');
    await wait(10);
    expect(sent).toEqual([{ t: 'touch', key }]);
    playing('lobby', 'runner', true);
    await wait(10);
    expect(said).toEqual(['This tag is yours now']);
    expect(tags.lastTag()).toBe(key);
    move({ link: 'lost' });
    playing('lobby', 'runner', true);
    await wait(60_000);
    expect(sent).toHaveLength(1);
    expect(said).toHaveLength(1);
  });

  it('shows what a tag is on a phone that is in no game, and tells nobody', async () => {
    void tags.touched(key);
    await wait(10);
    expect(tags.useTagPage()).toEqual({ key });
    tags.closeTagPage();
    snap.code = 'BCDFG';
    playing('active', 'hunter');
    await wait(60_000);
    expect(sent).toEqual([]);
  });

  it('is not one any more after a long time with no signal', async () => {
    found = 'BCDFG';
    void tags.touched(key);
    await wait(40_000);
    expect(said).toEqual(['No signal, so the tag did not count. Touch it again.']);
    playing('active', 'hunter');
    await wait(1000);
    expect(sent).toEqual([]);
  });

  it('by a hunter waits a little for where they are, and leaves the news to the catch', async () => {
    store.token = snap.code = 'BCDFG';
    gps = { gps: 'asking', me: null };
    playing('active', 'hunter');
    void tags.touched(key);
    await wait(2000);
    expect(sent).toEqual([]);
    gps = { gps: 'ok', me: { lat: 0, lng: 0 } };
    await wait(600);
    expect(sent).toHaveLength(1);
    await wait(10_000);
    expect(said).toEqual([]);
  });

  it('by a hunter whose phone cannot find itself still goes, so that the server can say why it does not count', async () => {
    store.token = snap.code = 'BCDFG';
    gps = { gps: 'asking', me: null };
    playing('active', 'hunter');
    void tags.touched(key);
    // The browser may be asking them first.
    await wait(12_000);
    expect(sent).toEqual([]);
    await wait(4000);
    expect(sent).toHaveLength(1);
  });

  it('counts once while the tag is held there, but again after a refusal', async () => {
    store.token = snap.code = 'BCDFG';
    playing('active', 'hunter');
    for (let i = 0; i < 5; i++) {
      void tags.touched(key);
      await wait(1000);
    }
    expect(sent).toHaveLength(1);
    errors.forEach((fn) => fn('The runner who wears that tag is somewhere else.'));
    void tags.touched(key);
    await wait(10);
    expect(sent).toHaveLength(2);
  });

  it('is not announced over a sheet that shows it, unless one took the place of another', async () => {
    store.token = snap.code = 'BCDFG';
    tags.showsTag(true);
    playing('lobby', 'runner');
    void tags.touched(key);
    await wait(10);
    playing('lobby', 'runner', true);
    await wait(10);
    expect(said).toEqual([]);
    expect(tags.lastTag()).toBe(key);
    void tags.touched('older234');
    await wait(3000);
    expect(said).toEqual(['This tag is yours now']);
  });

  it('puts a tag back on that was only just taken off', async () => {
    store.token = snap.code = 'BCDFG';
    playing('lobby', 'runner');
    void tags.touched(key);
    await wait(10);
    playing('lobby', 'runner', true);
    await wait(10);
    tags.takeOff();
    playing('lobby', 'runner');
    void tags.touched(tags.lastTag()!);
    await wait(10);
    expect(sent.map((m) => m.key)).toEqual([key, null, key]);
  });

  it('says nothing was gained when the server refuses', async () => {
    store.token = snap.code = 'BCDFG';
    playing('lobby', 'runner', true);
    void tags.touched(key);
    await wait(100);
    errors.forEach((fn) => fn('Bea is already wearing that tag.'));
    await wait(10_000);
    expect(said).toEqual([]);
    expect(tags.lastTag()).toBeNull();
  });

  it('can swap one tag for another, which changes nothing anybody is shown', async () => {
    store.token = snap.code = 'BCDFG';
    store.tag = 'older234';
    playing('lobby', 'runner', true);
    void tags.touched(key);
    await wait(3000);
    expect(said).toEqual(['This tag is yours now']);
    void tags.touched(key);
    await wait(10);
    expect(sent).toHaveLength(1);
    await wait(5000);
    void tags.touched(key);
    await wait(10);
    expect(said).toEqual(['This tag is yours now', 'You are wearing this tag']);
    expect(sent).toHaveLength(1);
  });
});
