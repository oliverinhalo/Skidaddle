import type { PublicPlayer, Replay, StateMsg } from '../shared/protocol';
import { listed } from './listed';
import { clock } from './ui/format';

export interface Lasted {
  id: string;
  name: string;
  side: 'hunter' | 'runner';
  /** Out of the whole game, from 0 to 1. */
  share: number;
  words: string;
}

/**
 * What there is to look at after a game with no map: a bar for each player, best first. It is how long they stayed
 * free, and in tag how long they were it. In sardines it is how long the first one stayed hidden, and how long everyone
 * else took to find them.
 */
export function lasted({ game, players }: Pick<StateMsg, 'game' | 'players'>, replay: Pick<Replay, 'log' | 'freed' | 'turns'> | null): Lasted[] {
  const { startedAt, endedAt } = game;
  const span = Math.max(1, endedAt - startedAt);
  const bar = (p: PublicPlayer, side: Lasted['side'], ms: number, words = clock(ms)): Lasted & { ms: number } =>
    ({ id: p.id, name: p.name, side, share: Math.max(0, Math.min(1, ms / span)), words, ms });
  const played = players.filter((p) => p.startRole !== 'out');
  const tidy = (bars: (Lasted & { ms: number })[]) => bars.map(({ ms, ...rest }) => rest);

  if (game.settings.play === 'tag') {
    return tidy(played.filter((p) => p.it).map((p) => bar(p, 'hunter', p.it!.time)).sort((a, b) => a.ms - b.ms));
  }
  if (game.settings.play === 'sardines') {
    const found = (replay?.log ?? []).filter((e) => e.kind === 'spotted');
    if (!replay) return [];
    const first = found[0]?.at;
    return tidy(played.map((p) => {
      const mine = found.find((e) => e.id === p.id);
      if (mine) return bar(p, 'hunter', mine.at - startedAt);
      if (p.startRole === 'hunter') return bar(p, 'hunter', (p.caughtAt ?? endedAt) - startedAt, p.caughtAt === null ? 'Still looking' : 'Left');
      return first ? bar(p, 'runner', first - startedAt, `Hid for ${clock(first - startedAt)}`) : bar(p, 'runner', span, 'Never found');
    }).sort((a, b) => Number(a.side === 'hunter') - Number(b.side === 'hunter') || a.ms - b.ms));
  }
  return tidy(played.filter((p) => p.startRole === 'runner').map((p) => {
    // Somebody who hunted first has only run since then.
    const from = replay?.turns?.findLast((t) => t.id === p.id && t.role === 'runner')?.at ?? startedAt;
    const until = p.caughtAt ?? endedAt;
    const frozen = (replay?.freed ?? []).filter((f) => f.id === p.id && f.at >= from).reduce((sum, f) => sum + f.until - f.at, 0);
    const away = p.caughtAt === null && game.winner === 'runners';
    return bar(p, 'runner', Math.max(0, until - from - frozen), away && !frozen ? 'Got away' : undefined);
  }).sort((a, b) => b.ms - a.ms));
}

/** Row after row of the same says no more than one of them. Who it is about keeps their own. */
export function together(bars: Lasted[], you: string): Lasted[] {
  const same = (a: Lasted, b: Lasted) => a.words === b.words && a.side === b.side && a.share === b.share;
  return bars.flatMap((b) => {
    if (b.id === you) return [b];
    const all = bars.filter((other) => other.id !== you && same(other, b));
    if (all.length < 4) return [b];
    const more = all.length - 3;
    return all[0] === b ? [{ ...b, name: listed([...all.slice(0, 3).map((other) => other.name), `${more} ${more === 1 ? 'other' : 'others'}`]) }] : [];
  });
}
