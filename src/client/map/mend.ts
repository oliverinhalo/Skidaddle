export interface TileAt {
  z: number;
  x: number;
  y: number;
}

/** Seconds before each further try. After the last it stays at that. */
const WAITS = [2, 5, 10, 20, 40, 60];
/** With nothing going wrong for this long, the next time is a new trouble. */
const CALM = 150_000;

/**
 * The map library never asks twice for what it could not get: one request that goes wrong, and there are no streets
 * for a whole game. This asks again, soon at first and then less often, for what is missing and nothing else.
 */
export class Mender {
  /** By "zoom/x/y". */
  private holes = new Map<string, TileAt>();
  /** Not even where the tiles are is known. */
  private blank = false;
  private tries = 0;
  private timer = 0;
  private lastAt = 0;
  private still = false;

  constructor(private ask: (holes: TileAt[] | null) => void) {
    globalThis.addEventListener?.('online', this.hurry);
  }

  /** Something never came: one tile, or what says where they all are. */
  missed(tile?: TileAt) {
    if (tile) this.holes.set(`${tile.z}/${tile.x}/${tile.y}`, tile);
    else this.blank = true;
    if (Date.now() - this.lastAt > CALM) this.tries = 0;
    this.lastAt = Date.now();
    this.plan();
  }

  /** The signal is back, so it is worth a try at once. */
  hurry = () => {
    this.tries = 0;
    clearTimeout(this.timer);
    this.timer = 0;
    this.go();
  };

  /** Nobody is looking, so nothing is fetched. */
  set resting(on: boolean) {
    this.still = on;
    if (!on) this.plan();
  }

  stop() {
    this.still = true;
    clearTimeout(this.timer);
    globalThis.removeEventListener?.('online', this.hurry);
  }

  private plan() {
    if (this.timer || this.still || (!this.blank && !this.holes.size)) return;
    // Not everybody in the same moment, after trouble that everybody had.
    const wait = WAITS[Math.min(this.tries, WAITS.length - 1)] * (0.8 + Math.random() * 0.4);
    this.timer = setTimeout(() => {
      this.timer = 0;
      this.tries++;
      this.go();
    }, wait * 1000) as unknown as number;
  }

  private go() {
    if (this.still || (!this.blank && !this.holes.size)) return;
    const holes = this.blank ? null : [...this.holes.values()];
    this.blank = false;
    this.holes.clear();
    this.ask(holes);
  }
}
