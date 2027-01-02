import { NOISES, type GameView, type Noise, type PublicPlayer, type Role, type StateMsg } from '../shared/protocol';
import { type Play, type Settings, playOf } from '../shared/settings';
import { clock } from './ui/format';

/** What is said about a game in a house: how each way to play goes, and what its two sides are called. */
export interface Way {
  name: string;
  /** On its button in the lobby. */
  short: string;
  hunter: string;
  runner: string;
  /** What to do, for whoever gets that side. */
  hunt: string;
  run: string;
}

export const WAYS: Record<Play, Way> = {
  hide: {
    name: 'Hide and seek', short: 'Hunters look for everyone else', hunter: 'Hunter', runner: 'Runner',
    hunt: 'Listen for the squeaks, and find them all before time is up.',
    run: 'Hide. Your phone squeaks now and then, so you may want to move after that.',
  },
  tag: {
    name: 'Tag', short: 'The least time as it wins', hunter: 'It', runner: 'Runner',
    hunt: 'Tag somebody, and they are it. The least time as it wins.',
    run: 'Keep away from whoever is it. The least time as it wins.',
  },
  freeze: {
    name: 'Freeze tag', short: 'Friends free the frozen', hunter: 'Hunter', runner: 'Runner',
    hunt: 'Freeze them all before time is up.',
    run: 'Caught means frozen, until a friend sets you free. Do the same for them.',
  },
  sardines: {
    name: 'Sardines', short: 'One hides, everyone looks', hunter: 'Looking', runner: 'Hiding',
    hunt: 'Find whoever hides, and squeeze in with them. Do not be the last.',
    run: 'Stay hidden. Whoever finds you hides with you.',
  },
};

/** What somebody on this side is called, as on the scoreboard. */
export function sideName(s: Pick<Settings, 'indoors' | 'play'>, role: Exclude<Role, 'out'>): string {
  const play = playOf(s);
  return play ? WAYS[play][role] : role === 'hunter' ? 'Hunter' : 'Runner';
}

/** How long somebody has been it by now. */
export const itFor = ({ it }: Pick<PublicPlayer, 'it'>, now: number) => (it ? it.time + (it.since === null ? 0 : Math.max(0, now - it.since)) : 0);

/** How it stands, in the few words that fit on the scoreboard. */
export function standing({ game, you, players }: Pick<StateMsg, 'game' | 'you' | 'players'>, now: number): string {
  const count = (role: Role) => players.filter((p) => p.role === role).length;
  const left = count('runner');
  switch (game.settings.play) {
    case 'tag': {
      const me = players.find((p) => p.id === you.id);
      return me?.it ? `${clock(itFor(me, now))} as it` : `${left} running`;
    }
    case 'freeze': {
      const frozen = players.filter((p) => p.waiting).length;
      return frozen ? `${left} free, ${frozen} frozen` : `${left} free`;
    }
    case 'sardines':
      return `${count('hunter')} looking`;
    default:
      return `${left} runner${left === 1 ? '' : 's'} left`;
  }
}

export interface Group {
  title: string;
  side: 'hunter' | 'runner' | 'out';
  members: PublicPlayer[];
}

/** Everyone, by where they stand, those to go by first. */
export function inGroups({ game, players }: Pick<StateMsg, 'game' | 'players'>): Group[] {
  const { play } = game.settings;
  const are = (role: Role) => players.filter((p) => p.role === role);
  const waiting = players.filter((p) => p.waiting);
  const gone = players.filter((p) => p.role === 'out' && p.startRole !== 'out' && !p.waiting);
  const hunters: Group = { title: play === 'sardines' ? 'Still looking' : 'Hunters', side: 'hunter', members: are('hunter') };
  const runners: Group = { title: play === 'sardines' ? 'Hiding together' : play === 'freeze' ? 'Free' : 'Not caught yet', side: 'runner', members: are('runner') };
  return [
    ...(play === 'sardines' ? [hunters, runners] : [runners, { title: 'Frozen', side: 'out', members: waiting } satisfies Group, hunters]),
    { title: 'Out', side: 'out', members: gone },
  ];
}

