import type { PublicPlayer, StateMsg } from '../shared/protocol';
import type { Team } from '../shared/teams';

type Some = Pick<StateMsg, 'game' | 'you' | 'players'>;

/** Null in a game without teams. */
export function myTeam({ game, you, players }: Some): Team | null {
  const mine = players.find((p) => p.id === you.id)?.team;
  return game.teams?.list[mine ?? -1] ?? null;
}

/** Whether they are after the same thing as me. Another team of runners is not, though we run from the same hunters. */
export function withMe({ game, you, players }: Some, p: PublicPlayer): boolean {
  if (!game.teams || (p.role === 'out' && !p.waiting)) return true;
  return p.team === players.find((q) => q.id === you.id)?.team;
}

export interface Standing extends Team {
  /** Which team it is, for its colour. */
  id: number;
  place: number;
  size: number;
}

/** The teams with anyone in them or anything to show for it, best first. Level teams share a place. */
export function standings({ game, players }: Pick<StateMsg, 'game' | 'players'>): Standing[] {
  const all = (game.teams?.list ?? [])
    .map((t, id) => ({ ...t, id, size: players.filter((p) => p.team === id).length }))
    .filter((t) => t.size || t.points);
  return all.map((t) => ({ ...t, place: 1 + all.filter((o) => o.points > t.points).length })).sort((a, b) => a.place - b.place);
}

/** Whether every team that is still here has hunted as often as the others, so that their points can be compared. */
export function evenRounds(table: Standing[]): boolean {
  const here = table.filter((t) => t.size);
  return here.length > 1 && here[0].hunts > 0 && here.every((t) => t.hunts === here[0].hunts);
}

const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const listed = (names: string[]) => `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** How the teams stand, in a line. Names can be anything, so nothing here has to agree with them. */
export function standingLine(table: Standing[]): string {
  const best = table.filter((t) => t.place === 1);
  if (!best.length || !best[0].points) return '';
  const done = evenRounds(table);
  if (best.length > 1) return `${done ? 'A draw' : 'Level'} at ${points(best[0].points)}: ${listed(best.map((t) => t.name))}`;
  return `${done ? 'Winners' : 'In the lead'}: ${best[0].name}, with ${points(best[0].points)}`;
}
