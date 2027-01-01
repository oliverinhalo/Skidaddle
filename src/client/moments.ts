import { type LatLng, distance, lerpLatLng } from '../shared/geo';
import type { Freed, GameView, PublicPlayer, Replay, Role, Track } from '../shared/protocol';
import { infectionOn } from '../shared/settings';

/** Where someone was at a given time, from the points recorded along their route. */
export function placeAt(track: Track, t: number): LatLng | null {
  if (!track.length || t < track[0][0]) return null;
  let lo = 0, hi = track.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = track[lo], b = track[lo + 1];
  const from = { lat: a[1], lng: a[2] };
  return b ? lerpLatLng(from, { lat: b[1], lng: b[2] }, (t - a[0]) / (b[0] - a[0])) : from;
}

/** Whether they were waiting to be set free at a given time, and so out of the chase. */
export const waitingAt = (freed: Freed[], id: string, t: number) => freed.some((f) => f.id === id && t >= f.at && t < f.until);

type Game = Pick<GameView, 'settings' | 'startedAt' | 'endedAt'>;

/** Which side somebody was on at a given time before they were caught. The first change says what they were until then. */
function roleAt(p: PublicPlayer, turns: NonNullable<Replay['turns']>, t: number): Role {
  const mine = turns.filter((c) => c.id === p.id);
  if (!mine.length) return p.startRole;
  return mine.findLast((c) => c.at <= t)?.role ?? (mine[0].role === 'hunter' ? 'runner' : 'hunter');
}

/** Everyone who was in the chase at a given time, on the side they were on by then. */
export function chaseAt(game: Pick<Game, 'settings'>, players: PublicPlayer[], { tracks, freed, turns = [] }: Pick<Replay, 'tracks' | 'freed' | 'turns'>, t: number) {
  return players.flatMap((p) => {
    if (!tracks[p.id] || p.startRole === 'out') return [];
    const caught = p.caughtAt !== null && t >= p.caughtAt;
    if (caught && (!infectionOn(game.settings) || p.caughtHow === 'left')) return [];
    if (waitingAt(freed, p.id, t)) return [];
    const here = placeAt(tracks[p.id], t);
    const side: 'hunter' | 'runner' = caught || roleAt(p, turns, t) === 'hunter' ? 'hunter' : 'runner';
    return here ? [{ p, here, side }] : [];
  });
}

/** The map looks this often for somebody who is about to leave the picture, and this many looks ahead. */
const LOOKS = 240;
const AHEAD = 20;
/** There is a little room around the zone on the screen. */
const ROOM = 1.1;

/**
 * How close the replay can look at a given time: the number of times the zone has shrunk by then, or fewer while
 * somebody in the chase is still further out. It draws back before they get there, and not when they are gone.
 */
export function closeUp(game: Game, players: PublicPlayer[], replay: Pick<Replay, 'tracks' | 'freed' | 'turns' | 'plan'>): (t: number) => number {
  if (!replay.plan) return () => 0;
  const { circles, windows } = replay.plan;
  const step = Math.max(1, game.endedAt - game.startedAt) / LOOKS;
  const looks = Array.from({ length: LOOKS + 1 }, (_, i) => {
    const t = game.startedAt + step * i;
    let close = windows.filter((w) => w.end <= t).length;
    const chase = close ? chaseAt(game, players, replay, t) : [];
    while (close && chase.some(({ here }) => distance(here, circles[close].c) > circles[close].r * ROOM)) close--;
    return close;
  });
  return (t) => {
    const i = Math.min(LOOKS, Math.max(0, Math.floor((t - game.startedAt) / step)));
    return Math.min(...looks.slice(i, i + AHEAD + 1));
  };
}

export interface Moment {
  kind: 'first' | 'shave' | 'last';
  /** Server time. */
  at: number;
  runner: string;
  hunter: string | null;
  /** Caught by the zone and not by a person. */
  zone?: boolean;
  /** For a close shave. */
  metres?: number;
  place: LatLng | null;
}

/** They have to have been this far apart first, or everyone's closest call would be the starting line. */
const APART = 60;
/** Nearer than this and it was a close shave. */
const SHAVE = 40;
/** The run-up to being caught is not an escape. */
const RUN_UP = 45_000;

/** The parts of a game worth watching again, in the order they happened. */
export function momentsOf(game: Pick<GameView, 'hideUntil' | 'endedAt'>, players: PublicPlayer[], replay: Replay): Moment[] {
  const { tracks } = replay;
  const freed = replay.freed ?? [];
  const runners = players.filter((p) => p.startRole === 'runner');
  const moments: Moment[] = [];

  // Somebody set free again was still caught, and may well have been the first.
  const caught = runners.flatMap((p) => [
    ...freed.filter((f) => f.id === p.id).map((f) => ({ id: p.id, at: f.at, by: f.by, zone: false, undone: true })),
    ...(p.caughtAt !== null && p.caughtHow !== 'left' ? [{ id: p.id, at: p.caughtAt, by: p.caughtBy, zone: p.caughtHow === 'zone', undone: false }] : []),
  ]).sort((a, b) => a.at - b.at);
  const last = caught.findLast((c) => !c.undone);
  for (const [kind, c] of [['first', caught[0]], ['last', last]] as const) {
    if (!c || (kind === 'last' && c === caught[0])) continue;
    moments.push({ kind, at: c.at, runner: c.id, hunter: c.by, ...(c.zone && { zone: true }), place: placeAt(tracks[c.id] ?? [], c.at) });
  }

  let best: Moment | null = null;
  for (const r of runners) {
    const free = r.caughtAt === null ? game.endedAt : r.caughtAt - RUN_UP;
    const undone = freed.filter((f) => f.id === r.id);
    for (const h of players) {
      if (h.id === r.id || !tracks[h.id]) continue;
      // A caught runner counts as a hunter from then on.
      const from = Math.max(game.hideUntil, h.startRole === 'hunter' ? 0 : h.startRole === 'runner' && h.role === 'hunter' ? (h.caughtAt ?? Infinity) : Infinity);
      let apart = false;
      for (const [at, lat, lng] of tracks[r.id] ?? []) {
        if (at < from || at > free) continue;
        // Being caught and set free again was no escape, and they start out right beside whoever is guarding them.
        if (undone.some((f) => at > f.at - RUN_UP && at <= f.until)) {
          apart = false;
          continue;
        }
        const them = placeAt(tracks[h.id], at);
        if (!them) continue;
        const metres = distance({ lat, lng }, them);
        if (metres > APART) apart = true;
        else if (apart && metres < Math.min(SHAVE, best?.metres ?? Infinity)) {
          best = { kind: 'shave', at, runner: r.id, hunter: h.id, metres, place: { lat, lng } };
        }
      }
    }
  }
  if (best) moments.push(best);
  return moments.sort((a, b) => a.at - b.at);
}
