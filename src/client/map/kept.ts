import type { RequestParameters } from 'maplibre-gl';
import type { Zone } from '../../shared/zone';
import { store } from '../platform';
import { tilesFor } from './tiles';

/**
 * Keeps the map of the zone on the phone, for the places with no signal that make good hiding places.
 * The map asks for all of its parts through here, so this works in the apps too, which have no service worker.
 *
 * OpenFreeMap allows downloads of up to 3,000 tiles, 4 at a time. This takes a handful, 2 at a time.
 */
const FROM = 'https://tiles.openfreemap.org/';
const PLANET = `${FROM}planet`;
const FONTS = `${FROM}fonts/`;
/** Plain letters, and any others the map has met. Without the rest it uses the phone's own. */
const letters = new Set(['Regular', 'Bold', 'Italic'].map((face) => `${FONTS}Noto%20Sans%20${face}/0-255.pbf`));
/** The service worker knows this name, and leaves it alone when a new version comes. */
const CACHE = 'map';
const WEEK = 7 * 24 * 3600_000;
/** Until the host has stopped changing the zone, and the screen has drawn everything it needs itself. */
const SETTLED = 8000;
const PATIENCE = 3000;

interface Planet {
  /** Where the tiles are. Changes every week, when the map does. */
  tiles: string[];
}
/** What the map on the screen was told, so that the tiles kept are the ones it will ask for. */
let planet: Promise<Planet> | null = null;
/** Something the map asked for never came, so there may be a hole in it. */
let holes = false;

const kept = (url: string) => globalThis.caches?.match(url, { cacheName: CACHE }).catch(() => undefined);

async function get(url: string, how?: RequestInit): Promise<Response> {
  const res = await fetch(url, how);
  if (!res.ok) throw Object.assign(new Error(`${res.status} for ${url}`), { status: res.status });
  return res;
}

/** The newest if it comes soon. Otherwise what was kept along with the tiles. */
async function newest(): Promise<Planet> {
  const asked = get(PLANET).then((res) => res.json() as Promise<Planet>);
  // Looks on the phone at the same time, so that nobody waits for that.
  const old = kept(PLANET)?.then((res) => res?.json() as Promise<Planet> | undefined);
  const late = new Promise<null>((done) => setTimeout(done, PATIENCE, null));
  return (await Promise.race([asked.catch(() => null), late])) ?? (await old) ?? asked;
}

export const viaKept = (url: string): RequestParameters => ({ url: url.startsWith(FROM) ? url.replace('https:', 'kept:') : url });

/** Answers the map: from the phone if it is there, and otherwise as before. */
export async function fromKept(asked: RequestParameters, { signal }: AbortController): Promise<{ data: Planet | ArrayBuffer }> {
  const url = asked.url.replace('kept:', 'https:');
  if (url === PLANET) return { data: await (planet = newest()) };
  if (!url.startsWith(FONTS)) return { data: await ((await kept(url)) ?? (await get(url, { signal }))).arrayBuffer() };
  letters.add(encodeURI(url));
  // Whichever comes first. They are small, and nothing with a name on it is drawn without them.
  const here = Promise.resolve(kept(url)).then((res) => res ?? Promise.reject(new Error('Not kept')));
  return { data: await (await Promise.any([here, get(url, { signal })])).arrayBuffer() };
}

/** The map says that something it asked for never came. */
export const missed = (error: unknown) => {
  holes = true;
  console.error(error);
};

/**
 * Fetches what is missing for this zone, when the phone has nothing better to do. Then has the map ask again
 * for what it could not get, as it never does by itself. Returns a way to stop.
 */
export function keepMap(zone: Zone, askAgain: () => void): () => void {
  let on = true;
  const start = () => on && void fill(zone, () => on, askAgain).catch(() => {
    // No signal, or no room on the phone. The next time the signal comes back is soon enough to go on.
  });
  // iPhones cannot say when they are idle.
  const timer = setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: SETTLED }) : start()), SETTLED);
  return () => {
    on = false;
    clearTimeout(timer);
  };
}

async function fill(zone: Zone, on: () => boolean, askAgain: () => void) {
  if (!globalThis.caches || !planet) return;
  const about = await planet.catch(newest);
  const cache = await caches.open(CACHE);
  store.set('mapAt', Date.now());
  await cache.put(PLANET, new Response(JSON.stringify(about)));
  // What the map draws by itself stays in the browser for a while anyway. Someone who saves data gets no more than that.
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  const wanted = new Set(saving ? [] : [...letters, ...tilesFor(zone).map((tile) => {
    const [z, x, y] = tile.split('/');
    return about.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y);
  })]);
  for (const { url } of await cache.keys()) {
    // Tiles of the zone before this one, or of last week's map.
    if (!wanted.delete(url) && url !== PLANET && !url.startsWith(FONTS)) await cache.delete(url);
  }
  const left = [...wanted];
  const next = async () => {
    for (let url = left.shift(); url && on(); url = left.shift()) await cache.put(url, await get(url, { priority: 'low' }));
  };
  await Promise.all([next(), next()]);
  if (!holes || !on()) return;
  holes = false;
  askAgain();
}

// Nobody has played for a week, so it only takes up room.
if (Date.now() - store.get('mapAt', 0) > WEEK) void globalThis.caches?.delete(CACHE).catch(() => {});
