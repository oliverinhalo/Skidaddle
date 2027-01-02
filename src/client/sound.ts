import { useEffect, useState, useSyncExternalStore } from 'react';
import { setSound, soundOn, tryOut } from './fx';
import { Shell, readVolume, shellCan, store } from './platform';

/**
 * Whether this phone will be heard. A game is much harder without the pings, the alarm and the others' voices, and a
 * phone that was turned down hours ago gives no sign of it.
 */

/** `off` in the game's own menu, `down` on the phone itself, or `unsure`, because a web page cannot find that out. */
export type Hush = 'off' | 'down' | 'unsure' | null;

/** Too low to hear outdoors. */
const LOW = 0.3;
/** People turn their phone down again, so having heard it once does not last. */
const LASTS = 8 * 3600_000;
const HEARD = 'heardAt';

let level: number | null = null;
/** The game that somebody wants to play without sound. */
let fine: string | null = null;
let stamp = 0;
const subs = new Set<() => void>();
const changed = () => {
  stamp++;
  subs.forEach((fn) => fn());
};

/** As far as it can tell. */
export const turnedDown = () => !!readVolume && level !== null && level < LOW;

export const hush = (): Hush =>
  !soundOn() ? 'off'
    : readVolume ? (turnedDown() ? 'down' : null)
    : Date.now() - store.get(HEARD, 0) > LASTS ? 'unsure' : null;

export async function look() {
  const was = level;
  ({ level } = await readVolume!());
  if (was !== level) changed();
}

/** Kept up to date while somebody presses the buttons on the side of their phone. */
function useLevel() {
  useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => void subs.delete(fn);
  }, () => stamp);
  useEffect(() => {
    if (!readVolume) return;
    const see = () => document.visibilityState === 'visible' && void look().catch(() => {});
    see();
    const every = setInterval(see, 1500);
    return () => clearInterval(every);
  }, []);
}

/** Whether to bring it up in this game. */
export function useHush(code: string): Hush {
  useLevel();
  return fine === code ? null : hush();
}

/** Whether nobody would hear this phone, also if that is how somebody wants it. */
export function useMute(): boolean {
  useLevel();
  return !soundOn() || turnedDown();
}

export function playWithout(code: string) {
  fine = code;
  changed();
}

export function heard() {
  store.set(HEARD, Date.now());
  changed();
}

/** Only the Android app may do this. On other phones it takes the buttons on the side. */
export const canTurnUp = shellCan('turnUp');

export async function turnUp() {
  if (!soundOn()) setSound(true);
  if (canTurnUp && (level ?? 0) < LOW) ({ level } = await Shell.turnUp());
  changed();
  await tryOut();
}

/** Whether a sound has been tried since the question came up. */
export function useTried(): [boolean, () => void] {
  const [tried, setTried] = useState(false);
  return [tried, () => {
    setTried(true);
    void tryOut();
  }];
}
