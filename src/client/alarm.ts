import type { StateMsg } from '../shared/protocol';
import { edgeAt } from '../shared/zone';
import { ring, stopRinging } from './fx';
import { liveView } from './live';
import { locator } from './location';
import { net } from './net';

/**
 * Out of the zone there are only seconds to get back in, and most phones are in a pocket by then. So this is loud, and it
 * does not stop until they are back.
 */

const EVERY = 6000;
/** Somebody who is still out there after this long knows it. */
const LONG = 120_000;
const THEN = 30_000;
/** Older than this, a position says nothing about now. */
const STALE = 20_000;

const inPlay = ({ game, you }: StateMsg) => game.phase === 'active' && !game.pause && you.role === 'runner' && net.now() < game.endsAt;

/** The server says who is outside. With no signal nobody does, so then the phone works it out in the same way. */
function guess(state: StateMsg) {
  const { me } = locator.get();
  const { live } = state.game;
  if (!live || !me || Date.now() - me.at > STALE) return;
  net.guessOutside(edgeAt(live, me, net.now()).metres < -Math.min(20, me.acc / 2));
}

export function followAlarm(): () => void {
  let next = 0;
  const step = () => {
    const { state, link } = net.get();
    const on = !!state && inPlay(state);
    if (on && link === 'lost') guess(state);
    const now = net.now();
    const since = on ? net.get().state!.you.outsideSince : null;
    if (since === null) {
      if (next) stopRinging();
      next = 0;
      return;
    }
    if (now < next) return;
    next = now + (now - since > LONG ? THEN : EVERY);
    const view = liveView(net.get().state!, locator.get().me, net.live, now, 0);
    if (view) ring(view.title, view.detail);
  };
  // Timers go slow behind a lock screen, and positions do not.
  const stop = [net.subscribe(step), locator.subscribe(step)];
  const timer = setInterval(step, 1000);
  step();
  return () => {
    stop.forEach((fn) => fn());
    clearInterval(timer);
    if (next) stopRinging();
  };
}
