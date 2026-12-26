import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tilesFor } from '../../src/client/map/tiles';
import type { Zone } from '../../src/shared/zone';

let store: Record<string, unknown> = {};
vi.mock('../../src/client/platform', () => ({
  store: { get: (k: string, d: unknown) => store[k] ?? d, set: (k: string, v: unknown) => void (store[k] = v) },
}));

const FROM = 'https://tiles.openfreemap.org/';
const park: Zone = { type: 'circle', center: { lat: 51.5073, lng: -0.1657 }, radius: 500 };
const levels = (tiles: string[]) => [...new Set(tiles.map((t) => Number(t.split('/')[0])))];

let signal = true;
let week = 'week1';
let asked: string[] = [];
let how: unknown[] = [];
let together = { now: 0, most: 0 };
const again = vi.fn();
let boxes: Record<string, Map<string, Response>> = {};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  again.mockClear();
  [signal, week, asked, together, boxes, store] = [true, 'week1', [], { now: 0, most: 0 }, {}, {}];
  const box = (name: string) => {
    const all = (boxes[name] ??= new Map());
    return {
      keys: async () => [...all.keys()].map((url) => ({ url })),
      put: async (url: string, res: Response) => void all.set(url, res),
      delete: async (url: string) => all.delete(url),
    };
  };
  vi.stubGlobal('caches', {
    open: async (name: string) => box(name),
    match: async (url: string, { cacheName }: { cacheName: string }) => boxes[cacheName]?.get(encodeURI(decodeURI(url)))?.clone(),
    delete: async (name: string) => delete boxes[name],
  });
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!signal) throw new TypeError('Failed to fetch');
    asked.push(url);
    how.push(init?.cache);
    together.most = Math.max(together.most, ++together.now);
    await new Promise((done) => setTimeout(done, 50));
    together.now--;
    return url.endsWith('/planet') ? Response.json({ tiles: [`${FROM}planet/${week}/{z}/{x}/{y}.pbf`] }) : new Response(`map of ${url}`);
  });
});

const load = () => import('../../src/client/map/kept');
type Kept = Awaited<ReturnType<typeof load>>;
/** The map asking for one of its parts, as it does. */
const want = (kept: Kept, url: string) => {
  const answer = kept.fromKept(kept.viaKept(url), new AbortController());
  return vi.advanceTimersByTimeAsync(5000).then(() => answer).then(({ data }) => (data instanceof ArrayBuffer ? new TextDecoder().decode(data) : data));
};
const save = async (kept: Kept, zone: Zone) => {
  const done = kept.saveMap(zone);
  await vi.advanceTimersByTimeAsync(5000);
  return done;
};
const tile = (name: string) => `${FROM}planet/${week}/${name}.pbf`;

describe('which tiles cover a zone', () => {
  it('takes a handful, from the zoom that shows all of it to the closest there is', () => {
    const tiles = tilesFor(park);
    expect(levels(tiles)).toEqual([13, 14]);
    expect(tiles.length).toBeLessThan(12);
    // Hyde Park, as the map itself asks for it.
    expect(tiles).toContain('14/8184/5448');
    expect(new Set(tiles).size).toBe(tiles.length);
  });

  it('covers a little more than the zone, whatever its shape', () => {
    const corners = [{ lat: 51.5, lng: -0.17 }, { lat: 51.52, lng: -0.17 }, { lat: 51.51, lng: -0.13 }];
    const tiles = tilesFor({ type: 'polygon', points: corners });
    const at = (lat: number, lng: number) => {
      const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
      return `14/${Math.floor(((lng + 180) / 360) * 2 ** 14)}/${Math.floor(y * 2 ** 14)}`;
    };
    for (const { lat, lng } of corners) {
      for (const [north, east] of [[0, 0], [0.003, 0], [-0.003, 0], [0, 0.005], [0, -0.005]]) expect(tiles).toContain(at(lat + north, lng + east));
    }
  });

  it('never takes more than 40, and leaves out the closest ones first', () => {
    for (const lat of [0, 51.5, 70]) {
      for (const radius of [30, 200, 1000, 2500, 5000, 10_000]) {
        const tiles = tilesFor({ type: 'circle', center: { lat, lng: 10 }, radius });
        expect(tiles.length).toBeLessThanOrEqual(40);
        expect(Math.max(...levels(tiles))).toBeGreaterThanOrEqual(radius > 2500 ? 11 : 13);
      }
    }
  });

  it('goes round the back of the world', () => {
    const tiles = tilesFor({ type: 'circle', center: { lat: -16.8, lng: 179.999 }, radius: 300 });
    const across = tiles.filter((t) => t.startsWith('14/')).map((t) => Number(t.split('/')[1]));
    expect(across).toContain(0);
    expect(across).toContain(2 ** 14 - 1);
  });
});

