import { type LatLng, type XY, crosses, fromXY, pointInPolygon, sidesOf, toXY } from '../shared/geo';
import { type Zone, offDistance } from '../shared/zone';

/** How far from a corner to pass, in metres. */
const WIDE = 3;

/**
 * The next spot to walk to on the shortest way there that keeps out of every area that is off limits: a corner of
 * one, or the place itself once nothing is in the way. Null if there is no way that is `ok`.
 */
export function wayRound(z: Zone, from: LatLng, to: LatLng, ok: (at: LatLng) => boolean): LatLng | null {
  const rings = (z.off ?? []).map((area) => area.map((p) => toXY(p, from)));
  const free = (a: XY, b: XY) =>
    rings.every((ring) =>
      !pointInPolygon({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ring) && !ring.some((c, i) => crosses(a, b, c, ring[(i + 1) % ring.length])));
  const start = { x: 0, y: 0 };
  const goal = toXY(to, from);
  if (free(start, goal)) return to;

  const corners = rings.flatMap((ring) => {
    const sides = sidesOf(ring);
    return sides.flatMap(({ a, out }, i) => {
      const { out: before } = sides.at(i - 1)!;
      const lean = { x: out.x + before.x, y: out.y + before.y };
      const far = Math.hypot(lean.x, lean.y);
      const p = { x: a.x + (lean.x / far) * WIDE, y: a.y + (lean.y / far) * WIDE };
      const at = far && fromXY(p, from);
      return at && offDistance(z, at) > 0 && ok(at) ? [p] : [];
    });
  });
  // Worked back from the goal: how far it is from each corner, nearest first.
  const left = new Set(corners);
  const cost = new Map<XY, number>([[goal, 0]]);
  const near = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);
  let step = goal;
  while (true) {
    for (const p of left) {
      const via = cost.get(step)! + near(p, step);
      if (via < (cost.get(p) ?? Infinity) && free(p, step)) cost.set(p, via);
    }
    const next = [...left].filter((p) => cost.has(p)).sort((p, q) => cost.get(p)! - cost.get(q)!)[0];
    if (!next) break;
    left.delete(next);
    step = next;
  }
  const best = corners
    .filter((p) => cost.has(p) && near(start, p) > 0.5 && free(start, p))
    .sort((p, q) => near(start, p) + cost.get(p)! - near(start, q) - cost.get(q)!)[0];
  return best ? fromXY(best, from) : null;
}
