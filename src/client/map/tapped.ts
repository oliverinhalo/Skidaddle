import type { Map as MapLibre } from 'maplibre-gl';
import { type LatLng, pointInPolygon, ringArea, toXY } from '../../shared/geo';
import { type Piece, outline } from './outline';

/** What people call each kind of area on the map, in the order in which to look for them. */
type Kinds = Record<string, string>[];

/** Places to play in. A park has woods and lawns in it, so whatever has a name of its own comes first. */
export const PLACES: Kinds = [
  {
    park: 'park', garden: 'garden', golf_course: 'golf course', recreation_ground: 'field', village_green: 'green', beach: 'beach', theme_park: 'park',
    zoo: 'zoo', university: 'campus', college: 'campus', school: 'school', stadium: 'stadium', playground: 'playground', pitch: 'pitch',
  },
  { wood: 'wood', forest: 'wood', meadow: 'field', grassland: 'field', grass: 'field', heath: 'heath', scrub: 'heath', reserve: 'reserve' },
];

export interface Tapped {
  name: string;
  /** Empty when part of it is off the screen, where the map has not been loaded. */
  points: LatLng[];
}

const LAYERS = ['landcover', 'landuse', 'water', 'park', 'building'];
/** The map has no closer tiles than these, and enlarges them. */
const CLOSEST = 14;

const kindOf = (layer: string, p: Record<string, unknown>) =>
  layer === 'water' || layer === 'building' ? layer : layer === 'park' ? 'reserve' : String(p.subclass ?? p.class);

/** Around everything loaded, which is every tile that is at least partly on the screen. */
function loaded(map: MapLibre) {
  const n = 2 ** Math.min(CLOSEST, Math.floor(map.getZoom()));
  const b = map.getBounds();
  const row = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const lng = (x: number) => (x / n) * 360 - 180;
  const column = (l: number) => ((l + 180) / 360) * n;
  return { west: lng(Math.floor(column(b.getWest()))), east: lng(Math.ceil(column(b.getEast()))), north: lat(Math.floor(row(b.getNorth()))), south: lat(Math.ceil(row(b.getSouth()))) };
}

/** The area somebody means by tapping here, with up to so many corners, if the map knows one that will do. */
export function tapped(map: MapLibre, at: LatLng, kinds: Kinds, most: number, fits: (points: LatLng[]) => boolean): Tapped | null {
  if (!map.getSource('osm')) return null;
  const found = new Map<string, { kind: string; pieces: Piece[] }>();
  for (const layer of LAYERS) {
    for (const f of map.querySourceFeatures('osm', { sourceLayer: layer })) {
      const kind = kindOf(layer, f.properties);
      const { geometry: g } = f;
      if ((g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !kinds.some((k) => k[kind])) continue;
      // The same park has the same number in every tile.
      const key = `${layer} ${kind} ${f.id ?? ''}`;
      const all = found.get(key) ?? { kind, pieces: [] };
      all.pieces.push(...(g.type === 'Polygon' ? [g.coordinates] : g.coordinates));
      found.set(key, all);
    }
  }
  const flat = (ring: number[][]) => ring.map(([lng, lat]) => toXY({ lat, lng }, at));
  const here = [...found.values()]
    .filter(({ pieces }) => pieces.some(([outer]) => pointInPolygon({ x: 0, y: 0 }, flat(outer))))
    .map((a) => ({ ...a, size: a.pieces.reduce((sum, [outer]) => sum + ringArea(flat(outer)), 0) }))
    .sort((a, b) => b.size - a.size);
  const seen = loaded(map);
  for (const names of kinds) {
    for (const { kind, pieces } of here) {
      if (!names[kind]) continue;
      const points = outline(pieces, at, most);
      if (!points) continue;
      // Every tile goes a little further than its edge, so whatever carries on in the next one shows.
      if (points.some((p) => p.lng < seen.west || p.lng > seen.east || p.lat > seen.north || p.lat < seen.south)) return { name: names[kind], points: [] };
      if (fits(points)) return { name: names[kind], points };
    }
  }
  return null;
}

/** Runs once the map is still and has all its tiles, or after a while if it never is. Gives back how to call it off. */
export function onceSettled(map: MapLibre, run: () => void): () => void {
  let done = false;
  const go = () => {
    if (done) return;
    stop();
    run();
  };
  const stop = () => {
    done = true;
    clearTimeout(timer);
    map.off('idle', go);
  };
  const timer = setTimeout(go, map.areTilesLoaded() && !map.isMoving() ? 0 : 5000);
  map.on('idle', go);
  return stop;
}