describe('keeping them', () => {
  it('only keeps what the map has drawn, as nobody has asked for more', async () => {
    const kept = await load();
    await want(kept, `${FROM}planet`);
    await want(kept, `${FROM}fonts/Noto Sans Bold/0-255.pbf`);
    // Two of the zone, and one of somewhere they looked at before.
    const [one, two] = tilesFor(park);
    [one, two, '14/1/1'].forEach(kept.drew);
    asked = [];
    how = [];
    const stop = kept.keepMap({ ...park, radius: 900 } as Zone, again);
    await vi.advanceTimersByTimeAsync(3000);
    stop();
    kept.keepMap(park, again);
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked.sort()).toEqual([tile(one), tile(two), `${FROM}fonts/Noto%20Sans%20Bold/0-255.pbf`].sort());
    // The browser has all of these already, so the service is not asked again.
    expect(new Set(how)).toEqual(new Set(['force-cache']));
    expect(kept.askedFor(park)).toBe(false);
  });

  it('has all of the zone without signal once they ask for it, also after a reload', async () => {
    let kept = await load();
    await want(kept, `${FROM}planet`);
    asked = [];
    await save(kept, park);
    expect(kept.askedFor(park)).toBe(true);
    expect(kept.askedFor({ ...park, radius: 501 } as Zone)).toBe(false);
    const tiles = tilesFor(park);
    // The three kinds of letters, and each tile once.
    expect(asked.length).toBe(tiles.length + 3);
    expect(together.most).toBe(2);

    vi.resetModules();
    kept = await load();
    signal = false;
    expect(await want(kept, `${FROM}planet`)).toEqual({ tiles: [tile('{z}/{x}/{y}')] });
    for (const t of tiles) expect(await want(kept, tile(t))).toContain(t);
    expect(await want(kept, `${FROM}fonts/Noto Sans Bold/0-255.pbf`)).toContain('Bold');
    await expect(kept.fromKept(kept.viaKept(tile('14/1/1')), new AbortController())).rejects.toThrow('Failed to fetch');
  });

  it('is found inside the map library as well', async () => {
    const kept = await load();
    await want(kept, `${FROM}planet`);
    await save(kept, park);
    signal = false;
    const take: Record<string, typeof kept.fromKept> = {};
    const add = (name: string, answer: typeof kept.fromKept) => (take[name] = answer);
    new Function('addProtocol', 'self', readFileSync('src/client/map/kept.worker.js', 'utf8'))(add, globalThis);
    const ask = async (t: string) => new TextDecoder().decode((await take.kept(kept.viaKept(tile(t)), new AbortController())).data as ArrayBuffer);
    for (const t of tilesFor(park)) expect(await ask(t)).toContain(t);
    await expect(ask('14/1/1')).rejects.toThrow('Failed to fetch');
  });

  it('fills the holes in the map on the screen once there is signal', async () => {
    const kept = await load();
    signal = false;
    await expect(kept.fromKept(kept.viaKept(`${FROM}planet`), new AbortController())).rejects.toThrow();
    // As the map library does with every part it could not get.
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    kept.missed(new Error('Failed to fetch'));
    log.mockRestore();
    signal = true;
    const stop = kept.keepMap(park, again);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(again).toHaveBeenCalledTimes(1);
    stop();
    // With nothing missing there is nothing to ask for.
    kept.keepMap(park, again);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('goes on where it was when the signal comes back', async () => {
    const kept = await load();
    await want(kept, `${FROM}planet`);
    const saved = expect(kept.saveMap(park)).rejects.toThrow('Failed to fetch');
    await vi.advanceTimersByTimeAsync(120);
    signal = false;
    await vi.advanceTimersByTimeAsync(1000);
    await saved;
    const some = asked.length;
    expect(some).toBeLessThan(tilesFor(park).length);
    signal = true;
    kept.keepMap(park, again);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked.length).toBe(tilesFor(park).length + 4);
  });

  it('keeps one zone at a time, and forgets it after a week', async () => {
    let kept = await load();
    await want(kept, `${FROM}planet`);
    await save(kept, park);
    const away: Zone = { type: 'circle', center: { lat: 48.85, lng: 2.35 }, radius: 300 };
    await save(kept, away);
    // The tiles, the letters and where the tiles come from.
    expect(boxes.map.size).toBe(tilesFor(away).length + 4);

    vi.resetModules();
    kept = await load();
    await vi.advanceTimersByTimeAsync(10);
    expect(boxes.map).toBeDefined();
    vi.setSystemTime(Date.now() + 8 * 24 * 3600_000);
    vi.resetModules();
    kept = await load();
    await vi.advanceTimersByTimeAsync(10);
    expect(boxes.map).toBeUndefined();
    expect(kept.askedFor(away)).toBe(false);
  });
});

it('knows the setting inside the map library that lets names change at once', () => {
  // engine.ts turns it off while the map keeps up with someone. Under another name that would do nothing, and cost battery.
  const library = readFileSync('node_modules/maplibre-gl/dist/maplibre-gl-dev.mjs', 'utf8');
  expect(library).toMatch(/fadeDuration = this\._idleTriggered \? this\._fadeDuration : 0/);
  expect(readFileSync('src/client/map/engine.ts', 'utf8')).toContain('this.map._fadeDuration = 0');
});
