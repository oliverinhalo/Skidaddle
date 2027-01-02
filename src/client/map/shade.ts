import { type LatLng, circleRing, fromXY } from '../../shared/geo';
import type { Clue } from '../../shared/questions';
import { type Zone, baseRing, insideBase } from '../../shared/zone';

/** Dots along the longer side of the picture. */
const SIZE = 1024;
/** What is left of the dark where every one of them could have been. */
const CLEAR = 0.02;

const across = ({ lng }: LatLng) => (lng + 180) / 360;
const down = ({ lat }: LatLng) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const round = ({ at, metres }: Clue, n?: number) => circleRing({ x: 0, y: 0 }, metres, n).map((p) => fromXY(p, at));
const isRound = (c: Clue) => c.ask === 'near' || c.ask === 'middle';

/** The box round a zone, as [west, north, east, south]. */
function box(ring: LatLng[]) {
  const lats = ring.map((p) => p.lat), lngs = ring.map((p) => p.lng);
  return [Math.min(...lngs), Math.max(...lats), Math.max(...lngs), Math.min(...lats)] as const;
}

/**
 * Darkens the zone where nobody can have been: the more of them could have been somewhere, the lighter it is.
 * Gives back where the corners of the picture go on the map.
 */
export function shade(canvas: HTMLCanvasElement, base: Zone, clues: Clue[], ids: string[], colour: string): [number, number][] {
  const ring = baseRing(base);
  const [west, north, east, south] = box(ring);
  const from = { lat: north, lng: west }, to = { lat: south, lng: east };
  const k = SIZE / Math.max(across(to) - across(from), down(to) - down(from));
  const x = (p: LatLng) => (across(p) - across(from)) * k, y = (p: LatLng) => (down(p) - down(from)) * k;
  const w = canvas.width = Math.ceil(x(to)), h = canvas.height = Math.ceil(y(to));
  const g = canvas.getContext('2d')!;
  const outline = (points: LatLng[]) => {
    points.forEach((p, i) => (i ? g.lineTo(x(p), y(p)) : g.moveTo(x(p), y(p))));
    g.closePath();
  };
  g.beginPath();
  outline(ring);
  g.fillStyle = colour;
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.globalAlpha = 1 - CLEAR ** (1 / ids.length);
  for (const id of ids) {
    g.save();
    for (const c of clues) {
      const yes = c.yes.includes(id);
      if (!yes && !c.no.includes(id)) continue;
      g.beginPath();
      if (isRound(c)) {
        outline(round(c));
        if (!yes) g.rect(0, 0, w, h);
      } else if (c.ask === 'north') {
        const line = Math.max(0, Math.min(h, y(c.at)));
        if (yes) g.rect(0, 0, w, line);
        else g.rect(0, line, w, h - line);
      } else {
        const line = Math.max(0, Math.min(w, x(c.at)));
        if (yes) g.rect(line, 0, w - line, h);
        else g.rect(0, 0, line, h);
      }
      g.clip('evenodd');
    }
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  return [[west, north], [east, north], [east, south], [west, south]];
}

const STEPS = 180;
/** The lines the questions drew, as far as they are in the zone. */
export function edges(base: Zone, clues: Clue[]): number[][][] {
  const [west, north, east, south] = box(baseRing(base));
  const along = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
  return clues.flatMap((c) => {
    const line = isRound(c) ? round(c, STEPS)
      : c.ask === 'north' ? along.map((t) => ({ lat: c.at.lat, lng: west + (east - west) * t }))
      : along.map((t) => ({ lat: south + (north - south) * t, lng: c.at.lng }));
    if (isRound(c)) line.push(line[0]);
    const runs: number[][][] = [[]];
    for (const p of line) {
      if (insideBase(base, p)) runs.at(-1)!.push([p.lng, p.lat]);
      else if (runs.at(-1)!.length) runs.push([]);
    }
    return runs.filter((run) => run.length > 1);
  });
}