/** What the phones of those who hide sound like, in words. */
export const SOUNDS_LIKE: Record<Noise, { name: string; does: string; loud: string }> = {
  squeak: { name: 'Squeak', does: 'squeaks', loud: 'Squeak!' },
  quack: { name: 'Quack', does: 'quacks', loud: 'Quack!' },
  meow: { name: 'Meow', does: 'meows', loud: 'Meow!' },
  cuckoo: { name: 'Cuckoo', does: 'calls', loud: 'Cuckoo!' },
  ring: { name: 'Phone', does: 'rings', loud: 'Ring ring!' },
  robot: { name: 'Robot', does: 'beeps', loud: 'Beep boop!' },
};

export const noiseOf = (p: Pick<PublicPlayer, 'noise'> | undefined): Noise => p?.noise ?? NOISES[0];

/** When the next squeak is, or null when the game is over before it. */
export const nextSqueak = ({ nextPing, endsAt }: Pick<GameView, 'nextPing' | 'endsAt'>) => (nextPing < endsAt ? nextPing : null);

/** With less than this between them, two are one: by the phone's own clock, and by the word of the server. */
const ONCE = 4000;

/** When it is time for the phones to squeak. */
export class Squeaks {
  private last = -Infinity;
  /** The one that is coming, and not the one after it, which the game may already speak of by then. */
  private next = Infinity;
  /** Whether this phone keeps quiet for that one. The game may have forgotten it by then, as it only counts once. */
  hushed = false;

  /** By this phone's own clock, so that all of them squeak together and on the dot, also with no signal at all. */
  due({ phase, pause, nextPing, endsAt, swapAt }: Pick<GameView, 'phase' | 'pause' | 'nextPing' | 'endsAt' | 'swapAt'>, now: number, hushed = false): boolean {
    const over = now >= this.next && now - this.next < ONCE;
    this.hushed = hushed || (over && this.hushed);
    // Sides change before that, and only the server knows who is who then.
    const at = phase === 'active' && !pause && !(swapAt && swapAt <= nextPing) ? nextSqueak({ nextPing, endsAt }) : null;
    this.next = at && at > now ? at : Infinity;
    return over && phase === 'active' && !pause && this.told(now);
  }

  /** The server says so. True unless it was heard already. */
  told(now: number): boolean {
    if (now - this.last < ONCE) return false;
    this.last = now;
    return true;
  }
}

/** For the lock screen: what matters most, and a line under it. Whoever else can see that screen may be on the other side. */
export function outside(s: StateMsg, now: number): [title: string, detail: string, urgent?: boolean] {
  const { game, you, players } = s;
  const { play } = game.settings;
  const how = standing(s, now);
  const tag = play === 'tag';
  if (players.some((p) => p.id === you.id && p.waiting)) return ['Stay where you are', 'You are frozen. A friend can set you free'];
  if (you.role === 'out') return [how, 'You are not in this one'];
  if (game.phase === 'hiding') {
    return you.role === 'hunter' ? ['Wait here', 'You can go when the clock runs out'] : [tag ? 'Get away' : 'Hide', tag ? 'Whoever is it is let go when the clock runs out' : 'They come looking when the clock runs out'];
  }
  if (you.safeUntil !== null && you.safeUntil > now) return ['Nobody can catch you', 'For a few seconds. Get away'];
  if (you.role === 'hunter') return [tag ? 'You are it' : how, tag ? 'Tag somebody' : 'Listen for the squeaks'];
  if (you.warmth === 'hot') return [tag ? 'They are right here' : 'Somebody is right here', 'Keep quiet, or get away', true];
  return [tag ? how : play === 'sardines' ? 'Stay hidden' : how, 'Keep the game open, or your phone cannot squeak'];
}
