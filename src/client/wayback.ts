import { type LatLng, distance } from '../shared/geo';
import type { Replay } from '../shared/protocol';

/** Metres between people who set off together, with poor GPS allowed for. */
const TOGETHER = 75;
/** Later than this after the start, a first point says where someone turned up and not where the game began. */
const LATE = 60_000;
/** Here there is nothing left to find. */
const BACK = 25;
/** Closer than this, everyone can see it already. Further than this, they have gone home. */
const WORTH = 50, GONE = 5000;

/** Where the game began: the middle of where most people set off. Nowhere if they did not start together. */
export function startOf(tracks: Replay['tracks'], startedAt: number): LatLng | null {
  const first = Object.values(tracks).filter((t) => t.length && t[0][0] - startedAt < LATE).map(([[, lat, lng]]) => ({ lat, lng }));
  const near = first.map((p) => first.filter((q) => distance(p, q) <= TOGETHER));
  const most = near.reduce((a, b) => (b.length > a.length ? b : a), []);
  if (most.length < 2 || most.length <= first.length / 2) return null;
  const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
  return { lat: mean(most.map((p) => p.lat)), lng: mean(most.map((p) => p.lng)) };
}

/** Not shown yet, on the way, or there. Once someone is there it stays away, or poor GPS would bring it up again and again. */
export type Stage = 'new' | 'going' | 'back';

/** The next stage, at this many metres from the start. No distance means that the phone does not know where it is, so nothing changes. */
export function stageAt(stage: Stage, metres: number | null): Stage {
  if (stage === 'back' || metres === null) return stage;
  if (stage === 'going') return metres <= BACK ? 'back' : 'going';
  return metres > WORTH && metres < GONE ? 'going' : 'new';
}
