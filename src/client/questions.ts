import { fromXY } from '../shared/geo';
import type { GameEvent } from '../shared/protocol';
import { type Ask, type Asking, type Clue, mayBe } from '../shared/questions';
import { type ZoneState, circleAt, insideZone } from '../shared/zone';
import { listed } from './listed';
import { metres } from './ui/format';

/** Yes, no, and no after a yes. */
const SAYS: Record<Ask, (who: string, far: string) => [string, string, string]> = {
  near: (who, far) => [`Within ${far} of ${who}`, `More than ${far} from ${who}`, 'Further away'],
  north: (who) => [`North of ${who}`, `South of ${who}`, 'South'],
  east: (who) => [`East of ${who}`, `West of ${who}`, 'West'],
  middle: (who) => [`Nearer the middle than ${who}`, `Further out than ${who}`, 'Further out'],
};

/** What a question brought, for the hunters. */
export function clueWords(c: Clue, who: string, nameOf: (id: string) => string): string {
  const [is, isNot, rest] = SAYS[c.ask](who, metres(c.metres));
  const names = (ids: string[]) => (ids.length > 4 ? `${ids.length} runners` : listed(ids.map(nameOf)));
  if (!c.yes.length && !c.no.length) return 'No answer. The last ping saw nobody.';
  if (!c.yes.length) return `${isNot}: ${names(c.no)}.`;
  return `${is}: ${names(c.yes)}.${c.no.length ? ` ${rest}: ${names(c.no)}.` : ''}`;
}

const TOLD: Record<Ask, (far: string) => [string, string]> = {
  near: (far) => [`within ${far} of them`, `more than ${far} away`],
  north: () => ['north of them', 'south of them'],
  east: () => ['east of them', 'west of them'],
  middle: () => ['nearer the middle than them', 'further out than them'],
};

/** What a hunter has just found out about this runner. */
export function askedWords({ ask, metres: m, yes, decoy }: Extract<GameEvent, { kind: 'asked' }>, who: string): string {
  const what = TOLD[ask](metres(m))[yes ? 0 : 1];
  return decoy ? `${who} thinks you were ${what}. That was your decoy.` : `${who} knows you were ${what}`;
}

/** Across the zone, this many spots are tried each way. */
const TRIED = 48;
/** Percent of the zone they could have been in, by the answers so far. Null if there are none about them. */
export function shareOf(zone: ZoneState, { at, clues }: Pick<Asking, 'at' | 'clues'>, id: string): number | null {
  const about = clues.filter((c) => c.yes.includes(id) || c.no.includes(id));
  if (!about.length) return null;
  const { c, r } = circleAt(zone, at);
  let all = 0, left = 0;
  for (let i = 0; i < TRIED; i++) {
    for (let j = 0; j < TRIED; j++) {
      const spot = fromXY({ x: r * ((2 * i + 1) / TRIED - 1), y: r * ((2 * j + 1) / TRIED - 1) }, c);
      if (!insideZone(zone, spot, at)) continue;
      all++;
      if (mayBe(about, id, spot)) left++;
    }
  }
  return all ? Math.max(1, Math.round((100 * left) / all)) : null;
}

export const questionsLeft = ({ left }: Asking) => (left ? `${left} question${left === 1 ? '' : 's'} left` : 'No questions until the next ping');
