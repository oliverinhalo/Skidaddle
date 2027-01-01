import { type LatLng } from '../shared/geo';
import { TRAIL_PART, type Track } from '../shared/protocol';
import { net } from './net';
import { store } from './platform';

/**
 * Where this phone has been that the server may not know of yet. With no signal the steps stay here, also if the page
 * closes, and go out in one go when the signal is back, so that the replay has no holes.
 */

/** As often as the server writes a step down. */
const EVERY = 5000;
/** A dead line is only noticed after a while, so steps are kept until well after they must have arrived. */
const ARRIVED = 20_000;
const SAVE_EVERY = 15_000;
/** Longer than any game. */
const MOST = 3000;
/** In a letter: fewer are not worth it, as each says where we are by itself, and more would take too long to go. */
const FEW = 8;
const MANY = 60;

interface Kept {
  code: string;
  steps: Track;
}

class Trail {
  private code: string | null = null;
  private steps: Track = [];
  private savedAt = 0;
  private stored = false;

  constructor() {
    const old = store.get<Kept | null>('trail', null);
    if (old && typeof old.code === 'string' && Array.isArray(old.steps)) {
      ({ code: this.code, steps: this.steps } = old);
      this.stored = true;
    }
    net.onKept = (until) => {
      this.steps = this.steps.filter(([at]) => at > until);
      this.save();
    };
    // The oldest first, as many as go in one. What is kept is told apart by its time, so the rest goes in the next.
    net.cargo.push(() => (this.steps.length >= FEW && net.get().code === this.code ? { steps: this.steps.slice(0, MANY) } : {}));
    let { link } = net.get();
    net.subscribe(() => {
      const before = link;
      link = net.get().link;
      if (link === 'open' && before !== 'open') this.send();
      // The page may be closed before it is back.
      else if (link === 'lost' && before === 'open') this.save();
    });
    window.addEventListener('pagehide', () => this.save());
  }

  private get stranded() {
    return net.get().link !== 'open';
  }

  /** By server time. */
  add({ lat, lng }: LatLng, at = net.now()) {
    const { code } = net.get();
    if (!code) return;
    if (code !== this.code) {
      this.code = code;
      this.steps = [];
    }
    const last = this.steps.at(-1);
    if (last && at - last[0] < EVERY && at >= last[0]) return;
    this.steps.push([at, Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6]);
    if (net.lively && !this.stranded) this.steps = this.steps.filter(([then]) => at - then < ARRIVED);
    else if (Date.now() - this.savedAt >= SAVE_EVERY) this.save();
    if (this.steps.length > MOST) this.steps.shift();
  }

  private send() {
    const { code, state } = net.get();
    // A game that is back in its lobby has forgotten the round these are from.
    if (code !== this.code || !state || state.game.phase === 'lobby') {
      this.steps = [];
      return this.save();
    }
    for (let i = 0; i < this.steps.length; i += TRAIL_PART) net.send({ t: 'trail', steps: this.steps.slice(i, i + TRAIL_PART) });
  }

  private save() {
    this.savedAt = Date.now();
    if (this.stranded && this.steps.length && this.code) this.stored = store.set('trail', { code: this.code, steps: this.steps } satisfies Kept);
    else if (this.stored) {
      store.drop('trail');
      this.stored = false;
    }
  }
}

export const trail = new Trail();
