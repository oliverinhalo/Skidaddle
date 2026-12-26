import { type LatLng, pointInPolygon, toXY } from '../shared/geo';
import { OFF_LIMITS } from '../shared/zone';

interface Marked {
  list: LatLng[][];
  /** The one being changed. Any other tap begins a new one if there is none. */
  active: number | null;
}
/** Areas that are off limits, while the host marks them. */
export interface Areas extends Marked {
  past: Marked[];
  /** Which corner was dragged last, because a whole drag is one step to undo. */
  dragged: string | null;
}

export const areasOf = (list: LatLng[][] = []): Areas => ({ list, active: null, past: [], dragged: null });

const change = (s: Areas, list: LatLng[][], active: number | null, dragged: string | null = null): Areas => ({
  list, active, dragged,
  past: dragged && dragged === s.dragged ? s.past : [...s.past, { list: s.list, active: s.active }],
});
const swap = (s: Areas, area: LatLng[]) => s.list.map((a, i) => (i === s.active ? area : a));
const under = (area: LatLng[], p: LatLng) => area.length > 2 && pointInPolygon({ x: 0, y: 0 }, area.map((q) => toXY(q, p)));

/** Picks the area that was tapped, or adds a corner, to a new one if none is being changed. */
export function tapArea(s: Areas, p: LatLng): Areas {
  const area = s.active === null ? null : s.list[s.active];
  const here = s.list.findLastIndex((a) => under(a, p));
  if (here >= 0 && here !== s.active && !(area && area.length < 3)) return { ...s, active: here, dragged: null };
  if (!area) return s.list.length < OFF_LIMITS.most ? change(s, [...s.list, [p]], s.list.length) : s;
  return area.length < OFF_LIMITS.maxPoints ? change(s, swap(s, [...area, p]), s.active) : s;
}

export function moveCorner(s: Areas, corner: number, to: LatLng): Areas {
  if (s.active === null) return s;
  return change(s, swap(s, s.list[s.active].map((p, i) => (i === corner ? to : p))), s.active, `${s.active} ${corner}`);
}

/** A shape from the map, in place of the corner that was tapped. */
export const takeShape = (s: Areas, shape: LatLng[]) => (s.active === null ? s : change(s, swap(s, shape), null));
export const remove = (s: Areas) => (s.active === null ? s : change(s, s.list.filter((_, i) => i !== s.active), null));
/** Nothing is being changed any more, and whatever was only begun goes. */
export const finish = (s: Areas): Areas => ({ ...s, list: s.list.filter((a) => a.length > 2), active: null, dragged: null });

export function undo(s: Areas): Areas {
  const before = s.past.at(-1);
  return before ? { ...before, past: s.past.slice(0, -1), dragged: null } : s;
}
