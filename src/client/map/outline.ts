import { type LatLng, type XY, fromXY, ringArea, selfIntersects, toXY } from '../../shared/geo';

/** One piece of an area, as the map has it: an outer ring and any holes, in longitude and latitude. */
export type Piece = number[][][];

/** Cells across the longer side. Enough for about 4 m in a big park, and quick enough on an old phone. */
const CELLS = 480;

/**
 * The map comes in square tiles, so one park is several pieces that overlap a little. They are painted onto a
 * grid, which joins them whatever their shapes. The part under the tap is then traced, and its edge
 * simplified to as many corners as somebody can still drag about.
 */
export function outline(pieces: Piece[], tap: LatLng, most: number): LatLng[] | null {
  const shapes = pieces.map((rings) => rings.map((ring) => ring.map(([lng, lat]) => toXY({ lat, lng }, tap))));
  const all = shapes.flatMap(([outer]) => outer ?? []);
  if (!all.length) return null;
  const [left, right, low, high] = [
    all.reduce((v, p) => Math.min(v, p.x), Infinity), all.reduce((v, p) => Math.max(v, p.x), -Infinity),
    all.reduce((v, p) => Math.min(v, p.y), Infinity), all.reduce((v, p) => Math.max(v, p.y), -Infinity),
  ];
  const cell = Math.max(0.1, Math.max(right - left, high - low) / CELLS);
  // One empty cell all the way round, so that the edge can always be walked.
  const wide = Math.ceil((right - left) / cell) + 2, tall = Math.ceil((high - low) / cell) + 2;
  const grid = new Uint8Array(wide * tall);
  for (const rings of shapes) paint(grid, wide, tall, rings.map((ring) => ring.map((p) => ({ x: (p.x - left) / cell + 1, y: (p.y - low) / cell + 1 }))));

  const start = Math.floor(-low / cell + 1) * wide + Math.floor(-left / cell + 1);
  if (grid[start] !== 1) return null;
  flood(grid, wide, start);
  const edge = walk(grid, wide).map((p) => ({ x: (p.x - 1) * cell + left, y: (p.y - 1) * cell + low }));
  const ring = simplify(edge, cell, most);
  return ring && ring.map((p) => fromXY(p, tap));
}

/** Sets every cell whose middle is inside. Holes stay as they were, since another piece may cover them. */
function paint(grid: Uint8Array, wide: number, tall: number, rings: XY[][]) {
  for (let y = 0; y < tall; y++) {
    const at: number[] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (a.y > y + 0.5 !== b.y > y + 0.5) at.push(a.x + ((y + 0.5 - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    at.sort((a, b) => a - b);
    for (let i = 0; i + 1 < at.length; i += 2) grid.fill(1, y * wide + Math.max(0, Math.ceil(at[i] - 0.5)), y * wide + Math.max(0, Math.ceil(at[i + 1] - 0.5)));
  }
}

/** Marks everything joined to a cell with a 2. */
function flood(grid: Uint8Array, wide: number, start: number) {
  const next = [start];
  grid[start] = 2;
  while (next.length) {
    const at = next.pop()!;
    for (const n of [at - 1, at + 1, at - wide, at + wide]) {
      if (grid[n] !== 1) continue;
      grid[n] = 2;
      next.push(n);
    }
  }
}

/** The middle of every side along the outer edge of what is marked, in order. Holes are not visited. */
function walk(grid: Uint8Array, wide: number): XY[] {
  const first = grid.indexOf(2);
  const [x0, y0] = [first % wide, Math.floor(first / wide)];
  const marked = (x: number, y: number) => grid[y * wide + x] === 2;
  // Along the bottom of the first cell, with the area always on the left.
  let x = x0, y = y0, dx = 1, dy = 0;
  const path: XY[] = [];
  do {
    path.push({ x: x + dx / 2, y: y + dy / 2 });
    x += dx;
    y += dy;
    // The cells ahead of this corner, to the left and to the right of the way it goes.
    const ahead = (side: number) => marked(x + (dx - dy * side - 1) / 2, y + (dy + dx * side - 1) / 2);
    if (!ahead(1)) [dx, dy] = [-dy, dx];
    else if (ahead(-1)) [dx, dy] = [dy, -dx];
  } while (x !== x0 || y !== y0 || dx !== 1 || dy !== 0);
  return path;
}

/** The fewest corners that stay close to an edge, allowing more and more error until there are few enough. */
function simplify(edge: XY[], cell: number, most: number): XY[] | null {
  // Its two ends are the points furthest apart, or nearly.
  const far = (from: XY) => edge.reduce((best, p, i) => (Math.hypot(p.x - from.x, p.y - from.y) > Math.hypot(edge[best].x - from.x, edge[best].y - from.y) ? i : best), 0);
  const a = far(edge[0]);
  const turned = [...edge.slice(a), ...edge.slice(0, a), edge[a]];
  const b = turned.reduce((best, p, i) => (Math.hypot(p.x - turned[0].x, p.y - turned[0].y) > Math.hypot(turned[best].x - turned[0].x, turned[best].y - turned[0].y) ? i : best), 0);
  // Nobody would notice three cells at this size, so no corner is spent on less. Unless it is only a thin strip.
  const least = Math.min(3 * cell, Math.sqrt(ringArea(edge)) / 40);
  for (let error = Math.max(cell, least); error < cell * CELLS; error *= 1.25) {
    const keep = new Set([0, b]);
    const split = (from: number, to: number) => {
      let worst = error, at = 0;
      const p = turned[from], q = turned[to];
      const long = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      for (let i = from + 1; i < to; i++) {
        const off = Math.abs((q.x - p.x) * (p.y - turned[i].y) - (p.x - turned[i].x) * (q.y - p.y)) / long;
        if (off > worst) [worst, at] = [off, i];
      }
      if (!at) return;
      keep.add(at);
      split(from, at);
      split(at, to);
    };
    split(0, b);
    split(b, turned.length - 1);
    if (keep.size > most) continue;
    const ring = [...keep].sort((m, n) => m - n).map((i) => turned[i]);
    if (ring.length < 3 || ringArea(ring) < 1) return null;
    if (!selfIntersects(ring)) return ring;
  }
  return null;
}
