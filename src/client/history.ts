import { useEffect } from 'react';
import { type LogEntry, type Replay, type Side, type StateMsg, type Track, isReferee, wonBy } from '../shared/protocol';
import { type Play, playOf } from '../shared/settings';
import type { Team } from '../shared/teams';
import type { Zone } from '../shared/zone';
import type { LoggedPlayer } from './log';
import { store } from './platform';
import { nameFor } from './zones';

/**
 * A finished game as this phone keeps it: the result, what happened, and the way this phone went. Everyone was told
 * that the locations of a game are deleted, so nobody else's are in here, and it never leaves the phone.
 */
export interface PastGame {
  id: string;
  practice: boolean;
  startedAt: number;
  endedAt: number;
  winner: Side | null;
  /** The player on this phone. */
  me: string;
  zone: Zone | null;
  /** What the zone was called, if the phone knew. */
  place: string | null;
  players: LoggedPlayer[];
  teams: Pick<Team, 'name'>[] | null;
  log: LogEntry[];
  route: [lat: number, lng: number][];
  /** How it was played indoors, where there is no zone and no route. */
  play?: Play;
  winners?: string[];
}

/** A few years of weekends, in about a third of the room a website gets. */
const MOST = 100;
/** Enough to draw a route by, however long the game was. */
const ROUTE_POINTS = 400;

const keyOf = (id: string) => `history.${id}`;
const known = (): string[] => {
  const ids = store.get<unknown>('history', []);
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
};

/** Fewer points, evenly taken, and always the last one. */
function thin(track: Track): PastGame['route'] {
  const step = Math.max(1, (track.length - 1) / (ROUTE_POINTS - 1));
  const picked = track.length ? Array.from({ length: Math.floor((track.length - 1) / step) + 1 }, (_, i) => track[Math.round(i * step)]) : [];
  return picked.map(([, lat, lng]) => [Number(lat.toFixed(5)), Number(lng.toFixed(5))]);
}

/** Keeps a finished game. What happened comes a moment after the result, or not until the next visit. */
export function keepGame({ game, you, players }: StateMsg, replay: Replay | null) {
  const me = players.find((p) => p.id === you.id);
  if (game.phase !== 'ended' || !me || (me.startRole === 'out' && !isReferee(me, game.phase))) return;
  // Rounds share a code, and codes are used again.
  const id = `${game.code} ${game.endedAt}`;
  let ids = known();
  if (ids.includes(id) && !replay) return;
  const play = playOf(game.settings);
  const past: PastGame = {
    id, practice: game.practice, startedAt: game.startedAt, endedAt: game.endedAt, winner: game.winner, me: me.id,
    zone: game.zone, place: (game.zone && nameFor(game.zone)?.name) ?? null,
    players: players.filter((p) => p.startRole !== 'out' || isReferee(p, game.phase)).map(({ id, name, startRole, catches, distance, caughtAt, caughtBy, caughtHow, caughtProof, team, it }) =>
      ({ id, name, startRole, catches, distance: Math.round(distance), caughtAt, caughtBy, caughtHow, caughtProof, team, ...(it && { it }) })),
    teams: game.teams?.list.map(({ name }) => ({ name })) ?? null,
    log: replay?.log ?? [],
    route: thin(replay?.tracks[me.id] ?? []),
    ...(play && { play }),
    ...(game.winners && { winners: game.winners }),
  };
  ids = [id, ...ids.filter((was) => was !== id)];
  for (const old of ids.splice(MOST)) store.drop(keyOf(old));
  // Full, so the oldest make room. With no room even then, there is nothing to list.
  while (!store.set(keyOf(id), past)) {
    if (ids.length < 2) return;
    store.drop(keyOf(ids.pop()!));
  }
  store.set('history', ids);
}

/** Keeps the game on the results screen. */
export const useKept = (state: StateMsg, replay: Replay | null) =>
  useEffect(() => keepGame(state, replay), [state.game.code, state.game.endedAt, replay]);

export const pastCount = () => known().length;

/** Newest first. Takes nothing on trust: what was saved may be from an older version, or damaged. */
export function pastGames(): PastGame[] {
  return known().flatMap((id) => {
    const past = store.get<Partial<PastGame> | null>(keyOf(id), null);
    const whole = past && past.id === id && Number.isFinite(past.startedAt) && Number.isFinite(past.endedAt)
      && [past.players, past.log, past.route].every(Array.isArray) && past.players!.some((p) => p?.id === past.me);
    return whole ? [past as PastGame] : [];
  });
}

/** What comes back puts them where they were. */
export function forgetGames(gone = known()): () => void {
  const ids = known();
  const kept = gone.map((id) => [id, store.get<unknown>(keyOf(id), null)] as const);
  store.set('history', ids.filter((id) => !gone.includes(id)));
  for (const id of gone) store.drop(keyOf(id));
  return () => {
    for (const [id, past] of kept) if (past) store.set(keyOf(id), past);
    // One may have been played since.
    store.set('history', [...known().filter((id) => !ids.includes(id)), ...ids]);
  };
}

/** Whether the side that this phone's player began on won. A referee has none. */
export function won(past: PastGame): boolean | null {
  const me = past.players.find((p) => p.id === past.me)!;
  return me.startRole === 'out' ? null : wonBy({ winner: past.winner, winners: past.winners ?? null }, me);
}
