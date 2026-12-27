import type { View } from './keep';

/** Room to leave free on each side, in pixels. */
export interface Room {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** How far the map's eye is above it, in screen heights. */
const EYE = 1.5;

/**
 * The view that shows all of these places as large as it can, in the middle of the room there is.
 * MapLibre works this out for a map seen from straight above. On one that leans back, what it finds is too small and too
 * low, because whatever is further up the screen is further away. The places are in map widths, from the top left.
 */
export function aim(places: [x: number, y: number][], w: number, h: number, room: Room, lean: number, closest: number): View | null {
  const wide = w - room.left - room.right, high = h - room.top - room.bottom;
  if (!places.length || wide <= 0 || high <= 0) return null;
  const eye = EYE * h, sin = Math.sin((lean * Math.PI) / 180), cos = Math.cos((lean * Math.PI) / 180);
  const xs = places.map(([x]) => x), ys = places.map(([, y]) => y);
  const middle = (all: number[]) => (Math.min(...all) + Math.max(...all)) / 2;
  const across = (all: number[]) => Math.max(...all) - Math.min(...all);
  let x = middle(xs), y = middle(ys);
  /** Pixels to a map width. */
  let scale = Math.min(wide / across(xs), high / across(ys), 512 * 2 ** closest);
  /** Where on the ground a point of the screen is, in pixels from the middle. */
  const ground = (sx: number, sy: number) => {
    const up = h / 2 - sy;
    const far = (up * eye) / (cos * eye - up * sin);
    return [((sx - w / 2) * (eye + far * sin)) / eye, -far];
  };
  // Moving changes how large it looks, and the other way round. Each time round is much closer than the last.
  for (let i = 0; i < 12; i++) {
    const seen = places.map(([px, py]) => {
      const far = (y - py) * scale;
      const small = eye / Math.max(eye * 0.1, eye + far * sin);
      return [w / 2 + (px - x) * scale * small, h / 2 - far * cos * small];
    });
    const sx = seen.map(([a]) => a), sy = seen.map(([, b]) => b);
    const is = ground(middle(sx), middle(sy)), should = ground(room.left + wide / 2, room.top + high / 2);
    x += (is[0] - should[0]) / scale;
    y += (is[1] - should[1]) / scale;
    scale = Math.min(scale * Math.min(wide / across(sx), high / across(sy)), 512 * 2 ** closest);
  }
  return { zoom: Math.log2(scale / 512), x: x * 512, y: y * 512 };
}
