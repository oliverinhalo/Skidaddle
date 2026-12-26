import { offset } from '../../shared/geo';
import type { Zone } from '../../shared/zone';

/** There are no tiles beyond this zoom. Closer in, the map draws the same ones larger. */
export const DEEPEST = 14;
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
