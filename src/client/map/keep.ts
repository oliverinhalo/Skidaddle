/** What the map shows: how far in it is, and what is in the middle, in pixels when it is all the way out. */
export interface View {
  zoom: number;
  x: number;
  y: number;
}

/** So much further out, or this many pixels to the side, and something would be cut off. */
const CUT = 0.1;
const ASIDE = 20;
/** So much closer, for this long, is worth moving for. A line that comes and goes in the panel is not. */
const CLOSER = 0.15;
const PATIENCE = 4000;

/** When a map that shows all of something has to move, because that or the room for it is no longer the same. */
export class Keeper {
  private since: number | null = null;

  /** The screen is not what it was, because the phone was turned. That does not come and go. */
  hurry() {
    this.since = -Infinity;
  }

  /** Whether to go from the view there is to the one that would fit now. The time is in milliseconds. */
  moves(is: View, fits: View, now: number): boolean {
    const closer = fits.zoom - is.zoom;
    const aside = Math.hypot(fits.x - is.x, fits.y - is.y) * 2 ** is.zoom;
    if (closer < CLOSER) this.since = null;
    else this.since ??= now;
    const go = closer < -CUT || (closer < CLOSER ? aside > ASIDE : now - this.since! >= PATIENCE);
    if (go) this.since = null;
    return go;
  }
}
