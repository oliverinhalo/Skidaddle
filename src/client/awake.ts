import { Shell, native, shellCan } from './platform';

/** Phones go to sleep when nobody touches them, and a browser then stops the GPS. So hold the screen on. */

/** A phone may let go by itself at any time, so look again this often. */
const LOOK = 10_000;

let wanted = false;
let lock: WakeLockSentinel | null = null;
let touched = false;
/** Called once if this phone goes to sleep whatever we do. */
let sleepy: (() => void) | null = null;

export async function keepAwake(on: boolean, onSleepy?: () => void) {
  wanted = on;
  sleepy = onSleepy ?? null;
  if (native) {
    if (shellCan('awake')) return void Shell.awake({ on }).catch(() => {});
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    return void (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
  }
  if (on) return hold();
  await lock?.release().catch(() => {});
  lock = null;
}

async function hold() {
  if (native || !wanted || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try {
    const got = await navigator.wakeLock.request('screen');
    // The game may have ended while the browser was thinking.
    if (!wanted || (lock && !lock.released)) return void got.release();
    lock = got;
    lock.addEventListener('release', () => void hold());
  } catch {
    // Some browsers only say yes after a touch. After that a no is a no: too old, or saving power.
    if (!touched) return;
    sleepy?.();
    sleepy = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (native && wanted && document.visibilityState === 'visible') void keepAwake(true);
  else void hold();
});
window.addEventListener('pointerdown', () => {
  touched = true;
  void hold();
}, { capture: true, passive: true });
setInterval(hold, LOOK);
