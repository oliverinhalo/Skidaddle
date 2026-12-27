import { type LatLng, distance } from '../shared/geo';
import { type GameView, OBJECTIVE_HOLD, OBJECTIVE_RANGE, type Objective, type PublicPlayer } from '../shared/protocol';
import type { Pip } from './map/engine';
import { clock } from './ui/format';

/** Near enough to want to see exactly how close is close enough. */
const APPROACH = 120;
/** Fills the gaps between the server's updates, so that a ring being held fills smoothly. */
export class Holding {
  private known = new Map<number | string, { held: number; at: number; rising: boolean }>();

  /** `full` is how long it takes, in milliseconds. */
  constructor(private full = OBJECTIVE_HOLD) {}

  /** Whether somebody was there, by the last word on it. */
  rising = (id: number | string) => !!this.known.get(id)?.rising;

  /** How much of it is done at this moment, from 0 to 1. */
  now(o: { id: number | string; held: number }, t: number): number {
    const was = this.known.get(o.id);
    let k = was;
    if (!k || k.held !== o.held) {
      k = { held: o.held, at: t, rising: o.held > (was?.held ?? 0) };
      this.known.set(o.id, k);
    }
    // The server speaks up at each quarter. With no word for longer than one takes, they have probably gone.
    const since = Math.min(t - k.at, this.full / 4 + 500);
    // Only the server can say that it is finished.
    return k.rising ? Math.max(k.held, Math.min(0.99, k.held + since / this.full)) : k.held;
  }
}

/** The server's own rule, which forgives a phone that is not sure where it is. */
export const onIt = (me: LatLng & { acc: number }, o: LatLng) => distance(me, o) <= OBJECTIVE_RANGE + Math.min(15, me.acc / 2);

export const nearestOf = (open: Objective[], me: LatLng) => [...open].sort((a, b) => distance(me, a) - distance(me, b))[0];

/** Their marks on the map, with the ground that counts once you are close. */
export const controlPips = (open: Objective[], me: LatLng | null, held: (o: Objective) => number): Pip[] =>
  open.map((o) => ({
    id: `control-${o.id}`, kind: 'control', side: 'runner', number: o.id, held: held(o), lat: o.lat, lng: o.lng,
    acc: me && distance(me, o) < APPROACH ? OBJECTIVE_RANGE : undefined,
  }));

type Ended = Pick<GameView, 'objectives' | 'vip' | 'winner' | 'startedAt' | 'endsAt' | 'endedAt'>;
type Ran = Pick<PublicPlayer, 'id' | 'name' | 'startRole' | 'caughtAt' | 'caughtHow'>;

/** The last runner was not caught, but went home. */
function goneHome(game: Ended, players: Ran[]): boolean {
  const runners = players.filter((p) => p.startRole === 'runner');
  if (game.winner !== 'hunters' || !runners.length || runners.some((p) => p.caughtAt === null)) return false;
  return runners.reduce((a, b) => (b.caughtAt! > a.caughtAt! ? b : a)).caughtHow === 'left';
}

/** Whoever the hunters needed longest for, once they have everybody. */
export function lastOne(game: Ended, players: Ran[]): string | null {
  const runners = players.filter((p) => p.startRole === 'runner' && p.caughtHow !== 'left');
  if (game.winner !== 'hunters' || runners.length < 2 || runners.some((p) => p.caughtAt === null)) return null;
  return runners.reduce((a, b) => (b.caughtAt! > a.caughtAt! ? b : a)).id;
}

/** Who won, for a phone in a pocket. */
export function endCall(game: Ended, players: Ran[]): string {
  if (game.winner === 'runners') return game.objectives || game.endedAt < game.endsAt ? 'Runners win!' : 'Time is up. Runners win!';
  if (players.find((p) => p.id === game.vip)?.caughtAt) return 'The VIP is caught. Hunters win!';
  if (goneHome(game, players)) return 'The last runner left. Hunters win!';
  const free = players.some((p) => p.startRole === 'runner' && p.caughtAt === null);
  return free ? 'Time is up. Hunters win!' : 'Everyone is caught. Hunters win!';
}

/** Why this side won, when it takes more than the usual words. */
export function verdictOf(game: Ended, players: Ran[]): string | null {
  const o = game.objectives;
  const vip = players.find((p) => p.id === game.vip);
  if (vip && vip.caughtAt !== null) return `${vip.name}, the VIP, was caught in ${clock(vip.caughtAt - game.startedAt)}`;
  if (vip && game.winner === 'runners' && !o?.total) return `${vip.name}, the VIP, got away`;
  if (goneHome(game, players)) return `The last runner left after ${clock(game.endedAt - game.startedAt)}`;
  if (!o?.total) return null;
  const left = o.total - o.taken;
  const took = clock(game.endedAt - game.startedAt);
  if (game.winner === 'runners') return left ? null : o.total === 1 ? `Objective taken in ${took}` : `All ${o.total} objectives taken in ${took}`;
  if (!left || !players.some((p) => p.startRole === 'runner' && p.caughtAt === null)) return null;
  return `Time ran out with ${left} of ${o.total} objective${o.total === 1 ? '' : 's'} left`;
}
