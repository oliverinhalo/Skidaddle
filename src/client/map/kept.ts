import type { RequestParameters } from 'maplibre-gl';
import { offset } from '../../shared/geo';
import type { Zone } from '../../shared/zone';
import { store } from '../platform';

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

/** There are no tiles beyond this zoom. Closer in, the map draws the same ones larger. */
const DEEPEST = 14;
const MOST = 40;
/** Metres around the zone. */
const MARGIN = 400;

/** The tiles, as "zoom/x/y", that cover a zone: from the zoom that shows all of it to the closest, and there a little more. */
export function tilesFor(zone: Zone): string[] {
  const middles = zone.type === 'circle' ? [zone.center] : zone.points;
  const reach = zone.type === 'circle' ? zone.radius : 0;
  // From 0 to 1, across the whole world and down it.
  const box = (out: number) => {
    const x = middles.flatMap((p) => [270, 90].map((way) => (offset(p, out, way).lng + 180) / 360));
    const y = middles.flatMap((p) => [0, 180].map((way) => (1 - Math.asinh(Math.tan((offset(p, out, way).lat * Math.PI) / 180)) / Math.PI) / 2));
    return { left: Math.min(...x), right: Math.max(...x), top: Math.min(...y), bottom: Math.max(...y) };
  };
  const all = box(reach);
  // Tiles are 512 pixels wide, and on a small phone about 200 are left for the whole zone.
  const widest = Math.floor(Math.log2(0.4 / Math.max(all.right - all.left, all.bottom - all.top)));

  const tiles: string[] = [];
  for (let z = Math.min(DEEPEST, Math.max(0, widest)); z <= DEEPEST; z++) {
    const n = 2 ** z;
    const { left, right, top, bottom } = z === DEEPEST ? box(reach + MARGIN) : all;
    const level: string[] = [];
    for (let i = Math.floor(left * n); i <= Math.floor(right * n); i++) {
      for (let j = Math.max(0, Math.floor(top * n)); j <= Math.min(n - 1, Math.floor(bottom * n)); j++) {
        level.push(`${z}/${(i + n) % n}/${j}`);
      }
    }
    // A very large zone goes without the closest ones. The map draws the ones before them larger.
    if (tiles.length + level.length > MOST) break;
    tiles.push(...level);
  }
  return tiles;
}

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
  const old = (await (await kept(PLANET))?.json()) as Planet | undefined;
  const asked = get(PLANET).then((res) => res.json() as Promise<Planet>);
  if (!old) return asked;
  const late = new Promise<Planet>((done) => setTimeout(done, PATIENCE, old));
  return Promise.race([asked, late]).catch(() => old);
}

export const viaKept = (url: string): RequestParameters => ({ url: url.startsWith(FROM) ? url.replace('https:', 'kept:') : url });

/** Answers the map: from the phone if it is there, and otherwise as before. */
export async function fromKept(asked: RequestParameters, { signal }: AbortController): Promise<{ data: Planet | ArrayBuffer }> {
  const url = asked.url.replace('kept:', 'https:');
  if (url.startsWith(FONTS)) letters.add(encodeURI(url));
  try {
    if (url === PLANET) return { data: await (planet = newest()) };
    const res = (await kept(url)) ?? (await get(url, { signal }));
    return { data: await res.arrayBuffer() };
  } catch (e) {
    holes ||= !signal.aborted;
    throw e;
  }
}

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
