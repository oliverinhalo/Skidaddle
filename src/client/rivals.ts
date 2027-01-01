import type { PastGame } from './history';

/** Somebody you play with, and who gets whom. */
export interface Rival {
  name: string;
  games: number;
  /** How often you caught them, and they caught you. */
  yours: number;
  theirs: number;
}

/**
 * Added up from the games on this phone. Everyone is somebody new to the server in every game, so people go by their
 * name here, however they wrote it that day. Bots are nobody's friends.
 */
export function rivals(games: PastGame[]): Rival[] {
  const all = new Map<string, Rival>();
  for (const game of games) {
    // Whoever was the referee met nobody.
    if (game.practice || game.players.some((p) => p.id === game.me && p.startRole === 'out')) continue;
    // Somebody who was set free can be caught twice, which only the log knows. It may not have come through.
    const logged = game.log.flatMap((e) => (e.kind === 'caught' ? [{ id: e.id, by: e.by }] : []));
    const catches = logged.length ? logged : game.players.map((p) => ({ id: p.id, by: p.caughtBy }));
    const seen = new Set<string>();
    for (const p of game.players) {
      const key = p.name.toLowerCase();
      if (p.id === game.me || p.startRole === 'out') continue;
      // The newest game comes first, so its spelling is the one that stays.
      const rival = all.get(key) ?? { name: p.name, games: 0, yours: 0, theirs: 0 };
      all.set(key, rival);
      if (!seen.has(key)) rival.games++;
      seen.add(key);
      rival.yours += catches.filter((c) => c.id === p.id && c.by === game.me).length;
      rival.theirs += catches.filter((c) => c.id === game.me && c.by === p.id).length;
    }
  }
  return [...all.values()].sort((a, b) => b.games - a.games || b.yours + b.theirs - a.yours - a.theirs);
}
