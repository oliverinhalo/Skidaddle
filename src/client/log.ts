import type { LogEntry, PowerUp, Proof, PublicPlayer, Role } from '../shared/protocol';
import type { Team } from '../shared/teams';
import { clock } from './ui/format';

/** What a log needs to know of somebody. */
export type LoggedPlayer = Pick<PublicPlayer, 'id' | 'name' | 'startRole' | 'catches' | 'distance' | 'caughtAt' | 'caughtBy' | 'caughtHow' | 'caughtProof' | 'team'>;

/** How a catch was settled, unless the runner simply agreed or showed their code. */
const SETTLED: Partial<Record<Proof, string>> = {
  phones: ', phones side by side', near: ', who stayed close', judge: ', after a ruling',
};
const PROVEN: Partial<Record<Proof, string>> = {
  phones: ', phones side by side', near: ' by staying close', judge: ', after a ruling',
};
export const PRIZE: Record<PowerUp, string> = { ghost: 'a ghost', decoy: 'a decoy', scan: 'a scan' };
/** What the host did with somebody. It goes on from "Bob was" or "You were". */
export const SIDES: Record<Role, string> = { hunter: 'made a hunter by the host', runner: 'made a runner by the host', out: 'taken out by the host' };

/** How the round went for one player, such as "Caught at 3:20 by Ada". */
export function fateOf(p: LoggedPlayer, round: { players: LoggedPlayer[]; startedAt: number; winner: string | null; practice: boolean }): string {
  if (p.startRole === 'out') return 'Referee';
  if (p.startRole === 'hunter') return `${p.catches} caught`;
  if (p.caughtAt === null) return round.winner === 'runners' ? 'Got away' : 'Not caught';
  const at = clock(p.caughtAt - round.startedAt);
  if (p.caughtHow === 'left') return `Left after ${at}`;
  if (p.caughtHow === 'zone') return `Zone got them at ${at}`;
  const by = round.players.find((q) => q.id === p.caughtBy)?.name;
  return `Caught at ${at}${by ? ` by ${by}` : ''}${(!round.practice && p.caughtProof && SETTLED[p.caughtProof]) || ''}`;
}

export interface LogLine {
  /** Milliseconds since the start. */
  at: number;
  text: string;
  /** Whose news it is. The rest is about the game itself. */
  side?: 'hunter' | 'runner';
  /** What people will look for: catches, and friends set free. */
  big?: boolean;
}

/** The log in words, from the start to the finish. */
export function logLines(round: {
  log: LogEntry[]; players: Pick<LoggedPlayer, 'id' | 'name'>[]; teams: Pick<Team, 'name'>[] | null;
  startedAt: number; endedAt: number; winner: string | null; practice: boolean;
}): LogLine[] {
  const name = (id: string | null) => round.players.find((p) => p.id === id)?.name ?? 'Someone';
  const vip = round.log.findLast((e) => e.kind === 'vip');
  const words = (e: LogEntry): Omit<LogLine, 'at'> => {
    switch (e.kind) {
      case 'released': return { text: 'The hunters set off' };
      case 'closing': return { text: 'The zone began to close' };
      case 'caught': {
        const prize = vip?.id === e.id && vip.at <= e.at;
        const who = name(e.id) + (prize ? ', the VIP' : '');
        return e.by ? { text: `${name(e.by)} caught ${who}${(!round.practice && !prize && e.proof && PROVEN[e.proof]) || ''}`, side: 'hunter', big: true }
          : { text: e.how === 'zone' ? `The zone got ${who}` : `${name(e.id)} was caught`, side: 'hunter', big: true };
      }
      case 'freed': return { text: `${name(e.by)} set ${name(e.id)} free`, side: 'runner', big: true };
      case 'taken': return { text: `${name(e.id)} took an objective, ${e.left ? `${e.left} to go` : 'the last one'}`, side: 'runner' };
      case 'side': return { text: `${name(e.id)} was ${SIDES[e.role]}` };
      case 'left': return { text: `${name(e.id)} left` };
      case 'vip': return { text: `The VIP was ${name(e.id)}`, side: 'runner' };
      case 'quiet': return { text: `${name(e.id)} lost signal` };
      case 'heard': return { text: `${name(e.id)} had signal again` };
      case 'scan': return { text: `${name(e.id)} used a scan`, side: 'hunter' };
      case 'ghost': return { text: `${name(e.id)} slipped a ping`, side: 'runner' };
      case 'decoy': return { text: `${name(e.id)} sent the hunters to a decoy`, side: 'runner' };
      case 'exposed': return { text: `${name(e.id)} ${e.off ? 'was somewhere off limits' : 'was outside the zone'}, for hunters to see` };
      case 'looted': return { text: `${name(e.id)} took the supply drop: ${PRIZE[e.what]}`, side: e.what === 'scan' ? 'hunter' : 'runner' };
      case 'paused': return { text: e.help ? `${name(e.id)} asked for help` : `${name(e.id)} paused the game` };
      case 'resumed': return { text: 'The game went on' };
      case 'wiped': return { text: `Everyone in ${round.teams?.[e.team]?.name ?? 'one team'} was caught` };
    }
  };
  return [
    { at: 0, text: 'The game began' },
    ...round.log.map((e) => ({ at: Math.max(0, e.at - round.startedAt), ...words(e) })),
    {
      at: round.endedAt - round.startedAt, big: true,
      ...(round.winner === 'hunters' ? { text: 'The hunters won', side: 'hunter' as const } : { text: 'The runners won', side: 'runner' as const }),
    },
  ];
}
