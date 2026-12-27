import { useSyncExternalStore } from 'react';
import { locator } from './location';
import { type BackgroundUse, Shell, shellCan, store } from './platform';

/**
 * Whether the game may go on while the phone is in a pocket. Android stops apps to save battery, unless the person
 * says not to. iPhones ask by themselves, together with the location, and a website cannot do it at all.
 */

const canAsk = shellCan('background') && shellCan('allowBackground');
const NO = 'background.no';

export interface Background {
  /** What the phone says, or null where there is nothing to ask. */
  use: BackgroundUse | null;
  /** Whether to bring it up, or to wait until they look for it. */
  ask: boolean;
}

let now: Background = { use: null, ask: false };
/** They want to play on with it turned off. That game will go wrong, so the next time the app opens it comes up again. */
let playsOn = false;
const subs = new Set<() => void>();

function see(use: BackgroundUse) {
  // Older apps do not say whether it is still there.
  if (use.kept === false || (now.use?.restricted && !use.restricted)) void locator.renew();
  const ask = use.restricted ? !playsOn : !use.allowed && !store.get(NO, false);
  now = { use, ask };
  subs.forEach((fn) => fn());
}
/** Asks the phone, never the person. */
const look = () => void Shell.background().then(see).catch(() => {});

/** Asks the person. Only ever from a button. */
export async function allowBackground() {
  const was = now.use;
  const use = await Shell.allowBackground();
  // Android asked, and they said no. In the settings they may only have had a look around.
  if (!was?.restricted && !use.allowed) store.set(NO, true);
  see(use);
}

export function notNow() {
  if (!now.use) return;
  if (now.use.restricted) playsOn = true;
  else store.set(NO, true);
  see(now.use);
}

export const useBackground = () =>
  useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => void subs.delete(fn);
  }, () => now);

/** Keeps up with what the phone says from now on, until it is stopped. */
export function followBackground(): (() => void) | undefined {
  if (!canAsk) return;
  // Back from the phone's settings, perhaps.
  const back = () => document.visibilityState === 'visible' && look();
  document.addEventListener('visibilitychange', back);
  look();
  return () => document.removeEventListener('visibilitychange', back);
}
