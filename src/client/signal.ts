import type { ClientMsg, StateMsg } from '../shared/protocol';
import { list, missed } from './alone';
import { notify } from './fx';
import { type Snapshot, net } from './net';
import { clock } from './ui/format';
import { toast } from './ui/kit';

/** A line breaks for a moment all the time, and that is nothing to worry anyone with. */
const MOMENT = 6000;
/** A letter goes out every few seconds. With no answer for this long, there is no signal after all. */
const LETTERS = 20_000;

const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`);

/** Why it is not over yet although time is up, if that is because somebody else has no signal. */
function waitsFor({ game, players, you }: StateMsg): string | null {
  const names = players.filter((p) => p.id !== you.id && game.awaits?.includes(p.id)).map((p) => p.name);
  if (!names.length) return null;
  return `Time is up. Waiting a moment for ${list(names)}, who ${names.length > 1 ? 'have' : 'has'} no signal.`;
}

/** What there is to say about the signal, if anything. `route` is whether the way they walk is being kept. */
export function bandFor({ link, unsent, lostAt, wordAt, state }: Snapshot, now: number, serverNow: number, route: boolean): string | null {
  const n = unsent.length;
  if (link !== 'lost') return n ? `Weak signal. Still sending ${things(n)}.` : state && waitsFor(state);
  if (state?.game.phase === 'active' && !state.game.pause && serverNow >= state.game.endsAt) return 'Time is up. The result comes with the signal.';
  const quiet = now - wordAt;
  const then = n ? `${things(n)} to send.` : route ? 'Your route is kept for the replay.' : '';
  if (wordAt > lostAt && quiet < LETTERS) return `Weak signal. This is from ${Math.max(1, Math.round(quiet / 1000))} sec ago.${n ? ` Still sending ${things(n)}.` : ''}`;
  return [now - lostAt < MOMENT ? 'Reconnecting.' : `No signal for ${clock(quiet)}.`, then].filter(Boolean).join(' ');
}

/** Sends what somebody did, and tells them if that has to wait. False if it cannot be sent at all. */
export function act(m: ClientMsg, tell = 'No signal. It goes out as soon as there is some.'): boolean {
  const ok = net.send(m);
  if (!ok) toast('No signal. Try again in a moment.', 'warn');
  else if (net.get().link !== 'open') toast(tell);
  return ok;
}

/** Says what was missed once it is known, and tells the host when the mode for poor signal would help. */
export function followSignal(): () => void {
  let was = net.get();
  let breaks = 0, told = false;
  /** Everyone whose phone went quiet in this round. */
  const quiet = new Set<string>();
  return net.subscribe(() => {
    const is = net.get();
    const before = was;
    was = is;
    const { state } = is;
    if (!state || !before.state || state === before.state) return;
    if (before.link === 'lost') {
      const news = missed(before.state, state);
      if (news) {
        toast(news);
        notify(news);
      }
    }
    if (is.link === 'open' && before.link === 'lost' && Date.now() - is.lostAt > MOMENT) breaks++;
    for (const p of state.players) if (p.lost && !p.bot && p.id !== state.you.id) quiet.add(p.id);
    if (told || !wouldHelp(state) || (breaks < 2 && quiet.size < 2)) return;
    told = true;
    toast('The signal is poor here. There is a mode for that in the menu.', 'warn');
  });
}

const wouldHelp = ({ game, you }: StateMsg) => game.phase === 'active' && you.host && !game.practice && !game.settings.patchy;
